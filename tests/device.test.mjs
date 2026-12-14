import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { findDeck, openStage } from '../scripts/media/stage.mjs';
import { hasBrowser, scratch, tidy } from './helpers.mjs';

test('devices keep media clipped, project the whole frame and follow slide motion', { skip: !hasBrowser }, async t => {
  t.after(tidy);
  const home = scratch('device');
  process.env.WAG_DECKS = home;
  if (process.env.WAG_TEST_BROWSER) process.env.WAG_BROWSER = process.env.WAG_TEST_BROWSER;
  mkdirSync(join(home, 'public'));
  writeFileSync(join(home, 'public/screen.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="200"><rect width="100" height="200"/></svg>');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=blue:s=160x90:d=1', '-c:v', 'libvpx', join(home, 'public/demo.webm')]);
  writeFileSync(join(home, 'stage.ts'), `import { deck, device, slide } from 'wag';
    export default deck({ motion: { type: 'tween', duration: 0.3 } }, [
      slide({ steps: ['turn'], states: { turn: { phone: { tiltY: 18, rotate: 5, w: 120 } } } }, [
        device('/screen.svg', { id: 'phone', preset: 'phone', x: 60, y: 60, w: 100, h: 200, enter: { tiltY: -34 } }),
        device('/screen.svg', { id: 'tablet', preset: 'tablet', x: 260, y: 60, w: 300, h: 225, reflection: 0, fit: 'contain', loop: { tiltX: [2, 2] } }),
        device('/demo.webm', { id: 'laptop', preset: 'laptop', media: 'video', repeat: true, x: 650, y: 60, w: 400, h: 225, perspective: 900 }),
      ]),
    ]);`);
  const stage = await openStage(findDeck('stage'), { size: 360 });
  try {
    const read = id => stage.page.locator('[data-wag="' + id + '"]').evaluate(node => {
      const media = node.querySelector('img,video');
      return {
        transform: node.style.transform, shadow: node.firstElementChild.style.boxShadow,
        reflection: node.lastElementChild.style.opacity, light: node.lastElementChild.style.backgroundPosition,
        width: media.offsetWidth, clip: media.parentElement.style.overflow, fit: media.style.objectFit,
        playing: media.loop && media.muted && media.currentTime > 0,
      };
    });
    const start = await read('phone');
    assert.match(start.transform, /rotateY\(-34deg\)/);
    assert.equal(start.clip, 'hidden');
    assert.ok(start.shadow);
    await stage.page.waitForFunction(() => document.querySelector('video').readyState >= 2, null, { polling: 100 });
    await stage.to(600);
    assert.match((await read('phone')).transform, /rotateY\(-14deg\)/);
    const tablet = await read('tablet');
    assert.equal(tablet.fit, 'contain');
    assert.equal(tablet.reflection, '0');
    assert.match(tablet.transform, /rotateX\(-3deg\)/);
    const laptop = await read('laptop');
    assert.match(laptop.transform, /perspective\(900px\)/);
    assert.equal(laptop.playing, true);
    await stage.next();
    await stage.to(1300);
    const end = await read('phone');
    assert.match(end.transform, /rotate\(5deg\).*rotateY\(18deg\)/);
    assert.equal(end.width, 120);
    assert.notEqual(end.light, start.light);
    assert.deepEqual(stage.errors, []);
  } finally {
    await stage.close();
  }
});
