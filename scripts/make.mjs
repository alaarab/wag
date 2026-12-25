// npm run make <deck>: writes the files a guided deck plays with, next to the deck's other
// public files, under the folder the deck names in `assets`:
//   audio/<key>-<voice>.mp3  one per narration line, in the voice WAG_TTS picks: Piper (the default),
//                       Kokoro or Pocket on this machine, or ElevenLabs (see scripts/media/voices.mjs)
//   handouts/<slide>.docx  a Word document for each slide that asks for one
//   handouts/<deck>.docx   every slide in one Word document
//   wag.json            what was made, which is how the player finds it
//   walk.json           a guided deck's steps, for a live session to play on the page itself
// Nothing here is needed to play a deck: without audio the browser's own voice reads the lines.
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Document, HeadingLevel, ImageRun, Packer, Paragraph, TextRun } from 'docx';
import { createServer } from 'vite';
import { openVoice } from './media/voices.mjs';

const run = promisify(execFile);
const repo = fileURLToPath(new URL('..', import.meta.url));
const name = process.argv[2];
const outside = process.env.WAG_DECKS ? resolve(process.env.WAG_DECKS) : null;
const homes = [...(outside ? [outside] : []), join(repo, 'decks')];
const home = name ? homes.find((dir) => existsSync(join(dir, `${name}.ts`))) : undefined;
if (!home) {
  console.error(name ? `No deck called "${name}" in ${homes.join(' or ')}` : 'Usage: npm run make <deck>');
  process.exit(1);
}
// the repo's decks keep their files in the repo's public/, an outside folder in its own
const pub = home === outside ? join(home, 'public') : join(repo, 'public');

// decks are TypeScript and import 'wag', so Vite loads them the same way the player's page does
const vite = await createServer({ root: repo, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
let deck, wag;
try {
  wag = await vite.ssrLoadModule('wag');
  deck = (await vite.ssrLoadModule(join(home, `${name}.ts`))).default;
} finally {
  await vite.close();
}
if (!deck.assets) {
  console.error(`${name}: give the deck an \`assets\` folder, such as deck({ assets: '/${name}' }, ...), so there is somewhere to write to`);
  process.exit(1);
}
const out = join(pub, deck.assets);
mkdirSync(out, { recursive: true });
const manifest = join(out, 'wag.json');
let made = {};
try {
  if (existsSync(manifest)) made = JSON.parse(readFileSync(manifest, 'utf8')) ?? {};
} catch (error) {
  if (!(error instanceof SyntaxError)) throw error;
  console.warn('Rebuilding the narration cache because wag.json is unreadable.');
}

function publish(file, data) {
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temp, data);
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
}

const clipName = (key, id) => `${key}-${createHash('sha256').update(id).digest('hex').slice(0, 16)}.mp3`;
// a clip made before clips were named after their voice
const older = (key, file) => /^[a-f0-9]{16}$/.test(key) && file === `${key}.mp3`;

// ---- narration audio -------------------------------------------------------------------------

const lines = [...new Set(deck.slides.flatMap((s) => s.narration).map((line) => wag.spoken(deck, line)))];
const audioDir = join(out, 'audio');
const audio = {};

let voice = null;
if (lines.length) {
  try {
    voice = await openVoice(process.env, deck.voice);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
// Piper missing is fine: the browser reads the lines. A voice asked for by name must work.
if (voice?.why && voice.name !== 'piper') {
  console.error(voice.why);
  voice.close();
  process.exit(1);
}
if (voice?.why) {
  voice.close();
  console.log(`No narration audio written: ${voice.why}`);
  console.log('The browser will read the lines with its own voice.');
} else if (voice) {
  mkdirSync(audioDir, { recursive: true });
  // a different voice means every line is said again
  const kept = made.voice === voice.id ? (made.audio ?? {}) : {};
  let fresh = 0;
  const speak = async (line) => {
    const key = wag.lineKey(line);
    const old = kept[key]?.file;
    const named = clipName(key, voice.id);
    const file = older(key, old) && existsSync(join(audioDir, old)) ? old : named;
    // a clip said in this voice before a run was cut short is whole, so it is not said (or paid for) again
    const reuse = existsSync(join(audioDir, file));
    const path = join(audioDir, file);
    const temp = reuse ? null : join(audioDir, `.${randomUUID()}.mp3`);
    try {
      if (temp) await voice.say(line, temp);
      const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', temp ?? path]);
      const duration = Number(stdout);
      if (!Number.isFinite(duration) || duration <= 0) throw new Error(`No audio in ${file}`);
      if (temp) {
        renameSync(temp, path);
        fresh++;
      }
      audio[key] = { file, seconds: Math.round(duration * 10) / 10 };
    } finally {
      if (temp) rmSync(temp, { force: true });
    }
  };
  if (voice.name === 'elevenlabs') console.log(`Narration by ElevenLabs (${voice.id.slice('elevenlabs:'.length)}): lines not said before are sent to it.`);
  const waiting = [...lines];
  let failed = null;
  try {
    const workers = Array.from({ length: voice.parallel }, async () => {
      for (let line = waiting.shift(); line !== undefined; line = waiting.shift()) await speak(line);
    });
    try {
      await Promise.all(workers);
    } catch (error) {
      waiting.length = 0;
      await Promise.allSettled(workers);
      failed = error;
    }
  } finally {
    voice.close();
  }
  if (failed) {
    console.error(failed.message);
    process.exit(1);
  }
  const total = Object.values(audio).reduce((sum, clip) => sum + clip.seconds, 0);
  console.log(`Narration (${voice.name}): ${lines.length} lines, ${fresh} newly spoken, ${Math.round(total / 6) / 10} minutes in all`);
}

// ---- Word handouts ---------------------------------------------------------------------------

const para = (text, options = {}) => new Paragraph({ spacing: { after: 160 }, ...options, children: [new TextRun({ text, ...options.run })] });

/** A picture from the deck's public folder, as wide as the page's text. Only PNG says its size simply. */
function picture(href) {
  const file = join(pub, href);
  if (!href.startsWith('/') || !file.endsWith('.png') || !existsSync(file)) return [];
  const data = readFileSync(file);
  const width = data.readUInt32BE(16);
  const height = data.readUInt32BE(20);
  return [new Paragraph({ spacing: { after: 200 }, children: [new ImageRun({ type: 'png', data, transformation: { width: 624, height: Math.round((624 * height) / width) } })] })];
}

function section(slide) {
  const handout = slide.handout ?? { intro: slide.narration[0], points: slide.narration.slice(1).map((text) => ({ text })) };
  return [
    new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 320, after: 160 }, children: [new TextRun(slide.title ?? slide.name ?? '')] }),
    ...(handout.intro ? [para(handout.intro)] : []),
    ...(handout.image ? picture(handout.image) : []),
    ...(handout.points ?? []).flatMap((point) => [
      ...(point.label ? [para(point.label, { spacing: { before: 120, after: 40 }, run: { bold: true } })] : []),
      ...(point.text ? [para(point.text)] : []),
    ]),
  ];
}

const write = async (file, children) => {
  const doc = new Document({
    title: deck.title,
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
    sections: [{ children: [...(deck.title ? [para(deck.title, { run: { color: '64748B', size: 20 } })] : []), ...children] }],
  });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, await Packer.toBuffer(doc));
};

const handouts = [];
for (const slide of deck.slides) {
  if (!slide.handout) continue;
  const file = wag.handoutFile(deck, slide);
  await write(join(out, 'handouts', file), section(slide));
  handouts.push(file);
}
const told = deck.slides.filter((s) => !s.hidden && s.title && (s.handout || s.narration.length));
let whole;
if (told.length) {
  whole = `handouts/${name}.docx`;
  await write(join(out, whole), told.flatMap(section));
}
console.log(`Handouts: ${handouts.length} slides${whole ? ', and the whole deck as one document' : ''}`);

// ---- the walk --------------------------------------------------------------------------------
// The same steps in a form a live session can play on the page itself (scripts/session.mjs --walk):
// each slide's lines with their audio, and what it does on the page.
const steps = deck.slides
  .filter((s) => !s.hidden)
  .map((s) => ({
    name: s.name,
    title: s.title ?? '',
    lines: s.narration.map((line) => ({ text: line, audio: audio[wag.lineKey(wag.spoken(deck, line))]?.file, seconds: audio[wag.lineKey(wag.spoken(deck, line))]?.seconds })),
    live: s.live,
  }));
if (steps.some((s) => s.live)) {
  publish(join(out, 'walk.json'), JSON.stringify({ deck: name, title: deck.title ?? name, app: deck.app, filmPreset: deck.filmPreset, steps }, null, 1));
  console.log(`Walk: ${steps.length} steps, for a session started with --walk ${name}`);
}

publish(manifest, JSON.stringify({ voice: Object.keys(audio).length ? voice.id : undefined, audio, handouts, whole }, null, 2));
// The author's own recordings and music may be in the same folder: only clips named by us are cleared.
if (voice && !voice.why) {
  const current = new Set(Object.values(audio).map((clip) => clip.file));
  const ours = readdirSync(audioDir).filter((file) => /^[a-f0-9]{16}-[a-f0-9]{16}\.mp3$/.test(file));
  for (const [key, clip] of Object.entries(made.audio ?? {})) if (older(key, clip?.file)) ours.push(clip.file);
  for (const file of ours) if (!current.has(file)) rmSync(join(audioDir, file), { force: true });
}
console.log(`Wrote ${out}`);
