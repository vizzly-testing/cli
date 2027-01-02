import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { access, lstat, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { filesystemRoot, readArtifactSync } from './artifact-files.js';

export async function fileChange(filename, after) {
  let before = readChangeTarget(filename);
  return before === after ? null : { path: filename, before, after };
}

async function writableParent(filename) {
  let parent = path.dirname(filename);
  while (true) {
    try {
      await access(parent, constants.W_OK);
      return;
    } catch (error) {
      if (error.code !== 'ENOENT' || path.dirname(parent) === parent) {
        throw error;
      }
      parent = path.dirname(parent);
    }
  }
}

function readChangeTarget(filename) {
  let root = filesystemRoot(filename);
  try {
    return readArtifactSync(root, filename, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    if (error.code === 'ARTIFACT_SYMLINK') {
      let reason = error.leaf ? 'replace' : 'write through';
      throw new Error(`Setup will not ${reason} a symlink: ${filename}`, {
        cause: error,
      });
    }
    throw error;
  }
}

async function checkChange(change) {
  let current = readChangeTarget(change.path);
  if (current !== change.before) {
    throw new Error(`${change.path} changed during setup; run init again.`);
  }
  if (current !== null) {
    await access(change.path, constants.W_OK);
  }
  await writableParent(change.path);
}

export async function preflightChanges(changes) {
  for (let change of changes.filter(Boolean)) await checkChange(change);
}

export async function applyChanges(changes) {
  let planned = changes.filter(Boolean);
  await preflightChanges(planned);
  let completed = [];
  try {
    for (let change of planned) {
      await checkChange(change);
      await mkdir(path.dirname(change.path), { recursive: true });
      if (change.before === null) {
        await writeFile(change.path, change.after, { flag: 'wx' });
      } else {
        let temporary = `${change.path}.${randomUUID()}.tmp`;
        try {
          let { mode } = await lstat(change.path);
          await writeFile(temporary, change.after, { flag: 'wx', mode });
          await rename(temporary, change.path);
        } finally {
          await rm(temporary, { force: true });
        }
      }
      completed.push({
        path: change.path,
        status: 'written',
      });
    }
  } catch (error) {
    error.completed = completed;
    throw error;
  }
  return completed;
}
