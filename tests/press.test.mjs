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
