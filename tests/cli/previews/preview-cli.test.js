import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';
import { parseJSONOutput, runCLI } from '../../helpers/cli-runner.js';
import { runTerminal, terminalTest } from '../../helpers/terminal-runner.js';

let buildId = '73364d47-c49d-41fd-886b-373c59cc6804';
let previewUrl = `https://preview.test/${buildId}`;

function createWorkspace(t) {
  let workspace = mkdtempSync(join(tmpdir(), 'vizzly-cli-preview-'));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  return workspace;
}

describe('commands/preview CLI', () => {
  it('keeps --json missing-path output machine-readable', async () => {
    let result = await runCLI(['--no-color', '--json', 'preview']);

    assert.strictEqual(result.code, 1);
    assert.strictEqual(result.stdout, '');

    let messages = parseJSONOutput(result.stderr);
    assert.deepStrictEqual(messages, [
      {
        status: 'error',
        message: 'Path to static files is required',
      },
    ]);
    assert.doesNotMatch(result.stderr, /vizzly preview \.\/dist/);
  });

  it('reports a missing preview directory before auth errors', async () => {
    let result = await runCLI([
      '--no-color',
      'preview',
      './missing-preview-dir',
      '--build',
      buildId,
    ]);

    assert.strictEqual(result.code, 1);
    assert.match(result.stderr, /does not exist/);
    assert.doesNotMatch(result.stderr, /API token required/);
  });

  it('lists preview files without loading project config or needing a build or token', async t => {
    let workspace = createWorkspace(t);
    let previewDir = join(workspace, 'dist');
    mkdirSync(join(previewDir, 'assets'), { recursive: true });
    writeFileSync(join(previewDir, 'index.html'), '<html />');
    writeFileSync(join(previewDir, 'assets', 'app.js'), 'console.log(1)');
    writeFileSync(join(previewDir, 'package.json'), '{}');
    let configPath = join(workspace, 'vizzly.config.js');
    let envPath = join(workspace, '.env');
    writeFileSync(envPath, 'VIZZLY_TEST_VALUE=fixture\n');
    let configMarker = join(workspace, 'config-loaded');
    writeFileSync(
      configPath,
      `import { writeFileSync } from 'node:fs';
       writeFileSync(${JSON.stringify(configMarker)}, 'config loaded');
       export default {};`
    );

    await withPreviewApiServer(async ({ apiUrl, requests }) => {
      let result = await runCLI(
        [
          '--no-color',
          '-vc',
          configPath,
          '--json',
          'preview',
          previewDir,
          '--dry-run',
          '--open',
        ],
        {
          cwd: workspace,
          env: {
            VIZZLY_API_URL: apiUrl,
            DOTENV_CONFIG_PATH: envPath,
            DOTENV_CONFIG_QUIET: 'false',
          },
        }
      );

      assert.strictEqual(result.code, 0, result.stderr);
      assert.strictEqual(result.stderr, '');
      assert.strictEqual(existsSync(configMarker), false);
      assert.deepStrictEqual(requests, []);

      let payload = JSON.parse(result.stdout);
      assert.strictEqual(payload.status, 'data');
      assert.strictEqual(payload.data.dryRun, true);
      assert.strictEqual(payload.data.fileCount, 2);
      assert.deepStrictEqual(payload.data.files.map(file => file.path).sort(), [
        'assets/app.js',
        'index.html',
      ]);
    });
  });

  terminalTest(
    'leaves update state alone in an interactive dry run',
    async t => {
      let workspace = createWorkspace(t);
      let previewDir = join(workspace, 'dist');
      mkdirSync(previewDir);
      writeFileSync(join(previewDir, 'index.html'), '<html />');
      let stateDir = join(workspace, 'user-state');
      mkdirSync(stateDir);
      let updateFile = join(stateDir, 'updates.json');
      let initialState = JSON.stringify({ lastCheckedAt: Date.now() });
      writeFileSync(updateFile, initialState);

      let entry = fileURLToPath(
        new URL('../../../src/adapters/cli/cli.js', import.meta.url)
      );
      let result = await runTerminal(
        t,
        workspace,
        [],
        {},
        ['preview', previewDir, '--dry-run'],
        entry
      );

      assert.strictEqual(result.code, 0, result.output);
      assert.match(result.output, /Dry run - would upload 1 files/);
      assert.strictEqual(readFileSync(updateFile, 'utf8'), initialState);
    }
  );

  it('uploads exactly the files shown in dry run and returns the server URL', async t => {
    let workspace = createWorkspace(t);
    let previewDir = join(workspace, 'dist');
    let expected = {
      'assets/__proto__': 'literal filename',
      'assets/café app.js': 'console.log(1)',
      'assets/empty.txt': '',
      'index.html': '<html />',
      'package.json': '{}',
    };
    for (let [file, content] of Object.entries({
      ...expected,
      '.env': 'fixture',
      '.private/data.txt': 'fixture',
      'assets/draft.json': '{}',
      'assets/internal/notes.txt': 'fixture',
      'assets/generated-v1/data.json': '{}',
      'assets/node_modules/package/index.js': 'fixture',
      'assets/metadata.json': '{}',
      'assets/bundle.js.map': '{}',
    })) {
      mkdirSync(dirname(join(previewDir, file)), { recursive: true });
      writeFileSync(join(previewDir, file), content);
    }
    writeFileSync(join(workspace, 'fixture.txt'), 'outside the preview');
    try {
      symlinkSync(
        join(workspace, 'fixture.txt'),
        join(previewDir, 'assets', 'linked.txt'),
        'file'
      );
    } catch (error) {
      if (process.platform !== 'win32' || error.code !== 'EPERM') throw error;
      t.diagnostic(
        'Symlink fixture requires Windows Developer Mode or elevated privileges'
      );
    }

    await withPreviewApiServer(async ({ apiUrl, requests }) => {
      let envPath = join(workspace, 'preview-upload.env');
      writeFileSync(envPath, 'VIZZLY_TOKEN=vzt_test_token\n');
      let args = [
        '--no-color',
        '--json',
        'preview',
        previewDir,
        '--build',
        buildId,
        '-x',
        'draft.json',
        '-x',
        'internal/',
        '-x',
        'generated-*/',
        '-x',
        'assets/metadata.json',
        '-i',
        'package.json',
      ];
      let options = {
        cwd: workspace,
        env: { VIZZLY_API_URL: apiUrl, DOTENV_CONFIG_PATH: envPath },
      };
      let dryRun = await runCLI([...args, '--dry-run'], options);
      assert.strictEqual(dryRun.code, 0, dryRun.stderr);
      assert.deepStrictEqual(requests, []);
      let planned = JSON.parse(dryRun.stdout)
        .data.files.map(file => file.path)
        .sort();
      assert.deepStrictEqual(planned, Object.keys(expected).sort());

      let result = await runCLI(args, options);
      assert.strictEqual(result.code, 0, result.stderr);
      assert.strictEqual(result.stderr, '');

      let payload = JSON.parse(result.stdout);
      assert.strictEqual(payload.status, 'data');
      assert.strictEqual(payload.data.success, true);
      assert.strictEqual(payload.data.buildId, buildId);
      assert.strictEqual(payload.data.previewUrl, previewUrl);
      assert.strictEqual(payload.data.files, planned.length);
      assert.deepStrictEqual(
        requests.map(request => `${request.method} ${request.url}`),
        [
          `GET /api/sdk/builds/${buildId}`,
          `POST /api/sdk/builds/${buildId}/preview/upload-zip`,
        ]
      );
      assert.match(requests[1].contentType, /multipart\/form-data/);
      let { body, contentType } = requests[1];
      let form = await new Request(apiUrl, {
        method: 'POST',
        headers: { 'content-type': contentType },
        body,
      }).formData();
      let zip = new Uint8Array(await form.get('file').arrayBuffer());
      let archived = [];
      let contents = unzipSync(zip, {
        filter: entry => {
          archived.push(entry.name);
          return true;
        },
      });
      assert.deepStrictEqual(archived.sort(), planned);
      assert.deepStrictEqual(
        Object.fromEntries(
          Object.entries(contents).map(([name, bytes]) => [
            name,
            strFromU8(bytes),
          ])
        ),
        expected
      );
    });
  });
});

async function withPreviewApiServer(callback) {
  let requests = [];
  let server = createServer(async (req, res) => {
    let body = await readRequestBody(req);
    requests.push({
      method: req.method,
      url: req.url,
      body,
      contentType: req.headers['content-type'] || '',
    });
    res.setHeader('content-type', 'application/json');

    if (req.method === 'GET' && req.url === `/api/sdk/builds/${buildId}`) {
      return respond(res, { project: { isPublic: true } });
    }

    if (
      req.method === 'POST' &&
      req.url === `/api/sdk/builds/${buildId}/preview/upload-zip`
    ) {
      return respond(res, {
        previewUrl,
        totalBytes: body.length,
        newBytes: body.length,
        reusedBlobs: 0,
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

function respond(res, payload) {
  res.end(JSON.stringify(payload));
}
