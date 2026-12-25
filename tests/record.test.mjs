// A recording of a walk, stopped with GIFs asked for.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { bar, browser, built, eventually, guideTab, has, hasBrowser, scratch, serve, session, sleep, tidy } from './helpers.mjs';

const skip = !hasBrowser ? 'no Chromium found: set WAG_TEST_BROWSER to one' : !has('ffmpeg') ? 'ffmpeg is not installed' : false;

describe('a recording', { skip }, () => {
  let s, tab;
  before(async () => {
    const site = await serve(built);
    const there = await browser();
    s = await session({ cdp: there.cdp, app: `${site.origin}/guide`, args: ['--bar', '/app.html'], bridgeArgs: ['--live'] });
    tab = await guideTab(there.context);
  });
  after(tidy);

  test('gives a GIF of the whole recording and one for each step that was played', async () => {
    assert.equal((await s.guide('record', 'start')).ok, true);
    await s.guide('walk', 'start', 'guided');
    await eventually(() => bar(tab), (seen) => /1 of 6/.test(seen?.text ?? ''));
    await sleep(2500);
    await s.guide('walk', 'next');
    await eventually(() => bar(tab), (seen) => /2 of 6/.test(seen?.text ?? ''));
    await sleep(2500);
    const done = await s.guide('record', 'stop', '--gif', '--width', '480');
    assert.equal(done.ok, true);
    assert.match(readFileSync(done.subtitles, 'utf8'), /This deck drives a real page/);
    assert.deepEqual(done.gifs.map((gif) => basename(gif.file)), ['session.gif', '01-step-1-a-deck-that-drives-the-page.gif', '02-step-2-open-the-page.gif']);
    for (const gif of done.gifs) assert.ok(statSync(gif.file).size > 1000, `${gif.file} is empty`);
  });
});

test('a recording includes the made clip that played on the page', { skip, timeout: 60000 }, async (t) => {
  t.after(tidy);
  const decks = scratch('recorded-clip');
  const folder = join(decks, 'lesson');
  mkdirSync(join(folder, 'audio'), { recursive: true });
  execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=f=440:d=1', join(folder, 'audio/line.mp3')], { timeout: 10000 });
  const line = { text: 'The recorded line.', audio: 'line.mp3', seconds: 1 };
  writeFileSync(join(folder, 'walk.json'), JSON.stringify({ deck: 'lesson', title: 'Lesson', steps: [
    { title: 'First', lines: [line], live: { show: [{ go: '/app.html' }] } },
  ] }));
  const site = await serve(built);
  const there = await browser();
  const s = await session({ cdp: there.cdp, app: `${site.origin}/guide`, decks, args: ['--bar', '/app.html'] });
  assert.equal((await s.guide('record', 'start')).ok, true);
  assert.equal((await s.guide('walk', 'start', 'lesson')).ok, true);
  await eventually(() => s.lines(), (lines) => lines.some((l) => l.text === line.text && l.onPage));
  await sleep(1500);
  const done = await s.guide('record', 'stop');
  assert.equal(done.ok, true, done.why);
  assert.match(readFileSync(done.subtitles, 'utf8'), /The recorded line/);
  assert.match(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', done.video], { encoding: 'utf8', timeout: 10000 }), /codec_type=audio/);
});
