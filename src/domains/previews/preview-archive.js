import { constants } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { Zip, ZipDeflate } from 'fflate';
import { createWildcardMatcher } from '../../shared/patterns.js';

let openFileFlags =
  constants.O_RDONLY |
  (constants.O_NOFOLLOW ?? 0) |
  (constants.O_NONBLOCK ?? 0);

function createExclusionMatcher(patterns) {
  let matchers = patterns.map(pattern => {
    let normalized = pattern.replace(/^(\.\/)+/, '');
    if (/[?[]/.test(normalized)) {
      return value => posix.matchesGlob(value, normalized);
    }
    if (normalized.includes('*')) {
      return createWildcardMatcher(normalized, { anchored: true });
    }
    return value => value === normalized;
  });

  return (name, path) =>
    matchers.some(matches => matches(name) || matches(path));
}

function previewChanged(path) {
  return new Error(
    `Preview files changed while scanning or archiving: ${JSON.stringify(path)}`
  );
}

async function requireCanonicalPath(path) {
  if ((await realpath(path)) !== path) throw previewChanged(path);
}

export async function scanPreviewFiles(
  sourceDir,
  { excludedDirs, excludedFiles }
) {
  let baseDir = await realpath(sourceDir);
  let excludeDir = createExclusionMatcher(excludedDirs);
  let excludeFile = createExclusionMatcher(excludedFiles);
  let files = [];
  let totalSize = 0;

  async function walk(directory, prefix = '') {
    await requireCanonicalPath(directory);

    for (let entry of await readdir(directory, { withFileTypes: true })) {
      let name = entry.name;
      if (name.startsWith('.') || entry.isSymbolicLink()) continue;

      let path = `${prefix}${name}`;
      if (entry.isDirectory()) {
        if (excludeDir(name, path)) continue;
      } else if (!entry.isFile() || excludeFile(name, path)) {
        continue;
      }

      // ZIP paths use forward slashes and are always relative.
      if (name.includes('\\') || /^[a-z]:/i.test(path)) {
        throw new Error(
          `Invalid preview archive path: ${JSON.stringify(path)}`
        );
      }

      let sourcePath = join(directory, name);
      if (entry.isDirectory()) {
        await walk(sourcePath, `${path}/`);
        continue;
      }

      let snapshot = await lstat(sourcePath, { bigint: true });
      if (!snapshot.isFile()) throw previewChanged(path);
      let size = Number(snapshot.size);
      files.push({ path, sourcePath, size, snapshot });
      totalSize += size;
    }
  }

  await walk(baseDir);
  return { files, totalSize };
}

function requireSameFile(file, stat) {
  let { snapshot, path } = file;
  if (
    !stat.isFile() ||
    stat.dev !== snapshot.dev ||
    stat.ino !== snapshot.ino ||
    stat.size !== snapshot.size ||
    stat.mtimeNs !== snapshot.mtimeNs ||
    stat.ctimeNs !== snapshot.ctimeNs
  ) {
    throw previewChanged(path);
  }
}

export async function createPreviewZip(files) {
  if (files.length > 0xffff)
    throw new Error('Too many files for a preview ZIP');

  let chunks = [];
  let archive = new Zip((error, chunk) => {
    if (error) throw error;
    chunks.push(chunk);
  });

  for (let file of files) {
    if (file.size >= 0xffffffff) {
      throw new Error(
        `File is too large for a preview ZIP: ${JSON.stringify(file.path)}`
      );
    }

    await requireCanonicalPath(file.sourcePath);
    requireSameFile(file, await lstat(file.sourcePath, { bigint: true }));
    let handle = await open(file.sourcePath, openFileFlags);
    try {
      requireSameFile(file, await handle.stat({ bigint: true }));
      await requireCanonicalPath(file.sourcePath);

      let entry = new ZipDeflate(file.path);
      archive.add(entry);
      let readSize = 0;
      if (file.size > 0) {
        let stream = handle.createReadStream({
          autoClose: false,
          end: file.size - 1,
        });
        for await (let chunk of stream) {
          entry.push(chunk);
          readSize += chunk.length;
        }
      }
      if (readSize !== file.size) throw previewChanged(file.path);
      requireSameFile(file, await handle.stat({ bigint: true }));
      await requireCanonicalPath(file.sourcePath);
      requireSameFile(file, await lstat(file.sourcePath, { bigint: true }));
      entry.push(new Uint8Array(0), true);
    } finally {
      await handle.close();
    }
  }

  archive.end();
  return Buffer.concat(chunks);
}
