import path from 'node:path';
import {
  cosmiconfigSync,
  defaultLoadersSync,
  getDefaultSearchPlacesSync,
} from 'cosmiconfig';
import {
  inspectContainedEntry,
  readContainedFile,
  readOptionalFile,
} from '../../shared/files.js';

let searchPlaces = getDefaultSearchPlacesSync('vizzly');

export function createConfigExplorer() {
  return cosmiconfigSync('vizzly', {
    searchPlaces,
    searchStrategy: 'none',
  });
}

export function configFormat(filename) {
  if (path.basename(filename) === 'package.json') return 'package';
  let extension = path.extname(filename);
  if (extension === '.json') return 'json';
  if (extension === '.ts') return 'typescript';
  if (extension === '.js') return 'javascript';
  if (extension === '.cjs') return 'commonjs';
  if (['.yaml', '.yml', ''].includes(extension)) return 'yaml';
  return 'unknown';
}

async function inspectConfig(filename, allowInvalid) {
  let source = await readOptionalFile(filename);
  let result = {
    configPath: filename,
    exists: source !== null,
    format: configFormat(filename),
    source,
  };
  if (source === null) return result;
  try {
    if (result.format === 'package') {
      result.packageConfig = JSON.parse(source);
      result.parsedConfig = result.packageConfig.vizzly;
    } else if (result.format === 'json') {
      result.parsedConfig = JSON.parse(source);
    } else if (result.format === 'yaml') {
      result.parsedConfig = defaultLoadersSync.noExt(filename, source);
    }
  } catch (error) {
    // Replacing a standalone file does not need its old values. Package config
    // still needs valid JSON so unrelated scripts and dependencies survive.
    if (!allowInvalid || result.format === 'package') throw error;
    result.parseError = error.message;
  }
  return result;
}

// Setup discovers source files without evaluating executable configuration or
// reading credentials. Runtime loading remains the explorer's responsibility.
export async function discoverConfig({
  cwd = process.cwd(),
  configPath = null,
  allowInvalid = false,
} = {}) {
  if (configPath)
    return inspectConfig(path.resolve(cwd, configPath), allowInvalid);
  for (let place of searchPlaces) {
    let candidate = await inspectConfig(path.resolve(cwd, place), allowInvalid);
    if (!candidate.exists || !candidate.source.trim()) continue;
    if (
      ['package', 'json', 'yaml'].includes(candidate.format) &&
      candidate.parsedConfig == null &&
      !candidate.parseError
    ) {
      continue;
    }
    return candidate;
  }
  return inspectConfig(path.resolve(cwd, 'vizzly.config.js'), allowInvalid);
}

export async function readPlanningConfig({
  cwd = process.cwd(),
  configPath,
} = {}) {
  for (let place of configPath ? [configPath] : searchPlaces) {
    let filename = path.resolve(cwd, place);
    let format = configFormat(filename);
    let dataFile = ['package', 'json', 'yaml'].includes(format);
    if (format === 'yaml' && !path.extname(filename)) {
      dataFile = ['.vizzlyrc', 'vizzlyrc'].includes(path.basename(filename));
    }
    if (!dataFile) {
      if (configPath)
        throw new Error(
          'Static-site dry run requires JSON or YAML configuration.'
        );
      let entry = await inspectContainedEntry(cwd, place);
      if (entry?.entry.isFile()) return { config: {}, skippedExecutable: true };
      continue;
    }

    let bytes = configPath
      ? await readContainedFile(path.dirname(filename), path.basename(filename))
      : await readContainedFile(cwd, place);
    if (!bytes) {
      if (configPath)
        throw new Error(
          'Static-site dry run requires a regular configuration file.'
        );
      continue;
    }
    let source = bytes.toString('utf8').trim();
    if (!source) continue;
    try {
      let parsed =
        format === 'yaml'
          ? defaultLoadersSync.noExt(filename, source)
          : JSON.parse(source);
      let config = format === 'package' ? parsed?.vizzly : parsed;
      if (config != null) return { config, skippedExecutable: false };
    } catch (error) {
      throw new Error(
        `Unable to read static-site dry-run configuration ${filename}: ${error.message}`
      );
    }
  }
  return { config: {}, skippedExecutable: false };
}
