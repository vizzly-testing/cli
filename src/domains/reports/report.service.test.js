import assert from 'node:assert';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  generateStaticReport,
  getReportFileUrl,
  loadStaticReportRenderer,
} from './report.service.js';

let __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Check if the SSR build artifacts exist (required for full tests)
 */
function ssrBuildExists() {
  let ssrPath = join(
    __dirname,
    '..',
    '..',
    '..',
    'dist',
    'reporter-ssr',
    'ssr-entry.js'
  );
  return existsSync(ssrPath);
}

/**
 * Create a unique temporary directory for each test
 */
function createTempDir() {
  let dir = join(
    tmpdir(),
    `vizzly-test-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Clean up temp directory
 */
function cleanupTempDir(dir) {
  try {
    if (existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
    }
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Create mock .vizzly directory structure with test data
 */
function setupMockVizzlyDir(workingDir, options = {}) {
  let vizzlyDir = join(workingDir, '.vizzly');
  mkdirSync(vizzlyDir, { recursive: true });

  // Create report-data.json
  let reportData = options.reportData || {
    comparisons: [
      {
        id: 'test-1',
        name: 'test-screenshot',
        status: 'failed',
        baseline: '/images/baselines/test.png',
        current: '/images/current/test.png',
        diff: '/images/diffs/test.png',
      },
    ],
    timestamp: Date.now(),
  };
  writeFileSync(
    join(vizzlyDir, 'report-data.json'),
    JSON.stringify(reportData)
  );

  // Create image directories with test images
  let imageData = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  );

  mkdirSync(join(vizzlyDir, 'baselines'), { recursive: true });
  mkdirSync(join(vizzlyDir, 'current'), { recursive: true });
  mkdirSync(join(vizzlyDir, 'diffs'), { recursive: true });

  writeFileSync(join(vizzlyDir, 'baselines', 'test.png'), imageData);
  writeFileSync(join(vizzlyDir, 'current', 'test.png'), imageData);
  writeFileSync(join(vizzlyDir, 'diffs', 'test.png'), imageData);

  return vizzlyDir;
}

async function generateInjectedStaticReport(workingDir, options = {}) {
  let capturedReportData;
  let result = await generateStaticReport(workingDir, {
    css: options.css ?? '.report { color: red; }',
    outputDir: options.outputDir,
    renderStaticReport: reportData => {
      capturedReportData = reportData;
      return (
        options.renderedContent ||
        `<main class="report">${JSON.stringify(reportData)}</main>`
      );
    },
  });

  return { result, capturedReportData };
}

describe('services/static-report-generator', () => {
  let tempDir;

  beforeEach(() => {
    tempDir = createTempDir();
  });

  afterEach(() => {
    cleanupTempDir(tempDir);
  });

  describe('generateStaticReport', () => {
    it('should return error when report data is missing', async () => {
      let result = await generateStaticReport(tempDir);

      assert.strictEqual(result.success, false);
      assert.strictEqual(result.reportPath, null);
      assert.ok(result.error.includes('No report data found'));
    });

    it('generates an HTML report with injected renderer and CSS', async () => {
      let capturedReportData;
      setupMockVizzlyDir(tempDir);

      let result = await generateStaticReport(tempDir, {
        css: '.report { color: red; }',
        renderStaticReport: reportData => {
          capturedReportData = reportData;
          return '<main class="report">Rendered report</main>';
        },
      });

      assert.strictEqual(result.success, true);
      assert.ok(result.reportPath.endsWith('index.html'));
      assert.ok(existsSync(result.reportPath));
      assert.strictEqual(
        capturedReportData.comparisons[0].baseline,
        './images/baselines/test.png'
      );
      assert.strictEqual(
        capturedReportData.comparisons[0].current,
        './images/current/test.png'
      );
      assert.strictEqual(
        capturedReportData.comparisons[0].diff,
        './images/diffs/test.png'
      );

      let html = readFileSync(result.reportPath, 'utf8');
      assert.ok(html.includes('<style>\n.report { color: red; }'));
      assert.ok(html.includes('<main class="report">Rendered report</main>'));

      let reportDir = join(tempDir, '.vizzly', 'report');
      assert.ok(existsSync(join(reportDir, 'images', 'baselines', 'test.png')));
      assert.ok(existsSync(join(reportDir, 'images', 'current', 'test.png')));
      assert.ok(existsSync(join(reportDir, 'images', 'diffs', 'test.png')));
    });

    it('should generate HTML report with correct structure', async () => {
      setupMockVizzlyDir(tempDir);

      let { result } = await generateInjectedStaticReport(tempDir, {
        renderedContent: '<main class="report">Visual results</main>',
      });

      assert.strictEqual(result.success, true);
      assert.ok(result.reportPath.endsWith('index.html'));
      assert.ok(existsSync(result.reportPath));

      let html = readFileSync(result.reportPath, 'utf8');
      assert.ok(html.includes('<!DOCTYPE html>'));
      assert.ok(html.includes('<title>Vizzly Visual Test Report</title>'));
      assert.ok(html.includes('<style>'));
    });

    it('should transform image URLs from absolute to relative paths', async () => {
      setupMockVizzlyDir(tempDir);

      let { result, capturedReportData } =
        await generateInjectedStaticReport(tempDir);

      assert.strictEqual(result.success, true);
      assert.deepStrictEqual(
        {
          baseline: capturedReportData.comparisons[0].baseline,
          current: capturedReportData.comparisons[0].current,
          diff: capturedReportData.comparisons[0].diff,
        },
        {
          baseline: './images/baselines/test.png',
          current: './images/current/test.png',
          diff: './images/diffs/test.png',
        }
      );
    });

    it('copies only regular PNG files referenced by the current report', async () => {
      let vizzlyDir = setupMockVizzlyDir(tempDir);
      let baseline = join(vizzlyDir, 'baselines');
      let image = readFileSync(join(baseline, 'test.png'));
      writeFileSync(join(baseline, 'unreferenced.png'), image);
      writeFileSync(join(baseline, 'notes.txt'), 'fixture');
      if (process.platform !== 'win32') {
        let current = join(vizzlyDir, 'current', 'test.png');
        let outside = join(tempDir, 'fixture.png');
        writeFileSync(outside, image);
        rmSync(current);
        symlinkSync(outside, current);
      }

      let { result } = await generateInjectedStaticReport(tempDir);

      assert.strictEqual(result.success, true);

      let reportDir = join(tempDir, '.vizzly', 'report');
      assert.ok(existsSync(join(reportDir, 'images', 'baselines', 'test.png')));
      assert.ok(existsSync(join(reportDir, 'images', 'diffs', 'test.png')));
      assert.strictEqual(
        existsSync(join(reportDir, 'images', 'baselines', 'unreferenced.png')),
        false
      );
      assert.strictEqual(
        existsSync(join(reportDir, 'images', 'baselines', 'notes.txt')),
        false
      );
      if (process.platform !== 'win32') {
        assert.strictEqual(
          existsSync(join(reportDir, 'images', 'current', 'test.png')),
          false
        );
      }
    });

    it('replaces old exported assets and preserves files outside the images directory', async () => {
      let vizzlyDir = setupMockVizzlyDir(tempDir);
      let reportDir = join(vizzlyDir, 'report');
      let oldImages = join(reportDir, 'images', 'baselines');
      mkdirSync(oldImages, { recursive: true });
      writeFileSync(join(oldImages, 'old-metadata.json'), '{}');
      writeFileSync(join(reportDir, 'README.txt'), 'Review notes');

      let first = await generateInjectedStaticReport(tempDir);
      assert.strictEqual(first.result.success, true);
      assert.ok(!existsSync(join(oldImages, 'old-metadata.json')));
      assert.ok(existsSync(join(oldImages, 'test.png')));

      writeFileSync(join(vizzlyDir, 'report-data.json'), '{"comparisons":[]}');
      let second = await generateInjectedStaticReport(tempDir);
      assert.strictEqual(second.result.success, true);
      assert.ok(!existsSync(join(oldImages, 'test.png')));
      assert.strictEqual(
        readFileSync(join(reportDir, 'README.txt'), 'utf8'),
        'Review notes'
      );
    });

    it('keeps the previous images if the new HTML cannot be saved', async () => {
      let vizzlyDir = setupMockVizzlyDir(tempDir);
      let reportDir = join(vizzlyDir, 'report');
      mkdirSync(join(reportDir, 'index.html'), { recursive: true });
      let oldImages = join(reportDir, 'images');
      mkdirSync(oldImages);
      writeFileSync(join(oldImages, 'previous.png'), 'previous images');

      let { result } = await generateInjectedStaticReport(tempDir);

      assert.strictEqual(result.success, false);
      assert.strictEqual(
        readFileSync(join(oldImages, 'previous.png'), 'utf8'),
        'previous images'
      );
    });

    it('refuses a linked default output directory', async t => {
      let vizzlyDir = setupMockVizzlyDir(tempDir);
      let outside = createTempDir();
      t.after(() => cleanupTempDir(outside));
      symlinkSync(outside, join(vizzlyDir, 'report'), 'junction');

      let { result } = await generateInjectedStaticReport(tempDir);

      assert.strictEqual(result.success, false);
      assert.match(result.error, /linked/);
      assert.ok(!existsSync(join(outside, 'index.html')));
    });

    it('checks parent directories before creating an explicit report destination', async t => {
      setupMockVizzlyDir(tempDir);
      let outside = createTempDir();
      t.after(() => cleanupTempDir(outside));
      symlinkSync(outside, join(tempDir, 'alias'), 'junction');
      let { result } = await generateInjectedStaticReport(tempDir, {
        outputDir: join(tempDir, 'alias', 'export'),
      });
      assert.equal(result.success, false);
      assert.match(result.error, /linked/);
      assert.equal(existsSync(join(outside, 'export')), false);
    });

    it('writes only local image URLs with portable, encoded paths', async t => {
      if (!ssrBuildExists()) {
        t.skip('SSR build required to inspect the generated HTML');
        return;
      }

      let vizzlyDir = setupMockVizzlyDir(tempDir, {
        reportData: {
          comparisons: [
            {
              id: 'report-images',
              name: 'Checkout <em>draft</em>',
              status: 'failed',
              baseline: 'https://images.example.test/baseline.png',
              current: '/images/current\\café #1.png',
              diff: '/images/diffs/caf%C3%A9%20%231%20100%25.png',
            },
          ],
        },
      });
      let image = readFileSync(join(vizzlyDir, 'current', 'test.png'));
      writeFileSync(join(vizzlyDir, 'current', 'café #1.png'), image);
      writeFileSync(join(vizzlyDir, 'diffs', 'café #1 100%.png'), image);

      let result = await generateStaticReport(tempDir, { css: '' });

      assert.strictEqual(result.success, true, result.error);
      let html = readFileSync(result.reportPath, 'utf8');
      assert.match(html, /Content-Security-Policy[^>]*script-src 'none'/);
      assert.match(html, /Checkout &lt;em&gt;draft&lt;\/em&gt;/);
      assert.doesNotMatch(html, /Checkout <em>/);
      assert.doesNotMatch(html, /images\.example\.test/);
      assert.ok(html.includes('./images/current/caf%C3%A9%20%231.png'));
      assert.ok(html.includes('./images/diffs/caf%C3%A9%20%231%20100%25.png'));
      assert.deepStrictEqual(
        readFileSync(
          join(dirname(result.reportPath), 'images', 'current', 'café #1.png')
        ),
        image
      );
    });

    it('should use custom output directory when provided', async () => {
      setupMockVizzlyDir(tempDir);
      let customOutputDir = join(tempDir, 'custom-report');

      let { result } = await generateInjectedStaticReport(tempDir, {
        outputDir: customOutputDir,
      });

      assert.strictEqual(result.success, true);
      assert.ok(result.reportPath.startsWith(customOutputDir));
      assert.ok(existsSync(join(customOutputDir, 'index.html')));
    });

    it('should handle empty comparisons array', async () => {
      setupMockVizzlyDir(tempDir, {
        reportData: { comparisons: [], timestamp: Date.now() },
      });

      let { result, capturedReportData } =
        await generateInjectedStaticReport(tempDir);

      assert.strictEqual(result.success, true);
      assert.ok(existsSync(result.reportPath));
      assert.deepStrictEqual(capturedReportData.comparisons, []);
    });

    it('should include baseline metadata when available', async () => {
      let vizzlyDir = setupMockVizzlyDir(tempDir);

      // Add baseline metadata
      let metadataDir = join(vizzlyDir, 'baselines');
      writeFileSync(
        join(metadataDir, 'metadata.json'),
        JSON.stringify({ branch: 'main', commit: 'abc123' })
      );

      let { result, capturedReportData } =
        await generateInjectedStaticReport(tempDir);

      assert.strictEqual(result.success, true);
      assert.deepStrictEqual(capturedReportData.baseline, {
        branch: 'main',
        commit: 'abc123',
      });
    });

    it('should return error when SSR module is missing', async t => {
      if (ssrBuildExists()) {
        t.skip('SSR build exists - cannot test missing module error');
        return;
      }

      setupMockVizzlyDir(tempDir);

      let result = await generateStaticReport(tempDir);

      assert.strictEqual(result.success, false);
      assert.ok(
        result.error.includes('not found') || result.error.includes('build')
      );
    });
  });

  describe('getReportFileUrl', () => {
    it('should return file:// URL for report path', () => {
      let url = getReportFileUrl('/path/to/report/index.html');

      assert.strictEqual(url, 'file:///path/to/report/index.html');
    });

    it('should encode paths with spaces', () => {
      let url = getReportFileUrl('/path/to/report folder/index.html');

      assert.strictEqual(url, 'file:///path/to/report%20folder/index.html');
    });
  });

  describe('loadStaticReportRenderer', () => {
    it('loads an SSR module from a path with spaces', async () => {
      let moduleDir = join(tempDir, 'ssr module');
      let modulePath = join(moduleDir, 'ssr-entry.js');
      mkdirSync(moduleDir, { recursive: true });
      writeFileSync(
        modulePath,
        "export function renderStaticReport(data) { return '<main>' + data.title + '</main>'; }"
      );

      let renderStaticReport = await loadStaticReportRenderer(modulePath);

      assert.strictEqual(
        renderStaticReport({ title: 'Report Ready' }),
        '<main>Report Ready</main>'
      );
    });
  });
});
