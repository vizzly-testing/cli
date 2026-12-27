import { randomUUID } from 'node:crypto';
import {
  lstatSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { isWithinDirectory } from './paths.js';

export function assertArtifactPath(root, filename) {
  let directory = resolve(root);
  let target = resolve(filename);
  let suffix = relative(directory, target);
  if (!suffix || !isWithinDirectory(directory, target)) {
    throw new Error('Artifact path is outside the working directory');
  }

  let parts = suffix.split(sep);
  let current = realpathSync(directory);
  for (let [index, part] of parts.entries()) {
    current = join(current, part);
    let entry = lstatSync(current, { throwIfNoEntry: false });
    if (!entry) break;
    if (
      entry.isSymbolicLink() ||
      (index < parts.length - 1 && !entry.isDirectory())
    ) {
      throw new Error(
        `Artifact path contains a linked or invalid entry: ${current}`
      );
    }
  }
  return target;
}

export function writeArtifactSync(root, filename, contents) {
  let target = assertArtifactPath(root, filename);
  let existing = lstatSync(target, { throwIfNoEntry: false });
  if (existing && !existing.isFile()) {
    throw new Error(
      `Artifact output cannot use a directory or special file: ${target}`
    );
  }
  let temporary = join(dirname(target), `.vizzly-${randomUUID()}.tmp`);
  try {
    writeFileSync(temporary, contents, {
      flag: 'wx',
      mode: existing?.mode ?? 0o600,
    });
    renameSync(temporary, assertArtifactPath(root, target));
  } finally {
    rmSync(temporary, { force: true });
  }
}
