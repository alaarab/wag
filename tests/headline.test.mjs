import assert from 'node:assert/strict';
import { test } from 'node:test';
import { headlineChange } from '../src/headline.ts';

test('headline stays outside both screens and covers the swap', (t) => {
  const element = () => ({
    style: {}, children: [], append(...items) { this.children.push(...items); },
    animate(frames, timing) { this.frames = frames; this.timing = timing; },
  });
  t.after(() => { delete globalThis.document; });
  globalThis.document = { createElement: element };
  const root = element(), a = element(), b = element();
  const end = headlineChange(root, a, b, 'New session', { delay: 1, stagger: 0.2 });
  const quiet = element();
  headlineChange(quiet, element(), element(), 'Next', { preset: 'subtle' });
  assert.equal(quiet.children[0].frames[1].filter, 'blur(0px)');
  assert.equal(quiet.children[1].children[0].frames[0].filter, 'blur(0px)');
  const custom = element();
  headlineChange(custom, element(), element(), 'Next', { preset: 'subtle', blur: 3 });
  assert.equal(custom.children[0].frames[1].filter, 'blur(3px)');
  const [ui, title] = root.children;
  assert.deepEqual(ui.children, [a, b]);
  assert.equal(ui.frames[1].filter, 'blur(9px)');
  assert.equal(ui.frames[1].opacity, 0.42);
  assert.equal(title.children[1].timing.delay, 1200);
  assert.equal(b.timing.delay, 1580);
  assert.ok(b.timing.delay + b.timing.duration < title.timing.delay);
  assert.equal(Math.round(end * 1000), title.timing.delay + title.timing.duration);
});
