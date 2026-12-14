import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pressPath } from '../src/press.ts';

test('press starts after one glide and releases the control together with the arrow', () => {
  const calls = [];
  let cancelled = 0;
  const animate = (frames, options) => {
    calls.push({ frames, options });
    return { cancel() { cancelled++; } };
  };
  const stop = pressPath({ querySelector: () => ({ animate }) }, { animate }, [
    { x: 2, y: 3, wait: 0.15 }, { x: 5, y: 8, click: true, target: 'button', wait: 0 },
  ], 0.3, false);
  const [arrow, button] = calls;
  assert.equal(Math.round(arrow.options.duration), 1480);
  assert.deepEqual(arrow.options, button.options);
  const down = arrow.frames.find(f => f.transform.includes('scale(0.88)'));
  assert.equal(down.offset, button.frames[1].offset);
  assert.equal(button.frames.at(-1).filter, 'brightness(1)');
  stop();
  assert.equal(cancelled, 3);
});

test('optional fade begins at release without waiting out the last stop', () => {
  const calls = [];
  const arrow = { animate: (_, options) => calls.push(options) };
  pressPath({}, arrow, [{ x: 0, y: 0, click: true, wait: 2 }], 0.3, false, true);
  assert.equal(calls.at(-1).delay, 590);
  assert.equal(calls.at(-1).fill, 'forwards');
});

test('subtle press applies a small dip to both cursor and control', () => {
  const calls = [];
  const animate = frames => calls.push(frames);
  pressPath({ querySelector: () => ({ animate }) }, { animate },
    [{ x: 0, y: 0, click: true, target: 'button' }], 0, false, true, 'subtle');
  assert.match(calls[0][2].transform, /scale\(0.96\)/);
  assert.equal(calls[1][1].filter, 'brightness(0.93)');
});
