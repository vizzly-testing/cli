/**
 * Tests for sitemap parsing utilities
 */

import assert from 'node:assert';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  discoverSitemapUrls,
  parseSitemapFile,
  parseSitemapXML,
  urlsToRelativePaths,
} from '../../src/utils/sitemap.js';

describe('sitemap', () => {
  it('discovers the conventional sitemap when the configured file is missing', async t => {
    let directory = await mkdtemp(join(tmpdir(), 'vizzly-sitemap-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    await writeFile(
      join(directory, 'sitemap_index.xml'),
      '<urlset><url><loc>https://example.com/conventional</loc></url></urlset>'
    );

    assert.deepStrictEqual(await discoverSitemapUrls(directory, 'custom.xml'), [
      'https://example.com/conventional',
    ]);
  });

  describe('parseSitemapXML', () => {
    it('parses standard sitemap format', () => {
      let xml = `<?xml version="1.0" encoding="UTF-8"?>
        <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
          <url><loc>https://example.com/</loc></url>
          <url><loc>https://example.com/about</loc></url>
          <url><loc>https://example.com/blog/post-1</loc></url>
        </urlset>`;

      let result = parseSitemapXML(xml);

      assert.strictEqual(result.urls.length, 3);
      assert.strictEqual(result.childSitemaps.length, 0);
      assert.strictEqual(result.urls[0], 'https://example.com/');
      assert.strictEqual(result.urls[1], 'https://example.com/about');
      assert.strictEqual(result.urls[2], 'https://example.com/blog/post-1');
    });

    it('parses sitemap with single URL', () => {
      let xml = `<?xml version="1.0" encoding="UTF-8"?>
        <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
          <url><loc>https://example.com/</loc></url>
        </urlset>`;

      let result = parseSitemapXML(xml);

      assert.strictEqual(result.urls.length, 1);
      assert.strictEqual(result.urls[0], 'https://example.com/');
    });

    it('parses sitemap index format', () => {
      let xml = `<?xml version="1.0" encoding="UTF-8"?>
        <sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
          <sitemap><loc>https://example.com/sitemap-0.xml</loc></sitemap>
          <sitemap><loc>https://example.com/sitemap-1.xml</loc></sitemap>
        </sitemapindex>`;

      let result = parseSitemapXML(xml);

      assert.strictEqual(result.urls.length, 0);
      assert.strictEqual(result.childSitemaps.length, 2);
      assert.strictEqual(
        result.childSitemaps[0],
        'https://example.com/sitemap-0.xml'
      );
      assert.strictEqual(
        result.childSitemaps[1],
        'https://example.com/sitemap-1.xml'
      );
    });

    it('parses sitemap index with single child', () => {
      let xml = `<?xml version="1.0" encoding="UTF-8"?>
        <sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
          <sitemap><loc>https://example.com/sitemap-0.xml</loc></sitemap>
        </sitemapindex>`;

      let result = parseSitemapXML(xml);

      assert.strictEqual(result.urls.length, 0);
      assert.strictEqual(result.childSitemaps.length, 1);
    });

    it('returns empty arrays for invalid XML', () => {
      let xml = `<?xml version="1.0"?><root><something/></root>`;

      let result = parseSitemapXML(xml);

      assert.strictEqual(result.urls.length, 0);
      assert.strictEqual(result.childSitemaps.length, 0);
    });

    it('handles URLs with extra metadata', () => {
      let xml = `<?xml version="1.0" encoding="UTF-8"?>
        <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
          <url>
            <loc>https://example.com/page</loc>
            <lastmod>2024-01-15</lastmod>
            <changefreq>weekly</changefreq>
            <priority>0.8</priority>
          </url>
        </urlset>`;

      let result = parseSitemapXML(xml);

      assert.strictEqual(result.urls.length, 1);
      assert.strictEqual(result.urls[0], 'https://example.com/page');
    });

    it('filters out entries without loc', () => {
      let xml = `<?xml version="1.0" encoding="UTF-8"?>
        <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
          <url><loc>https://example.com/valid</loc></url>
          <url><lastmod>2024-01-15</lastmod></url>
        </urlset>`;

      let result = parseSitemapXML(xml);

      assert.strictEqual(result.urls.length, 1);
      assert.strictEqual(result.urls[0], 'https://example.com/valid');
    });
  });

  describe('urlsToRelativePaths', () => {
    it('converts full URLs to relative paths', () => {
      let urls = [
        'https://example.com/',
        'https://example.com/about',
        'https://example.com/blog/post-1',
      ];

      let paths = urlsToRelativePaths(urls, 'https://example.com');

      assert.deepStrictEqual(paths, ['/', '/about', '/blog/post-1']);
    });

    it('handles URLs with trailing slashes', () => {
      let urls = ['https://example.com/about/', 'https://example.com/blog/'];

      let paths = urlsToRelativePaths(urls, 'https://example.com');

      assert.deepStrictEqual(paths, ['/about', '/blog']);
    });

    it('handles root URL with trailing slash', () => {
      let urls = ['https://example.com/'];

      let paths = urlsToRelativePaths(urls, 'https://example.com');

      assert.deepStrictEqual(paths, ['/']);
    });

    it('handles empty base URL', () => {
      let urls = ['https://example.com/page', 'https://other.com/page'];

      let paths = urlsToRelativePaths(urls, '');

      assert.deepStrictEqual(paths, ['/page', '/page']);
    });

    it('handles URLs without protocol', () => {
      let urls = ['/about', '/blog/post'];

      let paths = urlsToRelativePaths(urls, '');

      assert.deepStrictEqual(paths, ['/about', '/blog/post']);
    });

    it('adds leading slash when missing', () => {
      let urls = ['about', 'blog/post'];

      let paths = urlsToRelativePaths(urls, '');

      assert.deepStrictEqual(paths, ['/about', '/blog/post']);
    });
  });

  describe('parseSitemapFile security', () => {
    let testDir;
    let secretDir;

    before(async () => {
      // Create temp directories
      testDir = join(tmpdir(), `vizzly-sitemap-security-${Date.now()}`);
      secretDir = join(tmpdir(), `vizzly-secret-${Date.now()}`);
      await mkdir(testDir, { recursive: true });
      await mkdir(secretDir, { recursive: true });

      // Create a "secret" file outside the test directory
      await writeFile(
        join(secretDir, 'secret.xml'),
        `<?xml version="1.0"?>
        <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
          <url><loc>https://example.com/secret-page</loc></url>
        </urlset>`
      );

      // Create a valid child sitemap in the test directory
      await writeFile(
        join(testDir, 'sitemap-0.xml'),
        `<?xml version="1.0"?>
        <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
          <url><loc>https://example.com/valid-page</loc></url>
        </urlset>`
      );
    });

    after(async () => {
      await rm(testDir, { recursive: true, force: true });
      await rm(secretDir, { recursive: true, force: true });
    });

    it('requires the main sitemap to be inside the build directory', async () => {
      await assert.rejects(
        parseSitemapFile(join(secretDir, 'secret.xml'), testDir),
        /Sitemap must be inside the build directory/
      );
    });

    it('accepts a nested sitemap through ordinary directories', async () => {
      let nested = join(testDir, 'nested');
      await mkdir(nested);
      let sitemap = join(nested, 'sitemap.xml');
      await writeFile(
        sitemap,
        '<urlset><url><loc>https://example.com/nested</loc></url></urlset>'
      );

      assert.deepStrictEqual(await parseSitemapFile(sitemap, testDir), [
        'https://example.com/nested',
      ]);
    });

    it('rejects a sitemap reached through a linked directory', async () => {
      let link = join(testDir, 'alias');
      await symlink(testDir, link, 'junction');

      await assert.rejects(
        parseSitemapFile(join(link, 'sitemap-0.xml'), testDir),
        /Sitemap parent must be a regular directory/
      );
    });

    it('ignores linked child sitemaps outside the build directory', async t => {
      try {
        await symlink(
          join(secretDir, 'secret.xml'),
          join(testDir, 'linked.xml'),
          'file'
        );
      } catch (error) {
        if (process.platform === 'win32' && error.code === 'EPERM') {
          t.skip('Windows requires permission to create symbolic links');
          return;
        }
        throw error;
      }

      let sitemap = join(testDir, 'linked-sitemap-index.xml');
      await writeFile(
        sitemap,
        `<sitemapindex>
        <sitemap><loc>https://example.com/linked.xml</loc></sitemap>
        <sitemap><loc>https://example.com/sitemap-0.xml</loc></sitemap>
      </sitemapindex>`
      );

      assert.deepStrictEqual(await parseSitemapFile(sitemap, testDir), [
        'https://example.com/valid-page',
      ]);
    });

    it('rejects path traversal in sitemap index URLs', async () => {
      // Malicious sitemap index trying to read files outside the directory
      let maliciousSitemap = `<?xml version="1.0"?>
        <sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
          <sitemap><loc>https://evil.com/../../../${secretDir}/secret.xml</loc></sitemap>
          <sitemap><loc>https://example.com/sitemap-0.xml</loc></sitemap>
        </sitemapindex>`;

      await writeFile(join(testDir, 'sitemap.xml'), maliciousSitemap);

      let urls = await parseSitemapFile(join(testDir, 'sitemap.xml'));

      // Should only get the valid page, not the secret one
      assert.ok(
        urls.some(u => u.includes('valid-page')),
        'Should include valid page'
      );
      assert.ok(
        !urls.some(u => u.includes('secret-page')),
        'Should NOT include secret page from path traversal'
      );
    });

    it('rejects filenames with path traversal sequences', async () => {
      let maliciousSitemap = `<?xml version="1.0"?>
        <sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
          <sitemap><loc>https://evil.com/../secret.xml</loc></sitemap>
          <sitemap><loc>https://evil.com/..%2Fsecret.xml</loc></sitemap>
          <sitemap><loc>https://example.com/sitemap-0.xml</loc></sitemap>
        </sitemapindex>`;

      await writeFile(join(testDir, 'sitemap.xml'), maliciousSitemap);

      let urls = await parseSitemapFile(join(testDir, 'sitemap.xml'));

      // Should only get the valid page
      assert.strictEqual(urls.length, 1);
      assert.ok(urls[0].includes('valid-page'));
    });

    it('rejects non-xml filenames', async () => {
      let maliciousSitemap = `<?xml version="1.0"?>
        <sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
          <sitemap><loc>https://evil.com/etc/passwd</loc></sitemap>
          <sitemap><loc>https://evil.com/.env</loc></sitemap>
          <sitemap><loc>https://example.com/sitemap-0.xml</loc></sitemap>
        </sitemapindex>`;

      await writeFile(join(testDir, 'sitemap.xml'), maliciousSitemap);

      let urls = await parseSitemapFile(join(testDir, 'sitemap.xml'));

      // Should only get the valid page
      assert.strictEqual(urls.length, 1);
      assert.ok(urls[0].includes('valid-page'));
    });
  });
});
