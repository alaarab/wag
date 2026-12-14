import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cameraFrame, follow } from '../src/camera.ts';

test('camera clamps both edges and centers letterboxed sources', () => {
  const frame = (x, y) => cameraFrame([400, 200], [400, 200], [x, y, 20, 20], 2);
  assert.deepEqual(frame(0, 0), { x: 0, y: 0, w: 800, h: 400, k: 2 });
  assert.deepEqual(frame(380, 180), { x: -400, y: -200, w: 800, h: 400, k: 2 });
  assert.equal(frame(190, 90).x, -200);
  assert.equal(cameraFrame([400, 200], [100, 100], [0, 0, 1, 1], 1).x, 100);
});

test('selector in a scaled stage and equivalent source box give the same held frame', () => {
  const layer = {
    clientWidth: 400, clientHeight: 200, parentElement: { style: {} }, style: {},
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 200, height: 100 }),
    querySelector: () => ({ getBoundingClientRect: () => ({ left: 105, top: 65, width: 10, height: 10 }) }),
    animate: (frames, timing) => ({ frames, timing }),
  };
  const { frames, timing } = follow(layer, [{ target: 'b', duration: 1, hold: 1 }, { target: [190, 90, 20, 20], duration: 2 }]);
  assert.equal(timing.duration, 4000);
  assert.equal(frames[2].offset, 0.5);
  assert.equal(frames[1].transform, frames[3].transform);
});

import { pushIn } from '../src/camera.ts';
import { plan } from '../scripts/media/stage.mjs';

test('detail zoom compounds with an inset and reserves a full reading hold', () => {
  const [device, line] = pushIn('.line', { inset: { target: '.phone', zoom: 3 }, hold: 0 });
  assert.equal(device.zoom, 3);
  assert.equal(line.zoom, 3 * 1.55);
  assert.equal(line.hold, 1.2);
  const slide = { steps: ['line'], timing: { line: { minimum: line.duration + line.hold } }, narration: [] };
  const { steps } = plan({ slides: [slide] }, {}, {}, {}, { hold: 0 });
  assert.equal(steps[1].until, 2.81);
});

import { revealRows, outcome } from '../src/camera.ts';

test('status rows precede the outcome pan and the return to overview', () => {
  const delays = [];
  const row = { animate: (_, options) => delays.push(options.delay) };
  const end = revealRows([row, row], 0.1);
  assert.deepEqual(delays.map(Math.round), [100, 680]);
  assert.equal(Math.round(end * 1000), 1000);
  assert.deepEqual(outcome('aside').map(m => [m.zoom, m.duration]), [[1.36, 2.19], [1, 1.84]]);
});

test('subtle moves ease slowly, hold the answer, and allow explicit overrides', () => {
  const layer = {
    clientWidth: 400, clientHeight: 200, parentElement: { style: {} }, style: {},
    getBoundingClientRect: () => ({ width: 400, height: 200 }),
    animate: (frames, timing) => ({ frames, timing }),
  };
  const target = [20, 30, 10, 10];
  const { frames, timing } = follow(layer, [{ target, preset: 'subtle' }]);
  assert.match(frames[1].transform, /scale\(1.15\)/);
  assert.equal(frames[0].easing, 'cubic-bezier(0.4,0,0.2,1)');
  assert.equal(timing.duration, 2400);
  assert.equal(pushIn(target, { preset: 'subtle' })[0].zoom, 1.18);
  assert.equal(pushIn(target, { preset: 'subtle', zoom: 1.1 })[0].zoom, 1.1);
  const [result, back] = outcome(target, { preset: 'subtle' });
  assert.deepEqual([result.zoom, result.duration, result.hold, back.zoom, back.duration], [1.15, 2.6, 2, 1, 2.4]);
});

test('nested capture coordinates resolve once under player and panel scaling', () => {
  const image = {
    offsetWidth: 200, offsetHeight: 100,
    getBoundingClientRect: () => ({ left: 60, top: 45, width: 50, height: 25 }),
  };
  const panel = { querySelector: s => s === 'img' && image };
  const layer = {
    clientWidth: 400, clientHeight: 200, parentElement: { style: {} }, style: {},
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 200, height: 100 }),
    querySelector: s => s === '.panel' && panel,
    animate: (frames, timing) => ({ frames, timing }),
  };
  const path = ['.panel', 'img'];
  const { frames, timing } = follow(layer, [
    { target: { path }, arriveAt: 1, hold: 0.5 },
    { target: { path, box: [100, 50, 200, 100], size: [400, 200] }, arriveAt: 3 },
    { target: { path, box: [50, 25, 100, 50] }, duration: 1 },
    { target: [125, 62.5, 50, 25], zoom: 8, duration: 1 },
  ], 0.25);
  assert.equal(timing.duration, 5000);
  assert.equal(timing.delay, 250);
  assert.equal(frames[1].transform, 'translate(-400px, -200px) scale(4)');
  assert.equal(frames[1].transform, frames[2].transform);
  assert.equal(frames[2].offset, 0.3);
  assert.equal(frames[3].offset, 0.6);
  assert.equal(frames[3].transform, frames[5].transform);
  assert.equal(frames[5].transform, frames[7].transform);
  assert.throws(() => follow(layer, [{ target: { path: ['.panel', 'aside'] } }]), /aside/);
  assert.throws(() => follow(layer, [{ target: { path, box: [199, 0, 2, 1] } }]), /inside/);
  const target = { path };
  assert.throws(() => follow(layer, [{ target, arriveAt: 2, hold: 1 }, { target, arriveAt: 2.5 }]), /arriveAt/);
  assert.throws(() => follow(layer, [{ target, arriveAt: 2, duration: 1 }]), /arriveAt/);
});

import { findBrowser, findDeck, openStage } from '../scripts/media/stage.mjs';

test('one browser animation interpolates into the master row and returns home', {
  skip: !process.env.WAG_TEST_BROWSER && !findBrowser(),
}, async t => {
  const previous = process.env.WAG_BROWSER;
  if (process.env.WAG_TEST_BROWSER) process.env.WAG_BROWSER = process.env.WAG_TEST_BROWSER;
  t.after(() => {
    if (previous) process.env.WAG_BROWSER = previous;
    else delete process.env.WAG_BROWSER;
  });
  const stage = await openStage(findDeck('focus'), { size: 360 });
  t.after(() => stage.close());
  const scales = await stage.page.evaluate(() => {
    const ui = document.querySelector('.studio').parentElement;
    const animations = ui.getAnimations();
    if (animations.length !== 1) throw new Error('Expected one continuous camera');
    const camera = animations[0];
    camera.pause();
    return [0, 1100, 1700, 2250, 3350, 4000, 4950].map(time => {
      camera.currentTime = time;
      return new DOMMatrix(getComputedStyle(ui).transform).a;
    });
  });
  assert.ok(scales[2] > 1.2 && scales[2] < 1.68);
  scales.splice(2, 1);
  assert.deepEqual(scales, [1, 1.2, 1.68, 2.1, 2.1, 1]);
});
