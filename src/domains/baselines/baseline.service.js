/**
 * Baseline Manager
 *
 * Local baseline CRUD operations - manages the file system aspects
 * of baseline storage without any network operations.
 */

import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  assertArtifactPath,
  writeArtifactSync,
} from '../../shared/artifact-files.js';

/**
 * Initialize TDD directory structure
 *
 * @param {string} workingDir - Working directory
 * @returns {{ baselinePath: string, currentPath: string, diffPath: string }}
 */
export function initializeDirectories(workingDir) {
  let vizzlyDir = join(workingDir, '.vizzly');
  let baselinePath = join(vizzlyDir, 'baselines');
  let currentPath = join(vizzlyDir, 'current');
  let diffPath = join(vizzlyDir, 'diffs');

  let directories = [baselinePath, currentPath, diffPath].map(dir =>
    assertArtifactPath(workingDir, dir)
  );
  for (let dir of directories) mkdirSync(dir, { recursive: true });

  return { baselinePath, currentPath, diffPath };
}

/**
 * Clear all baseline data for fresh download
 *
 * @param {{ baselinePath: string, currentPath: string, diffPath: string }} paths
 */
export function clearBaselineData(paths) {
  let { baselinePath, currentPath, diffPath } = paths;

  let root = dirname(dirname(baselinePath));
  let directories = [baselinePath, currentPath, diffPath].map(dir =>
    assertArtifactPath(root, dir)
  );
  for (let dir of directories) {
    if (existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
    }
  }
}

/**
 * Clear per-run screenshot artifacts while preserving approved baselines.
 *
 * @param {{ currentPath: string, diffPath: string }} paths
 */
export function clearRunData(paths) {
  let { currentPath, diffPath } = paths;

  let root = dirname(dirname(currentPath));
  let directories = [currentPath, diffPath].map(dir =>
    assertArtifactPath(root, dir)
  );
  for (let dir of directories) {
    if (existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
    }
    mkdirSync(dir, { recursive: true });
  }
}

/**
 * Save an image as baseline
 *
 * @param {string} baselinePath - Path to baselines directory
 * @param {string} filename - Filename for the baseline
 * @param {Buffer} imageBuffer - Image data
 */
export function saveBaseline(baselinePath, filename, imageBuffer) {
  let filePath = join(baselinePath, filename);
  writeArtifactSync(dirname(dirname(baselinePath)), filePath, imageBuffer);
}

/**
 * Save current screenshot
 *
 * @param {string} currentPath - Path to current screenshots directory
 * @param {string} filename - Filename for the screenshot
 * @param {Buffer} imageBuffer - Image data
 * @returns {string} Full path to saved file
 */
export function saveCurrent(currentPath, filename, imageBuffer) {
  let filePath = join(currentPath, filename);
  writeArtifactSync(dirname(dirname(currentPath)), filePath, imageBuffer);
  return filePath;
}

/**
 * Check if baseline exists for a filename
 *
 * @param {string} baselinePath - Path to baselines directory
 * @param {string} filename - Filename to check
 * @returns {boolean}
 */
export function baselineExists(baselinePath, filename) {
  let path = assertArtifactPath(
    dirname(dirname(baselinePath)),
    join(baselinePath, filename)
  );
  return existsSync(path);
}

/**
 * Get full path to a baseline file
 *
 * @param {string} baselinePath - Path to baselines directory
 * @param {string} filename - Filename
 * @returns {string}
 */
export function getBaselinePath(baselinePath, filename) {
  return join(baselinePath, filename);
}

/**
 * Get full path to a current file
 *
 * @param {string} currentPath - Path to current screenshots directory
 * @param {string} filename - Filename
 * @returns {string}
 */
export function getCurrentPath(currentPath, filename) {
  return join(currentPath, filename);
}

/**
 * Get full path to a diff file
 *
 * @param {string} diffPath - Path to diffs directory
 * @param {string} filename - Filename
 * @returns {string}
 */
export function getDiffPath(diffPath, filename) {
  return join(diffPath, filename);
}
