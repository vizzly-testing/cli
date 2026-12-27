import assert from 'node:assert/strict';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runCLI } from '../../helpers/cli-runner.js';
import {
  runTerminal,
  terminalFixture,
  terminalTest,
} from '../../helpers/terminal-runner.js';

test('static-site dry run reads local pages and data settings without startup side effects', async t => {
  let cwd = await mkdtemp(join(tmpdir(), 'vizzly-static-site-plan-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  let assets = join(cwd, 'dist');
  await mkdir(assets);
  await writeFile(join(assets, 'index.html'), '<h1>Home</h1>');
  await writeFile(join(assets, 'about.html'), '<h1>About</h1>');
  await writeFile(
    join(assets, 'sitemap.xml'),
    '<sitemapindex><sitemap><loc>https://unrelated.example/missing.xml</loc></sitemap></sitemapindex>'
  );

  let marker = join(cwd, 'startup-side-effect');
  let fixture = `import { appendFileSync } from 'node:fs';
    appendFileSync(${JSON.stringify(marker)}, 'project code');
    export default {};`;
  await writeFile(join(cwd, 'vizzly.config.js'), fixture);
  await writeFile(join(cwd, 'vizzly.static-site.js'), fixture);
  let plugin = join(cwd, 'node_modules', '@vizzly-testing', 'fixture');
  await mkdir(plugin, { recursive: true });
  await writeFile(
    join(plugin, 'package.json'),
    JSON.stringify({
      name: '@vizzly-testing/fixture',
      type: 'module',
      vizzlyPlugin: './index.js',
    })
  );
  await writeFile(join(plugin, 'index.js'), fixture);

  let probe = join(cwd, 'network-probe.js');
  await writeFile(
    probe,
    `import { appendFileSync } from 'node:fs';
    import { Socket } from 'node:net';
    function noNetwork() {
      appendFileSync(${JSON.stringify(marker)}, 'network');
      throw new Error('Dry run attempted a network connection');
    }
    Socket.prototype.connect = noNetwork;
    globalThis.fetch = noNetwork;`
  );
  let envFile = join(cwd, '.env');
  await writeFile(envFile, 'VIZZLY_TEST_ENV=fixture\n');
  let options = {
    cwd,
    env: {
      NODE_OPTIONS: `--import=${pathToFileURL(probe).href}`,
      DOTENV_CONFIG_PATH: envFile,
      DOTENV_CONFIG_QUIET: 'false',
    },
  };

  let defaults = await runCLI(['static-site', assets, '--dry-run'], options);
  assert.equal(defaults.code, 0, defaults.stderr);
  assert.match(defaults.stdout, /Found 2 pages/);
  assert.match(defaults.stderr, /skipped executable config/);
  assert.doesNotMatch(defaults.stdout, /injecting env/);

  let config = join(cwd, 'plan.yaml');
  await writeFile(
    config,
    `staticSite:
  include: /about
  viewports:
    - { name: mobile, width: 375, height: 667 }
    - { name: desktop, width: 1280, height: 720 }
plugins:
  - '@vizzly-testing/fixture'
`
  );
  let planned = await runCLI(
    ['-vc', config, 'static-site', assets, '--dry-run'],
    options
  );
  assert.equal(planned.code, 0, planned.stderr);
  assert.match(planned.stdout, /Found 1 pages/);
  assert.match(planned.stdout, /\/about/);
  assert.match(planned.stdout, /Would capture 2 screenshots/);

  let rejected = await runCLI(
    ['static-site', assets, '--dry-run', '--config', 'vizzly.config.js'],
    options
  );
  assert.equal(rejected.code, 1);
  assert.match(rejected.stderr, /requires JSON or YAML/);

  for (let leadingOption of ['--unrecognized', '--config']) {
    let malformed = await runCLI(
      [leadingOption, 'static-site', assets, '--dry-run'],
      options
    );
    assert.equal(malformed.code, 1);
  }

  assert.ok(!(await readdir(cwd)).includes('startup-side-effect'));
  assert.deepEqual(await readdir(join(cwd, '.vizzly-home')), []);
});

test('static-site planning skips automatically discovered config in a linked directory', async t => {
  let cwd = await mkdtemp(join(tmpdir(), 'vizzly-static-site-local-'));
  let config = await mkdtemp(join(tmpdir(), 'vizzly-static-site-settings-'));
  t.after(async () => {
    await rm(cwd, { recursive: true, force: true });
    await rm(config, { recursive: true, force: true });
  });
  await writeFile(join(cwd, 'index.html'), '<h1>Home</h1>');
  await writeFile(
    join(config, 'vizzlyrc.json'),
    JSON.stringify({ staticSite: { include: '/unused' } })
  );
  await symlink(config, join(cwd, '.config'), 'junction');
  let result = await runCLI(['static-site', cwd, '--dry-run'], { cwd });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /Found 1 pages/);
});

terminalTest(
  'interactive static-site planning leaves update state alone',
  async t => {
    let cwd = await terminalFixture(t);
    let stateDir = join(cwd, 'user-state');
    await mkdir(stateDir);
    let updates = join(stateDir, 'updates.json');
    let original = JSON.stringify({ lastCheckedAt: 0 });
    await writeFile(updates, original);
    await writeFile(join(cwd, 'index.html'), '<h1>Home</h1>');
    let marker = join(cwd, 'update-check-attempted');
    let probe = join(cwd, 'update-probe.js');
    await writeFile(
      probe,
      `import { appendFileSync } from 'node:fs';
      globalThis.fetch = async () => {
        appendFileSync(${JSON.stringify(marker)}, 'fetch');
        return new Response(null, { status: 503 });
      };`
    );

    let entry = fileURLToPath(
      new URL('../../../src/adapters/cli/cli.js', import.meta.url)
    );
    let result = await runTerminal(
      t,
      cwd,
      [],
      { NODE_OPTIONS: `--import=${pathToFileURL(probe).href}` },
      ['static-site', cwd, '--dry-run'],
      entry
    );
    assert.equal(result.code, 0, result.output);
    assert.match(result.output, /Found 1 pages/);
    assert.equal(await readFile(updates, 'utf8'), original);
    assert.ok(!(await readdir(cwd)).includes('update-check-attempted'));
  }
);
