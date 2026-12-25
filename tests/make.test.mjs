// npm run make with WAG_TTS=elevenlabs, against a stand-in for ElevenLabs on this machine.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { kokoroSettings, pocketId } from '../scripts/media/voices.mjs';
import { repo, scratch, tidy } from './helpers.mjs';

const DECK = `import { deck, slide } from 'wag';
export default deck({ assets: '/talk' }, [
  slide({ title: 'One', narration: 'The first line.' }, []),
  slide({ title: 'Two', narration: 'The second line.' }, []),
]);
`;

/** Run make on the little deck, in its own folder; gives the exit code and what it printed. */
const make = (decks, env) => new Promise((done) => {
  execFile(process.execPath, [join(repo, 'scripts/make.mjs'), 'talk'], { cwd: repo, env: { ...process.env, WAG_DECKS: decks, ...env } }, (error, stdout, stderr) =>
    done({ code: error?.code ?? 0, out: stdout + stderr }));
});

describe('narration by ElevenLabs', () => {
  let origin, asked, mp3, decks, server;
  before(async () => {
    const dir = scratch('make');
    mp3 = join(dir, 'quiet.mp3');
    execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '1.5', '-codec:a', 'libmp3lame', mp3]);
    decks = join(dir, 'decks');
    mkdirSync(decks);
    writeFileSync(join(decks, 'talk.ts'), DECK);
    asked = [];
    server = createServer((req, res) => {
      // Local service discovery may probe a listening port. Record every synthesis request.
      if (req.method !== 'POST' && !req.url.startsWith('/v1/')) return res.writeHead(404).end();
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        asked.push({ path: req.url, key: req.headers['xi-api-key'], body: JSON.parse(body || '{}') });
        res.writeHead(200, { 'content-type': 'audio/mpeg' });
        if (req.url.includes('/broken?')) {
          const changed = Buffer.concat([readFileSync(mp3), Buffer.from('another voice')]);
          return res.end(JSON.parse(body).text.includes('second') ? 'truncated' : changed);
        }
        res.end(readFileSync(mp3));
      });
    });
    await new Promise((done) => server.listen(0, '127.0.0.1', done));
    origin = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    server.close();
    await tidy();
  });

  const env = () => ({ WAG_TTS: 'elevenlabs', ELEVENLABS_API_KEY: 'k-test', WAG_ELEVENLABS_URL: origin, WAG_ELEVENLABS_MODEL: 'eleven_multilingual_v2', WAG_ELEVENLABS_VOICE: 'v1' });

  test('each line is sent once with the key, and its audio is kept with its length', async () => {
    const { code } = await make(decks, env());
    assert.equal(code, 0);
    assert.deepEqual(asked.map((a) => a.body.text).sort(), ['The first line.', 'The second line.']);
    assert.ok(asked.every((a) => a.key === 'k-test' && a.path.startsWith('/v1/text-to-speech/v1')));
    const made = JSON.parse(readFileSync(join(decks, 'public/talk/wag.json'), 'utf8'));
    assert.equal(made.voice, 'elevenlabs:v1:eleven_multilingual_v2');
    for (const clip of Object.values(made.audio)) {
      assert.ok(existsSync(join(decks, 'public/talk/audio', clip.file)));
      assert.equal(clip.seconds, 1.5);
    }
  });

  test('a second make with the same voice sends nothing', async () => {
    asked.length = 0;
    assert.equal((await make(decks, env())).code, 0);
    assert.deepEqual(asked.map(a => a.path), []);
  });

  test('without a key it stops before sending anything', async () => {
    asked.length = 0;
    const { code, out } = await make(decks, { ...env(), ELEVENLABS_API_KEY: '', WAG_ELEVENLABS_VOICE: 'v2' });
    assert.equal(code, 1);
    assert.match(out, /ELEVENLABS_API_KEY/);
    assert.deepEqual(asked.map(a => a.path), []);
  });

  test('only obsolete narration is removed from the shared audio folder', async () => {
    const folder = join(decks, 'public/talk/audio');
    mkdirSync(folder, { recursive: true });
    const bed = join(folder, 'bed.mp3');
    writeFileSync(bed, 'music');
    const old = '0123456789abcdef';
    writeFileSync(join(folder, old + '.mp3'), 'old voice');
    writeFileSync(join(decks, 'public/talk/wag.json'), JSON.stringify({ audio: { [old]: { file: old + '.mp3' } } }));
    const result = await make(decks, env());
    assert.equal(result.code, 0, result.out);
    assert.equal(readFileSync(bed, 'utf8'), 'music');
    assert.equal(existsSync(join(folder, old + '.mp3')), false);
  });

  test('a failed voice change leaves the old clips usable, and a torn manifest can be rebuilt', async () => {
    const manifest = join(decks, 'public/talk/wag.json');
    assert.equal((await make(decks, env())).code, 0);
    const old = readFileSync(manifest, 'utf8');
    const broken = await make(decks, { ...env(), WAG_ELEVENLABS_VOICE: 'broken' });
    assert.equal(broken.code, 1);
    assert.equal(readFileSync(manifest, 'utf8'), old);
    for (const { file } of Object.values(JSON.parse(old).audio)) {
      assert.deepEqual(readFileSync(join(decks, 'public/talk/audio', file)), readFileSync(mp3));
    }
    asked.length = 0;
    await make(decks, { ...env(), WAG_ELEVENLABS_VOICE: 'broken' });
    assert.equal(asked.length, 1, 'the line that was already said is not paid for twice');
    asked.length = 0;
    assert.equal((await make(decks, env())).code, 0);
    assert.equal(asked.length, 0);
    writeFileSync(manifest, '{"voice":');
    const rebuilt = await make(decks, env());
    assert.equal(rebuilt.code, 0, rebuilt.out);
    assert.equal(Object.keys(JSON.parse(readFileSync(manifest, 'utf8')).audio).length, 2);
  });
});

test('making the slide walkthrough leaves the live walkthrough and its manifest intact', async (t) => {
  const dir = scratch('walks');
  t.after(tidy);
  for (const name of ['guided', 'guide']) {
    writeFileSync(join(dir, `${name}.ts`), readFileSync(join(repo, 'decks', `${name}.ts`)));
    execFileSync(process.execPath, [join(repo, 'scripts/make.mjs'), name], {
      cwd: repo, timeout: 30000, env: { ...process.env, WAG_DECKS: dir, WAG_TTS: 'piper', WAG_VOICE: '' },
    });
  }
  const walk = JSON.parse(readFileSync(join(dir, 'public/guide/walk.json'), 'utf8'));
  assert.equal(walk.deck, 'guided');
  assert.equal(walk.app, '/guide');
  assert.equal(JSON.parse(readFileSync(join(dir, 'public/guide/wag.json'), 'utf8')).whole, 'handouts/guided.docx');
  assert.ok(existsSync(join(dir, 'public/guide-slides/handouts/guide.docx')));
});

test('changing model, speed or reference audio changes the voice cache', async (t) => {
  t.after(tidy);
  const normal = kokoroSettings({}).id;
  assert.notEqual(kokoroSettings({ WAG_KOKORO_SPEED: '1.2' }).id, normal);
  assert.notEqual(kokoroSettings({ WAG_KOKORO_MODEL: 'other' }).id, normal);
  const file = join(scratch('voice'), 'sample.wav');
  writeFileSync(file, 'first');
  const before = await pocketId(file);
  writeFileSync(file, 'other');
  assert.notEqual(await pocketId(file), before);
});
