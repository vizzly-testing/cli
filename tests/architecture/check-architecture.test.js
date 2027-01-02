import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

let root = fileURLToPath(new URL('../../', import.meta.url));
let checker = await readFile(
  new URL('../../scripts/check-architecture.js', import.meta.url),
  'utf8'
);

async function checkFixture(t, files) {
  let directory = await mkdtemp(join(tmpdir(), 'vizzly-architecture-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await symlink(
    join(root, 'node_modules'),
    join(directory, 'node_modules'),
    'dir'
  );
  for (let [filename, source] of Object.entries({
    'package.json': '{"type":"module"}',
    'scripts/check-architecture.js': checker,
    ...files,
  })) {
    let target = join(directory, filename);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, source);
  }
  return spawnSync(
    process.execPath,
    [join(directory, 'scripts/check-architecture.js')],
    { encoding: 'utf8' }
  );
}

test('domain contracts can compose pure helpers and the reporter can consume its explicit shared contract', async t => {
  let result = await checkFixture(t, {
    'src/shared/math.js': 'export let add = (a, b) => a + b;',
    'src/domains/example/example.normalizers.js':
      "import { add } from '../../shared/math.js'; export let normalize = value => add(value, 1);",
    'src/domains/reports/report.normalizers.js':
      'export let normalize = value => value;',
    'src/reporter/src/view.js':
      "import { normalize } from '../../domains/reports/report.normalizers.js'; export let view = normalize({});",
    'tests/packed-client.js':
      "import { add } from '../dist/shared/math.js'; export let value = add(1, 2);",
    'src/reporter/src/view.test.js':
      "import { readFile } from 'node:fs/promises';",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Architecture checks passed/);
});

test('the architecture command rejects hidden I/O, operation imports and browser boundary violations', async t => {
  for (let [files, diagnostic] of [
    [
      { 'tests/missing-client.js': "import '../dist/shared/missing.js';" },
      /missing .*dist\/shared\/missing.js/,
    ],
    [
      {
        'src/shared/compiled-domain.js':
          "import '../../dist/domains/example/example.service.js';",
        'src/domains/example/example.service.js': 'export let run = () => {};',
      },
      /shared capabilities must not depend on src\/domains/,
    ],
    [
      {
        'src/shared/host.js': "import '../adapters/http/host.js';",
        'src/adapters/http/host.js': 'export let start = () => {};',
      },
      /shared capabilities must not depend on src\/adapters/,
    ],
    [
      { 'src/services/example.js': 'export let example = true;' },
      /use domains, adapters, or shared capabilities/,
    ],
    [
      { 'src/types/example.d.ts': 'export declare let example: boolean;' },
      /use domains, adapters, or shared capabilities/,
    ],
    [
      {
        'src/shared/build.js': "import '../reporter/vite.config.js';",
        'src/reporter/vite.config.js': 'export default {};',
      },
      /shared capabilities must not depend on src\/reporter/,
    ],
    [
      {
        'src/domains/example/example.normalizers.js':
          "import { request } from '../../shared/fetch-utils.js'; export let normalize = request;",
        'src/shared/fetch-utils.js': 'export let request = url => fetch(url);',
      },
      /pure contract depends on I\/O or operations:.*fetch-utils.js -> fetch/,
    ],
    [
      {
        'src/domains/example/example.normalizers.js':
          "import { read } from '../../shared/files.js'; export let normalize = read;",
        'src/shared/files.js':
          "import { readFile } from 'fs/promises'; export let read = readFile;",
      },
      /pure contract depends on I\/O or operations:.*files.js -> fs\/promises/,
    ],
    [
      {
        'src/domains/example/example.validations.js':
          "import { perform } from './example.service.js'; export let validate = perform;",
        'src/domains/example/example.service.js':
          'export let perform = value => value;',
      },
      /pure contract depends on I\/O or operations:.*example.service.js/,
    ],
    [
      { 'src/reporter/src/view.js': "await import('node:fs');" },
      /browser code imports node:fs/,
    ],
    [
      {
        'src/shared/example.js': "import './example.test.js';",
        'src/shared/example.test.js': 'export let fixture = true;',
      },
      /production code must not import/,
    ],
  ]) {
    let result = await checkFixture(t, files);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, diagnostic);
  }
});

test('product code uses named reads and the checked artifact writer', async t => {
  let good = await checkFixture(t, {
    'src/shared/artifact-files.js':
      "import { writeFileSync } from 'node:fs'; export let save = writeFileSync;",
    'src/domains/example/save.js':
      "import { readFile as read } from 'fs/promises'; import { save } from '../../shared/artifact-files.js';",
    'src/domains/example/save.test.js':
      "import { writeFile } from 'node:fs/promises';",
  });
  assert.equal(good.status, 0, good.stderr);

  let files = {
    'src/domains/example/save.js':
      "import { writeFileSync as save } from 'node:fs';",
    'src/adapters/example.js': "import * as fs from 'fs/promises';",
    'src/shared/raw.js': "export { appendFile } from 'node:fs/promises';",
    'src/shared/default.js': "import fs from 'fs';",
    'src/shared/load.js': "await import('node:fs');",
    'src/shared/require.js': "let fs = require('fs');",
    'src/domains/reports/report.service.js':
      "import { unlink } from 'node:fs/promises';",
  };
  let bad = await checkFixture(t, files);
  assert.equal(bad.status, 1);
  for (let file of Object.keys(files)) {
    assert.ok(
      bad.stderr.includes(`${file}: direct filesystem access`),
      bad.stderr
    );
  }
  assert.match(bad.stderr, /writeFileSync.*artifact-files/);
});
