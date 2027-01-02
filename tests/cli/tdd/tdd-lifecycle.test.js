import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { runCLI } from '../../helpers/cli-runner.js';

async function withServer(callback) {
  let server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('not-vizzly');
  });

  await new Promise(resolve => {
    server.listen(0, '127.0.0.1', resolve);
  });

  try {
    let address = server.address();
    return await callback({ server, port: address.port });
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

async function withHealthServer(callback) {
  let server = createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ port: server.address().port, uptime: 1000 }));
      return;
    }

    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('not-vizzly');
  });

  await new Promise(resolve => {
    server.listen(0, '127.0.0.1', resolve);
  });

  try {
    let address = server.address();
    return await callback({ server, port: address.port });
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

async function getFreePort() {
  return await withServer(({ port }) => port);
}

async function getTwoFreePorts() {
  let first = await getFreePort();
  let second = await getFreePort();

  while (second === first) {
    second = await getFreePort();
  }

  return [first, second];
}

function createWorkspace() {
  return mkdtempSync(join(tmpdir(), 'vizzly-cli-tdd-'));
}

function parseSingleJson(stdout) {
  let parsed = JSON.parse(stdout);
  assert.strictEqual(typeof parsed, 'object');
  return parsed;
}

function screenshotCommand(name, properties = { browser: 'chromium' }) {
  let imagePath = join(
    process.cwd(),
    'tests/reporter/fixtures/images/screenshots/homepage-desktop.png'
  );
  let code = [
    "let fs = await import('node:fs');",
    `let image = fs.readFileSync(${JSON.stringify(imagePath)}, 'base64');`,
    `let payload = { name: ${JSON.stringify(name)}, image, type: 'base64', properties: ${JSON.stringify(properties)} };`,
    "let response = await fetch(process.env.VIZZLY_SERVER_URL + '/screenshot', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-vizzly-capture': process.env.VIZZLY_CAPTURE_TOKEN }, body: JSON.stringify(payload) });",
    'console.log(response.status, await response.text());',
  ].join(' ');

  return `node --input-type=module -e ${JSON.stringify(code)}`;
}

describe('cli/tdd lifecycle', () => {
  it('leaves linked output directories and their contents untouched', async t => {
    let cwd = createWorkspace();
    let separate = createWorkspace();
    t.after(() => {
      rmSync(cwd, { recursive: true, force: true });
      rmSync(separate, { recursive: true, force: true });
    });
    mkdirSync(join(separate, 'current'));
    let file = join(separate, 'current', 'unrelated.txt');
    writeFileSync(file, 'keep this');
    symlinkSync(separate, join(cwd, '.vizzly'), 'junction');

    let result = await runCLI(
      ['--no-color', 'tdd', 'run', 'node --version', '--no-open'],
      { cwd }
    );

    assert.equal(result.code, 1);
    assert.match(
      result.stdout + result.stderr,
      /artifact path contains a linked/i
    );
    assert.equal(readFileSync(file, 'utf8'), 'keep this');
  });

  it('cleans up an unregistered local daemon record without signaling a process', async t => {
    let cwd = createWorkspace();
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    let artifacts = join(cwd, '.vizzly');
    mkdirSync(artifacts);
    let child = spawn(process.execPath, ['-e', 'process.stdin.resume()'], {
      stdio: ['pipe', 'ignore', 'ignore'],
    });
    let finished = once(child, 'exit');
    t.after(async () => {
      child.stdin.end();
      await finished;
    });
    await once(child, 'spawn');
    writeFileSync(
      join(artifacts, 'server.json'),
      JSON.stringify({ pid: child.pid, port: 47392 })
    );
    writeFileSync(
      join(cwd, 'vizzly.config.js'),
      [
        "import { writeFileSync } from 'node:fs';",
        "writeFileSync(new URL('./config-loaded', import.meta.url), 'loaded');",
        'export default {};',
      ].join('\n')
    );
    let result = await runCLI(['--json', 'tdd', 'stop'], { cwd });
    assert.equal(existsSync(join(cwd, 'config-loaded')), false);
    assert.equal(child.kill(0), true);
    assert.equal(result.code, 0);
    assert.equal(parseSingleJson(result.stdout).data.status, 'stale');
    assert.equal(existsSync(join(artifacts, 'server.json')), false);
  });
  it('rejects baseline downloads without an API token', async () => {
    let result = await runCLI(
      [
        'tdd',
        'run',
        'node -e "process.exit(0)"',
        '--baseline-build',
        'build-123',
      ],
      { cwd: createWorkspace() }
    );

    assert.strictEqual(result.code, 1);
    assert.match(`${result.stdout}\n${result.stderr}`, /API token required/);
  });

  it('keeps JSON TDD run output parseable on stdout', async () => {
    let cwd = createWorkspace();
    let port = await getFreePort();
    let result = await runCLI(
      [
        '--no-color',
        '--json',
        'tdd',
        'run',
        'node -p process.env.VIZZLY_SERVER_URL',
        '--port',
        String(port),
        '--no-open',
      ],
      { cwd }
    );

    assert.strictEqual(
      result.code,
      0,
      `stdout:\n${result.stdout}\nstderr:\n${result.stderr}`
    );
    assert.match(result.stderr, new RegExp(`http://localhost:${port}`));

    let payload = JSON.parse(result.stdout);
    assert.strictEqual(payload.status, 'data');
    assert.strictEqual(payload.data.status, 'completed');
    assert.strictEqual(payload.data.summary.total, 0);
  });

  it('keeps JSON TDD run failures parseable while forwarding child output to stderr', async () => {
    let cwd = createWorkspace();
    let port = await getFreePort();
    let command = [
      "console.log('child stdout noise');",
      "console.error('child stderr noise');",
      'process.exit(7);',
    ].join(' ');
    let result = await runCLI(
      [
        '--no-color',
        '--json',
        'tdd',
        'run',
        `node -e ${JSON.stringify(command)}`,
        '--port',
        String(port),
        '--no-open',
      ],
      { cwd }
    );

    assert.strictEqual(result.code, 1);
    assert.match(result.stderr, /child stdout noise/);
    assert.match(result.stderr, /child stderr noise/);

    let payload = JSON.parse(result.stdout);
    assert.strictEqual(payload.status, 'data');
    assert.strictEqual(payload.data.status, 'failed');
    assert.strictEqual(payload.data.exitCode, 1);
  });

  it('runs the screenshot workflow and leaves users with reviewable results', async () => {
    let cwd = createWorkspace();
    let port = await getFreePort();
    let result = await runCLI(
      [
        '--no-color',
        'tdd',
        'run',
        screenshotCommand('cli-lifecycle-homepage'),
        '--port',
        String(port),
        '--no-open',
      ],
      { cwd }
    );

    assert.strictEqual(
      result.code,
      0,
      `stdout:\n${result.stdout}\nstderr:\n${result.stderr}`
    );
    assert.match(result.stdout, /"status":"new"/);
    assert.match(result.stdout, /1 screenshot compared/);
    assert.match(result.stdout, /Review changes: vizzly tdd start --open/);
    assert.doesNotMatch(result.stdout, /Review changes: http:\/\/localhost/);

    let reportDataPath = join(cwd, '.vizzly', 'report-data.json');
    assert.ok(existsSync(reportDataPath));

    let reportData = JSON.parse(readFileSync(reportDataPath, 'utf8'));
    assert.strictEqual(reportData.summary.total, 1);
    assert.strictEqual(
      reportData.comparisons[0].name,
      'cli-lifecycle-homepage'
    );
    assert.strictEqual(reportData.comparisons[0].status, 'new');
  });

  it('reports a passing screenshot on a subsequent run', async () => {
    let cwd = createWorkspace();
    let firstPort = await getFreePort();
    let secondPort = await getFreePort();
    let args = port => [
      '--no-color',
      'tdd',
      'run',
      screenshotCommand('cli-lifecycle-passing-homepage'),
      '--port',
      String(port),
      '--no-open',
    ];

    let first = await runCLI(args(firstPort), { cwd });
    assert.strictEqual(
      first.code,
      0,
      `stdout:\n${first.stdout}\nstderr:\n${first.stderr}`
    );
    assert.match(first.stdout, /"status":"new"/);

    let second = await runCLI(args(secondPort), { cwd });
    assert.strictEqual(
      second.code,
      0,
      `stdout:\n${second.stdout}\nstderr:\n${second.stderr}`
    );
    assert.match(second.stdout, /1 passed/);
    assert.doesNotMatch(second.stdout, /Review changes:/);

    let reportData = JSON.parse(
      readFileSync(join(cwd, '.vizzly', 'report-data.json'), 'utf8')
    );
    assert.strictEqual(reportData.summary.passed, 1);
    assert.strictEqual(reportData.comparisons[0].status, 'passed');
  });

  it('preserves user metadata in the saved local visual report', async () => {
    let cwd = createWorkspace();
    let properties = {
      browser: 'chromium',
      threshold: 'user threshold',
      component: '<Checkout title="Cart">',
      viewport: { width: 23, height: 17, label: 'user viewport' },
      properties: { nested: ['dark', null, true] },
    };
    let result = await runCLI(
      [
        '--no-color',
        'tdd',
        'run',
        screenshotCommand('metadata-cart', properties),
        '--port',
        String(await getFreePort()),
        '--no-open',
      ],
      { cwd }
    );
    assert.strictEqual(result.code, 0, JSON.stringify(result));
    let report = JSON.parse(
      readFileSync(join(cwd, '.vizzly', 'report-data.json'), 'utf8')
    );
    let comparison = report.comparisons[0];
    assert.deepStrictEqual(comparison.properties.metadata, properties);
    assert.notStrictEqual(comparison.properties.viewport_width, 23);
  });

  it('starts, reports, lists, and stops a daemon on an explicit port', async () => {
    let cwd = createWorkspace();
    let port = await getFreePort();

    try {
      let start = await runCLI(
        ['--no-color', 'tdd', 'start', '--port', String(port)],
        { cwd, timeout: 30000 }
      );
      assert.strictEqual(start.code, 0);
      let startOutput = `${start.stdout}\n${start.stderr}`;
      assert.match(startOutput, new RegExp(`http://localhost:${port}`));
      assert.match(
        startOutput,
        new RegExp(`Stop with: vizzly tdd stop --port ${port}`)
      );

      let rejected = await fetch(`http://127.0.0.1:${port}/screenshot`, {
        method: 'POST',
      });
      assert.equal(rejected.status, 401);
      assert.match(rejected.statusText, /update.*SDK/i);
      let rejection = await rejected.json();
      assert.equal(rejection.code, 'CAPTURE_AUTH_REQUIRED');
      assert.match(rejection.error, /update.*SDK/i);
      assert.match(rejection.error, /rerun/i);
      assert.match(
        readFileSync(join(cwd, '.vizzly', 'server.log'), 'utf8'),
        /Screenshot capture incomplete/
      );
      let json = await runCLI(['--json', 'tdd', 'status'], { cwd });
      assert.equal(
        parseSingleJson(json.stdout).data.captureWarning.rejected,
        1
      );
      let status = await runCLI(['--no-color', 'tdd', 'status'], {
        cwd,
        timeout: 30000,
      });
      assert.strictEqual(status.code, 0);
      let statusOutput = `${status.stdout}\n${status.stderr}`;
      assert.match(statusOutput, /Running/);
      assert.match(statusOutput, /update.*SDK/i);
      assert.match(statusOutput, /rejected 1 screenshot request\./);
      assert.match(statusOutput, new RegExp(`http://localhost:${port}`));

      let list = await runCLI(['--no-color', 'tdd', 'list'], {
        cwd,
        timeout: 30000,
      });
      assert.strictEqual(list.code, 0);
      assert.match(list.stdout, new RegExp(`:${port}`));
    } finally {
      let stop = await runCLI(
        ['--no-color', 'tdd', 'stop', '--port', String(port)],
        { cwd, timeout: 30000 }
      );
      assert.strictEqual(stop.code, 0);
    }
  });

  it('returns a numeric port from tdd start --json', async () => {
    let cwd = createWorkspace();
    let port = await getFreePort();

    try {
      let start = await runCLI(
        ['--no-color', '--json', 'tdd', 'start', '--port', String(port)],
        { cwd, timeout: 30000 }
      );

      assert.strictEqual(start.code, 0);
      assert.strictEqual(start.stderr, '');

      let payload = parseSingleJson(start.stdout);
      assert.strictEqual(payload.status, 'data');
      assert.strictEqual(payload.data.status, 'started');
      assert.strictEqual(payload.data.port, port);
    } finally {
      let stop = await runCLI(
        ['--no-color', 'tdd', 'stop', '--port', String(port)],
        { cwd, timeout: 30000 }
      );
      assert.strictEqual(stop.code, 0);
    }
  });

  it('does not stop an unrelated process that happens to use the requested port', async () => {
    await withServer(async ({ port }) => {
      let cwd = createWorkspace();
      let result = await runCLI(
        ['--no-color', 'tdd', 'stop', '--port', String(port)],
        { cwd }
      );

      assert.strictEqual(result.code, 0);
      assert.match(result.stderr, /No TDD server running/);

      let response = await fetch(`http://127.0.0.1:${port}`);
      assert.strictEqual(await response.text(), 'not-vizzly');
    });
  });

  it('does not report an unrelated healthy service as a TDD daemon', async () => {
    await withHealthServer(async ({ port }) => {
      let cwd = createWorkspace();
      let vizzlyDir = join(cwd, '.vizzly');
      mkdirSync(vizzlyDir, { recursive: true });
      writeFileSync(join(vizzlyDir, 'server.json'), JSON.stringify({ port }));

      let result = await runCLI(
        ['--no-color', 'tdd', 'status', '--port', String(port)],
        { cwd }
      );

      assert.strictEqual(result.code, 0);
      assert.doesNotMatch(result.stdout, /Running/);
      assert.match(result.stderr, /TDD server not running/);

      let response = await fetch(`http://127.0.0.1:${port}/health`);
      assert.strictEqual(response.status, 200);
    });
  });

  it('does not stop the workspace daemon when a different port is requested', async () => {
    let cwd = createWorkspace();
    let [daemonPort, otherPort] = await getTwoFreePorts();

    try {
      let start = await runCLI(
        ['--no-color', 'tdd', 'start', '--port', String(daemonPort)],
        { cwd, timeout: 30000 }
      );
      assert.strictEqual(start.code, 0);

      let wrongStop = await runCLI(
        ['--no-color', 'tdd', 'stop', '--port', String(otherPort)],
        { cwd, timeout: 30000 }
      );
      assert.strictEqual(wrongStop.code, 0);
      assert.match(wrongStop.stderr, /No TDD server running/);
      assert.strictEqual(existsSync(join(cwd, '.vizzly/server.pid')), true);
      assert.strictEqual(existsSync(join(cwd, '.vizzly/server.json')), true);

      let registry = JSON.parse(
        readFileSync(join(cwd, '.vizzly-home/servers.json'), 'utf8')
      );
      let workspacePath = realpathSync(cwd);
      assert.strictEqual(
        registry.servers.some(
          server =>
            server.port === daemonPort && server.directory === workspacePath
        ),
        true
      );

      let status = await runCLI(['--no-color', 'tdd', 'status'], {
        cwd,
        timeout: 30000,
      });
      assert.strictEqual(status.code, 0);
      let statusOutput = `${status.stdout}\n${status.stderr}`;
      assert.match(statusOutput, new RegExp(`http://localhost:${daemonPort}`));
    } finally {
      let stop = await runCLI(
        ['--no-color', 'tdd', 'stop', '--port', String(daemonPort)],
        { cwd, timeout: 30000 }
      );
      assert.strictEqual(stop.code, 0);
    }
  });

  it('does not touch unrelated HOME server files when VIZZLY_HOME is isolated', async () => {
    let cwd = createWorkspace();
    let home = mkdtempSync(join(tmpdir(), 'vizzly-cli-home-'));
    let vizzlyHome = join(cwd, '.isolated-vizzly-home');
    let unrelatedDir = join(home, '.vizzly');
    let unrelatedFile = join(unrelatedDir, 'server.json');
    mkdirSync(unrelatedDir, { recursive: true });
    writeFileSync(unrelatedFile, JSON.stringify({ pid: 1234, port: 47392 }));

    let result = await runCLI(
      ['--no-color', 'tdd', 'stop', '--port', '47393'],
      {
        cwd,
        env: {
          HOME: home,
          VIZZLY_HOME: vizzlyHome,
        },
      }
    );

    assert.strictEqual(result.code, 0);
    assert.strictEqual(existsSync(unrelatedFile), true);
    assert.deepStrictEqual(JSON.parse(readFileSync(unrelatedFile, 'utf8')), {
      pid: 1234,
      port: 47392,
    });
  });

  it('keeps stale-file status and stop responses machine-readable in JSON mode', async () => {
    let cwd = createWorkspace();
    let vizzlyDir = join(cwd, '.vizzly');
    mkdirSync(vizzlyDir, { recursive: true });
    writeFileSync(join(vizzlyDir, 'server.pid'), '999999');
    writeFileSync(
      join(vizzlyDir, 'server.json'),
      JSON.stringify({ pid: 999999, port: 47392 })
    );

    let status = await runCLI(['--no-color', '--json', 'tdd', 'status'], {
      cwd,
    });

    assert.strictEqual(status.code, 0);
    assert.strictEqual(status.stderr, '');
    assert.deepStrictEqual(parseSingleJson(status.stdout), {
      status: 'data',
      data: {
        status: 'stale',
        running: false,
        message: 'TDD server process not found; cleaned up stale files',
      },
    });

    mkdirSync(vizzlyDir, { recursive: true });
    writeFileSync(join(vizzlyDir, 'server.pid'), '999999');
    writeFileSync(
      join(vizzlyDir, 'server.json'),
      JSON.stringify({ pid: 999999, port: 47392 })
    );

    let stop = await runCLI(['--no-color', '--json', 'tdd', 'stop'], {
      cwd,
    });

    assert.strictEqual(stop.code, 0);
    assert.strictEqual(stop.stderr, '');
    assert.deepStrictEqual(parseSingleJson(stop.stdout), {
      status: 'data',
      data: {
        status: 'stale',
        stopped: false,
        message: 'TDD server was not running; cleaned up stale files',
      },
    });
  });
});
