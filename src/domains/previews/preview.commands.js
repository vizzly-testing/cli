/**
 * Preview command implementation
 *
 * Uploads static files as a preview for a Vizzly build.
 * The build is automatically detected from session file or environment.
 */

import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { openBrowser as defaultOpenBrowser } from '../../shared/browser.js';
import { detectBranch as defaultDetectBranch } from '../../shared/git.js';
import * as defaultOutput from '../../shared/output.js';
import { createApiClient as defaultCreateApiClient } from '../auth/cloud-client.js';
import { requireCredentialScope } from '../auth/credential.rules.js';
import { resolveCredential } from '../auth/credential.service.js';
import { getBuild as defaultGetBuild } from '../builds/build.service.js';
import { loadConfig as defaultLoadConfig } from '../config/config-loader.js';
import {
  formatSessionAge as defaultFormatSessionAge,
  readSession as defaultReadSession,
} from '../runs/session-store.js';
import { uploadPreviewZip as defaultUploadPreviewZip } from './preview.service.js';
import { createPreviewZip, scanPreviewFiles } from './preview-archive.js';

// Maximum files to show in dry-run output (use --verbose for all)
let DRY_RUN_FILE_LIMIT = 50;

// Default directories to exclude from preview uploads
let DEFAULT_EXCLUDED_DIRS = [
  'node_modules',
  '__pycache__',
  '.git',
  '.svn',
  '.hg',
  '.vizzly',
  'coverage',
  '.nyc_output',
  '.cache',
  '.turbo',
  '.next/cache',
  '.nuxt',
  '.output',
  '.vercel',
  '.netlify',
  'tests',
  'test',
  '__tests__',
  'spec',
  '__mocks__',
  'playwright-report',
  'cypress',
  '.playwright',
];

// Default file patterns to exclude from preview uploads
let DEFAULT_EXCLUDED_FILES = [
  'package.json',
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
  '*.config.js',
  '*.config.ts',
  '*.config.mjs',
  '*.config.cjs',
  'tsconfig.json',
  'jsconfig.json',
  '.eslintrc*',
  '.prettierrc*',
  'Makefile',
  'Dockerfile',
  'docker-compose*.yml',
  '*.md',
  '*.log',
  '*.map',
];

/**
 * Format bytes for display
 * @param {number} bytes - Bytes to format
 * @returns {string}
 */
function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatFilename(path) {
  return path.replace(/\p{Cc}/gu, character => {
    let code = character.codePointAt(0).toString(16).padStart(4, '0');
    return `\\u${code}`;
  });
}

/**
 * Preview command implementation
 * @param {string} path - Path to static files
 * @param {Object} options - Command options
 * @param {Object} globalOptions - Global CLI options
 * @param {Object} deps - Dependencies for testing
 */
export async function previewCommand(
  path,
  options = {},
  globalOptions = {},
  deps = {}
) {
  let {
    loadConfig = defaultLoadConfig,
    createApiClient = defaultCreateApiClient,
    getBuild = defaultGetBuild,
    uploadPreviewZip = defaultUploadPreviewZip,
    readSession = defaultReadSession,
    formatSessionAge = defaultFormatSessionAge,
    detectBranch = defaultDetectBranch,
    openBrowser = defaultOpenBrowser,
    output = defaultOutput,
    exit = code => process.exit(code),
  } = deps;

  output.configure({
    json: globalOptions.json,
    verbose: globalOptions.verbose,
    color: !globalOptions.noColor,
  });

  try {
    let uploadPath = options.base ? resolve(path, options.base) : path;

    // Validate path exists and is a directory before auth so local input
    // mistakes are visible without requiring credentials.
    if (!existsSync(uploadPath)) {
      output.error(`Path does not exist: ${uploadPath}`);
      exit(1);
      return { success: false, reason: 'path-not-found' };
    }

    let pathStat = statSync(uploadPath);
    if (!pathStat.isDirectory()) {
      output.error(`Path is not a directory: ${uploadPath}`);
      exit(1);
      return { success: false, reason: 'not-a-directory' };
    }

    let buildId = options.build;
    let client;
    if (!options.dryRun) {
      // Load configuration
      let allOptions = { ...globalOptions, ...options };
      let config = await loadConfig(globalOptions.config, allOptions);

      // Validate API token
      if (!config.apiKey && !config.userToken) {
        output.error(
          'Login or API token required. Run vizzly login, use --token, or set VIZZLY_TOKEN.'
        );
        exit(1);
        return { success: false, reason: 'no-api-key' };
      }

      // Resolve build ID
      let buildSource = 'flag';

      if (!buildId) {
        // Try to read from session
        let currentBranch = await detectBranch();
        let session = readSession({ currentBranch });

        if (session?.buildId && !session.expired) {
          if (session.branchMismatch) {
            output.warn(
              `Session build is from different branch (${session.branch})`
            );
            output.hint(
              `Use --build to specify a build ID, or run tests on this branch first.`
            );
            exit(1);
            return { success: false, reason: 'branch-mismatch' };
          }

          buildId = session.buildId;
          buildSource = session.source;

          if (globalOptions.verbose) {
            output.info(
              `Using build ${buildId} from ${buildSource} (${formatSessionAge(session.age)})`
            );
          }
        }
      }

      if (!buildId) {
        output.error('No build found');
        output.blank();
        output.print('  Run visual tests first, then upload your preview:');
        output.blank();
        output.print('    vizzly run "pnpm test"');
        output.print('    vizzly preview ./dist');
        output.blank();
        output.print('  Or specify a build explicitly:');
        output.blank();
        output.print('    vizzly preview ./dist --build <build-id>');
        output.blank();
        exit(1);
        return { success: false, reason: 'no-build' };
      }

      let credential = resolveCredential(config, { command: 'preview' });
      client = createApiClient({
        baseUrl: config.apiUrl,
        token: credential.token,
        credential,
        command: 'preview',
      });
      if (credential.kind === 'user') {
        let identity = await client.request('/api/auth/cli/whoami');
        requireCredentialScope(
          {
            ...credential,
            authorization: identity.authorization || credential.authorization,
          },
          'builds:write'
        );
      }

      // Check project visibility for private projects
      let buildResponse;
      if (!options.publicLink) {
        try {
          buildResponse = await getBuild(client, buildId);
        } catch (error) {
          if (error.status === 404) {
            output.error(`Build not found: ${buildId}`);
          } else {
            output.error('Failed to verify project visibility', error);
          }
          exit(1);
          // Return is for testing (exit is mocked in tests)
          return { success: false, reason: 'build-fetch-failed', error };
        }
      }

      // Check if project is private and user hasn't acknowledged public link access
      // Note: API returns { build, project } at top level, not nested
      // Use === false to handle undefined/missing isPublic defensively
      let project = buildResponse?.project;
      let isPrivate = project && project.isPublic === false;
      if (isPrivate && !options.publicLink) {
        output.error('This project is private.');
        output.blank();
        output.print(
          '  Preview URLs grant access to anyone with the link (until expiration).'
        );
        output.blank();
        output.print('  To proceed, acknowledge this by using:');
        output.blank();
        output.print('    vizzly preview ./dist --public-link');
        output.blank();
        output.print('  Or set your project to public in Vizzly settings.');
        output.blank();
        exit(1);
        // Return is for testing (exit is mocked in tests)
        return { success: false, reason: 'private-project-no-flag' };
      }
    }

    // Build exclusion lists from defaults and user options
    let excludedDirs = [...DEFAULT_EXCLUDED_DIRS];
    let excludedFiles = [...DEFAULT_EXCLUDED_FILES];

    // Add user-specified exclusions
    if (options.exclude) {
      let userExcludes = Array.isArray(options.exclude)
        ? options.exclude
        : [options.exclude];
      for (let pattern of userExcludes) {
        // If pattern ends with /, treat as directory
        if (pattern.endsWith('/')) {
          excludedDirs.push(pattern.slice(0, -1));
        } else {
          excludedFiles.push(pattern);
        }
      }
    }

    // Remove patterns that user explicitly wants to include
    if (options.include) {
      let userIncludes = Array.isArray(options.include)
        ? options.include
        : [options.include];
      for (let pattern of userIncludes) {
        if (pattern.endsWith('/')) {
          let dirName = pattern.slice(0, -1);
          excludedDirs = excludedDirs.filter(d => d !== dirName);
        } else {
          excludedFiles = excludedFiles.filter(f => f !== pattern);
        }
      }
    }

    output.startSpinner('Scanning files...');
    let { files: selectedFiles, totalSize } = await scanPreviewFiles(
      uploadPath,
      {
        excludedDirs,
        excludedFiles,
      }
    );
    let fileCount = selectedFiles.length;

    if (fileCount === 0) {
      output.stopSpinner();
      output.error(`No files found in ${uploadPath}`);
      exit(1);
      return { success: false, reason: 'no-files' };
    }

    output.stopSpinner();

    // Dry run - show what would be uploaded and exit
    if (options.dryRun) {
      let files = selectedFiles.map(({ path, size }) => ({ path, size }));
      let colors = output.getColors();

      if (globalOptions.json) {
        output.data({
          dryRun: true,
          path: resolve(uploadPath),
          fileCount,
          totalSize,
          excludedDirs,
          excludedFiles,
          files,
        });
      } else {
        output.info(
          `Dry run - would upload ${fileCount} files (${formatBytes(totalSize)})`
        );
        output.blank();
        output.print(
          `  ${colors.brand.textTertiary('Source')}      ${resolve(uploadPath)}`
        );
        output.print(
          `  ${colors.brand.textTertiary('Files')}       ${fileCount}`
        );
        output.print(
          `  ${colors.brand.textTertiary('Total size')}  ${formatBytes(totalSize)}`
        );
        output.blank();

        // Show exclusions in verbose mode
        if (globalOptions.verbose) {
          output.print(
            `  ${colors.brand.textTertiary('Excluded directories:')}`
          );
          for (let dir of excludedDirs) {
            output.print(`    ${colors.dim(dir)}`);
          }
          output.blank();

          output.print(
            `  ${colors.brand.textTertiary('Excluded file patterns:')}`
          );
          for (let pattern of excludedFiles) {
            output.print(`    ${colors.dim(pattern)}`);
          }
          output.blank();
        }

        // Show files (limit in non-verbose mode)
        let displayFiles = globalOptions.verbose
          ? files
          : files.slice(0, DRY_RUN_FILE_LIMIT);
        let hasMore = files.length > displayFiles.length;

        output.print(`  ${colors.brand.textTertiary('Files to upload:')}`);
        for (let file of displayFiles) {
          output.print(
            `    ${formatFilename(file.path)} ${colors.dim(`(${formatBytes(file.size)})`)}`
          );
        }

        if (hasMore) {
          output.print(
            `    ${colors.dim(`... and ${files.length - DRY_RUN_FILE_LIMIT} more (use --verbose to see all)`)}`
          );
        }
      }

      output.cleanup();
      return { success: true, dryRun: true, fileCount, totalSize, files };
    }

    output.startSpinner(`Found ${fileCount} files (${formatBytes(totalSize)})`);

    output.updateSpinner('Compressing files...');
    let zipBuffer;
    try {
      zipBuffer = await createPreviewZip(selectedFiles);
    } catch (zipError) {
      output.stopSpinner();
      output.error(`Failed to create ZIP: ${zipError.message}`);
      exit(1);
      return { success: false, reason: 'zip-failed', error: zipError };
    }

    let compressionRatio = totalSize ? 1 - zipBuffer.length / totalSize : 0;
    let compressionPercent = Math.round(compressionRatio * 100);
    output.updateSpinner(
      `Compressed to ${formatBytes(zipBuffer.length)} (${compressionPercent}% smaller)`
    );

    // Upload (reuse client created earlier)
    output.updateSpinner('Uploading preview...');
    let result = await uploadPreviewZip(client, buildId, zipBuffer);
    output.stopSpinner();

    // Success output
    if (globalOptions.json) {
      output.data({
        success: true,
        buildId,
        previewUrl: result.previewUrl,
        files: result.uploaded ?? fileCount,
        bytes: totalSize,
        compressedBytes: zipBuffer.length,
        compressionRatio: `${compressionPercent}%`,
        newBytes: result.newBytes,
        reusedBlobs: result.reusedBlobs || 0,
        deduplicationRatio: result.deduplicationRatio,
        basePath: result.basePath || null,
        expiresAt: result.expiresAt || null,
      });
      output.cleanup();
      return { success: true, result };
    } else {
      output.complete('Preview uploaded');
      output.blank();

      let colors = output.getColors();
      output.print(
        `  ${colors.brand.textTertiary('Files')}       ${colors.white(result.uploaded)} (${formatBytes(result.totalBytes)} compressed)`
      );

      if (result.reusedBlobs > 0) {
        let savedBytes = result.totalBytes - result.newBytes;
        output.print(
          `  ${colors.brand.textTertiary('Deduped')}     ${colors.success(result.reusedBlobs)} files (saved ${formatBytes(savedBytes)})`
        );
      }

      if (result.basePath) {
        output.print(
          `  ${colors.brand.textTertiary('Base path')}   ${colors.dim(result.basePath)}`
        );
      }

      output.blank();
      output.print(
        `  ${colors.brand.textTertiary('Preview')}     ${colors.info(colors.underline(result.previewUrl))}`
      );

      // Open in browser if requested
      if (options.open) {
        let opened = await openBrowser(result.previewUrl);
        if (opened) {
          output.print(`  ${colors.dim('Opened in browser')}`);
        }
      }
    }

    output.cleanup();
    return { success: true, result };
  } catch (error) {
    output.stopSpinner();

    // Handle specific error types
    if (error.status === 404) {
      output.error(`Build not found: ${options.build || 'from session'}`);
    } else if (error.status === 403) {
      if (error.message?.includes('Starter')) {
        output.error('Preview hosting requires Starter plan or above');
        output.hint(
          'Upgrade your plan at https://app.vizzly.dev/settings/billing'
        );
      } else {
        output.error('Access denied', error);
      }
    } else {
      output.error('Preview upload failed', error);
    }

    exit(1);
    return { success: false, error };
  } finally {
    output.cleanup();
  }
}

/**
 * Validate preview options
 * @param {string} path - Path to static files
 * @param {Object} options - Command options
 */
export function validatePreviewOptions(path, _options) {
  let errors = [];

  if (!path || path.trim() === '') {
    errors.push('Path to static files is required');
  }

  return errors;
}
