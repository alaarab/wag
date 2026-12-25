import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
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

test('guide turn bounds the first request and reports a timeout as failure', { timeout: 8000 }, async (t) => {
  const key = join(scratch('turn'), 'key');
  writeFileSync(key, 'test');
  const requests = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push(JSON.parse(body));
    // A first answer that has not reached the goal, then a stalled retry.
    if (requests.length === 1) res.end(JSON.stringify({ ok: true, reached: false }));
  });
  t.after(() => { server.closeAllConnections(); server.close(); });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const env = { ...process.env, GUIDE_KEY_FILE: key, GUIDE_BRIDGE: `http://127.0.0.1:${server.address().port}` };
  const start = Date.now();
  const args = [join(repo, 'scripts/guide.mjs'), 'turn', 'Next', '--see', 'Result', '--wait', '1'];
  const result = await new Promise((done) => execFile(process.execPath, args, { env, timeout: 5000 },
    (error, stdout) => done({ code: error?.code, stdout })));
  assert.ok(Date.now() - start < 3500);
  assert.equal(result.code, 1);
  const answer = JSON.parse(result.stdout);
  assert.equal(answer.ok, false);
  assert.equal(answer.reached, false);
  assert.match(answer.why, /Timed out/);
  assert.ok(requests[0].waitMs <= 1000 && requests[1].waitMs <= requests[0].waitMs);
});
