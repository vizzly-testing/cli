import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, it } from 'node:test';
import { createHttpServer } from '../../adapters/http/http-server.js';
import { createConfigService } from './config.service.js';

async function startSettingsServer(
  t,
  project,
  configService = createConfigService({ workingDir: project })
) {
  let server = createHttpServer(0, null, {
    configService,
    workingDir: project,
  });
  await server.start();
  t.after(() => server.stop());
  let { port } = server.getServer().address();

  return async (path = '', body) => {
    let response = await fetch(
      `http://127.0.0.1:${port}/api/config${path}`,
      body === undefined
        ? undefined
        : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: body instanceof ReadableStream ? body : JSON.stringify(body),
            duplex: 'half',
          }
    );
    return { status: response.status, body: await response.json() };
  };
}

describe('dashboard settings API', () => {
  let project;
  let home;

  beforeEach(async t => {
    project = await mkdtemp(join(tmpdir(), 'vizzly-settings-'));
    home = join(project, 'home');
    await mkdir(home);
    let originalEnv = {};
    for (let key of [
      'VIZZLY_HOME',
      'VIZZLY_THRESHOLD',
      'VIZZLY_MIN_CLUSTER_SIZE',
      'VIZZLY_PORT',
      'VIZZLY_SETTINGS_TEST_TOKEN',
    ]) {
      originalEnv[key] = process.env[key];
      delete process.env[key];
    }
    process.env.VIZZLY_HOME = home;
    t.after(async () => {
      for (let [key, value] of Object.entries(originalEnv)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      await rm(project, { recursive: true, force: true });
    });
  });

  it('counts streamed bytes and leaves saved settings alone when over the limit', async t => {
    let request = await startSettingsServer(t, project);
    function settings(threshold, size) {
      let data = Buffer.from(JSON.stringify({ comparison: { threshold } }));
      return new ReadableStream({
        start(controller) {
          controller.enqueue(data);
          controller.enqueue(Buffer.alloc(size - data.length, 32));
          controller.close();
        },
      });
    }
    let limit = 1024 * 1024;
    assert.equal((await request('/project', settings(3, limit))).status, 200);
    assert.deepEqual(await request('/project', settings(8, limit + 1)), {
      status: 413,
      body: { error: 'Request body is too large' },
    });
    assert.equal(
      (await request('/project')).body.config.comparison.threshold,
      3
    );
  });

  it('rejects oversized requests and updates outside the dashboard fields', async t => {
    let request = await startSettingsServer(t, project);
    for (let scope of ['/project', '/global']) {
      for (let body of [
        { plugins: ['fixture'] },
        { apiUrl: 'https://example.test' },
        { server: { port: 70000 } },
        { comparison: { threshold: 2, unknown: true } },
        { build: { name: {} } },
      ])
        assert.equal((await request(scope, body)).status, 400);
      assert.equal(
        (await request(scope, { build: { name: 'a'.repeat(1024 * 1024) } }))
          .status,
        413
      );
    }
    await assert.rejects(readFile(join(project, '.vizzlyrc.json')), {
      code: 'ENOENT',
    });
    await assert.rejects(readFile(join(home, 'config.json')), {
      code: 'ENOENT',
    });
  });

  it('returns just the typed settings from merged, project, and global config', async t => {
    let projectConfig = {
      apiKey: 'project-credential',
      comparison: { threshold: 4, privateKey: 'comparison-credential' },
      plugin: { serviceCredential: 'plugin-credential' },
      build: { name: { contents: 'name-credential' } },
    };
    let globalConfig = {
      token: 'login-credential',
      settings: {
        server: { port: 3000, timeout: 45000, privateKey: 'server-credential' },
        arbitrary: { password: 'global-credential' },
      },
    };
    await writeFile(
      join(project, '.vizzlyrc.json'),
      JSON.stringify(projectConfig)
    );
    await writeFile(join(home, 'config.json'), JSON.stringify(globalConfig));
    let request = await startSettingsServer(t, project);

    let merged = await request();
    assert.equal(merged.status, 200);
    assert.deepEqual(merged.body, {
      config: {
        comparison: { threshold: 4, minClusterSize: 2 },
        server: { port: 3000, timeout: 45000 },
        build: { environment: 'test' },
        tdd: { openReport: false },
      },
      sources: { comparison: 'project', server: 'global', build: 'project' },
      projectConfigWritable: true,
    });

    let scoped = await request('/project');
    assert.equal(scoped.status, 200);
    assert.deepEqual(scoped.body.config, { comparison: { threshold: 4 } });

    let global = await request('/global');
    assert.equal(global.status, 200);
    assert.deepEqual(global.body.config, {
      server: { port: 3000, timeout: 45000 },
    });
  });

  it('saves the Vizzly section without replacing package metadata or existing credentials', async t => {
    let filename = join(project, 'package.json');
    let manifest = {
      name: 'example-app',
      scripts: { test: 'node --test' },
      dependencies: { example: '^1.0.0' },
      vizzly: {
        apiKey: 'project-credential',
        comparison: { threshold: 4 },
        plugin: { serviceCredential: 'plugin-credential' },
      },
    };
    await writeFile(filename, JSON.stringify(manifest));
    let request = await startSettingsServer(t, project);

    let update = await request('/project', { comparison: { threshold: 7 } });
    assert.deepEqual(update, {
      status: 200,
      body: { success: true, path: filename },
    });
    let saved = JSON.parse(await readFile(filename, 'utf8'));
    assert.deepEqual(saved, {
      ...manifest,
      vizzly: { ...manifest.vizzly, comparison: { threshold: 7 } },
    });
    assert.deepEqual((await request('/project')).body.config, {
      comparison: { threshold: 7 },
    });
  });

  it('creates data config for a new project and keeps subsequent saves editable', async t => {
    let request = await startSettingsServer(t, project);
    let initial = await request();
    assert.equal(initial.status, 200);
    assert.equal(initial.body.projectConfigWritable, true);

    let first = await request('/project', { comparison: { threshold: 5 } });
    let responses = await Promise.all([
      request('/project', { tdd: { openReport: true } }),
      request('/project', { server: { port: 3000 } }),
    ]);
    let filename = join(project, '.vizzlyrc.json');
    assert.equal(first.status, 200);
    for (let response of responses) {
      assert.deepEqual(response, {
        status: 200,
        body: { success: true, path: filename },
      });
    }
    assert.deepEqual(JSON.parse(await readFile(filename, 'utf8')), {
      comparison: { threshold: 5 },
      tdd: { openReport: true },
      server: { port: 3000 },
    });
  });

  it('reads and saves the explicitly selected config without changing the default file', async t => {
    let defaultPath = join(project, '.vizzlyrc.json');
    let selected = join(project, 'capture.json');
    let initialDefault = JSON.stringify({ comparison: { threshold: 2 } });
    await writeFile(defaultPath, initialDefault);
    await writeFile(selected, JSON.stringify({ comparison: { threshold: 4 } }));
    let request = await startSettingsServer(
      t,
      project,
      createConfigService({ workingDir: project, configPath: 'capture.json' })
    );

    assert.equal((await request()).body.config.comparison.threshold, 4);
    let saved = await request('/project', { comparison: { threshold: 8 } });
    assert.deepEqual(saved, {
      status: 200,
      body: { success: true, path: selected },
    });
    assert.equal((await request()).body.config.comparison.threshold, 8);
    assert.equal(await readFile(defaultPath, 'utf8'), initialDefault);

    await rm(selected);
    assert.equal((await request()).body.projectConfigWritable, false);
    assert.equal(
      (await request('/project', { comparison: { threshold: 9 } })).status,
      409
    );
    assert.equal(await readFile(defaultPath, 'utf8'), initialDefault);
  });

  it('marks executable config read-only and leaves its source and environment values off disk', async t => {
    let filename = join(project, 'vizzly.config.js');
    let marker = join(project, 'config-loaded');
    let source = [
      "import { writeFileSync } from 'node:fs';",
      "writeFileSync(new URL('./config-loaded', import.meta.url), 'loaded');",
      'export default {',
      '  apiKey: process.env.VIZZLY_SETTINGS_TEST_TOKEN,',
      '  comparison: { threshold: 4 },',
      '};',
    ].join('\n');
    process.env.VIZZLY_SETTINGS_TEST_TOKEN = 'private-fixture-value';
    await writeFile(filename, source);
    let request = await startSettingsServer(t, project);

    let update = await request('/project', { comparison: { threshold: 7 } });
    assert.deepEqual(update, {
      status: 409,
      body: {
        error:
          'Edit the project config file directly to change these settings.',
      },
    });
    await assert.rejects(readFile(marker), { code: 'ENOENT' });
    assert.equal(await readFile(filename, 'utf8'), source);
    await assert.rejects(readFile(join(project, '.vizzlyrc.json')), {
      code: 'ENOENT',
    });

    let settings = await request();
    assert.equal(settings.status, 200);
    assert.equal(settings.body.projectConfigWritable, false);
    assert.equal(settings.body.config.comparison.threshold, 4);
    assert.ok(!JSON.stringify(settings.body).includes('private-fixture-value'));
  });

  it('returns stable messages when project settings cannot be read or saved', async t => {
    let filename = join(project, '.vizzlyrc.json');
    let invalidConfig = '{ private-fixture-value }';
    await writeFile(filename, invalidConfig);
    let request = await startSettingsServer(t, project);

    assert.deepEqual(await request('/project'), {
      status: 500,
      body: { error: 'Could not load project settings.' },
    });
    assert.deepEqual(await request(), {
      status: 500,
      body: { error: 'Could not load settings.' },
    });
    assert.deepEqual(
      await request('/project', { comparison: { threshold: 7 } }),
      {
        status: 500,
        body: { error: 'Could not save project settings.' },
      }
    );
    assert.equal(await readFile(filename, 'utf8'), invalidConfig);
  });

  it('validates settings without modifying global configuration', async t => {
    let filename = join(home, 'config.json');
    let config = {
      token: 'login-credential',
      settings: { server: { port: 3000 } },
    };
    await writeFile(filename, JSON.stringify(config));
    let request = await startSettingsServer(t, project);

    let invalid = await request('/validate', { server: { port: 100000 } });
    assert.equal(invalid.status, 200);
    assert.equal(invalid.body.valid, false);
    assert.ok(invalid.body.errors.some(error => error.includes('server.port')));
    assert.deepEqual(JSON.parse(await readFile(filename, 'utf8')), config);

    let update = await request('/global', { server: { port: 4000 } });
    assert.deepEqual(update, { status: 200, body: { success: true } });
    assert.deepEqual(JSON.parse(await readFile(filename, 'utf8')), {
      token: 'login-credential',
      settings: { server: { port: 4000 } },
    });
  });

  it('reports unavailable settings when the local server has no settings service', async t => {
    let request = await startSettingsServer(t, project, null);
    let response = await request();
    assert.equal(response.status, 503);
    assert.match(response.body.error, /not available/);
  });
});
