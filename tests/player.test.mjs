// Drive the public deck page the way a viewer does, without the recording API.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import { after, before, describe, test } from 'node:test';
import { browser, built, hasBrowser, scratch, serve, tidy } from './helpers.mjs';

describe('browser player', { skip: !hasBrowser, timeout: 120000 }, () => {
  let origin, chrome;
  before(async () => {
    ({ origin } = await serve(built));
    chrome = (await browser()).context.browser();
  });
  after(tidy);

  async function open(t, path, options = {}) {
    const page = await chrome.newPage({ acceptDownloads: true, ...options });
    t.after(() => page.close());
    page.setDefaultTimeout(10000);
    await page.goto(origin + path);
    return page;
  }

  test('Fresh looks keeps the mood in Play and offers manual copying when denied', async (t) => {
    const page = await open(t, '/?looks');
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async () => { throw new Error('denied'); },
    } }));
    await page.getByRole('combobox').selectOption('warm');
    const seed = page.getByPlaceholder('Your own word, then Enter');
    await seed.fill('sun & sand');
    await seed.press('Enter');
    await page.getByRole('button', { name: 'Copy', exact: true }).first().click();
    const fallback = page.getByLabel(/Clipboard unavailable/).first();
    assert.equal(await fallback.inputValue(), `fresh("sun & sand", { mood: 'warm' })`);
    await page.getByRole('button', { name: 'Keep', exact: true }).first().click();
    await page.waitForFunction(() => document.querySelector('textarea').value.startsWith('const t: Theme'));
    assert.equal(await page.getByText('Copied', { exact: true }).count(), 0);
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.waitForURL(/deck=looks/);
    const params = new URL(page.url()).searchParams;
    assert.equal(params.get('look'), 'sun & sand');
    assert.equal(params.get('mood'), 'warm');
    await page.getByText(/, warm$/).first().waitFor();
  });

  test('the keyboard follows deck routes, including a direct link to a hidden slide', async (t) => {
    const page = await open(t, '/?deck=demo#secret');
    await page.getByRole('button', { name: 'Go back' }).waitFor();
    await page.keyboard.press('Home');
    await page.waitForURL(/#start$/);
    await page.keyboard.press('ArrowRight');
    await page.waitForURL(/#film$/);
    await page.keyboard.press('ArrowLeft');
    await page.waitForURL(/#start$/);
  });

  test('blocked narration offers a retry and reads the same line after a click', async (t) => {
    const page = await open(t, '/');
    await page.addInitScript(() => {
      window.lines = [];
      Object.defineProperty(window, 'speechSynthesis', { value: {
        cancel() {},
        speak(utterance) {
          window.lines.push(utterance.text);
          if (window.lines.length === 1) queueMicrotask(() => utterance.onerror({ error: 'not-allowed' }));
        },
      } });
    });
    await page.route('**/wag.json', (route) => route.fulfill({ json: {} }));
    await page.goto(origin + '/?deck=guide');
    const start = page.getByRole('button', { name: 'Start with sound' });
    await start.click();
    await start.waitFor({ state: 'hidden' });
    const lines = await page.evaluate(() => window.lines);
    assert.equal(lines.length, 2);
    assert.match(lines[0], /^This deck talks/);
    assert.equal(lines[1], lines[0]);
  });

  test('the Files menu offers the download for the current slide', async (t) => {
    const page = await open(t, '/?deck=guide#end');
    await page.getByRole('button', { name: /^Files/ }).click();
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('link', { name: 'The made-up page' }).click(),
    ]);
    assert.equal(file.suggestedFilename(), 'page.png');
    assert.equal(await file.failure(), null);
  });

  test('the deck list downloads a PowerPoint containing slides', async (t) => {
    const page = await open(t, '/');
    const row = page.locator('a[href="?deck=looks"] + button');
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), row.click()]);
    assert.equal(file.suggestedFilename(), 'looks.pptx');
    const path = join(scratch('pptx'), 'looks.pptx');
    await file.saveAs(path);
    const archive = await JSZip.loadAsync(readFileSync(path));
    assert.ok(archive.file('ppt/presentation.xml'));
    assert.ok(archive.file('ppt/slides/slide1.xml'));
  });

  test('a silent deck can be played both ways on a touch phone', async (t) => {
    const page = await open(t, '/?deck=demo', { hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
    await page.getByRole('button', { name: 'Next', exact: true }).tap();
    await page.waitForURL(/#film$/);
    await page.getByRole('button', { name: 'Back', exact: true }).tap();
    await page.waitForURL(/#start$/);
    assert.equal(await page.locator('.wag-bar').count(), 0);
  });

  test('Space selects an answer and saves Excel without advancing the slide', async (t) => {
    const page = await open(t, '/?deck=demo#11');
    const choices = page.getByRole('group', { name: 'Favourite part' });
    const hover = choices.getByRole('button', { name: 'Hover' });
    await hover.focus();
    await page.keyboard.press('Space');
    assert.equal(await hover.getAttribute('aria-pressed'), 'true');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    assert.equal(await hover.getAttribute('aria-pressed'), 'false');
    assert.equal(await choices.getByRole('button', { name: 'Drag' }).getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: 'Save to Excel' }).focus();
    const [file] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Space')]);
    assert.equal(file.suggestedFilename(), 'wag-answers.xlsx');
    assert.equal(new URL(page.url()).hash, '#11');
  });
});
