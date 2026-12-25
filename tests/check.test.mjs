// wag new and wag check: every starter is a deck with nothing out of place, and a deck with
// something out of place is told so.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { hasBrowser, repo, scratch, tidy } from './helpers.mjs';

const skip = hasBrowser ? false : 'no Chromium found: set WAG_TEST_BROWSER to one';
const run = (script, args, decks, cwd) =>
  new Promise((done) => {
    const env = { ...process.env, WAG_DECKS: decks, ...(process.env.WAG_TEST_BROWSER ? { WAG_BROWSER: process.env.WAG_TEST_BROWSER } : {}) };
    execFile(process.execPath, [join(repo, 'scripts', script), ...args], { env, cwd, timeout: 90000 }, (error, stdout, stderr) => done({ code: error?.killed ? 124 : error?.code ?? 0, out: error?.killed ? 'Timed out after 90 seconds' : stdout + stderr }));
  });

test('a failed check leaves the existing output directory intact', async (t) => {
  const dir = scratch('check-existing');
  t.after(tidy);
  mkdirSync(join(dir, 'work'));
  writeFileSync(join(dir, 'work/notes'), 'keep');
  writeFileSync(join(dir, '01.jpg'), 'original');
  writeFileSync(join(dir, 'broken.ts'), 'throw new Error("unavailable")');
  const checked = await run('check.mjs', ['broken', '--out', dir], dir, dir);
  assert.equal(checked.code, 1, checked.out);
  assert.equal(readFileSync(join(dir, 'work/notes'), 'utf8'), 'keep');
  assert.equal(readFileSync(join(dir, '01.jpg'), 'utf8'), 'original');
});

test('a new report replaces its pictures and removes only its own stale slides', { skip }, async (t) => {
  const dir = scratch('check-replace');
  t.after(tidy);
  const out = join(dir, 'report');
  mkdirSync(out);
  writeFileSync(join(dir, 'short.ts'), `import { deck, slide } from 'wag';
export default deck({}, [slide({}, [])]);`);
  for (const file of ['01.jpg', '02.jpg', '03.jpg', 'sheet.jpg']) writeFileSync(join(out, file), 'original');
  writeFileSync(join(out, 'report.json'), JSON.stringify({
    deck: 'short', sheet: join(out, 'sheet.jpg'),
    slides: ['01.jpg', '02.jpg'].map((file) => ({ picture: join(out, file) })),
  }));
  const checked = await run('check.mjs', ['short', '--out', out], dir, dir);
  assert.equal(checked.code, 0, checked.out);
  assert.equal(JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')).slides.length, 1);
  assert.ok(readFileSync(join(out, '01.jpg')).length > 100);
  assert.equal(existsSync(join(out, '02.jpg')), false);
  assert.equal(readFileSync(join(out, '03.jpg'), 'utf8'), 'original');
});

describe('starters and the check', { skip }, () => {
  after(tidy);

  const starters = [['slides', 'wide'], ['ad', 'wide'], ['ad', 'square'], ['ad', 'tall'], ['product-demo', 'wide'], ['product-demo', 'tall'], ['training', 'wide'], ['tutorial', 'wide'], ['walkthrough', 'wide']];
  for (const [kind, format] of starters) {
    test(`a new ${kind} deck (${format}) has nothing out of place, and a picture of every slide`, async () => {
      const dir = scratch(`new-${kind}-${format}`);
      const made = await run('new.mjs', ['my-deck', '--kind', kind, '--format', format], dir, dir);
      assert.equal(made.code, 0, made.out);
      if (kind === 'tutorial' || kind === 'training') {
        assert.match(readFileSync(join(dir, 'my-deck.ts'), 'utf8'), /preset: 'subtle'/);
      }
      if (kind === 'product-demo') {
        const assets = await run('make.mjs', ['my-deck'], dir, dir);
        assert.equal(assets.code, 0, assets.out);
        assert.ok(existsSync(join(dir, 'public/my-deck/wag.json')));
      }
      const checked = await run('check.mjs', ['my-deck', '--out', join(dir, 'wag-check/my-deck')], dir, dir);
      assert.equal(checked.code, 0, checked.out);
      assert.match(checked.out, /Nothing out of place/);
      const report = JSON.parse(readFileSync(join(dir, 'wag-check/my-deck/report.json'), 'utf8'));
      assert.ok(report.slides.length >= 3 && report.slides.every((slide) => existsSync(slide.picture)));
      assert.ok(existsSync(report.sheet));
    });
  }

  test('text too big for its box is a problem; text off the canvas, over other text or too faint is a warning', async () => {
    const dir = scratch('check-bad');
    mkdirSync(join(dir, 'decks'));
    writeFileSync(join(dir, 'decks/bad.ts'), `import { box, dark, deck, look, slide, text } from 'wag';
const t = dark;
export default deck({ ...look(t) }, [slide({ title: 'Broken' }, [
  text('A heading that is far too long for the little box it was given to sit in', { x: 80, y: 80, w: 400, h: 60, fontSize: 52, color: t.ink }),
  text('Fine text', { x: 80, y: 400, w: 400, h: 40, fontSize: 24, color: t.ink }),
  text('On top of it', { x: 90, y: 404, w: 400, h: 40, fontSize: 24, color: t.dim }),
  text('Too faint to read', { x: 80, y: 500, w: 400, h: 30, fontSize: 18, color: '#1a1826' }),
  box({ x: 1100, y: 600, w: 300, h: 80, fill: t.panel, text: 'Off the edge', color: t.ink }),
])]);
`);
    const { code, out } = await run('check.mjs', ['bad'], join(dir, 'decks'), dir);
    assert.equal(code, 1);
    assert.match(out, /problem .*"A heading that is far too long.*taller than its box/);
    assert.match(out, /warning .*"On top of it" lies over "Fine text"/);
    assert.match(out, /warning .*"Too faint to read" is hard to read/);
    assert.match(out, /warning .*"Off the edge" runs 120 px off the canvas/);
  });

  test('words inside a piece are looked at too: cut off is a problem, out of its box a warning, and words that pass by are left be', async () => {
    const dir = scratch('check-pieces');
    mkdirSync(join(dir, 'decks'));
    writeFileSync(join(dir, 'decks/pieces.ts'), `import { code, dark, deck, look, slide, stat, ticker, wordmark } from 'wag';
const t = dark;
export default deck({ ...look(t) }, [slide({ title: 'Pieces' }, [
  stat(1284567, { x: 80, y: 60, w: 170, h: 200, pad: 10, bright: true, label: 'Sold', theme: t }),
  stat(42, { x: 300, y: 60, w: 300, h: 200, pad: 10, bright: true, label: 'Kept', theme: t }),
  wordmark({ x: 80, y: 320, w: 200, h: 200, size: 190, theme: t, still: true }),
  code('const line = "far too long to fit inside a window as narrow as this one is";', { x: 700, y: 60, w: 320, h: 160, theme: t, still: true }),
  ticker(['Words', 'that', 'pass', 'by', 'and', 'run', 'past', 'the', 'edge'], { x: 0, y: 640, w: 1280, h: 44, theme: t }),
])]);
`);
    const { code, out } = await run('check.mjs', ['pieces', '--out', join(dir, 'wag-check')], join(dir, 'decks'), dir);
    assert.equal(code, 1, out);
    assert.match(out, /problem .*"1,284,567" is cut off inside its piece/);
    assert.match(out, /problem .*"const line = .*is cut off inside its piece/);
    assert.match(out, /warning .*"wag" runs \d+ px out of its piece's box/);
    assert.doesNotMatch(out, /"42"|"Kept"|"Sold"|Words/);
    assert.match(out, /2 problems, 1 warning\./);
  });
});

test('only the small resolved callout warns at phone width', { skip }, async () => {
  const dir = scratch('check-callout');
  try {
    writeFileSync(join(dir, 'detail.ts'), `import { deck, shot } from 'wag';
export default deck({}, [shot('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"/>',
  { title: 'Detail', size: [800,500], callouts: [
    { at: [120,110,200,50], detail: true, label: 'Small', textPx: 10 },
    { at: [120,210,200,50], detail: true, label: 'Large', textPx: 30 },
  ] })]);`);
    const checked = await run('check.mjs', ['detail'], dir, dir);
    assert.equal(checked.code, 0, checked.out);
    assert.equal(checked.out.match(/callout text/g)?.length, 1, checked.out);
  } finally { await tidy(); }
});

test('CTA check accounts for entrance time and the planner protects ctaHold', { skip }, async () => {
  const dir = scratch('check-cta');
  try {
    writeFileSync(join(dir, 'end.ts'), `import { deck, slide, ctaHold } from 'wag';
export default deck({video:{hold:1,tail:0}}, [
  slide({ title: 'Short', ctaAfter: 0.4 }, []),
  slide({ title: 'Protected', ...ctaHold(0.4, 0.1) }, []),
]);`);
    const checked = await run('check.mjs', ['end'], dir, dir);
    assert.equal(checked.code, 0, checked.out);
    assert.equal(checked.out.match(/CTA has/g)?.length, 1, checked.out);
    assert.match(checked.out, /0.60s fully visible/);
  } finally { await tidy(); }
});

test('check reports broken media on the slide that uses it', { skip, timeout: 60000 }, async (t) => {
  t.after(tidy);
  const dir = scratch('check-media');
  mkdirSync(join(dir, 'public'));
  writeFileSync(join(dir, 'public/bad.mp4'), 'no video');
  writeFileSync(join(dir, 'media.ts'), `import { deck, slide, image, video } from 'wag';
const frame = { x: 0, y: 0, w: 100, h: 100 };
export default deck({}, [
  slide({ hidden: true }, [image('/hidden.png', frame)]),
  slide({ title: 'Photo' }, [image('/missing.png', frame)]),
  slide({ title: 'Film' }, [video('/bad.mp4', frame)]),
]);`);
  const out = join(dir, 'report');
  const checked = await run('check.mjs', ['media', '--strict', '--out', out], dir, dir);
  assert.equal(checked.code, 1, checked.out);
  const { found } = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'));
  const problems = found.filter((item) => item.level === 'problem');
  assert.equal(problems.length, 2, checked.out);
  assert.ok(problems.some((p) => p.slide === 1 && p.what.includes('/missing.png')));
  assert.ok(problems.some((p) => p.slide === 2 && p.what.includes('/bad.mp4')));
});

test('contrast uses a painted panel even when it ignores the pointer', { skip }, async (t) => {
  t.after(tidy);
  const dir = scratch('check-panels');
  writeFileSync(join(dir, 'panels.ts'), `import { box, deck, slide, text } from 'wag';
export default deck({ bg: '#000000' }, [slide({}, [
  box({ x: 50, y: 50, w: 600, h: 240, fill: '#ffffff' }),
  text('Lost on white', { x: 80, y: 80, w: 420, h: 64, fontSize: 32, color: '#ffffff' }),
  text('Clear on white', { x: 80, y: 180, w: 420, h: 64, fontSize: 32, color: '#000000' }),
])]);`);
  const result = await run('check.mjs', ['panels', '--strict', '--out', join(dir, 'report')], dir, dir);
  assert.equal(result.code, 1, result.out);
  assert.match(result.out, /"Lost on white" is hard to read/);
  assert.doesNotMatch(result.out, /"Clear on white" is hard to read/);
});
