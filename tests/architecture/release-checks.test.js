import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  checkReleaseRun,
  readReleaseNotes,
} from '../../scripts/release-checks.js';

test('release checks require successful push runs on this exact main commit', () => {
  let run = {
    head_sha: 'abc',
    head_branch: 'main',
    event: 'push',
    status: 'completed',
    conclusion: 'success',
  };
  checkReleaseRun('sdk-e2e.yml', run, 'abc');
  for (let other of [
    undefined,
    { ...run, head_sha: 'old' },
    { ...run, event: 'pull_request' },
    { ...run, head_branch: 'feature' },
    { ...run, status: 'in_progress' },
    ...['failure', 'skipped', 'cancelled'].map(conclusion => ({
      ...run,
      conclusion,
    })),
  ]) {
    assert.throws(
      () => checkReleaseRun('sdk-e2e.yml', other, 'abc'),
      /sdk-e2e.yml/
    );
  }
});

test('release notes keep nested headings and stop at the previous release', () => {
  let notes =
    '## What changed\n\nRestart the runner.\n\n[Full changelog](https://github.com/vizzly-testing/cli/compare/v1.0.0...v1.1.0-beta.0)';
  let entry =
    '# Changelog\n\n## [1.1.0-beta.0] - 2027-01-05\n\n' +
    notes +
    '\n\n## [1.0.0] - 2027-01-04\n\nOld text';
  assert.deepEqual(readReleaseNotes(entry, 'cli'), {
    version: '1.1.0-beta.0',
    notes,
  });
  assert.throws(() => readReleaseNotes(entry, 'swift'), /swift/);
  for (let prose of [
    '',
    'Release v1.1.0',
    'See the full diff for detailed changes.',
    'TBD',
  ]) {
    assert.throws(
      () =>
        readReleaseNotes(entry.replace('Restart the runner.', prose), 'cli'),
      /explain/
    );
  }
  assert.throws(() => readReleaseNotes('', 'cli'), /changelog/);
});

function check(mode, data, count = 3) {
  let script = fileURLToPath(
    new URL('../../scripts/check-sdk-captures.js', import.meta.url)
  );
  return spawnSync(process.execPath, [script, mode, String(count)], {
    input: JSON.stringify({
      status: 'data',
      data: { status: 'completed', exitCode: 0, ...data },
    }),
    encoding: 'utf8',
  });
}

test('repeated local captures count even when they share a comparison', () => {
  let capture = { setup: 'ready', accepted: 3, rejected: 0, errors: 0 };
  let good = check('tdd', { capture, summary: { total: 2 } });
  assert.equal(good.status, 0, good.stderr);
  assert.match(check('tdd', { capture }, 4).stderr, /Expected 4/);
  assert.match(
    check('tdd', { capture: { ...capture, accepted: 0 } }).stderr,
    /received 0/
  );
  assert.notEqual(
    check('tdd', { capture: { ...capture, rejected: 1 } }).status,
    0
  );
  assert.notEqual(
    check('tdd', { capture, captureWarning: { message: 'incomplete' } }).status,
    0
  );
});

test('cloud runs account for uploaded and reused screenshots even when the test command exits zero', () => {
  let uploads = { uploaded: 1, reused: 2, total: 3, failed: 0 };
  let good = { screenshotsCaptured: 3, uploads };
  let result = check('cloud', good);
  assert.equal(result.status, 0, result.stderr);
  for (let invalid of [
    { status: 'incomplete' },
    { exitCode: 1 },
    { screenshotsCaptured: 4 },
    { uploads: null },
    { uploads: { ...uploads, failed: 1 } },
    { uploads: { ...uploads, reused: 1 } },
  ]) {
    assert.notEqual(check('cloud', { ...good, ...invalid }).status, 0);
  }
});

test('the final publishing check stops stale dispatches and missing or mismatched notes', {
  skip: process.platform === 'win32',
}, t => {
  let cwd = mkdtempSync(join(tmpdir(), 'vizzly-release-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  let git = (...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  git('remote', 'add', 'origin', cwd);
  let commit = () =>
    git(
      '-c',
      'user.name=Release Test',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '--allow-empty',
      '-qm',
      'fixture'
    );
  commit();
  let sha = git('rev-parse', 'HEAD');
  let guard = fileURLToPath(
    new URL('../../scripts/verify-publication.sh', import.meta.url)
  );
  function checkRelease(overrides) {
    return spawnSync('bash', [guard], {
      cwd,
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        GITHUB_SHA: sha,
        VERSION: '1.0.0',
        REVIEWED_VERSION: '1.0.0',
        HAS_NOTES: 'true',
        ...overrides,
      },
    });
  }
  let ready = checkRelease();
  assert.equal(ready.status, 0, ready.stderr);
  assert.equal(checkRelease({ HAS_NOTES: 'false' }).status, 1);
  assert.equal(checkRelease({ REVIEWED_VERSION: '1.0.1' }).status, 1);
  commit();
  let stale = checkRelease();
  assert.equal(stale.status, 1);
  assert.match(stale.stdout, /Main changed/);
});
