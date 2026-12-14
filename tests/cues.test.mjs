import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { soundtrack } from '../src/cues.ts';
import { follow, revealRows } from '../src/camera.ts';
import { plan } from '../scripts/media/stage.mjs';

const blank = () => ({ narration: [], steps: [] });

test('onsets from the six synthesized attacks agree with the checked-in edit', () => {
  const json = execFileSync(process.execPath, ['bin/wag.mjs', 'onsets', 'public/pulse/chime.wav']);
  assert.deepEqual(JSON.parse(json), [0, 1, 2, 3, 4, 5]);
});

test('retiming a track moves the cut and keeps reveals and pans on absolute marks', () => {
  for (const drop of [1, 2]) {
    const score = soundtrack({ drop: { onset: 0 }, hit: { onset: 1 }, end: 6 }, [drop, 3]);
    const slides = score([{ until: 'drop', build: blank }, { until: 'end', build: at => {
      const layer = { clientWidth: 100, clientHeight: 100, style: {}, parentElement: { style: {} },
        getBoundingClientRect: () => ({ width: 100, height: 100 }), animate: (_, opt) => opt };
      const pan = follow(layer, [{ target: [0, 0, 20, 20] }], at('hit', -0.2));
      assert.equal(Math.round(pan.delay) + drop * 1000, 2800);
      assert.equal(Math.round(revealRows([layer], at('hit')) * 1000) + drop * 1000, 3320);
      return blank();
    } }]);
    const edit = plan({ slides, video: { tail: 0 } }, {}, {}, {});
    assert.deepEqual(edit.moves, [drop]);
    assert.equal(edit.total, 6);
  }
});

test('reject missing hits, reversed cuts, out-of-shot marks and conflicting timing', () => {
  assert.throws(() => soundtrack({ drop: { onset: 4 } }), /drop/);
  const score = soundtrack({ first: 2, last: 4 });
  assert.throws(() => score([{ until: 'last', build: blank }, { until: 'first', build: blank }]), /must follow/);
  assert.throws(() => score([{ until: 'first', build: at => at('last') }]), /outside/);
  assert.throws(() => score([{ until: 'last', build: () => ({ ...blank(), steps: ['a'] }) }]), /no steps/);
});
