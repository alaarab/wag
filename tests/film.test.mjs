// wag film: a walk played on the app with nobody watching, as a video.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { browser, built, freePort, hasBrowser, repo, scratch, serve, tidy } from './helpers.mjs';

const skip = hasBrowser ? false : 'no Chromium found: set WAG_TEST_BROWSER to one';

describe('wag film', { skip }, () => {
  let site, there;
  before(async () => {
    site = await serve(built);
    there = await browser();
  });
  after(tidy);

  test('films the walk at the requested size and narrates its Check results when a voice is installed', async () => {
    const home = scratch('film');
    const walk = JSON.parse(readFileSync(join(built, 'guide', 'walk.json'), 'utf8'));
    walk.filmPreset = 'subtle';
    // Only Check results can make audio here. Keep every step and skip the deck's spoken lines.
    for (const step of walk.steps) step.lines = [];
    mkdirSync(join(home, 'guided'));
    writeFileSync(join(home, 'guided', 'walk.json'), JSON.stringify(walk));
    writeFileSync(join(home, 'pack.json'), JSON.stringify({ app: `${site.origin}/guide`, decks: home, browser: { cdp: there.cdp } }));
    const out = join(home, 'walk.mp4');
    const child = spawn(process.execPath, [join(repo, 'bin/wag.mjs'), 'film', home, 'guided', '--out', out, '--size', '1280x720', '--captions', 'srt', '--port', String(await freePort())], { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (chunk) => (output += chunk));
    const code = await new Promise((done) => child.once('exit', done));
    assert.equal(code, 0, output);
    assert.ok(existsSync(out));
    const [width, height, seconds] = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'csv=p=0:s=,', out], { encoding: 'utf8' }).trim().split(/[,\n]/).map(Number);
    assert.deepEqual([width, height], [1280, 720]);
    // Six steps with pauses and time to read or hear each Check.
    assert.ok(seconds > 15, `the video is ${seconds} s`);
    const captions = readFileSync(join(home, 'walk.srt'), 'utf8');
    assert.match(captions, /^Check: it matches\.$/m);
    assert.match(captions, /^Check: all 3 match\.$/m);
    const audio = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', out], { encoding: 'utf8' }).trim();
    const hasVoice = existsSync(join(homedir(), '.local/share/wag-voice/voices/en_US-lessac-medium.onnx'));
    assert.equal(audio, hasVoice ? 'audio' : '');
  });
});
