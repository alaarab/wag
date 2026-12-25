// Drive the real publication path with a local encoder stand-in. No media or full disk needed.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { assemble } from '../scripts/media/assemble.mjs';

function fixture(t, encoder) {
  const dir = mkdtempSync(join(tmpdir(), 'wag-publish-'));
  const path = process.env.PATH;
  t.after(() => {
    process.env.PATH = path;
    rmSync(dir, { recursive: true, force: true });
  });
  writeFileSync(join(dir, 'ffmpeg'), `#!/bin/sh
for dest in "$@"; do :; done
printf 'new movie' > "$dest" || exit 2
${encoder}
`, { mode: 0o700 });
  process.env.PATH = dir;
  const out = join(dir, 'movie.mp4');
  const captions = join(dir, 'movie.srt');
  writeFileSync(captions, 'previous words');
  const render = () => assemble({
    pictures: { list: 'frames.txt' }, length: 1, out, captions: 'srt',
    lines: [{ at: 0, seconds: 1, text: 'New words.' }],
  }).end();
  const verify = () => {
    assert.equal(readFileSync(captions, 'utf8'), 'previous words');
    assert.deepEqual(readdirSync(dir).sort(), ['ffmpeg', 'movie.mp4', 'movie.srt']);
  };
  return { out, render, verify };
}

test('a write failure after the encoder opens its output preserves both published files', { timeout: 5000 }, async (t) => {
  const { out, render, verify } = fixture(t, 'echo "No space left on device" >&2; exit 1');
  writeFileSync(out, 'previous movie');
  await assert.rejects(render(), /ffmpeg stopped with 1/);
  assert.equal(readFileSync(out, 'utf8'), 'previous movie');
  verify();
});

test('a film that cannot be put in place leaves the last subtitles', { timeout: 5000 }, async (t) => {
  const { out, render, verify } = fixture(t, 'exit 0');
  mkdirSync(out);
  writeFileSync(join(out, 'keep'), 'unrelated');
  await assert.rejects(render(), { code: 'EISDIR' });
  assert.equal(readFileSync(join(out, 'keep'), 'utf8'), 'unrelated');
  verify();
});
