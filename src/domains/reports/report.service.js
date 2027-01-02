/**
 * Static Report Generator
 *
 * Generates a self-contained HTML report from TDD test results using SSR.
 * The report is pre-rendered HTML with inlined CSS - no JavaScript required.
 */

import { existsSync, readFileSync, renameSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  assertArtifactPath,
  filesystemRoot,
} from '../../shared/artifact-files.js';
import { getPackageRoot } from '../../shared/package-info.js';
import { reportImageUrl } from './report.serializers.js';
import { readReportImage, storedReportImagePath } from './report-images.js';
import { createReportStore } from './report-store.js';

/**
 * Get the path to the dist/reporter directory (for CSS)
 */
function getReporterDistPath() {
  let distPath = join(getPackageRoot(), 'dist', 'reporter');
  if (existsSync(join(distPath, 'reporter-bundle.css'))) {
    return distPath;
  }

  throw new Error(
    'Reporter bundle not found. Run "pnpm run build:reporter" first.'
  );
}

/**
 * Get the path to the SSR module
 */
function getSSRModulePath() {
  let ssrPath = join(getPackageRoot(), 'dist', 'reporter-ssr', 'ssr-entry.js');
  if (existsSync(ssrPath)) {
    return ssrPath;
  }

  throw new Error(
    'SSR module not found. Run "pnpm run build:reporter-ssr" first.'
  );
}

async function reportOutputRoot(workingDir, outputDir) {
  let root = outputDir ? filesystemRoot(outputDir) : workingDir;
  let path = outputDir || join(workingDir, '.vizzly', 'report');
  let directory = assertArtifactPath(root, path);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  return realpath(assertArtifactPath(root, directory));
}

/**
 * Transform image URLs from server paths to relative file paths
 * /images/baselines/foo.png -> ./images/baselines/foo.png
 */
async function transformImageUrls(reportData, exportImage) {
  let transformed = JSON.parse(JSON.stringify(reportData));

  async function transformUrl(url) {
    let segments = storedReportImagePath(url);
    return segments && (await exportImage(segments))
      ? `.${reportImageUrl(segments)}`
      : null;
  }

  async function transformComparison(comparison) {
    return {
      ...comparison,
      baseline: await transformUrl(comparison.baseline),
      current: await transformUrl(comparison.current),
      diff: await transformUrl(comparison.diff),
    };
  }

  async function transformComparisons(comparisons) {
    let result = [];
    for (let comparison of comparisons)
      result.push(await transformComparison(comparison));
    return result;
  }

  if (transformed.comparisons) {
    transformed.comparisons = await transformComparisons(
      transformed.comparisons
    );
  }
  for (let group of transformed.groups || []) {
    group.comparisons = await transformComparisons(group.comparisons || []);
  }

  return transformed;
}

// Publish the new set of images together so an older export cannot leave files
// behind. Keep the previous set available until the new HTML is in place.
function publishReport(outputRoot, stagingDirectory) {
  let destination = join(outputRoot, 'images');
  let previous = join(stagingDirectory, 'previous-images');
  let staged = join(stagingDirectory, 'images');
  let hadPreviousImages = false;
  try {
    renameSync(destination, previous);
    hadPreviousImages = true;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  let publishedImages = false;
  try {
    renameSync(staged, destination);
    publishedImages = true;
    renameSync(
      join(stagingDirectory, 'index.html'),
      join(outputRoot, 'index.html')
    );
  } catch (error) {
    if (publishedImages) renameSync(destination, staged);
    if (hadPreviousImages) renameSync(previous, destination);
    throw error;
  }
}

/**
 * Generate the static HTML document with SSR-rendered content
 */
function generateHtml(renderedContent, css) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src data: https://fonts.gstatic.com; img-src 'self' data:; base-uri 'none'; form-action 'none'">
    <meta name="referrer" content="no-referrer">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Vizzly Visual Test Report</title>
    <style>
${css}
    </style>
</head>
<body>
    ${renderedContent}
</body>
</html>`;
}

export async function loadStaticReportRenderer(
  ssrModulePath = getSSRModulePath()
) {
  let moduleUrl = pathToFileURL(ssrModulePath).href;
  let { renderStaticReport } = await import(moduleUrl);
  return renderStaticReport;
}

/**
 * Generate a static report from the current TDD results
 *
 * @param {string} workingDir - The project working directory
 * @param {Object} options - Generation options
 * @param {string} [options.outputDir] - Output directory (default: .vizzly/report)
 * @returns {Promise<{success: boolean, reportPath: string, error?: string}>}
 */
export async function generateStaticReport(workingDir, options = {}) {
  let outputDir = options.outputDir || join(workingDir, '.vizzly', 'report');
  let temporaryDirectory;

  try {
    let reports = createReportStore(workingDir);
    let reportData = reports.readReport();
    if (!reportData) {
      return {
        success: false,
        reportPath: null,
        error: 'No report data found. Run tests first.',
      };
    }
    let baseline = reports.readBaselineMetadata();
    if (baseline !== null) reportData.baseline = baseline;

    let renderStaticReport =
      options.renderStaticReport || (await loadStaticReportRenderer());

    let css =
      options.css ??
      readFileSync(join(getReporterDistPath(), 'reporter-bundle.css'), 'utf8');

    let outputRoot = await reportOutputRoot(workingDir, options.outputDir);
    temporaryDirectory = await mkdtemp(join(outputRoot, '.report-'));
    let imagesDirectory = join(temporaryDirectory, 'images');
    await mkdir(imagesDirectory);
    let exported = new Map();
    let transformedData = await transformImageUrls(
      reportData,
      async segments => {
        let key = segments.join('/');
        if (exported.has(key)) return exported.get(key);
        let data = await readReportImage(workingDir, segments);
        if (data) {
          let destination = join(imagesDirectory, ...segments);
          await mkdir(dirname(destination), { recursive: true });
          await writeFile(destination, data);
        }
        exported.set(key, Boolean(data));
        return Boolean(data);
      }
    );

    // Generate and write HTML
    let html = generateHtml(renderStaticReport(transformedData), css);
    let htmlPath = join(outputDir, 'index.html');
    await writeFile(join(temporaryDirectory, 'index.html'), html, 'utf8');
    publishReport(outputRoot, temporaryDirectory);

    return {
      success: true,
      reportPath: htmlPath,
    };
  } catch (error) {
    return {
      success: false,
      reportPath: null,
      error: error.message,
    };
  } finally {
    if (temporaryDirectory)
      await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

/**
 * Get the file:// URL for a report path
 */
export function getReportFileUrl(reportPath) {
  return pathToFileURL(reportPath).href;
}
