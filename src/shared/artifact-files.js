import { randomUUID } from 'node:crypto';
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, parse, relative, resolve, sep } from 'node:path';
import { isWithinDirectory } from './paths.js';

// Explicit destinations (user settings, logs and runner command files) can
// live outside the project. Accept the standard macOS filesystem aliases.
export function filesystemRoot(filename) {
  let path = resolve(filename);
  let root = parse(path).root;
  let first = path.split(sep)[1];
  if (process.platform === 'darwin' && ['tmp', 'var', 'etc'].includes(first))
    return join(root, first);
  return root;
}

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
    let leaf = index === parts.length - 1;
    if (entry.isSymbolicLink()) {
      throw Object.assign(
        new Error(`Artifact path contains a linked entry: ${current}`),
        {
          code: 'ARTIFACT_SYMLINK',
          leaf,
        }
      );
    }
    if (!leaf && !entry.isDirectory()) {
      throw new Error(
        `Artifact path contains an invalid directory: ${current}`
      );
    }
  }
  return target;
}

function inspectArtifactFile(root, filename) {
  let target = assertArtifactPath(root, filename);
  let existing = lstatSync(target, { throwIfNoEntry: false });
  if (existing && !existing.isFile()) {
    throw new Error(
      `Artifact output cannot use a directory or special file: ${target}`
    );
  }
  return { target, existing };
}

export function assertArtifactFile(root, filename) {
  return inspectArtifactFile(root, filename).target;
}

// Check the opened file against the entry we inspected before using it.
// Runner and log appends also require a single link to that entry.
function withArtifactFile(root, filename, flags, operation) {
  let { target, existing } = inspectArtifactFile(root, filename);
  let append = Boolean(flags & constants.O_APPEND);
  if (append && existing?.nlink !== 1)
    throw new Error('Expected a private output file');
  let fd = openSync(
    target,
    flags | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
  );
  try {
    let file = fstatSync(fd);
    if (
      !file.isFile() ||
      file.dev !== existing?.dev ||
      file.ino !== existing?.ino ||
      (append && file.nlink !== 1)
    ) {
      throw new Error('File changed while opening it');
    }
    return operation(fd);
  } finally {
    closeSync(fd);
  }
}

export function appendToFileSync(filename, content) {
  return withArtifactFile(
    filesystemRoot(filename),
    filename,
    constants.O_WRONLY | constants.O_APPEND,
    fd => writeFileSync(fd, content)
  );
}

export function readArtifactSync(root, filename, options) {
  return withArtifactFile(root, filename, constants.O_RDONLY, fd =>
    readFileSync(fd, options)
  );
}

// Bind file operations to the trusted root once, before handing them to services.
export function createArtifactFiles(root) {
  return {
    existsSync: path => existsSync(assertArtifactPath(root, path)),
    mkdirSync: (path, options) =>
      mkdirSync(assertArtifactPath(root, path), options),
    readFileSync: (path, options) => readArtifactSync(root, path, options),
    writeFileSync: (path, contents, options) =>
      writeArtifactSync(root, path, contents, options),
    unlinkSync: path => unlinkSync(assertArtifactFile(root, path)),
  };
}

export function writeArtifactSync(
  root,
  filename,
  contents,
  { mode, createParents = false } = {}
) {
  let { target, existing } = inspectArtifactFile(root, filename);
  if (createParents) {
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    assertArtifactPath(root, target);
  }
  let temporary = join(dirname(target), `.vizzly-${randomUUID()}.tmp`);
  try {
    writeFileSync(temporary, contents, {
      flag: 'wx',
      mode: mode ?? existing?.mode ?? 0o600,
    });
    renameSync(temporary, assertArtifactPath(root, target));
  } finally {
    rmSync(temporary, { force: true });
  }
}
