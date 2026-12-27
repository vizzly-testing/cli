/**
 * Sitemap XML parsing utilities
 * Functions for extracting URLs from sitemap.xml files
 */

import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { XMLParser } from 'fast-xml-parser';

async function sitemapFileStat(buildDir, filename) {
  let components = filename.split(sep);
  let path = buildDir;
  for (let directory of components.slice(0, -1)) {
    path = join(path, directory);
    if (!(await lstat(path)).isDirectory()) {
      throw new Error('Sitemap parent must be a regular directory');
    }
  }
  return lstat(join(path, components.at(-1)), { bigint: true });
}

async function readSitemapFile(buildDir, filename) {
  let expected = await sitemapFileStat(buildDir, filename);
  if (!expected.isFile()) throw new Error('Sitemap must be a regular file');
  let flags =
    constants.O_RDONLY |
    (constants.O_NOFOLLOW ?? 0) |
    (constants.O_NONBLOCK ?? 0);
  let handle = await open(join(buildDir, filename), flags);
  try {
    let file = await handle.stat({ bigint: true });
    let current = await sitemapFileStat(buildDir, filename);
    if (
      !file.isFile() ||
      !current.isFile() ||
      file.dev !== expected.dev ||
      file.ino !== expected.ino ||
      file.dev !== current.dev ||
      file.ino !== current.ino
    ) {
      throw new Error('Sitemap must be a regular file');
    }
    return await handle.readFile('utf8');
  } finally {
    await handle.close();
  }
}

/**
 * Safely extract filename from URL
 * Validates the filename doesn't contain path traversal sequences
 * @param {string} url - URL to extract filename from
 * @returns {string|null} Safe filename or null if invalid
 */
function safeFilenameFromUrl(url) {
  // Extract the last path segment
  let filename = url.split('/').pop() || '';

  // Reject if it contains path traversal or suspicious characters
  if (
    filename.includes('..') ||
    filename.includes('/') ||
    filename.includes('\\') ||
    filename.includes('\0')
  ) {
    return null;
  }

  // Use basename as extra safety
  filename = basename(filename);

  // Must be a valid sitemap filename
  if (!filename.endsWith('.xml')) {
    return null;
  }

  return filename;
}

/**
 * Parse sitemap XML file and extract URLs
 * Follows sitemap index files to get all page URLs
 * @param {string} sitemapPath - Absolute path to sitemap.xml file
 * @param {string} buildPath - Directory that must contain every sitemap
 * @returns {Promise<Array<string>>} Array of page URLs from sitemap
 */
export async function parseSitemapFile(
  sitemapPath,
  buildPath = dirname(sitemapPath)
) {
  try {
    let filename = relative(buildPath, sitemapPath);
    if (
      !filename ||
      filename === '..' ||
      filename.startsWith(`..${sep}`) ||
      isAbsolute(filename)
    ) {
      throw new Error('Sitemap must be inside the build directory');
    }
    let buildDir = await realpath(buildPath);
    let content = await readSitemapFile(buildDir, filename);
    let { urls, childSitemaps } = parseSitemapXML(content);

    // If this is a sitemap index, follow child sitemaps
    if (childSitemaps.length > 0) {
      let baseDir = dirname(filename);

      for (let childUrl of childSitemaps) {
        // Safely extract filename from URL
        let childFilename = safeFilenameFromUrl(childUrl);
        if (!childFilename) {
          // Skip invalid filenames (potential path traversal)
          continue;
        }

        let childPath = join(baseDir, childFilename);

        try {
          let childContent = await readSitemapFile(buildDir, childPath);
          let childResult = parseSitemapXML(childContent);
          urls.push(...childResult.urls);
        } catch {
          // Skip unavailable child sitemaps.
        }
      }
    }

    return urls;
  } catch (error) {
    throw new Error(
      `Failed to read sitemap at ${sitemapPath}: ${error.message}`,
      { cause: error }
    );
  }
}

/**
 * Parse sitemap XML content and extract URLs
 * @param {string} xmlContent - Sitemap XML content
 * @returns {{ urls: Array<string>, childSitemaps: Array<string> }} URLs and child sitemap URLs
 */
export function parseSitemapXML(xmlContent) {
  let parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
  });

  let result = parser.parse(xmlContent);

  // Handle standard sitemap format
  if (result.urlset?.url) {
    let urls = Array.isArray(result.urlset.url)
      ? result.urlset.url
      : [result.urlset.url];
    return {
      urls: urls.map(entry => entry.loc).filter(Boolean),
      childSitemaps: [],
    };
  }

  // Handle sitemap index format (sitemap of sitemaps)
  if (result.sitemapindex?.sitemap) {
    let sitemaps = Array.isArray(result.sitemapindex.sitemap)
      ? result.sitemapindex.sitemap
      : [result.sitemapindex.sitemap];
    return {
      urls: [],
      childSitemaps: sitemaps.map(entry => entry.loc).filter(Boolean),
    };
  }

  return { urls: [], childSitemaps: [] };
}

/**
 * Convert sitemap URLs to relative paths
 * Removes base URL and normalizes paths
 * @param {Array<string>} urls - Array of full URLs
 * @param {string} baseUrl - Base URL to remove (e.g., 'https://example.com')
 * @returns {Array<string>} Array of relative paths
 */
export function urlsToRelativePaths(urls, baseUrl) {
  return urls.map(url => {
    // Remove base URL if present
    let path = url;
    if (baseUrl && url.startsWith(baseUrl)) {
      path = url.slice(baseUrl.length);
    }

    // Remove protocol and domain if still present
    path = path.replace(/^https?:\/\/[^/]+/, '');

    // Ensure leading slash
    if (!path.startsWith('/')) {
      path = `/${path}`;
    }

    // Remove trailing slash for consistency (except root)
    if (path !== '/' && path.endsWith('/')) {
      path = path.slice(0, -1);
    }

    return path;
  });
}

export async function discoverSitemapUrls(buildDir, configuredPath) {
  if (isAbsolute(configuredPath)) {
    throw new Error('Sitemap must be inside the build directory');
  }
  let filenames = new Set([
    configuredPath,
    'sitemap.xml',
    'sitemap_index.xml',
    'sitemap-index.xml',
  ]);
  for (let filename of filenames) {
    try {
      return await parseSitemapFile(join(buildDir, filename), buildDir);
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR'].includes(error.cause?.code)) throw error;
    }
  }

  return [];
}
