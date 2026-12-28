// A session with the bar on the page: a walk played there, questions asked from the bar, and what
// is kept for later. The session, the bridge and the answerer are separate programs, as for real;
// the bar is read and pressed the way a person with a screen reader and a mouse would.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { askInBar, bar, browser, built, eventually, freePort, guideTab, hasBrowser, press, repo, scratch, serve, session, sleep, tidy } from './helpers.mjs';

const skip = hasBrowser ? false : 'no Chromium found: set WAG_TEST_BROWSER to one';
const answerer = join(repo, 'tests/support/fake-ask.sh');
const shows = (page, words) => eventually(() => bar(page), (seen) => seen && words.test(seen.text), { ms: 30000 });

describe('a walk on the page, with questions from the bar', { skip }, () => {
  let s, tab, there;
  before(async () => {
    const site = await serve(built);
    there = await browser();
    s = await session({ cdp: there.cdp, app: `${site.origin}/guide`, args: ['--walk', 'guided', '--ask', answerer], bridgeArgs: ['--live'] });
    tab = await guideTab(there.context);
  });
  after(tidy);

  test('the practice page folder is not a walk named guide', async () => {
    const result = await s.guide('walk', 'start', 'guide');
    assert.equal(result.ok, false);
    assert.match(result.why, /No walk called "guide"/);
  });

  test('plays a step on the page and reads out its check', async () => {
    await shows(tab, /1 of 6/);
    assert.equal((await s.guide('walk', 'goto', '2')).ok, true);
    const seen = await shows(tab, /Check: The page is open: Snack budget watch matches Snack budget watch/);
    assert.match(seen.text, /2 of 6 · Open the page/);
  });

  test('a jump makes the page ready first: the steps it skipped are done on the way', async () => {
    await press(tab, 'Steps');
    await press(tab, '4.');
    // step 3 picks the month; without it item 1 shows another amount
    await shows(tab, /4 of 6[\s\S]*Check: The amount on item 1: 412\.50 matches 412\.50/);
  });

  test('a question pauses the walk, is answered in the bar, and Continue puts the page back on the step', async () => {
    await askInBar(tab, 'and the refund?');
    const answered = await shows(tab, /Paused[\s\S]*The tea refund is minus 38\.00\./);
    assert.match(answered.text, /You asked: and the refund\?/);
    // the answer opened another item; the step's own item has to be back before the walk goes on
    assert.match((await s.guide('where')).dialog, /Tea refund/);
    await tab.keyboard.press('F8');
    await shows(tab, /Check: The amount on item 1: 412\.50 matches 412\.50/);
    assert.doesNotMatch((await bar(tab)).text, /Paused/);
  });

  test('what the guide would not do, and what it could not answer, are kept for later', async () => {
    await askInBar(tab, 'post it for me');
    await shows(tab, /Posting is your own click\./);
    assert.equal(await tab.locator('#posted').isVisible(), false);
    await askInBar(tab, 'what was it last year');
    await shows(tab, /does not show last year/);
    const kept = s.kept();
    assert.match(kept, /step 4 \(Open item 1\)\. Asked: "post it for me"\. The guide would not do it\. "Post entry" changes something/);
    assert.match(kept, /Asked: What the snack budget was last year\. Open: the page only shows two months/);
  });

  test('typing and Escape in the bar stay in the bar: the page\'s own dialog is not shut', async () => {
    await tab.keyboard.press('F8');
    await shows(tab, /Check: The amount on item 1/);
    assert.equal(await tab.evaluate(() => document.querySelector('dialog').open), true);
    await tab.keyboard.press('F2');
    await tab.keyboard.type('x');
    await tab.keyboard.press('Escape');
    assert.equal(await tab.evaluate(() => document.querySelector('dialog').open), true);
  });
});

test('the viewer downloads the workbook before the live checks run', { skip, timeout: 65000 }, async (t) => {
  t.after(tidy);
  const site = await serve(built);
  const there = await browser();
  const s = await session({ cdp: there.cdp, app: `${site.origin}/guide`, args: ['--walk', 'guided'], bridgeArgs: ['--live'] });
  const tab = await guideTab(there.context);
  await shows(tab, /1 of 6/);
  let downloads = 0;
  tab.on('download', () => downloads++);
  assert.equal((await s.guide('walk', 'goto', '5')).ok, true);
  await shows(tab, /5 of 6[\s\S]*Your click: Download the entry/);
  await tab.getByText(/^Your turn\. Download the entry/).waitFor({ timeout: 5000 });
  assert.equal(downloads, 0);
  await tab.getByRole('button', { name: 'Download the entry' }).click({ timeout: 5000 });
  await shows(tab, /Check: all 3 match/);
  assert.equal(downloads, 1);
  assert.equal(await tab.locator('#posted').isVisible(), false);
});

describe('the bar with nothing playing', { skip }, () => {
  let s, tab, asked;
  before(async () => {
    const site = await serve(built);
    const there = await browser();
    asked = join(scratch('asked'), 'context.jsonl');
    s = await session({ cdp: there.cdp, app: `${site.origin}/guide`, args: ['--bar', '/app.html', '--ask', answerer], bridgeArgs: ['--live'], env: { WAG_TEST_ASKED: asked } });
    tab = await guideTab(there.context);
  });
  after(tidy);

  test('answers on the page that shows the answer, and the page stays there with nothing to continue', async () => {
    await shows(tab, /Ready\./);
    await askInBar(tab, 'show marzember');
    const seen = await shows(tab, /This is Marzember\./);
    assert.match(tab.url(), /month=marzember/);
    assert.doesNotMatch(seen.text, /Paused/);
    assert.equal(seen.names.some((name) => name.startsWith('Continue')), false);
    // the answerer was told nothing is playing, and what the page showed
    const context = JSON.parse(readFileSync(asked, 'utf8').trim().split('\n').at(-1));
    assert.equal(context.playing, false);
    assert.equal(context.comesBack, false);
    assert.match(context.page.shows, /Snack budget watch/);
    assert.deepEqual(context.walks.map((walk) => walk.name), ['guided']);
  });

  test('a walk asked for in words starts once the answer has been said', async () => {
    await askInBar(tab, 'start the walk');
    await shows(tab, /Starting the walkthrough\./);
    await shows(tab, /A guided deck · 1 of 6/);
  });

  test('ending the walk leaves the bar up, with the walks to pick from', async () => {
    await press(tab, 'Steps');
    await press(tab, 'End this walk');
    const seen = await shows(tab, /Ready\./);
    assert.ok(seen.names.includes('Walks'));
    await press(tab, 'Walks');
    await press(tab, 'A guided deck');
    await shows(tab, /A guided deck · 1 of 6/);
  });
});

describe('one session to a port', () => {
  after(tidy);
  test('a second start stops before it takes the first one\'s key', async () => {
    // a session with no bridge is enough to hold the port
    const first = await session({ cdp: 'http://127.0.0.1:1', app: 'http://127.0.0.1:1' });
    const key = readFileSync(first.key, 'utf8');
    const second = await session({ cdp: 'http://127.0.0.1:1', app: 'http://127.0.0.1:1', port: first.port, key: first.key });
    assert.equal(await second.exit, 1);
    assert.match(second.out(), /a session is already running there/);
    assert.equal(readFileSync(first.key, 'utf8'), key);
  });
});

test('Auto from a previous walk cannot advance its replacement', { timeout: 20000 }, async (t) => {
  t.after(tidy);
  const decks = scratch('auto');
  for (const deck of ['before', 'after']) {
    mkdirSync(join(decks, deck));
    const steps = ['One', 'Two'].map(title => ({ title, lines: [] }));
    writeFileSync(join(decks, deck, 'walk.json'), JSON.stringify({ deck, title: deck, steps }));
  }
  const s = await session({ decks, bridgeCommand: `"${process.execPath}" "${join(repo, 'tests/support/ready.mjs')}"` });
  assert.equal((await s.guide('walk', 'start', 'before')).ok, true);
  await eventually(s.lines, lines => lines.some(line => line.text.startsWith('Step 1')));
  await s.guide('walk', 'auto');
  assert.equal((await s.guide('walk', 'start', 'after')).ok, true);
  await sleep(3000);
  const { playing } = await s.guide('walk', 'list');
  assert.equal(playing.deck, 'after');
  assert.equal(playing.at, 1);
});

test('batch sessions exit with an error if the bridge stops before it is ready', async (t) => {
  t.after(tidy);
  for (const mode of ['--rehearse', '--film']) {
    const dir = scratch('startup');
    const child = spawnSync(process.execPath, [join(repo, 'scripts/session.mjs'), mode, 'sample',
      '--bridge', 'exit 7', '--port', String(await freePort()), '--dir', dir, '--key', join(dir, 'key'), '--voice', 'none'],
      { encoding: 'utf8', timeout: 8000, killSignal: 'SIGKILL' });
    assert.ifError(child.error);
    assert.equal(child.status, 1);
    assert.match(child.stdout, /bridge stopped \(7\)/);
  }
});

test('a forward jump keeps the dialog opened by a completed prerequisite', { skip, timeout: 45000 }, async t => {
  t.after(tidy);
  const site = await serve(built);
  const there = await browser();
  const decks = scratch('jump-dialog');
  const steps = [
    { title: 'Open', lines: [], live: { show: [{ go: '/app.html?month=marzember' }, { click: 'Biscuits bought on the tea budget' }] } },
    { title: 'Inspect', lines: [], live: { show: [{ point: { css: '#headline' } }] } },
  ];
  mkdirSync(join(decks, 'sample'));
  writeFileSync(join(decks, 'sample/walk.json'), JSON.stringify({ deck: 'sample', title: 'Sample', steps }));
  const s = await session({ cdp: there.cdp, app: `${site.origin}/guide`, decks, args: ['--walk', 'sample'] });
  const tab = await guideTab(there.context);
  await eventually(() => s.guide('where'), result => Boolean(result.dialog));
  assert.equal((await s.guide('walk', 'goto', '2')).ok, true);
  await shows(tab, /End of the walkthrough/);
  assert.match((await s.guide('where')).dialog, /Biscuits bought/);
  assert.doesNotMatch((await bar(tab)).text, /did not get there/);
});

test('a lost response distinguishes reads from actions that may already have run', { timeout: 12000 }, async (t) => {
  const dir = scratch('disconnect');
  const port = await freePort();
  const key = join(dir, 'key');
  // Lose the output pipe after two commands, keeping the process alive until stdin closes.
  const command = `echo '{"ready":true}'; read -rt 6 first && read -rt 6 second; exec 1>&-; read -rt 6 last`;
  const child = spawn(process.execPath, [join(repo, 'scripts/session.mjs'), '--dir', dir,
    '--key', key, '--port', String(port), '--voice', 'none', '--bridge', command],
  { stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000 });
  t.after(tidy);
  t.after(() => child.kill());
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  await eventually(() => output, (text) => text.includes('Session console'), { ms: 3000 });
  const send = (cmd) => fetch(`http://127.0.0.1:${port}/live/cmd`, {
    method: 'POST', body: JSON.stringify({ cmd }), signal: AbortSignal.timeout(4000),
    headers: { 'x-wag-key': readFileSync(key, 'utf8') },
  }).then((response) => response.json());
  const [read, click] = await Promise.all([send('where'), send('click')]);
  assert.equal(read.ok, false);
  assert.equal(click.ok, false);
  assert.match(read.why, /reply pipe closed.*Retry the read/);
  assert.doesNotMatch(read.why, /may have run/);
  assert.match(click.why, /reply pipe closed.*may have run.*Check the page/);
  assert.match((await send('where')).why, /not running/);
});
