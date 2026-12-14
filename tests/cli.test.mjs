import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { repo, scratch, tidy } from './helpers.mjs';

after(tidy);
const run = (...args) => spawnSync(process.execPath, [join(repo, 'bin/wag.mjs'), ...args], {
  encoding: 'utf8', env: { ...process.env, WAG_DECKS: scratch('cli') },
});

test('help lists tutorial and product-demo and exits successfully', () => {
  for (const args of [['--help'], ['new', '-h']]) {
    const result = run(...args);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /tutorial/);
    assert.match(result.stdout, /product-demo/);
  }
});

test('rejects extra names and explains how to render a silent demo', () => {
  assert.equal(run('new', 'one', 'two').status, 1);
  const result = run('new', 'parcel', '--kind', 'product-demo');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /produce parcel --out parcel.mp4 \(silent\)/);
});
