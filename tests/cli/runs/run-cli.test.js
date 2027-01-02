import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runCLI } from '../../helpers/cli-runner.js';

let buildId = '73364d47-c49d-41fd-886b-373c59cc6804';

function createWorkspace() {
  return mkdtempSync(join(tmpdir(), 'vizzly-cli-run-'));
}

function parseSingleJson(stdout) {
  let parsed = JSON.parse(stdout);
  assert.strictEqual(typeof parsed, 'object');
  return parsed;
}

async function getFreePort() {
  let server = createServer();
  await new Promise(resolve => {
    server.listen(0, '127.0.0.1', resolve);
  });
  let port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function withApiServer(callback, options = {}) {
  let {
    tokenContextStatus = 200,
    buildCreationStatus = 200,
    finalizationStatus = 200,
    waitStatusCode = 200,
    waitBuildState = 'completed',
  } = options;
  let buildUrl = `http://app.test/org/project/builds/${buildId}`;
  let requests = [];
  let buildReadCount = 0;
  let server = createServer(async (req, res) => {
    let chunks = [];
    for await (let chunk of req) chunks.push(chunk);
    let body = Buffer.concat(chunks).toString();
    requests.push({
      method: req.method,
      url: req.url,
      json: body ? JSON.parse(body) : null,
      ...(req.headers['vizzly-checkout-tree'] && {
        checkoutTree: req.headers['vizzly-checkout-tree'],
      }),
    });
    res.setHeader('content-type', 'application/json');

    if (req.method === 'POST' && req.url === '/api/sdk/builds') {
      if (buildCreationStatus !== 200) {
        res.statusCode = buildCreationStatus;
        res.setHeader('content-type', 'text/html');
        res.end('<html><title>Cloudflare Tunnel error</title></html>');
        return;
      }

      res.end(JSON.stringify({ id: buildId, url: buildUrl }));
      return;
    }

    if (
      req.method === 'POST' &&
      req.url === `/api/sdk/builds/${buildId}/screenshots`
    ) {
      res.end(
        JSON.stringify({ upload_required: !JSON.parse(body).image_data })
      );
      return;
    }

    if (req.method === 'GET' && req.url === `/api/sdk/builds/${buildId}`) {
      buildReadCount++;
      if (buildReadCount > 1 && waitStatusCode !== 200) {
        res.statusCode = waitStatusCode;
        res.end(JSON.stringify({ error: 'build status unavailable' }));
        return;
      }

      res.end(
        JSON.stringify({
          build: {
            id: buildId,
            status: buildReadCount > 1 ? waitBuildState : 'completed',
            error:
              buildReadCount > 1 && waitBuildState === 'failed'
                ? 'comparison processing failed'
                : undefined,
            url: buildUrl,
            total_comparisons: 0,
            new_comparisons: 0,
            failed_comparisons: 0,
            identical_comparisons: 0,
            visual_review: { state: 'pending' },
          },
        })
      );
      return;
    }

    if (
      req.method === 'PUT' &&
      req.url === `/api/sdk/builds/${buildId}/status`
    ) {
      res.statusCode = finalizationStatus;
      if (finalizationStatus !== 200) {
        res.end(JSON.stringify({ error: 'finalization unavailable' }));
        return;
      }
      res.end(JSON.stringify({ id: buildId, status: 'completed' }));
      return;
    }

    if (req.method === 'GET' && req.url === '/api/sdk/token/context') {
      if (tokenContextStatus !== 200) {
        res.statusCode = tokenContextStatus;
        res.end(
          JSON.stringify({
            error: {
              code: 'LOOKUP_FAILED',
              message: 'Project lookup unavailable',
            },
          })
        );
        return;
      }
      res.end(
        JSON.stringify({
          organization: { slug: 'org' },
          project: { slug: 'project' },
        })
      );
      return;
    }

    res.statusCode = 404;
    res.end(JSON.stringify({ error: 'not found' }));
  });

  await new Promise(resolve => {
    server.listen(0, '127.0.0.1', resolve);
  });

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

describe('commands/run CLI', () => {
  it('reports the clean tree tested by a PR run independently of its PR head', async t => {
    let cwd = createWorkspace();
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    let git = (...args) =>
      execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
    git('init', '-q');
    writeFileSync(join(cwd, 'screen.txt'), 'the tested screen');
    git('add', 'screen.txt');
    git(
      '-c',
      'user.name=Visual Tester',
      '-c',
      'user.email=tests@example.test',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-qm',
      'Create tested checkout'
    );
    let headSha = 'a'.repeat(40);
    await withApiServer(async ({ apiUrl, requests }) => {
      let run = async () => {
        let result = await runCLI(['run', 'node -e "process.exit(0)"'], {
          cwd,
          env: {
            VIZZLY_API_URL: apiUrl,
            VIZZLY_TOKEN: 'vzt_test_token',
            VIZZLY_PR_NUMBER: '42',
            VIZZLY_COMMIT_SHA: headSha,
          },
        });
        assert.equal(result.code, 0, result.stderr);
        return requests.findLast(
          request =>
            request.method === 'POST' && request.url === '/api/sdk/builds'
        )?.json.build;
      };
      let clean = await run();
      assert.equal(clean.commit_sha, headSha);
      assert.equal(clean.checkout_commit_sha, git('rev-parse', 'HEAD'));
      assert.equal(clean.checkout_tree_sha, git('rev-parse', 'HEAD^{tree}'));

      writeFileSync(join(cwd, 'screen.txt'), 'dirty tracked input');
      let dirty = await run();
      assert.equal(dirty.checkout_tree_sha, undefined);
      assert.equal(dirty.checkout_commit_sha, undefined);
    });
  });

  it('preserves the child failure when a legacy capture is rejected', async t => {
    let cwd = createWorkspace();
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    let fixture = fileURLToPath(
      new URL('../../fixtures/local-capture.js', import.meta.url)
    );
    await withApiServer(async ({ apiUrl }) => {
      let result = await runCLI(
        [
          '--json',
          'run',
          `node "${fixture}" legacy-fail`,
          '--port',
          String(await getFreePort()),
        ],
        { cwd, env: { VIZZLY_API_URL: apiUrl, VIZZLY_TOKEN: 'vzt_test_token' } }
      );
      assert.equal(result.code, 7, result.stderr);
      let { data } = parseSingleJson(result.stdout);
      assert.equal(data.status, 'failed');
      assert.equal(data.captureWarning.rejected, 2);
    });
  });

  it('reports legacy clients once even when the child ignores capture failures', async t => {
    let cwd = createWorkspace();
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    let fixture = fileURLToPath(
      new URL('../../fixtures/local-capture.js', import.meta.url)
    );
    await withApiServer(async ({ apiUrl, requests }) => {
      for (let flags of [
        ['--json'],
        ['--json', '--wait'],
        ['--no-color', '--wait'],
      ]) {
        let result = await runCLI(
          [
            'run',
            `node "${fixture}" legacy`,
            ...flags,
            '--port',
            String(await getFreePort()),
          ],
          {
            cwd,
            env: { VIZZLY_API_URL: apiUrl, VIZZLY_TOKEN: 'vzt_test_token' },
          }
        );
        assert.equal(result.code, 0, result.stderr);
        if (flags.includes('--json')) {
          let { data } = parseSingleJson(result.stdout);
          assert.equal(data.status, 'incomplete');
          assert.equal(data.captureWarning.rejected, 2);
          assert.equal(data.screenshotsCaptured, 0);
          assert.match(data.captureWarning.message, /rerun/i);
        } else {
          assert.match(
            result.stderr,
            /Finished legacy tests[\s\S]*Screenshot capture incomplete/
          );
          assert.match(result.stderr, /rejected 2 screenshot requests/);
          assert.match(result.stderr, /@vizzly-testing\/cli/);
          assert.match(result.stderr, /restart.*rerun/i);
          assert.doesNotMatch(
            result.stderr,
            /Test run completed|Build processing completed/
          );
          assert.equal(
            (result.stderr.match(/update.*SDK/gi) ?? []).length,
            1,
            result.stderr
          );
        }
      }
      assert.ok(!requests.some(req => req.url.endsWith('/screenshots')));
      assert.equal(
        requests.filter(
          req => req.method === 'PUT' && req.url.endsWith('/status')
        ).length,
        3
      );
    });
  });

  it('attaches the same tested tree to a parallel build and to its screenshot uploads', async t => {
    let cwd = createWorkspace();
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    let git = (...args) =>
      execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
    git('init', '-q');
    writeFileSync(join(cwd, 'screen.txt'), 'the tested screen');
    git('add', 'screen.txt');
    git(
      '-c',
      'user.name=Visual Tester',
      '-c',
      'user.email=tests@example.test',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-qm',
      'Create tested checkout'
    );
    let image = readFileSync(
      new URL(
        '../../reporter/fixtures/images/screenshots/homepage-mobile.png',
        import.meta.url
      )
    ).toString('base64');
    let sdk = new URL('../../../dist/index.js', import.meta.url);
    writeFileSync(
      join(cwd, '.env'),
      'VIZZLY_TOKEN=vzt_dotenv_fixture\nVIZZLY_CAPTURE_TOKEN=ignored\n'
    );
    writeFileSync(
      join(cwd, 'capture.js'),
      `
      import { vizzlyScreenshot } from '${sdk}';
      if (process.env.VIZZLY_TOKEN || process.env.VIZZLY_API_KEY || process.env.TEST_RUNNER_VIZZLY_TOKEN || process.env.SIMCTL_CHILD_VIZZLY_API_KEY) throw new Error('Test command received cloud credentials');
      if (!process.env.VIZZLY_CAPTURE_TOKEN) throw new Error('Missing capture session');
      let capture = await vizzlyScreenshot('Checkout', Buffer.from('${image}','base64'));
      if (!capture) throw new Error('Missing screenshot');
    `
    );
    await withApiServer(async ({ apiUrl, requests }) => {
      let port = await getFreePort();
      let result = await runCLI(
        ['--json', 'run', 'node capture.js', '--port', String(port)],
        {
          cwd,
          env: {
            VIZZLY_API_URL: apiUrl,
            VIZZLY_TOKEN: 'vzt_test_token',
            VIZZLY_PR_NUMBER: '42',
            DOTENV_CONFIG_PATH: join(cwd, '.env'),
            TEST_RUNNER_VIZZLY_TOKEN: 'runner-secret',
            SIMCTL_CHILD_VIZZLY_API_KEY: 'simulator-secret',
            VIZZLY_PARALLEL_ID: 'parallel-pr-42',
          },
        }
      );
      assert.equal(result.code, 0, result.stderr);
      let build = requests.find(
        request =>
          request.method === 'POST' && request.url === '/api/sdk/builds'
      )?.json.build;
      let tree = git('rev-parse', 'HEAD^{tree}');
      assert.equal(build.parallel_id, 'parallel-pr-42');
      assert.equal(build.checkout_tree_sha, tree);
      let screenshotRequests = requests.filter(
        request => request.url === `/api/sdk/builds/${buildId}/screenshots`
      );
      assert.equal(screenshotRequests.length, 2);
      assert.ok(
        screenshotRequests.every(request => request.checkoutTree === tree)
      );
    });
  });

  for (let tokenContextStatus of [401, 403, 404, 500, 503]) {
    for (let scenario of [
      { json: false, exitCode: 0 },
      { json: true, exitCode: 0 },
      { json: true, exitCode: 7 },
    ]) {
      it(`runs tests once when project lookup returns ${tokenContextStatus}, preserving exit ${scenario.exitCode}`, async t => {
        await withApiServer(
          async ({ apiUrl, requests }) => {
            let cwd = createWorkspace();
            t.after(() => rmSync(cwd, { recursive: true, force: true }));
            let command = [
              `require('node:fs').appendFileSync('executed.txt', process.env.VIZZLY_ENABLED + '\\n');`,
              `process.exit(${scenario.exitCode});`,
            ].join(' ');
            let result = await runCLI(
              [
                '--no-color',
                ...(scenario.json ? ['--json'] : []),
                'run',
                `node -e ${JSON.stringify(command)}`,
              ],
              {
                cwd,
                env: { VIZZLY_API_URL: apiUrl, VIZZLY_TOKEN: 'vzt_test_token' },
              }
            );

            assert.equal(result.code, scenario.exitCode, result.stderr);
            assert.equal(
              readFileSync(join(cwd, 'executed.txt'), 'utf8'),
              'false\n'
            );
            assert.match(result.stderr, /Running tests without visual testing/);
            assert.deepEqual(
              requests.map(request => `${request.method} ${request.url}`),
              ['GET /api/sdk/token/context']
            );
            assert.doesNotMatch(result.stderr, /\[object Object\]/);
            if (scenario.json)
              assert.equal(
                parseSingleJson(result.stdout).data.exitCode,
                scenario.exitCode
              );
          },
          { tokenContextStatus }
        );
      });
    }
  }

  for (let exitCode of [0, 7]) {
    it(`runs tests when build creation returns 500, preserving exit ${exitCode}`, async t => {
      await withApiServer(
        async ({ apiUrl }) => {
          let cwd = createWorkspace();
          t.after(() => rmSync(cwd, { recursive: true, force: true }));
          let command = `process.exit(process.env.VIZZLY_ENABLED === 'false' ? ${exitCode} : 9)`;
          let result = await runCLI(
            [
              '--no-color',
              '--json',
              'run',
              `node -e ${JSON.stringify(command)}`,
            ],
            {
              cwd,
              env: { VIZZLY_API_URL: apiUrl, VIZZLY_TOKEN: 'vzt_test_token' },
            }
          );
          assert.equal(result.code, exitCode, result.stderr);
          assert.equal(parseSingleJson(result.stdout).data.exitCode, exitCode);
          assert.match(result.stderr, /Running tests without visual testing/);
        },
        { buildCreationStatus: 500 }
      );
    });
  }

  for (let exitCode of [0, 7]) {
    it(`preserves test exit ${exitCode} when finalization returns 500 without rerunning tests`, async t => {
      await withApiServer(
        async ({ apiUrl, requests }) => {
          let cwd = createWorkspace();
          t.after(() => rmSync(cwd, { recursive: true, force: true }));
          let port = await getFreePort();
          let command = [
            `require('node:fs').appendFileSync('executed.txt', process.env.VIZZLY_ENABLED + '\\n');`,
            `process.exit(${exitCode});`,
          ].join(' ');
          let result = await runCLI(
            [
              '--no-color',
              '--json',
              'run',
              `node -e ${JSON.stringify(command)}`,
              '--port',
              String(port),
            ],
            {
              cwd,
              env: { VIZZLY_API_URL: apiUrl, VIZZLY_TOKEN: 'vzt_test_token' },
            }
          );
          assert.equal(result.code, exitCode, result.stderr);
          assert.equal(parseSingleJson(result.stdout).data.exitCode, exitCode);
          assert.equal(
            readFileSync(join(cwd, 'executed.txt'), 'utf8'),
            'true\n'
          );
          assert.match(result.stderr, /Failed to finalize build/);
          assert.match(result.stderr, /500/);
          assert.equal(
            requests.filter(request => request.method === 'PUT').length,
            1
          );
        },
        { finalizationStatus: 500 }
      );
    });
  }

  it('runs tests when the API cannot be reached', async t => {
    let cwd = createWorkspace();
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    let port = await getFreePort();
    let command = `process.exit(process.env.VIZZLY_ENABLED === 'false' ? 0 : 9)`;
    let result = await runCLI(
      ['--no-color', 'run', `node -e ${JSON.stringify(command)}`],
      {
        cwd,
        env: {
          VIZZLY_API_URL: `http://127.0.0.1:${port}`,
          VIZZLY_TOKEN: 'vzt_test_token',
        },
      }
    );
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stderr, /Running tests without visual testing/);
  });

  for (let exitCode of [0, 7]) {
    it(`runs tests without credentials and preserves exit ${exitCode}`, async t => {
      let cwd = createWorkspace();
      t.after(() => rmSync(cwd, { recursive: true, force: true }));
      let command = `process.exit(process.env.VIZZLY_ENABLED === 'false' ? ${exitCode} : 9)`;
      let result = await runCLI(
        ['--no-color', '--json', 'run', `node -e ${JSON.stringify(command)}`],
        { cwd }
      );
      assert.equal(result.code, exitCode, result.stderr);
      assert.equal(parseSingleJson(result.stdout).data.exitCode, exitCode);
      assert.match(result.stderr, /Running tests without visual testing/);
    });
  }

  for (let scenario of [
    { finalizationStatus: 200, testExit: 0 },
    { finalizationStatus: 503, testExit: 7 },
  ]) {
    it(`finalizes a created build after server startup fails and preserves test exit ${scenario.testExit}`, async t => {
      await withApiServer(async ({ apiUrl, requests }) => {
        let cwd = createWorkspace();
        t.after(() => rmSync(cwd, { recursive: true, force: true }));
        // The API fixture itself occupies the requested screenshot-server port.
        let port = new URL(apiUrl).port;
        let command = [
          "console.error('user tests ran after setup failure');",
          `process.exit(process.env.VIZZLY_ENABLED === 'false' ? ${scenario.testExit} : 9);`,
        ].join(' ');
        let result = await runCLI(
          [
            '--no-color',
            '--json',
            'run',
            `node -e ${JSON.stringify(command)}`,
            '--port',
            port,
          ],
          {
            cwd,
            env: {
              VIZZLY_API_URL: apiUrl,
              VIZZLY_TOKEN: 'vzt_test_token',
            },
          }
        );

        assert.equal(result.code, scenario.testExit, result.stderr);
        assert.match(result.stderr, /user tests ran after setup failure/);
        assert.match(result.stderr, /Running tests without visual testing/);
        let finalizations = requests.filter(
          request => request.method === 'PUT'
        );
        assert.equal(finalizations.length, 1);
        assert.equal(finalizations[0].url, `/api/sdk/builds/${buildId}/status`);
        assert.equal(finalizations[0].json.status, 'failed');
        assert.match(finalizations[0].json.failureReason, /already in use/);
        assert.equal(typeof finalizations[0].json.executionTimeMs, 'number');
        let payload = parseSingleJson(result.stdout);
        assert.equal(payload.data.exitCode, scenario.testExit);
        if (scenario.finalizationStatus !== 200) {
          assert.ok(
            result.stderr.includes(`Failed to finalize build ${buildId}`)
          );
        }
      }, scenario);
    });
  }

  it('keeps --json stdout parseable when the child command prints output', async () => {
    let cwd = createWorkspace();
    let command = [
      "console.log('child stdout noise');",
      "console.error('child stderr noise');",
    ].join(' ');

    let result = await runCLI(
      [
        '--no-color',
        '--json',
        'run',
        `node -e ${JSON.stringify(command)}`,
        '--allow-no-token',
      ],
      { cwd }
    );

    assert.strictEqual(result.code, 0);
    assert.match(result.stderr, /child stdout noise/);
    assert.match(result.stderr, /child stderr noise/);

    let payload = parseSingleJson(result.stdout);
    assert.strictEqual(payload.status, 'data');
    assert.strictEqual(payload.data.status, 'completed');
  });

  it('keeps --json --wait stdout parseable after a real API build completes', async () => {
    await withApiServer(async ({ apiUrl, requests }) => {
      let cwd = createWorkspace();
      let port = await getFreePort();
      let command = [
        "console.log('child stdout noise');",
        "console.error('child stderr noise');",
      ].join(' ');

      let result = await runCLI(
        [
          '--no-color',
          '--json',
          'run',
          `node -e ${JSON.stringify(command)}`,
          '--wait',
          '--port',
          String(port),
        ],
        {
          cwd,
          env: {
            VIZZLY_API_URL: apiUrl,
            VIZZLY_TOKEN: 'vzt_test_token',
          },
        }
      );

      assert.strictEqual(result.code, 0, `${result.stderr}\n${result.stdout}`);
      assert.match(result.stderr, /child stdout noise/);
      assert.match(result.stderr, /child stderr noise/);
      assert.doesNotMatch(result.stdout, /Screenshots/);
      assert.doesNotMatch(result.stdout, /Results/);

      let payload = parseSingleJson(result.stdout);
      assert.strictEqual(payload.status, 'data');
      assert.strictEqual(payload.data.status, 'completed');
      assert.strictEqual(payload.data.buildId, buildId);
      assert.strictEqual(payload.data.comparisons.total, 0);
      assert.equal(
        requests.find(
          request =>
            request.method === 'POST' && request.url === '/api/sdk/builds'
        ).json.build.metadata,
        undefined
      );
      assert.deepStrictEqual(
        requests.map(request => `${request.method} ${request.url}`),
        [
          'GET /api/sdk/token/context',
          'POST /api/sdk/builds',
          `GET /api/sdk/builds/${buildId}`,
          `PUT /api/sdk/builds/${buildId}/status`,
          `GET /api/sdk/builds/${buildId}`,
        ]
      );
    });
  });

  it('sends only explicit comparison settings, including default values and zero', async () => {
    for (let scenario of [
      {
        file: { threshold: 2 },
        env: {},
        flags: [],
        expected: { threshold: 2 },
      },
      {
        file: { threshold: 4 },
        env: { VIZZLY_THRESHOLD: '0' },
        flags: ['--min-cluster-size', '3'],
        expected: { threshold: 0, minClusterSize: 3 },
      },
    ]) {
      await withApiServer(async ({ apiUrl, requests }) => {
        let cwd = createWorkspace();
        let port = await getFreePort();
        writeFileSync(
          join(cwd, '.vizzlyrc.json'),
          JSON.stringify({ comparison: scenario.file })
        );
        let result = await runCLI(
          [
            'run',
            'node -e "0"',
            '--json',
            '--port',
            String(port),
            ...scenario.flags,
          ],
          {
            cwd,
            env: {
              VIZZLY_API_URL: apiUrl,
              VIZZLY_TOKEN: 'vzt_fixture',
              ...scenario.env,
            },
          }
        );
        assert.equal(result.code, 0, result.stderr + result.stdout);
        assert.deepEqual(
          requests.find(
            request =>
              request.method === 'POST' && request.url === '/api/sdk/builds'
          ).json.build.metadata.comparison,
          scenario.expected
        );
      });
    }
  });

  for (let waitStatusCode of [500, 503]) {
    it(`preserves passing tests when status lookup returns ${waitStatusCode}`, async () => {
      await withApiServer(
        async ({ apiUrl }) => {
          let cwd = createWorkspace();
          let port = await getFreePort();

          let result = await runCLI(
            [
              '--no-color',
              '--json',
              'run',
              `node -e ${JSON.stringify('process.exit(0)')}`,
              '--wait',
              '--port',
              String(port),
            ],
            {
              cwd,
              env: {
                VIZZLY_API_URL: apiUrl,
                VIZZLY_TOKEN: 'vzt_test_token',
              },
            }
          );

          assert.strictEqual(
            result.code,
            0,
            `${result.stderr}\n${result.stdout}`
          );
          let payload = parseSingleJson(result.stdout);
          assert.strictEqual(payload.data.status, null);
          assert.strictEqual(payload.data.testsPassed, true);
          assert.strictEqual(payload.data.error.code, 'BUILD_STATUS_FAILED');
          assert.ok(
            payload.data.error.message.includes(String(waitStatusCode))
          );
        },
        { waitStatusCode }
      );
    });
  }

  it('preserves an API-reported failed build and local capture failures together', async () => {
    let fixture = fileURLToPath(
      new URL('../../fixtures/local-capture.js', import.meta.url)
    );
    await withApiServer(
      async ({ apiUrl }) => {
        let cwd = createWorkspace();
        let port = await getFreePort();

        let result = await runCLI(
          [
            '--no-color',
            '--json',
            'run',
            `node "${fixture}" legacy`,
            '--wait',
            '--port',
            String(port),
          ],
          {
            cwd,
            env: {
              VIZZLY_API_URL: apiUrl,
              VIZZLY_TOKEN: 'vzt_test_token',
            },
          }
        );

        assert.strictEqual(result.code, 1);
        let payload = parseSingleJson(result.stdout);
        assert.strictEqual(payload.data.status, 'failed');
        assert.strictEqual(payload.data.testsPassed, true);
        assert.strictEqual(payload.data.error.code, 'BUILD_FAILED');
        assert.equal(payload.data.captureWarning.rejected, 2);
        assert.match(
          payload.data.error.message,
          /comparison processing failed/
        );
      },
      { waitBuildState: 'failed' }
    );
  });

  it('runs the user test suite with Vizzly disabled when the API rejects the request', async () => {
    await withApiServer(
      async ({ apiUrl }) => {
        let cwd = createWorkspace();
        let command = [
          "console.error('user tests ran');",
          "process.exit(process.env.VIZZLY_ENABLED === 'false' ? 0 : 9);",
        ].join(' ');

        let result = await runCLI(
          ['--no-color', 'run', `node -e ${JSON.stringify(command)}`],
          {
            cwd,
            env: {
              VIZZLY_API_URL: apiUrl,
              VIZZLY_TOKEN: 'vzt_test_token',
            },
          }
        );

        assert.strictEqual(result.code, 0);
        assert.match(result.stderr, /Running tests without visual testing/);
        assert.match(result.stderr, /user tests ran/);
        assert.doesNotMatch(result.stderr, /Cloudflare Tunnel error/);
      },
      { buildCreationStatus: 401 }
    );
  });

  it('keeps JSON output parseable when Vizzly is unavailable', async () => {
    await withApiServer(
      async ({ apiUrl }) => {
        let cwd = createWorkspace();
        let command = [
          "console.error('user tests ran');",
          "process.exit(process.env.VIZZLY_ENABLED === 'false' ? 0 : 9);",
        ].join(' ');

        let result = await runCLI(
          ['--no-color', '--json', 'run', `node -e ${JSON.stringify(command)}`],
          {
            cwd,
            env: {
              VIZZLY_API_URL: apiUrl,
              VIZZLY_TOKEN: 'vzt_test_token',
            },
          }
        );

        assert.strictEqual(result.code, 0);
        assert.match(result.stderr, /Running tests without visual testing/);
        assert.match(result.stderr, /user tests ran/);

        let payload = parseSingleJson(result.stdout);
        assert.strictEqual(payload.data.status, 'completed');
        assert.strictEqual(payload.data.exitCode, 0);
      },
      { buildCreationStatus: 503 }
    );
  });

  it('keeps --json failures parseable when the child command prints output', async () => {
    let cwd = createWorkspace();
    let command = [
      "console.log('child stdout noise');",
      "console.error('child stderr noise');",
      'process.exit(7);',
    ].join(' ');

    let result = await runCLI(
      [
        '--no-color',
        '--json',
        'run',
        `node -e ${JSON.stringify(command)}`,
        '--allow-no-token',
      ],
      { cwd }
    );

    assert.strictEqual(result.code, 7);
    assert.match(result.stderr, /child stdout noise/);
    assert.match(result.stderr, /child stderr noise/);

    let payload = parseSingleJson(result.stdout);
    assert.strictEqual(payload.status, 'data');
    assert.strictEqual(payload.data.status, 'failed');
    assert.strictEqual(payload.data.exitCode, 7);
  });

  it('keeps failure details visible in normal terminal output', async () => {
    let cwd = createWorkspace();
    let command = [
      "console.error('child failure details');",
      'process.exit(7);',
    ].join(' ');

    let result = await runCLI(
      [
        '--no-color',
        'run',
        `node -e ${JSON.stringify(command)}`,
        '--allow-no-token',
      ],
      { cwd }
    );

    assert.strictEqual(result.code, 7);
    assert.match(result.stderr, /child failure details/);
    assert.match(result.stderr, /Test command exited with code 7/);
    assert.match(result.stderr, /Test run failed/);
  });
});
