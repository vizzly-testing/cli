import { randomUUID } from 'node:crypto';
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

function configPath() {
  let directory = join(process.cwd(), '.vizzly');
  let path = join(directory, 'playwright.json');
  let parent = lstatSync(directory, { throwIfNoEntry: false });
  if (parent && !parent.isDirectory())
    throw new Error('Expected a direct .vizzly directory');
  let file = lstatSync(path, { throwIfNoEntry: false });
  if (file && !file.isFile())
    throw new Error('Expected a regular playwright.json file');
  return path;
}

export function readPlaywrightConfig() {
  try {
    return JSON.parse(readFileSync(configPath(), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return {};
  }
}

export function writePlaywrightConfig(options) {
  let path = configPath();
  if (!options || !Object.keys(options).length) {
    rmSync(path, { force: true });
    return;
  }
  let directory = dirname(path);
  mkdirSync(directory, { recursive: true });
  let temporary = join(directory, `${randomUUID()}.tmp`);
  try {
    writeFileSync(temporary, JSON.stringify(options, null, 2), {
      flag: 'wx',
      mode: 0o600,
    });
    renameSync(temporary, configPath());
  } finally {
    rmSync(temporary, { force: true });
  }
}
