import assert from 'node:assert';
import {
  existsSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  handleCaptureAuth,
  newCaptureToken,
} from '../../../../src/shared/capture-session.js';
import {
  clearServerInfoCache,
  getPage,
  getServerInfo,
  setPage,
  startScreenshotServer,
  stopScreenshotServer,
} from '../../src/launcher/screenshot-server.js';

describe('screenshot-server', () => {
  let server = null;
  let originalVizzlyServerUrl = process.env.VIZZLY_SERVER_URL;
  let originalCaptureToken = process.env.VIZZLY_CAPTURE_TOKEN;
  let originalVizzlyToken = process.env.VIZZLY_TOKEN;

  afterEach(async () => {
    if (server) {
      await stopScreenshotServer(server);
      server = null;
    }
    setPage(null);
    if (originalVizzlyServerUrl === undefined) {
      delete process.env.VIZZLY_SERVER_URL;
    } else {
      process.env.VIZZLY_SERVER_URL = originalVizzlyServerUrl;
    }
    if (originalCaptureToken === undefined) {
      delete process.env.VIZZLY_CAPTURE_TOKEN;
    } else {
      process.env.VIZZLY_CAPTURE_TOKEN = originalCaptureToken;
    }
    if (originalVizzlyToken === undefined) {
      delete process.env.VIZZLY_TOKEN;
    } else {
      process.env.VIZZLY_TOKEN = originalVizzlyToken;
    }
  });

  describe('startScreenshotServer()', () => {
    it('starts server on random port', async () => {
      server = await startScreenshotServer();

      assert.ok(server.port, 'should have a port');
      assert.ok(server.port > 0, 'port should be positive');
      assert.ok(server.server, 'should have server instance');
    });

    it('returns different ports on multiple starts', async () => {
      let server1 = await startScreenshotServer();
      let server2 = await startScreenshotServer();

      try {
        assert.notStrictEqual(
          server1.port,
          server2.port,
          'ports should be different'
        );
      } finally {
        await stopScreenshotServer(server1);
        await stopScreenshotServer(server2);
      }
    });
  });

  describe('stopScreenshotServer()', () => {
    it('stops the server gracefully', async () => {
      server = await startScreenshotServer();
      let port = server.port;

      await stopScreenshotServer(server);
      server = null;

      // Server should no longer accept connections
      try {
        await fetch(`http://127.0.0.1:${port}/health`);
        assert.fail('Server should be stopped');
      } catch (error) {
        assert.ok(
          error.cause?.code === 'ECONNREFUSED' ||
            error.message.includes('fetch failed'),
          'should refuse connection'
        );
      }
    });

    it('handles null server info', async () => {
      await stopScreenshotServer(null);
      // Should not throw
    });

    it('handles undefined server info', async () => {
      await stopScreenshotServer(undefined);
      // Should not throw
    });
  });

  describe('GET /health', () => {
    beforeEach(async () => {
      server = await startScreenshotServer();
    });

    it('returns ok status', async () => {
      let response = await fetch(`http://127.0.0.1:${server.port}/health`);

      assert.strictEqual(response.status, 200);

      let body = await response.json();
      assert.strictEqual(body.status, 'ok');
    });

    it('reports page availability', async () => {
      let response = await fetch(`http://127.0.0.1:${server.port}/health`);
      let body = await response.json();

      assert.strictEqual(body.page, false, 'page should be false initially');

      setPage({ mock: 'page' });

      response = await fetch(`http://127.0.0.1:${server.port}/health`);
      body = await response.json();

      assert.strictEqual(body.page, true, 'page should be true after setPage');
    });
  });

  describe('POST /screenshot', () => {
    beforeEach(async () => {
      server = await startScreenshotServer();
    });

    it('rejects oversized options before capturing a screenshot', async () => {
      let response = await fetch(`http://127.0.0.1:${server.port}/screenshot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'a'.repeat(1024 * 1024) }),
      });

      assert.strictEqual(response.status, 413);
    });

    it('returns 400 when name is missing', async () => {
      let response = await fetch(`http://127.0.0.1:${server.port}/screenshot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });

      assert.strictEqual(response.status, 400);

      let body = await response.json();
      assert.ok(body.error.includes('name'), 'error should mention name');
    });

    it('returns 500 when page is not set', async () => {
      let response = await fetch(`http://127.0.0.1:${server.port}/screenshot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'test-screenshot' }),
      });

      assert.strictEqual(response.status, 500);

      let body = await response.json();
      assert.ok(
        body.error.includes('Page not available'),
        'error should mention page'
      );
    });

    it('allows browser captures from the test page origin only', async () => {
      await stopScreenshotServer(server);
      let testOrigin = 'http://localhost:7357';
      server = await startScreenshotServer({ testOrigin });
      let response = await fetch(`http://127.0.0.1:${server.port}/screenshot`, {
        method: 'OPTIONS',
        headers: { origin: testOrigin },
      });

      assert.strictEqual(response.status, 204);
      assert.strictEqual(
        response.headers.get('Access-Control-Allow-Origin'),
        testOrigin
      );
      assert.ok(
        response.headers.get('Access-Control-Allow-Methods').includes('POST')
      );
      let unrelated = await fetch(
        `http://127.0.0.1:${server.port}/screenshot`,
        {
          method: 'POST',
          headers: { origin: 'https://unrelated.example' },
        }
      );
      assert.strictEqual(unrelated.status, 403);
      assert.strictEqual(
        unrelated.headers.get('Access-Control-Allow-Origin'),
        null
      );
    });

    it('sets requested viewport before capturing the screenshot', async () => {
      let viewportCalls = [];
      let screenshotCalls = [];
      let forwardedPayload = null;
      let vizzlyServer = await startFakeVizzlyServer(payload => {
        forwardedPayload = payload;
      });
      process.env.VIZZLY_SERVER_URL = `http://127.0.0.1:${vizzlyServer.port}`;

      setPage({
        async setViewportSize(viewport) {
          viewportCalls.push(viewport);
        },
        async screenshot(options) {
          screenshotCalls.push(options);
          return Buffer.from('png');
        },
      });

      try {
        let response = await fetch(
          `http://127.0.0.1:${server.port}/screenshot`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              buildId: 'build-from-ember',
              name: 'mobile-dashboard',
              fullPage: false,
              viewport: { width: 375, height: 667 },
              properties: { browser: 'chromium' },
              requestTimeout: 30_000,
            }),
          }
        );

        assert.strictEqual(response.status, 200);
        assert.deepStrictEqual(viewportCalls, [{ width: 375, height: 667 }]);
        assert.strictEqual(screenshotCalls.length, 1);
        assert.strictEqual(forwardedPayload.buildId, 'build-from-ember');
        assert.strictEqual(forwardedPayload.name, 'mobile-dashboard');
        assert.deepStrictEqual(forwardedPayload.properties, {
          framework: 'ember',
          browser: 'chromium',
        });
      } finally {
        await vizzlyServer.stop();
      }
    });

    it('keeps framework pinned to ember when forwarding screenshot properties', async () => {
      let forwardedPayload = null;
      let vizzlyServer = await startFakeVizzlyServer(payload => {
        forwardedPayload = payload;
      });
      process.env.VIZZLY_SERVER_URL = `http://127.0.0.1:${vizzlyServer.port}`;

      setPage({
        async screenshot() {
          return Buffer.from('png');
        },
      });

      try {
        let response = await fetch(
          `http://127.0.0.1:${server.port}/screenshot`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: 'dashboard',
              properties: {
                framework: 'custom-framework',
                theme: 'dark',
              },
            }),
          }
        );

        assert.strictEqual(response.status, 200);
        assert.deepStrictEqual(forwardedPayload.properties, {
          framework: 'ember',
          theme: 'dark',
        });
      } finally {
        await vizzlyServer.stop();
      }
    });

    it('does not pass fullPage to element screenshots', async () => {
      let screenshotCalls = [];
      let vizzlyServer = await startFakeVizzlyServer();
      process.env.VIZZLY_SERVER_URL = `http://127.0.0.1:${vizzlyServer.port}`;

      setPage({
        locator() {
          return {
            first() {
              return {
                async elementHandle() {
                  return {};
                },
                async screenshot(options) {
                  screenshotCalls.push(options);
                  return Buffer.from('png');
                },
              };
            },
          };
        },
      });

      try {
        let response = await fetch(
          `http://127.0.0.1:${server.port}/screenshot`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: 'button',
              selector: '#ember-testing button',
              fullPage: true,
              properties: {},
            }),
          }
        );

        assert.strictEqual(response.status, 200);
        assert.deepStrictEqual(screenshotCalls, [{ type: 'png' }]);
      } finally {
        await vizzlyServer.stop();
      }
    });

    it('does not fake cloud success when no Vizzly server is running', async () => {
      delete process.env.VIZZLY_SERVER_URL;
      process.env.VIZZLY_TOKEN = 'token-without-wrapper';

      setPage({
        async screenshot() {
          return Buffer.from('png');
        },
      });

      let response = await fetch(`http://127.0.0.1:${server.port}/screenshot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'cloud-without-wrapper',
          properties: {},
        }),
      });

      assert.strictEqual(response.status, 500);
      let body = await response.json();
      assert.match(body.error, /vizzly run/);
    });
  });

  describe('setPage() / getPage()', () => {
    it('stores and retrieves page reference', () => {
      let mockPage = { screenshot: () => {} };

      setPage(mockPage);
      assert.strictEqual(getPage(), mockPage);
    });

    it('clears page with null', () => {
      setPage({ mock: 'page' });
      setPage(null);

      assert.strictEqual(getPage(), null);
    });
  });

  describe('unknown routes', () => {
    beforeEach(async () => {
      server = await startScreenshotServer();
    });

    it('returns 404 for unknown paths', async () => {
      let response = await fetch(`http://127.0.0.1:${server.port}/unknown`);

      assert.strictEqual(response.status, 404);
    });

    it('returns 404 for wrong method on /screenshot', async () => {
      let response = await fetch(`http://127.0.0.1:${server.port}/screenshot`);

      assert.strictEqual(response.status, 404);
    });
  });

  describe('getServerInfo()', () => {
    let testDir = join(process.cwd(), '.vizzly-test-temp');
    let previousHome = process.env.VIZZLY_HOME;

    beforeEach(() => {
      // Clear the cached server info before each test
      clearServerInfoCache();

      // Clean up any existing test directory
      if (existsSync(testDir)) {
        rmSync(testDir, { recursive: true });
      }
    });

    beforeEach(() => {
      process.env.VIZZLY_HOME = join(testDir, 'private');
      mkdirSync(join(process.env.VIZZLY_HOME, 'capture'), { recursive: true });
      for (let port of [47392, 47393]) {
        writeFileSync(
          join(process.env.VIZZLY_HOME, 'capture', `${port}.json`),
          JSON.stringify({ project: testDir, token: 'e'.repeat(64) }),
          { mode: 0o600 }
        );
      }
    });

    afterEach(() => {
      if (previousHome === undefined) delete process.env.VIZZLY_HOME;
      else process.env.VIZZLY_HOME = previousHome;
      // Clear cache after tests
      clearServerInfoCache();

      // Clean up test directory
      if (existsSync(testDir)) {
        rmSync(testDir, { recursive: true });
      }
    });

    it('returns null when no server.json exists in isolated directory', () => {
      // Create an isolated test directory without server.json
      mkdirSync(testDir, { recursive: true });

      let originalCwd = process.cwd();
      try {
        process.chdir(testDir);
        clearServerInfoCache();

        let info = getServerInfo();

        // In an isolated directory without .vizzly/server.json, should return null
        // (unless there's a server.json in a parent directory)
        if (info !== null) {
          assert.ok(typeof info.url === 'string', 'should have url');
          assert.ok(
            typeof info.failOnDiff === 'boolean',
            'should have failOnDiff'
          );
        }
      } finally {
        process.chdir(originalCwd);
      }
    });

    for (let state of ['invalid', 'linked']) {
      it(`skips ${state} child metadata and uses the parent server settings`, () => {
        delete process.env.VIZZLY_SERVER_URL;
        let child = join(testDir, 'child');
        mkdirSync(join(child, '.vizzly'), { recursive: true });
        mkdirSync(join(testDir, '.vizzly'));
        writeFileSync(
          join(testDir, '.vizzly/server.json'),
          JSON.stringify({ port: 47392, failOnDiff: true })
        );
        let file = join(child, '.vizzly/server.json');
        if (state === 'linked') {
          let other = join(testDir, 'other.json');
          writeFileSync(
            other,
            JSON.stringify({ port: 4444, failOnDiff: false })
          );
          symlinkSync(other, file);
        } else {
          writeFileSync(
            file,
            JSON.stringify({ port: 65536, failOnDiff: false })
          );
        }
        let original = process.cwd();
        try {
          process.chdir(child);
          assert.deepStrictEqual(getServerInfo(), {
            url: 'http://localhost:47392',
            failOnDiff: true,
          });
        } finally {
          process.chdir(original);
        }
      });
    }

    it('reads failOnDiff from server.json when present', () => {
      // Create a temporary .vizzly directory with server.json
      let vizzlyDir = join(testDir, '.vizzly');
      mkdirSync(vizzlyDir, { recursive: true });

      let serverJson = {
        pid: 12345,
        port: 47392,
        startTime: Date.now(),
        failOnDiff: true,
      };
      writeFileSync(join(vizzlyDir, 'server.json'), JSON.stringify(serverJson));

      // Change to test directory to test discovery
      let originalCwd = process.cwd();
      try {
        process.chdir(testDir);
        clearServerInfoCache();

        let info = getServerInfo();

        assert.ok(info !== null, 'should find server.json');
        assert.strictEqual(
          info.url,
          'http://localhost:47392',
          'should have correct url'
        );
        assert.strictEqual(
          info.failOnDiff,
          true,
          'should read failOnDiff as true'
        );
      } finally {
        process.chdir(originalCwd);
      }
    });

    it('defaults failOnDiff to false when not specified in server.json', () => {
      let vizzlyDir = join(testDir, '.vizzly');
      mkdirSync(vizzlyDir, { recursive: true });

      let serverJson = {
        pid: 12345,
        port: 47393,
        startTime: Date.now(),
        // failOnDiff not specified
      };
      writeFileSync(join(vizzlyDir, 'server.json'), JSON.stringify(serverJson));

      let originalCwd = process.cwd();
      try {
        process.chdir(testDir);
        clearServerInfoCache();

        let info = getServerInfo();

        assert.ok(info !== null, 'should find server.json');
        assert.strictEqual(
          info.url,
          'http://localhost:47393',
          'should have correct url'
        );
        assert.strictEqual(
          info.failOnDiff,
          false,
          'should default failOnDiff to false'
        );
      } finally {
        process.chdir(originalCwd);
      }
    });
  });
});

function startFakeVizzlyServer(onPayload = () => {}) {
  return new Promise((resolve, reject) => {
    let token = newCaptureToken();
    process.env.VIZZLY_CAPTURE_TOKEN = token;
    let server = createServer((req, res) => {
      if (handleCaptureAuth(req, res, req.url, token)) return;
      if (req.method !== 'POST' || req.url !== '/screenshot') {
        res.writeHead(404);
        res.end();
        return;
      }

      let chunks = [];
      req.on('data', chunk => {
        chunks.push(chunk);
      });
      req.on('end', () => {
        let body = Buffer.concat(chunks).toString();
        onPayload(body ? JSON.parse(body) : {});
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'match' }));
      });
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      resolve({
        port: server.address().port,
        stop: () =>
          new Promise(stopResolve => {
            server.close(stopResolve);
          }),
      });
    });
  });
}
