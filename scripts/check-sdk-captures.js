import { readFileSync } from 'node:fs';

let [, , mode, count] = process.argv;
let expected = Number(count);
if (
  !['tdd', 'cloud'].includes(mode) ||
  !Number.isSafeInteger(expected) ||
  expected < 1
) {
  throw new Error(
    'Pass tdd or cloud and a positive expected screenshot count.'
  );
}

let { status, data } = JSON.parse(readFileSync(0, 'utf8'));
if (
  status !== 'data' ||
  data?.status !== 'completed' ||
  data.exitCode !== 0 ||
  data.captureWarning
) {
  throw new Error(
    data?.captureWarning?.message ??
      data?.error?.message ??
      `Incomplete ${mode} run (${data?.status ?? status}).`
  );
}

// Repeated names can share a comparison. Count accepted requests instead.
let actual = mode === 'tdd' ? data.capture?.accepted : data.screenshotsCaptured;
if (actual !== expected) {
  throw new Error(
    `Expected ${expected} ${mode} screenshots, received ${actual ?? 'no count'}.`
  );
}
if (mode === 'tdd') {
  let { setup, rejected, errors } = data.capture;
  if (setup !== 'ready' || rejected !== 0 || errors !== 0) {
    throw new Error('Local capture did not complete cleanly.');
  }
} else {
  let { uploaded, reused, failed, total } = data.uploads ?? {};
  if (total !== expected || failed !== 0 || uploaded + reused !== expected) {
    throw new Error(
      `Expected ${expected} cloud screenshots, got ${uploaded} uploaded, ${reused} reused and ${failed} failed.`
    );
  }
}
console.log(`Verified ${actual} ${mode} screenshot${actual === 1 ? '' : 's'}.`);
