import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { findJSONMessage, runCLI } from '../../helpers/cli-runner.js';

describe('commands/upload CLI', () => {
  it('reports a missing screenshots path before auth errors', async () => {
    let result = await runCLI([
      '--no-color',
      'upload',
      './missing-screenshots-dir',
    ]);

    assert.strictEqual(result.code, 1);
    assert.match(result.stderr, /does not exist/);
    assert.doesNotMatch(result.stderr, /API token required/);
  });

  it('reports a missing API token for an existing screenshot directory', async () => {
    let workspace = mkdtempSync(join(tmpdir(), 'vizzly-cli-upload-'));
    let screenshots = join(workspace, 'screenshots');
    mkdirSync(screenshots);
    writeFileSync(join(screenshots, 'home-chrome.png'), 'png');

    let result = await runCLI(['--no-color', 'upload', screenshots], {
      cwd: workspace,
    });

    assert.strictEqual(result.code, 1);
    assert.match(result.stderr, /API token required/);
  });

  it('refuses to write a session through a linked project directory', async t => {
    let root = mkdtempSync(join(tmpdir(), 'vizzly-upload-session-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    let cwd = join(root, 'project');
    let screenshots = join(cwd, 'screenshots');
    mkdirSync(screenshots, { recursive: true });
    writeFileSync(join(screenshots, 'page.png'), 'fixture bytes');
    let target = join(root, 'session.json');
    writeFileSync(target, 'unchanged');
    symlinkSync(root, join(cwd, '.vizzly'), 'junction');
    await withUploadApiServer(async ({ apiUrl }) => {
      let result = await runCLI(['--no-color', 'upload', screenshots], {
        cwd,
        env: { VIZZLY_API_URL: apiUrl, VIZZLY_TOKEN: 'vzt_fixture' },
      });
      assert.equal(result.code, 1);
      assert.match(result.stderr, /linked/);
      assert.equal(readFileSync(target, 'utf8'), 'unchanged');
    });
  });

  it('loads a project token without letting dotenv choose the runner output file', async t => {
    let cwd = mkdtempSync(join(tmpdir(), 'vizzly-upload-env-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    let screenshots = join(cwd, 'screenshots');
    mkdirSync(screenshots);
    writeFileSync(join(screenshots, 'page.png'), 'fixture bytes');
    let output = join(cwd, 'output');
    writeFileSync(output, 'unchanged');
    let env = join(cwd, '.env');
    writeFileSync(env, `VIZZLY_TOKEN=vzt_fixture\nGITHUB_OUTPUT=${output}\n`);
    await withUploadApiServer(async ({ apiUrl }) => {
      let result = await runCLI(['upload', screenshots], {
        cwd,
        env: { DOTENV_CONFIG_PATH: env, VIZZLY_API_URL: apiUrl },
      });
      assert.equal(result.code, 0, result.stderr);
      assert.equal(readFileSync(output, 'utf8'), 'unchanged');
    });
  });

  it('uploads nested screenshots only from the selected directory and finalizes the build', async t => {
    let workspace = mkdtempSync(join(tmpdir(), 'vizzly-cli-upload-'));
    t.after(() => rmSync(workspace, { recursive: true, force: true }));
    let screenshots = join(workspace, 'screenshots[fixture]');
    mkdirSync(screenshots);
    mkdirSync(join(screenshots, 'nested'));
    writeFileSync(join(screenshots, 'home-chrome.png'), 'png');
    writeFileSync(join(screenshots, 'nested', 'settings-firefox.png'), 'png');
    writeFileSync(join(screenshots, 'nested', 'notes.txt'), 'not a screenshot');
    if (process.platform !== 'win32') {
      let outside = join(workspace, 'outside.png');
      writeFileSync(outside, 'outside fixture');
      symlinkSync(outside, join(screenshots, 'linked.png'));
    }

    await withUploadApiServer(async ({ apiUrl, requests }) => {
      let result = await runCLI(
        [
          '--no-color',
          '--json',
          'upload',
          screenshots,
          '--build-name',
          'CLI upload',
          '--branch',
          'main',
          '--commit',
          'abc123',
          '--message',
          'Upload screenshots',
        ],
        {
          cwd: workspace,
          env: {
            VIZZLY_API_URL: apiUrl,
            VIZZLY_TOKEN: 'vzt_test_token',
          },
        }
      );

      assert.strictEqual(result.code, 0);
      assert.doesNotMatch(result.stderr, /status":"error/);

      let payload = findJSONMessage(result.stdout, 'data');
      assert.deepStrictEqual(payload.data.stats, {
        total: 2,
        uploaded: 2,
        skipped: 0,
        bytes: 0,
      });
      assert.strictEqual(payload.data.buildId, 'build-123');
      assert.strictEqual(
        payload.data.url,
        `${apiUrl}/acme/web/builds/build-123`
      );

      assert.deepStrictEqual(
        requests.map(request => `${request.method} ${request.url}`),
        [
          'GET /api/sdk/token/context',
          'POST /api/sdk/builds',
          'POST /api/sdk/check-shas',
          'POST /api/sdk/upload',
          'PUT /api/sdk/builds/build-123/status',
        ]
      );

      let build = requests.find(
        request =>
          request.method === 'POST' && request.url === '/api/sdk/builds'
      ).json.build;
      assert.strictEqual(build.name, 'CLI upload');
      assert.strictEqual(build.branch, 'main');
      assert.strictEqual(build.commit_sha, 'abc123');
      assert.strictEqual(build.commit_message, 'Upload screenshots');
      assert.strictEqual(build.environment, 'test');
      assert.equal(build.metadata?.comparison, undefined);
      let shaRequest = requests.find(
        request => request.url === '/api/sdk/check-shas'
      );
      let uploadRequest = requests.find(
        request => request.url === '/api/sdk/upload'
      );
      let finalRequest = requests.find(request => request.method === 'PUT');
      // Keep the released preflight name; the additive filename identifies multipart captures.
      assert.deepStrictEqual(
        shaRequest.json.screenshots.map(({ name }) => name).sort(),
        ['home-chrome', 'settings-firefox']
      );
      assert.deepStrictEqual(
        shaRequest.json.screenshots.map(({ filename }) => filename).sort(),
        ['home-chrome.png', 'settings-firefox.png']
      );
      assert.match(uploadRequest.contentType, /multipart\/form-data/);
      assert.ok(uploadRequest.body.includes('home-chrome.png'));
      assert.ok(uploadRequest.body.includes('settings-firefox.png'));
      assert.strictEqual(finalRequest.json.status, 'completed');
    });
  });

  it('uploads with only explicit comparison overrides, preserving a zero threshold', async () => {
    let workspace = mkdtempSync(join(tmpdir(), 'vizzly-cli-upload-'));
    let screenshots = join(workspace, 'screenshots');
    mkdirSync(screenshots);
    writeFileSync(join(screenshots, 'page.png'), 'fixture bytes');
    writeFileSync(
      join(workspace, '.vizzlyrc.json'),
      JSON.stringify({ comparison: { threshold: 2 } })
    );
    await withUploadApiServer(async ({ apiUrl, requests }) => {
      let result = await runCLI(
        ['upload', screenshots, '--json', '--threshold', '0'],
        {
          cwd: workspace,
          env: { VIZZLY_API_URL: apiUrl, VIZZLY_TOKEN: 'vzt_fixture' },
        }
      );
      assert.equal(result.code, 0, result.stderr + result.stdout);
      assert.deepEqual(
        requests.find(
          request =>
            request.method === 'POST' && request.url === '/api/sdk/builds'
        ).json.build.metadata.comparison,
        {
          threshold: 0,
        }
      );
    });
  });
});

async function withUploadApiServer(callback) {
  let requests = [];
  let server = createServer(async (req, res) => {
    let body = await readRequestBody(req);
    let request = {
      method: req.method,
      url: req.url,
      contentType: req.headers['content-type'] || '',
      body,
      json: body.length > 0 ? parseJSONBody(body) : null,
    };
    requests.push(request);

    res.setHeader('content-type', 'application/json');

    if (req.method === 'POST' && req.url === '/api/sdk/builds') {
      return respond(res, { id: 'build-123' });
    }

    if (req.method === 'POST' && req.url === '/api/sdk/check-shas') {
      return respond(res, { existing: [], missing: [], screenshots: [] });
    }

    if (req.method === 'POST' && req.url === '/api/sdk/upload') {
      return respond(res, {});
    }

    if (
      req.method === 'PUT' &&
      req.url === '/api/sdk/builds/build-123/status'
    ) {
      return respond(res, { status: 'completed' });
    }

    if (req.method === 'GET' && req.url === '/api/sdk/token/context') {
      return respond(res, {
        organization: { slug: 'acme' },
        project: { slug: 'web' },
      });
    }

    res.statusCode = 404;
    return respond(res, { error: 'not found' });
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

  try {
    let address = server.address();
    return await callback({
      apiUrl: `http://127.0.0.1:${address.port}`,
      requests,
    });
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

function readRequestBody(req) {
  return new Promise(resolve => {
    let chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

function parseJSONBody(body) {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

function respond(res, payload) {
  res.end(JSON.stringify(payload));
}
