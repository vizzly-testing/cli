/** Global Vizzly JSON settings and external-tool paths. */

import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  filesystemRoot,
  readArtifactSync,
  writeArtifactSync,
} from './artifact-files.js';

import * as output from './output.js';

export function expandHomePath(path) {
  if (!path) {
    return path;
  }

  let home = homedir();

  if (path === '$HOME') {
    return home;
  }

  if (path.startsWith('$HOME/')) {
    return join(home, path.slice('$HOME/'.length));
  }

  if (path === '~') {
    return home;
  }

  if (path.startsWith('~/')) {
    return join(home, path.slice(2));
  }

  return path;
}

/**
 * Get the path to the global Vizzly directory
 * @returns {string} Path to VIZZLY_HOME or ~/.vizzly
 */
export function getGlobalConfigDir() {
  if (process.env.VIZZLY_HOME) {
    return expandHomePath(process.env.VIZZLY_HOME);
  }
  return join(homedir(), '.vizzly');
}

/**
 * Get the path to the global config file
 * @returns {string} Path to ~/.vizzly/config.json
 */
export function getGlobalConfigPath() {
  return join(getGlobalConfigDir(), 'config.json');
}

/**
 * Load the global configuration
 * @returns {Promise<Object>} Global config object
 */
export async function loadGlobalConfig() {
  try {
    let configPath = getGlobalConfigPath();
    let content = readArtifactSync(
      filesystemRoot(configPath),
      configPath,
      'utf8'
    );
    return JSON.parse(content);
  } catch (error) {
    // If file doesn't exist or is corrupted, return empty config
    if (error.code === 'ENOENT') {
      return {};
    }

    // Log warning about corrupted config but don't crash
    output.warn('Global config file is corrupted, ignoring');
    return {};
  }
}

/**
 * Save the global configuration
 * @param {Object} config - Configuration object to save
 * @returns {Promise<void>}
 */
export async function saveGlobalConfig(config) {
  let path = getGlobalConfigPath();
  writeArtifactSync(
    filesystemRoot(path),
    path,
    JSON.stringify(config, null, 2),
    {
      mode: 0o600,
      createParents: true,
    }
  );
}

/**
 * Clear all global configuration
 * @returns {Promise<void>}
 */
export async function clearGlobalConfig() {
  await saveGlobalConfig({});
}

/**
 * Save user's PATH for menubar app to use
 * This auto-configures the menubar app so it can find package runners/node
 * @returns {Promise<void>}
 */
export async function saveUserPath() {
  let config = await loadGlobalConfig();
  let userPath = process.env.PATH;

  // Only update if PATH has changed
  if (config.userPath === userPath) {
    return;
  }

  config.userPath = userPath;
  await saveGlobalConfig(config);
}

/**
 * Get stored user PATH for external tools (like menubar app)
 * @returns {Promise<string|null>} PATH string or null if not configured
 */
export async function getUserPath() {
  let config = await loadGlobalConfig();
  return config.userPath || null;
}
