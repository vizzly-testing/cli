import { constants } from 'node:fs';
import { lstat, open, readFile, realpath } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { isWithinDirectory } from './paths.js';

export async function readOptionalFile(filename) {
  try {
    return await readFile(filename, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

// Check each path component before opening the next one. The caller chooses
// the root, which may itself be reached through an intentional alias.
export async function inspectContainedEntry(
  root,
  relativePath,
  { requireCanonicalRoot = false } = {}
) {
  try {
    let directory = await realpath(root);
    if (requireCanonicalRoot && directory !== root) return null;
    let target = resolve(directory, relativePath);
    if (target === directory || !isWithinDirectory(directory, target))
      return null;

    let current = directory;
    let parts = relative(directory, target).split(sep);
    let entry;
    for (let [index, part] of parts.entries()) {
      current = join(current, part);
      entry = await lstat(current, { bigint: true });
      if (
        entry.isSymbolicLink() ||
        (index < parts.length - 1 && !entry.isDirectory())
      )
        return null;
    }
    return { path: target, entry };
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'ELOOP'].includes(error.code)) return null;
    throw error;
  }
}

export async function readContainedFile(root, relativePath, options) {
  let result = await inspectContainedEntry(root, relativePath, options);
  if (!result?.entry.isFile()) return null;
  let { path, entry: expected } = result;
  let flags =
    constants.O_RDONLY |
    (constants.O_NOFOLLOW ?? 0) |
    (constants.O_NONBLOCK ?? 0);
  try {
    let handle = await open(path, flags);
    try {
      let file = await handle.stat({ bigint: true });
      if (
        !file.isFile() ||
        (options?.maxBytes !== undefined && file.size > options.maxBytes) ||
        file.dev !== expected.dev ||
        file.ino !== expected.ino ||
        (await realpath(path)) !== path
      )
        return null;
      return await handle.readFile();
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'ELOOP'].includes(error.code)) return null;
    throw error;
  }
}
