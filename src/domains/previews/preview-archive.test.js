import assert from 'node:assert/strict';
import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'node:test';
import { createPreviewZip, scanPreviewFiles } from './preview-archive.js';

it('refuses to archive a selected file that was replaced after scanning', async t => {
  let directory = await mkdtemp(join(tmpdir(), 'vizzly-preview-archive-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let file = join(directory, 'index.html');
  await writeFile(file, '<p>first</p>');

  let { files } = await scanPreviewFiles(directory, {
    excludedDirs: [],
    excludedFiles: [],
  });
  await rename(file, join(directory, 'previous.html'));
  await writeFile(file, '<p>later</p>');

  await assert.rejects(createPreviewZip(files), /Preview files changed/);
});
