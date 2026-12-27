import { join } from 'node:path';
import { readContainedFile } from '../../shared/files.js';
import { hasPngSignature } from '../screenshots/image-input.js';

let imageDirectories = new Set(['baselines', 'current', 'diffs']);

export function reportImagePath(url) {
  if (typeof url !== 'string' || !url.startsWith('/images/')) return null;
  let segments;
  try {
    segments = url.slice('/images/'.length).split('/').map(decodeURIComponent);
  } catch {
    return null;
  }
  if (
    segments.length < 2 ||
    !imageDirectories.has(segments[0]) ||
    segments.some(
      part =>
        !part ||
        part.startsWith('.') ||
        part.includes('/') ||
        part.includes('\\') ||
        part.includes(':') ||
        /\p{Cc}/u.test(part)
    ) ||
    !/\.png$/i.test(segments.at(-1))
  )
    return null;

  return segments;
}

// Older Windows reports stored native path separators in their image URLs.
export function storedReportImagePath(url) {
  return reportImagePath(
    typeof url === 'string' ? url.replaceAll('\\', '/') : url
  );
}

export async function readReportImage(workingDir, segments) {
  if (!segments) return null;
  let data = await readContainedFile(workingDir, join('.vizzly', ...segments));
  return data && hasPngSignature(data) ? data : null;
}
