// The talking half of a live session. It runs where the person's guide session runs and does three
// things: speaks each line the guide says with a voice kept warm, keeps the transcript, and serves
// a console page that shows every line as text, plays the audio, and can mirror the driven tab.
//
//   node scripts/session.mjs --dir <session folder> --bridge "<command that starts live.mjs --stdio>"
//
// It also starts the bridge and is the only thing that can talk to it: the bridge runs with
// --stdio (on this machine, or on another one through ssh) and this program passes the guide's
// commands to it. It mints a key at every start, writes it to --key (readable by its owner
// only), and answers only requests that carry it.
//
// The guide calls it through the `guide` command: where, goto, highlight, ..., say, heard.
// Options: --port N (default 5191), --key FILE (default ~/.cache/wag/bridge.token), --voice FILE
// (a Piper voice; default the medium voice under ~/.local/share/wag-voice), --pronounce FILE (a
// JSON object of written form to spoken form), --label TEXT (shown on the console, such as
// "PRIVATE: production data"), --deck DIR (a built deck to serve, so its buttons work in this session),
// --ask COMMAND (what answers a question typed in the deck's Ask box or on the console: see "questions"),
// --walk NAME (play that deck's steps on the page itself, with a bar there to step and to ask: see "the walk"),
// --bar ADDRESS (the bar from the start with no walk running, to ask about any page and to pick a walk from),
// --rehearse NAME (play that deck's steps with nobody watching and say which ones work: see "rehearsal"),
// --film NAME (play that deck's steps with nobody watching and make a video of the page: see "film";
// --out FILE says where it goes, --size WxH how big, default 1920x1080, --music FILE a bed under it,
// --music-volume DB, --no-duck, --captions srt|burn, --no-bar leaves the page bare).
import { execFile, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { homedir } from 'node:os';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { assemble, srt } from './media/assemble.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const dir = resolve(option('dir', join(homedir(), '.cache/wag/session')));
const port = Number(option('port', 5191));
const bridgeCommand = option('bridge');
const keyFile = resolve(option('key', join(homedir(), '.cache/wag/bridge.token')));
const voiceHome = join(homedir(), '.local/share/wag-voice');
const voiceFile = option('voice', join(voiceHome, 'voices/en_US-lessac-medium.onnx'));
const pronounce = option('pronounce') ? JSON.parse(readFileSync(option('pronounce'), 'utf8')) : {};
const label = option('label', '');
// a built deck folder to serve too, so a guided deck's buttons reach the bridge through this session
const deckDir = option('deck') ? resolve(option('deck')) : null;
const askCommand = option('ask');
const walkName = option('walk');
// the bar with nothing playing, on this page to begin with: a whole address, or a path under the bridge's --app
const floorAt = option('bar');
const rehearseName = option('rehearse');
const filmName = option('film');
// one session to a port: a second start must not take the first one's key file or start a second bridge
const server = http.createServer();
await new Promise((free, taken) => {
  server.once('error', taken).listen(port, '127.0.0.1', free);
}).catch(() => {
  console.error(`Port ${port} is in use: a session is already running there. End that one first, or start this one with another --port.`);
  process.exit(1);
});
mkdirSync(join(dir, 'audio'), { recursive: true });
mkdirSync(resolve(keyFile, '..'), { recursive: true });
const token = randomBytes(24).toString('hex');
writeFileSync(keyFile, token, { mode: 0o600 });
const key = () => token;

// ---- the bridge ---------------------------------------------------------------------------------

let bridge = null;
let bridgeReady = false;
let stopping = false;
const batch = Boolean(rehearseName || filmName);
if (batch && !bridgeCommand) {
  console.error('A rehearsal or film needs a bridge.');
  process.exit(1);
}
const startup = batch && setTimeout(() => {
  console.error('The bridge timed out before it was ready (30 seconds).');
  bridge?.kill();
  stop(1);
}, 30000);
const asked = new Map();
let askId = 0;
if (bridgeCommand) {
  bridge = spawn('bash', ['-c', bridgeCommand], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = createInterface({ input: bridge.stdout });
  replies.on('line', (line) => {
    if (!bridge) return;
    let said;
    try {
      said = JSON.parse(line);
    } catch {
      return;
    }
    if (said.ready && !bridgeReady && !stopping) {
      clearTimeout(startup);
      bridgeReady = true;
      if (rehearseName) void rehearse(rehearseName);
      else if (filmName) void film(filmName);
      else if (walkName) void startWalk(walkName).then((started) => started.ok || console.log(`The walk did not start: ${started.why}`));
      else if (floorAt) void floor({ go: true });
    }
    // something pressed or asked in the bar on the page
    if (said.event) return void onPage(said.event).catch((error) => console.log(`The bar: ${error.message.split('\n')[0]}`));
    asked.get(said.id)?.done(said.answer);
    asked.delete(said.id);
  });
  const stopped = (reason) => {
    if (!bridge) return;
    bridgeReady = false;
    bridge.stdin.end();
    bridge = null;
    for (const { done, readOnly } of asked.values()) {
      const advice = readOnly ? 'Retry the read after reconnecting.' : 'The action may have run. Check the page before retrying.';
      done({ ok: false, why: `The bridge stopped replying (${reason}). ${advice}` });
    }
    asked.clear();
    console.log(`The bridge stopped replying (${reason}).`);
    if (batch && !stopping) stop(1);
  };
  bridge.on('error', error => stopped(error.message));
  // The last line has been delivered, but the process may still be waiting for input.
  replies.on('close', () => stopped('reply pipe closed'));
  replies.on('error', error => stopped(error.message));
  bridge.stdin.on('error', error => stopped(error.message));
  bridge.on('exit', (code, signal) => {
    console.log(`The bridge stopped (${code ?? signal}).`);
    stopped(code ?? signal);
  });
}
const toBridge = (route, body) =>
  new Promise((done) => {
    if (!bridge) return done({ ok: false, why: 'the bridge is not running' });
    const id = ++askId;
    const readOnly = ['status', 'check'].includes(route) ||
      (route === 'cmd' && ['where', 'find', 'read', 'check', 'frame'].includes(body?.cmd));
    asked.set(id, { done, readOnly });
    bridge.stdin.write(`${JSON.stringify({ id, route, body })}\n`);
  });

// ---- the voice ----------------------------------------------------------------------------------

const python = [join(voiceHome, 'venv/bin/python'), 'python3'].find((p) => p === 'python3' || existsSync(p));
const waiting = new Map();
let voice = null;
function voiceStopped() {
  voice = null;
  for (const [id, done] of waiting) done({ id });
  waiting.clear();
}

if (existsSync(voiceFile)) {
  voice = spawn(python, [new URL('./voice.py', import.meta.url).pathname, voiceFile], { stdio: ['pipe', 'pipe', 'inherit'] });
  createInterface({ input: voice.stdout }).on('line', (line) => {
    const said = JSON.parse(line);
    waiting.get(said.id)?.(said);
    waiting.delete(said.id);
  });
  voice.on('close', voiceStopped);
  voice.on('error', voiceStopped);
  voice.stdin.on('error', voiceStopped);
} else if (filmName) console.log(`No voice at ${voiceFile}: Check lines will be shown without sound.`);
else console.log(`No voice at ${voiceFile}: lines will be shown and read by the browser's own voice.`);

const spoken = (text) => Object.entries(pronounce).reduce((out, [written, said]) => out.replaceAll(written, said), text);

function speak(id, text) {
  if (!voice) return Promise.resolve({ id });
  return new Promise((done) => {
    waiting.set(id, done);
    voice.stdin.write(`${JSON.stringify({ id, text: spoken(text), out: join(dir, 'audio', `${id}.wav`) })}\n`);
  });
}

// ---- the transcript and the console -----------------------------------------------------------------

const began = Date.now();
let count = 0;
const lines = [];
const listeners = new Set();
function add(entry) {
  const line = { n: ++count, at: new Date().toISOString(), t: Math.round((Date.now() - began) / 100) / 10, ...entry };
  lines.push(line);
  appendFileSync(join(dir, 'transcript.jsonl'), `${JSON.stringify(line)}\n`);
  for (const send of listeners) send(line);
  return line;
}

const CONSOLE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Guide</title><link rel="icon" href="data:,">
<style>
body{margin:0;background:radial-gradient(60% 50% at 15% 0%,rgba(109,74,255,.14),transparent) #0b0a12;color:#f6f4ff;font:17px/1.55 "Geist Variable",Geist,"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;display:flex;flex-direction:column;height:100vh}
header{display:flex;gap:12px;align-items:center;padding:12px 18px;background:rgba(8,7,13,.7);border-bottom:1px solid #272438}
header b{flex:1;font:600 12px/1 "Geist Mono Variable","Geist Mono","Cascadia Mono",Consolas,monospace;letter-spacing:.06em;color:#b3aecb}
.tag{background:rgba(255,196,107,.13);border:1px solid rgba(255,196,107,.3);color:#ffc46b;border-radius:999px;padding:2px 12px;font-size:13px;font-weight:600}
button{font:inherit;font-size:14px;font-weight:600;border:1px solid rgba(255,255,255,.09);border-radius:10px;padding:7px 14px;background:rgba(255,255,255,.06);color:#e7e4f5;cursor:pointer} button:hover{background:rgba(255,255,255,.11)}
button[aria-pressed=true]{background:rgba(138,180,255,.16);border-color:rgba(138,180,255,.45);color:#8ab4ff}
main{flex:1;display:flex;min-height:0} #log{flex:1;overflow:auto;padding:22px} #mirror{display:none;flex:2;background:#08070d;align-items:center;justify-content:center} #mirror img{max-width:100%;max-height:100%}
#ask{display:none;gap:10px;padding:12px 18px;background:rgba(8,7,13,.7);border-top:1px solid #272438} #ask input{flex:1;font:inherit;padding:8px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:rgba(0,0,0,.35);color:inherit} #ask input:focus{outline:none;border-color:#8ab4ff}
#ask button,#start{border:0;color:#0b0a12;background:linear-gradient(100deg,#ffb86b,#ff7eb6 52%,#8ab4ff)}
.line{margin:0 0 16px;max-width:70ch} .who{font:500 11px/1.8 "Geist Mono Variable","Geist Mono","Cascadia Mono",Consolas,monospace;letter-spacing:.04em;color:#6f6a8a;display:block} .you{color:#b3aecb} .guide.now{color:#8ab4ff}
#start{display:none;position:fixed;inset:0;margin:auto;width:260px;height:64px;font-size:20px;border-radius:999px;box-shadow:0 14px 40px -12px rgba(255,126,182,.7)}
</style></head><body>
<header><b>Guide</b><span class="tag" id="label" hidden></span><button id="sound" aria-pressed="true">Sound</button><button id="mirrorBtn" aria-pressed="false">Show the page here</button></header>
<main><div id="log"></div><div id="mirror"><img alt="The page the guide is driving"></div></main>
<form id="ask"><input placeholder="Ask about the page" aria-label="Ask the guide"><button>Ask</button></form>
<button id="start">Start with sound</button>
<script>
const key = new URLSearchParams(location.search).get('key') ?? '';
const log = document.getElementById('log'), start = document.getElementById('start');
const label = ${JSON.stringify(label)}; if (label) { const tag = document.getElementById('label'); tag.textContent = label; tag.hidden = false; }
let sound = true, queue = [], playing = null;
const audio = new Audio();
function next() {
  if (playing || !queue.length) return;
  playing = queue.shift();
  for (const el of document.querySelectorAll('.now')) el.classList.remove('now');
  playing.el.classList.add('now');
  const done = () => { playing = null; next(); };
  if (!sound || playing.line.onPage) return done();
  if (playing.line.audio) {
    audio.src = '/audio/' + playing.line.audio + '?key=' + key; audio.onended = done; audio.onerror = done;
    audio.play().catch(() => { start.style.display = 'block'; queue.unshift(playing); playing = null; });
  } else if ('speechSynthesis' in window) { const u = new SpeechSynthesisUtterance(playing.line.text); u.onend = done; u.onerror = done; speechSynthesis.speak(u); }
  else done();
}
function show(line, old) {
  const p = document.createElement('p'); p.className = 'line ' + line.who;
  const who = document.createElement('span'); who.className = 'who'; who.textContent = line.who === 'guide' ? 'Guide' : line.who === 'you' ? 'You' : line.who;
  p.append(who, document.createTextNode(line.text)); log.append(p); log.scrollTop = log.scrollHeight;
  if (line.who === 'guide' && !old) { queue.push({ line, el: p }); next(); }
}
start.onclick = () => { start.style.display = 'none'; next(); };
document.getElementById('sound').onclick = (e) => { sound = !sound; e.target.setAttribute('aria-pressed', sound); if (!sound) { audio.pause(); playing = null; queue = []; } };
let mirror = false, img = document.querySelector('#mirror img');
const frame = () => { if (!mirror) return; const n = new Image(); n.onload = () => { img.src = n.src; setTimeout(frame, 700); }; n.onerror = () => setTimeout(frame, 2000); n.src = '/mirror?key=' + key + '&t=' + Date.now(); };
document.getElementById('mirrorBtn').onclick = (e) => { mirror = !mirror; e.target.setAttribute('aria-pressed', mirror); document.getElementById('mirror').style.display = mirror ? 'flex' : 'none'; frame(); };
const ask = document.getElementById('ask'); if (${JSON.stringify(Boolean(askCommand))}) ask.style.display = 'flex';
ask.onsubmit = (e) => { e.preventDefault(); const box = ask.querySelector('input'), text = box.value.trim(); if (!text) return; box.value = ''; fetch('/ask?key=' + key, { method: 'POST', body: JSON.stringify({ text }) }); };
fetch('/lines?key=' + key).then((r) => r.json()).then((old) => { old.forEach((l) => show(l, true)); new EventSource('/events?key=' + key).onmessage = (m) => show(JSON.parse(m.data)); });
</script></body></html>`;

// ---- recording ----------------------------------------------------------------------------------
// "Record this": pictures of the driven tab a few times a second, plus the lines already kept with
// their audio and times. Stopping turns them into a video, subtitles and a written walkthrough, and,
// when asked (guide record stop --gif), GIFs: the whole recording and one for each step of a walk.

const run = promisify(execFile);
let recording = null;

function startRecording() {
  if (recording) return { ok: true, already: true };
  const folder = join(dir, `recording-${String(Date.now()).slice(-8)}`);
  mkdirSync(join(folder, 'frames'), { recursive: true });
  const current = recording = { folder, began: Date.now(), frames: [], from: count, busy: null };
  const picture = async () => {
    const shot = await toBridge('cmd', { cmd: 'frame' });
    // one that comes after the end is only of use when there is no other
    const late = recording !== current;
    if (shot?.ok && (!late || !current.frames.length)) {
      const file = `frames/${String(current.frames.length + 1).padStart(5, '0')}.jpg`;
      writeFileSync(join(folder, file), Buffer.from(shot.jpeg, 'base64'));
      current.frames.push({ file, t: late ? 0 : (Date.now() - current.began) / 1000 });
    }
    current.busy = null;
  };
  current.timer = setInterval(() => (current.busy ??= picture()), 400);
  add({ who: 'note', text: 'Recording started.' });
  return { ok: true, folder };
}

async function stopRecording({ gif = false, width = 960 } = {}) {
  if (!recording) return { ok: false, why: 'nothing is being recorded' };
  const done = recording;
  clearInterval(done.timer);
  recording = null;
  const length = (Date.now() - done.began) / 1000;
  // a slow page may still be at its first picture
  if (!done.frames.length && done.busy) await Promise.race([done.busy, sleep(20000)]);
  if (!done.frames.length) return { ok: false, why: 'no pictures of the page were taken' };
  const offset = (done.began - began) / 1000;
  const said = lines.filter((l) => l.n > done.from && l.who !== 'note').map((l) => ({ ...l, t: Math.max(0, l.t - offset) }));
  // each picture is held until the next one
  const list = done.frames.map((f, i) => `file '${f.file}'\nduration ${(((done.frames[i + 1]?.t ?? length) - f.t) || 0.4).toFixed(3)}`).join('\n');
  writeFileSync(join(done.folder, 'frames.txt'), `${list}\nfile '${done.frames.at(-1).file}'\n`);
  const narration = said.filter((line) => line.who === 'guide').map((line) => ({
    at: line.t, seconds: line.seconds ?? reading(line.text), text: line.text,
    file: line.audio ? join(dir, 'audio', line.audio) : undefined,
  }));
  const video = join(done.folder, 'session.mp4');
  await assemble({ pictures: { list: join(done.folder, 'frames.txt') }, length, out: video, lines: narration, label, width: 1600 }).end();
  writeFileSync(join(done.folder, 'session.srt'), srt(narration));
  // the written walkthrough: what was asked, what was said, and the page as it looked when each line ended
  const out = [`# Walkthrough of a live session, ${new Date(done.began).toLocaleString('en-US')}`, '', ...(label ? [`**${label}.** Not for sharing.`, ''] : [])];
  mkdirSync(join(done.folder, 'pictures'), { recursive: true });
  said.forEach((l, i) => {
    if (l.who === 'you') return out.push(`## ${l.text}`, '');
    out.push(l.text, '');
    const at = l.t + (l.seconds ?? 0);
    const frame = done.frames.findLast((f) => f.t <= at) ?? done.frames[0];
    const picture = `pictures/${String(i + 1).padStart(3, '0')}.jpg`;
    writeFileSync(join(done.folder, picture), readFileSync(join(done.folder, frame.file)));
    out.push(`![The page at this point](${picture})`, '');
  });
  writeFileSync(join(done.folder, 'walkthrough.md'), out.join('\n'));
  writeFileSync(join(done.folder, 'steps.json'), JSON.stringify(said, null, 1));
  // GIFs, when asked for: the whole recording, and one for each step of a walk played in it. A GIF has
  // no sound, so what was said is the bar on the page. They are cut from the video, with its label.
  const gifs = [];
  if (gif) {
    const wide = Math.min(1600, Math.max(320, Math.round(Number(width) || 960)));
    const cut = async (from, seconds, file) => {
      await run('ffmpeg', ['-y', '-loglevel', 'error', '-ss', from.toFixed(2), '-t', seconds.toFixed(2), '-i', video, '-filter_complex', `fps=8,scale=${wide}:-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`, file]);
      gifs.push({ file, seconds: Math.round(seconds), megabytes: Math.round(statSync(file).size / 104857.6) / 10 });
    };
    await cut(0, length, join(done.folder, 'session.gif'));
    const steps = lines.filter((l) => l.n > done.from && l.who === 'note' && /^Step \d+ of \d+: /.test(l.text)).map((l) => ({ t: Math.max(0, l.t - offset), n: Number(/^Step (\d+)/.exec(l.text)[1]), title: l.text.replace(/^Step \d+ of \d+: /, '') }));
    if (steps.length) mkdirSync(join(done.folder, 'steps'), { recursive: true });
    for (const [i, step] of steps.entries()) {
      const until = steps[i + 1]?.t ?? length;
      const name = step.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
      // a step that was only passed through is not worth a picture; one walked twice keeps both
      if (until - step.t >= 1.5) await cut(step.t, until - step.t, join(done.folder, 'steps', `${String(i + 1).padStart(2, '0')}-step-${step.n}-${name}.gif`));
    }
  }
  add({ who: 'note', text: `Recording saved: ${video}${gifs.length ? `, and ${gifs.length} GIF${gifs.length > 1 ? 's' : ''}` : ''}` });
  return { ok: true, video, seconds: Math.round(length), walkthrough: join(done.folder, 'walkthrough.md'), subtitles: join(done.folder, 'session.srt'), gifs: gif ? gifs : undefined, private: Boolean(label) };
}

let spokenLines = 0;
const nextLineId = () => `line-${String(++spokenLines).padStart(4, '0')}`;

/** Show a line and speak it: it is heard as soon as its audio exists, which for a warm voice is a fraction of a second. */
async function sayLine(text, { caption = true } = {}) {
  const id = nextLineId();
  const made = await speak(id, text);
  // on the page too, when it has the bar: as text, and by voice there so no second tab is needed for sound
  let onPage = false;
  if (caption) await draw({ ...(view ? {} : { head: 'Guide', next: '' }), caption: answering && saidNow.length ? `${saidNow.join(' ')} ${text}` : text });
  if (view) {
    if (answering) saidNow.push(text);
    if (!sound) onPage = true;
    else if (made.seconds) onPage = Boolean((await toBridge('cmd', { cmd: 'speak', audio: readFileSync(join(dir, 'audio', `${id}.wav`)).toString('base64') }))?.played);
  }
  return add({ who: 'guide', text, audio: made.seconds ? `${id}.wav` : undefined, seconds: made.seconds, onPage: onPage || undefined });
}

// ---- the bar on the page, and the walk --------------------------------------------------------------
// The bridge draws a bar in the tab it drives: the line being said, Back and Next, and a box to ask in
// (F2). The bar only reports what was pressed; what that means is decided here. --walk plays a deck's
// steps on that page: each step's lines are shown and spoken, its Show me is done, its My turn is
// waited for and its Check is read out, and then it waits for Next (F8) unless Auto is on. Asking
// pauses it. Continue (F8 again) puts the page back on the step and carries on from there. The bar's
// Steps list jumps to any step. --bar puts the bar up with no walk running: a question asked then is
// answered on whatever page shows the answer, the page stays there, and the bar's Walks list starts a walk.

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
/** what the bar shows, or null while the page has no bar */
let view = null;
let sound = true;
/** a walk that is running: its steps and where it is */
let walk = null;
/** stopped for a question: nothing moves until Continue */
let paused = false;
/** the question being answered or just answered, and what the guide has said to it so far */
let question = '';
let saidNow = [];
/** where the page was when the question came (its address and its open dialog), and what answering did to it */
let place = null;
let moved = { clicked: false, went: false };
/** Nothing is being asked and nothing is paused: the state a walk starts in, a jump lands in, and the bar rests in. */
function settle() {
  paused = false;
  question = '';
  saidNow = [];
  place = null;
  moved = { clicked: false, went: false };
}

async function draw(patch) {
  view = { ...(view ?? {}), ...patch, sound };
  const drawn = await toBridge('cmd', { cmd: 'bar', state: view });
  return Boolean(drawn?.shown);
}

/** how long a line takes to read, for a step with no voice */
const reading = (text) => Math.max(3, Math.round(text.split(/\s+/).length / 2.6));

/** Say one of a deck's own lines: its made audio on the page when there is some, otherwise a fresh voice. Gives the seconds it takes. */
async function deckLine(line) {
  const file = line.audio && join(walk.dir, 'audio', line.audio);
  if (sound && file && existsSync(file)) {
    const clip = readFileSync(file);
    const got = await toBridge('cmd', { cmd: 'speak', audio: clip.toString('base64') });
    if (got?.played) {
      const seconds = line.seconds ?? got.seconds ?? reading(line.text);
      const audio = recording ? `${nextLineId()}.mp3` : undefined;
      if (audio) writeFileSync(join(dir, 'audio', audio), clip);
      add({ who: 'guide', text: line.text, audio, seconds, onPage: true });
      return seconds;
    }
  }
  if (!sound) {
    add({ who: 'guide', text: line.text, onPage: true });
    return reading(line.text);
  }
  return (await sayLine(line.text, { caption: false })).seconds ?? reading(line.text);
}

const stepText = (step) => step.lines.map((line) => line.text).join(' ') || step.title;
const stepHead = () => `${walk.title} \u00b7 ${walk.at + 1} of ${walk.steps.length} \u00b7 ${walk.steps[walk.at].title}`;

function checkLine(total, bad) {
  if (bad) return `Check: ${bad} of ${total} do not match.`;
  return total === 1 ? 'Check: it matches.' : `Check: all ${total} match.`;
}

function findWalk(name) {
  if (!deckDir) return null;
  const direct = join(deckDir, name, 'walk.json');
  if (existsSync(direct) && JSON.parse(readFileSync(direct, 'utf8')).deck === name) return direct;
  // a deck may keep its files under another folder name
  for (const folder of readdirSync(deckDir, { withFileTypes: true })) {
    const file = join(deckDir, folder.name, 'walk.json');
    if (folder.isDirectory() && existsSync(file) && JSON.parse(readFileSync(file, 'utf8')).deck === name) return file;
  }
  return null;
}

/** the walks this session can play: every built deck under --deck that has one */
function walks() {
  if (!deckDir) return [];
  return readdirSync(deckDir, { withFileTypes: true }).flatMap((folder) => {
    const file = join(deckDir, folder.name, 'walk.json');
    if (!folder.isDirectory() || !existsSync(file)) return [];
    const made = JSON.parse(readFileSync(file, 'utf8'));
    return [{ name: made.deck, title: made.title, steps: made.steps.length }];
  });
}

/** the list behind the bar's one extra button: the steps of the walk that is running, or the walks there are */
const menu = () =>
  walk
    ? { label: 'Steps', items: [...walk.steps.map((step, n) => ({ label: `${n + 1}. ${step.title}`, kind: 'goto', n, now: n === walk.at })), ...(floorAt ? [{ label: 'End this walk', kind: 'stop' }] : [])] }
    : { label: 'Walks', items: walks().map((made) => ({ label: `${made.title} (${made.steps} steps)`, kind: 'walk', name: made.name })) };

/** nothing is playing and the session was started with --bar: there is nothing to pause, and no step to put the page back on */
const free = () => Boolean(floorAt) && !walk;

/** The bar with nothing playing: ask about any page, or pick a walk. */
async function floor({ go = false } = {}) {
  if (go) {
    const there = await toBridge('cmd', { cmd: 'goto', to: floorAt });
    if (!there?.ok) console.log(`The bar's first page did not open: ${there?.why}`);
  }
  settle();
  const list = menu();
  await draw({ head: 'Guide', caption: `Ready. F2 to ask about any page.${list.items.length ? ' Walks lists the walkthroughs.' : ''}`, asked: '', mark: '', next: '', back: false, auto: undefined, busy: false, menu: list });
  return { ok: true };
}

async function startWalk(name) {
  const file = name && findWalk(name);
  if (!file) return { ok: false, why: `No walk for "${name}". Run "npm run make ${name}", build, and start the session with --deck.` };
  const made = JSON.parse(readFileSync(file, 'utf8'));
  if (walk) clearTimeout(walk.timer);
  const current = walk = { ...made, dir: dirname(file), at: 0, run: 0, auto: false, done: false, shown: -1, report: '', timer: null };
  settle();
  // the bar needs a tab the guide may act in: the first address the steps go to, in a tab of its own if need be
  const first = walk.steps.flatMap((step) => step.live?.show ?? []).find((action) => 'go' in action)?.go;
  if (first) {
    const there = await toBridge('cmd', { cmd: 'goto', to: first, app: walk.app });
    if (walk !== current || current.run !== 0) return { ok: false, why: 'The walk changed.' };
    if (!there?.ok) return { ok: false, why: there?.why ?? 'the page did not open' };
  }
  add({ who: 'note', text: `Walk: ${walk.title}, ${walk.steps.length} steps. F8 or Next goes on, F2 asks.` });
  void arrive(0);
  return { ok: true, steps: walk.steps.length };
}

async function stopWalk() {
  if (walk) {
    walk.run++;
    clearTimeout(walk.timer);
  }
  walk = null;
  paused = false;
  question = '';
  await toBridge('cmd', { cmd: 'hush' });
  await toBridge('cmd', { cmd: 'clear' });
  // a session with the bar always up keeps it, for questions and for the next walk
  if (floorAt) return floor();
  await toBridge('cmd', { cmd: 'bar', state: null });
  view = null;
  return { ok: true };
}

/** The step someone means: its number, its name, or words from its title or its lines. -1 when there is none. */
function stepAt(to) {
  const text = String(to ?? '').trim().toLowerCase();
  if (!walk || !text) return -1;
  if (/^\d+$/.test(text)) return Number(text) >= 1 && Number(text) <= walk.steps.length ? Number(text) - 1 : -1;
  const ways = [(step) => step.name?.toLowerCase() === text, (step) => step.title.toLowerCase().includes(text), (step) => stepText(step).toLowerCase().includes(text)];
  for (const fits of ways) {
    const at = walk.steps.findIndex(fits);
    if (at >= 0) return at;
  }
  return -1;
}

/**
 * Go straight to a step, from wherever the walk is. A step leans on the ones before it (a month
 * picked, a dialog opened), so the page is made ready first: dialogs are shut, and the Show me of
 * every step since the last one that opens a page is done again, without its words. If one of those
 * steps is the viewer's own click and the page is not past it, the walk lands there instead.
 */
async function jump(at) {
  if (!walk || !Number.isInteger(at) || at < 0 || at >= walk.steps.length) return { ok: false, why: 'There is no such step.' };
  const current = walk;
  const run = ++current.run;
  const mine = () => walk === current && current.run === run;
  clearTimeout(walk.timer);
  // the page is as the steps left it only if they were played in order and no answer has moved it since
  const inOrder = walk.done && !paused && !question && !(moved.clicked || moved.went);
  const was = walk.at;
  settle();
  walk.moving = null;
  walk.shown = -1;
  const opens = (step) => Boolean(step.live?.show?.some((action) => 'go' in action));
  let from = at;
  // a step that is words only needs nothing from the page
  if (walk.steps[at].live) while (from > 0 && !opens(walk.steps[from])) from--;
  const reuse = inOrder && was >= from && was < at;
  if (reuse) from = was + 1;
  void (async () => {
    await toBridge('cmd', { cmd: 'hush' });
    if (!mine()) return;
    await draw({ head: `${walk.title} \u00b7 going to step ${at + 1}`, caption: 'Getting the page ready for that step.', asked: '', mark: 'One moment', busy: true, next: '', back: false });
    // When reusing a completed step, its open dialog is part of the prepared page.
    for (let i = 0, now = !reuse && await toBridge('cmd', { cmd: 'where' }); i < 3 && mine() && now?.ok && now.dialog; i++) {
      await toBridge('cmd', { cmd: 'close' });
      now = await toBridge('cmd', { cmd: 'where' });
    }
    let land = at;
    for (let n = from; n < at && mine(); n++) {
      const live = walk.steps[n].live ?? {};
      const did = live.show ? await toBridge('show', { live: { show: live.show }, app: walk.app, quick: true }) : { ok: true };
      if (!mine()) return;
      const past = did?.ok && live.turn ? Boolean((await toBridge('turn', { live: { turn: live.turn }, app: walk.app, peek: true }))?.reached) : true;
      if (!did?.ok || !past) {
        land = n;
        add({ who: 'note', text: did?.ok ? `Step ${at + 1} comes after your own click in step ${n + 1}, so the walk is at step ${n + 1}.` : `The page did not get ready for step ${at + 1}: step ${n + 1} did not work.` });
        break;
      }
    }
    if (mine()) void arrive(land);
  })();
  return { ok: true, at: at + 1, of: walk.steps.length, step: walk.steps[at].title };
}

/** What an answer asked for that waits until the answer has been said: starting a walk, or jumping to a step. */
let after = null;
async function thenGo(result) {
  if (!after) return false;
  const go = after;
  after = null;
  // long enough for the answer to be heard, or read when there is no sound
  const seconds = (result?.said ?? []).reduce((sum, line) => sum + Math.max(line.seconds ?? 0, 2.5), 0);
  await sleep(Math.min(9000, seconds * 1000 + 400));
  const did = await go();
  if (!did.ok && view) await draw({ caption: did.why, mark: '', busy: false });
  return true;
}

/**
 * Come to a step: show its words, say them while the page moves, wait for the viewer's own click if
 * it has one, read its check, then wait. `again` is for a step that was cut short by a question:
 * what it already did on the page is not done twice.
 */
async function arrive(at, { again = false } = {}) {
  const current = walk;
  const run = ++current.run;
  const mine = () => walk === current && current.run === run && !paused;
  clearTimeout(walk.timer);
  Object.assign(walk, { at, done: false, report: '' });
  const step = walk.steps[at];
  const text = stepText(step);
  const last = at === walk.steps.length - 1;
  await toBridge('cmd', { cmd: 'hush' });
  if (!mine()) return;
  await draw({ head: stepHead(), caption: text, asked: '', mark: '', back: at > 0, next: last ? '' : 'Next (F8)', auto: walk.auto, busy: false, menu: menu() });
  if (!mine()) return;
  add({ who: 'note', text: `Step ${at + 1} of ${walk.steps.length}: ${step.title}` });
  // the page moves while the line is said
  // noted when it lands, even if a question has cut the step short by then; said again, the step waits for that same move
  let moving = again && walk.moving?.at === at ? walk.moving.done : null;
  if (!moving && step.live?.show && !(again && walk.shown === at)) {
    moving = toBridge('show', { live: { show: step.live.show }, app: walk.app });
    walk.moving = { at, done: moving };
    void moving.then((did) => did?.ok && walk === current && current.at === at && current.moving?.done === moving && (current.shown = at));
  }
  for (const line of step.lines) {
    if (!mine()) return;
    const seconds = await deckLine(line);
    for (const end = Date.now() + seconds * 1000; Date.now() < end && mine(); ) await sleep(150);
  }
  const shown = moving && (await moving);
  if (!mine()) return;
  let under = '';
  if (shown && !shown.ok) {
    under = shown.refused ? `The guide stopped here: ${shown.why}` : `The page did not get there: ${shown.why}`;
    keep('Show me on this step', under);
    await draw({ caption: `${text}\n\n${under}` });
  }
  if (step.live?.turn && !(shown && !shown.ok)) {
    await draw({ caption: `${text}\n\nYour click: ${step.live.turn.says}`, mark: 'Waiting for your click' });
    if (!mine()) return;
    let got = await toBridge('turn', { live: { turn: step.live.turn }, app: walk.app });
    while (mine() && got?.ok && !got.reached) got = await toBridge('turn', { live: { turn: step.live.turn }, app: walk.app, again: true });
    if (!mine()) return;
    if (!got?.ok) under = `The guide could not wait for that click: ${got?.why ?? 'no answer'}`;
    await draw({ caption: under ? `${text}\n\n${under}` : text, mark: '' });
  }
  if (!mine()) return;
  if (step.live?.check && !(shown && !shown.ok)) {
    const read = await toBridge('check', { live: { check: step.live.check } });
    if (!mine()) return;
    const all = read?.results ?? [];
    const results = all.filter((r) => !r.skipped);
    const bad = results.filter((r) => !r.ok);
    walk.report = !read?.ok
      ? `Check: no answer from the page (${read?.why ?? 'unknown'})`
      : !results.length
        ? ''
        : !bad.length
          ? `Check: ${results.length === 1 ? `${results[0].label}: ${results[0].got}${results[0].want ? ` matches ${results[0].want}` : ''}` : `all ${results.length} match`}.`
          : `Check: ${bad.map((r) => `${r.label}: ${r.got}${r.want ? ` does not match ${r.want}` : ''}`).join('; ')}.`;
    if (walk.report) {
      await draw({ caption: `${text}\n\n${walk.report}` });
      if (!mine()) return;
      if (bad.length) keep('Check on this step', walk.report);
      const seconds = (await sayLine(checkLine(results.length, bad.length), { caption: false })).seconds ?? 2;
      for (const end = Date.now() + seconds * 1000; Date.now() < end && mine(); ) await sleep(150);
      if (!mine()) return;
    }
  }
  walk.done = true;
  if (last) return void (await draw({ mark: 'End of the walkthrough' }));
  scheduleAuto(current, run);
}

function scheduleAuto(current, run) {
  if (walk !== current || current.run !== run) return;
  clearTimeout(current.timer);
  if (!current.auto || !current.done || paused || current.at >= current.steps.length - 1) return;
  current.timer = setTimeout(() => {
    if (walk === current && current.run === run && current.auto && !paused) void arrive(current.at + 1);
  }, 2500);
}

/** Stop for a question: the voice, the timer and whatever the step was in the middle of. */
async function pause() {
  if (paused) return;
  if (free()) return void (await toBridge('cmd', { cmd: 'hush' }));
  paused = true;
  if (walk) clearTimeout(walk.timer);
  await toBridge('cmd', { cmd: 'hush' });
  if (view) await draw({ mark: 'Paused', next: 'Continue (F8)' });
}

/**
 * Put the page back where it was when the question came: shut what answering opened, go back to
 * the address, and do the step's Show me again only if that is not enough (answering went to
 * another page, or shut the dialog the step had open).
 */
async function putBack() {
  if (!place || !(moved.clicked || moved.went)) return;
  let now = await toBridge('cmd', { cmd: 'where' });
  for (let i = 0; i < 3 && now?.ok && now.dialog && now.dialog !== place.dialog; i++) {
    await toBridge('cmd', { cmd: 'close' });
    now = await toBridge('cmd', { cmd: 'where' });
  }
  if (now?.ok && now.address !== place.address) await toBridge('cmd', { cmd: 'goto', to: place.address });
  const step = walk?.steps[walk.at];
  if (step?.live?.show && (moved.went || (now?.dialog ?? null) !== place.dialog)) {
    const did = await toBridge('show', { live: { show: step.live.show }, app: walk.app });
    if (did?.ok) walk.shown = walk.at;
    walk.moving = null;
  }
  await toBridge('cmd', { cmd: 'clear' });
  moved = { clicked: false, went: false };
}

/** Continue: the page goes back to the step it was on, and the walk carries on from there. */
let resuming = false;
async function resume() {
  if (resuming) return;
  resuming = true;
  question = '';
  saidNow = [];
  try {
    if (view && (moved.clicked || moved.went)) await draw({ asked: '', mark: 'Going back', busy: true, next: '', ...(walk ? { caption: stepText(walk.steps[walk.at]) } : {}) });
    await putBack();
  } finally {
    resuming = false;
  }
  paused = false;
  if (!walk) return void (await draw({ caption: '', asked: '', mark: '', next: '', busy: false }));
  const step = walk.steps[walk.at];
  // a step that was cut short is said again from its top, without doing twice what it already did on the page
  if (!walk.done) return void arrive(walk.at, { again: true });
  const current = walk;
  const run = current.run;
  const last = walk.at === walk.steps.length - 1;
  await draw({ head: stepHead(), caption: walk.report ? `${stepText(step)}\n\n${walk.report}` : stepText(step), asked: '', mark: last ? 'End of the walkthrough' : '', busy: false, next: last ? '' : 'Next (F8)' });
  scheduleAuto(current, run);
}

/** Next, or F8: Continue after a question, otherwise the next step. */
async function onward() {
  if (answering) return;
  if (paused || question) return resume();
  if (!walk || walk.at >= walk.steps.length - 1) return;
  return arrive(walk.at + 1);
}

/** A question typed in the bar on the page. */
async function pageAsk(text) {
  if (answering || !text.trim()) return;
  await pause();
  // a follow-up keeps the place the first question was asked from
  if (!question && !free()) {
    moved = { clicked: false, went: false };
    const now = await toBridge('cmd', { cmd: 'where' });
    place = now?.ok ? { address: now.address, dialog: now.dialog ?? null } : null;
  }
  question = text;
  await draw({ asked: text, caption: 'Looking at the page.', mark: 'Looking', busy: true, next: '' });
  const step = walk?.steps[walk.at];
  const where = step ? { deck: walk.title, slide: step.title, at: `step ${walk.at + 1} of ${walk.steps.length}`, line: stepText(step), report: walk.report || undefined } : {};
  const result = await answer(text, { ...where, bar: true, free: free() });
  if (!result.ok) {
    await draw({ caption: `No answer this time: ${result.why}` });
    keep(`Asked: "${text}"`, `No answer came back: ${result.why}`);
  }
  // the answer started a walk or jumped to a step: that plays now, and there is nothing to continue
  if (await thenGo(result)) return;
  if (free()) {
    // nothing was playing, so there is nothing to go back to: the page stays where the answer left it
    question = '';
    saidNow = [];
    return void (await draw({ mark: '', busy: false, next: '' }));
  }
  await draw({ mark: 'Paused', busy: false, next: 'Continue (F8)' });
}

async function onPage(event) {
  if (event.kind === 'ask') return pageAsk(event.text ?? '');
  if (event.kind === 'askopen') return pause();
  // the box was shut without a question: carry on
  if (event.kind === 'askclose') return answering || question || free() ? undefined : resume();
  // picked from the bar's list
  if (event.kind === 'goto') return walk && !answering ? jump(event.n) : undefined;
  if (event.kind === 'walk') return answering ? undefined : startWalk(event.name).then((started) => started.ok || draw({ caption: started.why }));
  if (event.kind === 'stop') return answering ? undefined : stopWalk();
  if (event.kind === 'next') return onward();
  if (event.kind === 'back') return walk && !answering && !paused ? arrive(Math.max(0, walk.at - 1)) : undefined;
  if (event.kind === 'sound') {
    sound = !sound;
    if (!sound) await toBridge('cmd', { cmd: 'hush' });
    return void (await draw({}));
  }
  if (event.kind === 'auto' && walk) {
    walk.auto = !walk.auto;
    scheduleAuto(walk, walk.run);
    await draw({ auto: walk.auto });
  }
}

// ---- kept for later ---------------------------------------------------------------------------------
// What the guide could not answer from the pages, and anything it would not do, in one list in the
// session folder, to read after the meeting.

function keep(what, why) {
  const file = join(dir, 'open-questions.md');
  if (!existsSync(file)) writeFileSync(file, `# Open questions and refusals\n\nFrom the live session that began ${new Date(began).toLocaleString('en-US')}. Each line: when, where in the walkthrough, what was asked or tried, and why it is open.\n\n`);
  const tidy = (text) => text.replace(/\s+/g, ' ').trim().replace(/[.]$/, '');
  const where = walk ? `step ${walk.at + 1} (${walk.steps[walk.at].title})` : 'no walkthrough running';
  appendFileSync(file, `- ${new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}, ${where}. ${tidy(what)}. ${tidy(why)}.\n`);
  add({ who: 'note', text: `Kept for later: ${tidy(why)}.` });
  return { ok: true, file };
}

// ---- questions ----------------------------------------------------------------------------------
// "Ask": a question typed in the deck or on the console is handed to --ask, a command that gets the
// question and where the person is on its input. It answers by running `guide say` (after pointing
// at the page with the other guide commands, if it likes), or simply by printing the answer. One
// question at a time. WAG_ASK_ID is the same for the whole session and WAG_ASK_N counts the
// questions, so the command can keep one conversation going from the first question to the last.
// WAG_ASK_CONTEXT is the question and where the person is as JSON (see contextFor), for an
// answerer that is a program and not a reader: one that passes the question on to another service, say.

const talkId = randomUUID();
let questions = 0;
let answering = false;

/**
 * What an answerer is told with a question: one shape, whoever answers and wherever it was asked.
 * It goes to the answerer twice: as plain sentences on its input, and whole, as JSON, in
 * WAG_ASK_CONTEXT. It is never written to the session folder, because `shows` is the page's own text.
 *   question   what was asked
 *   from       'bar' (the bar on the page) or 'deck' (the Ask box of a deck or of the console)
 *   page       { address, title, dialog, clicks, shows } or null with no bridge: where the driven tab is, the
 *              dialog open on it, the viewer's own last clicks, and the text of that dialog or page (cut at 4,000 characters)
 *   step       { deck, title, at, line, words, buttons, report } or null: the step of the walkthrough they are on
 *   playing    whether a walk is playing on the page; `steps` are its step titles, in order
 *   comesBack  whether the page is put back where it was once they continue (it stays put when nothing is playing)
 *   walks      [{ name, title, steps }]: the walks that could be started
 * What an answerer may do with it: say (guide say), and show (guide goto, click, choose, highlight:
 * look-only). Anything that changes something stays the viewer's own click, and is only put in words.
 */
function contextFor(text, where = {}, page, shown) {
  return {
    question: text,
    from: where.bar ? 'bar' : 'deck',
    page: page?.ok ? { address: page.address, title: page.title ?? '', dialog: page.dialog ?? null, clicks: page.viewerClicks ?? [], shows: shown?.ok ? (shown.text ?? '') : '' } : null,
    step: where.deck ? { deck: where.deck, title: where.slide, at: where.at, line: where.line, words: where.words, buttons: where.buttons, report: where.report } : null,
    playing: Boolean(walk),
    steps: walk ? walk.steps.map((step) => step.title) : [],
    comesBack: Boolean(where.bar) && !where.free,
    walks: walks(),
  };
}

/** The same context as plain sentences, for an answerer that reads its input. */
const promptFor = (c) =>
  [
    c.step && `The person is in the guided deck "${c.step.deck}", on "${c.step.title}" (${c.step.at}).`,
    c.step?.line && `The line said there: "${c.step.line}"`,
    c.step?.words && `On the slide: ${c.step.words}`,
    c.step?.buttons && `This step's buttons. ${c.step.buttons}`,
    c.step?.report && `The last result shown to them: ${c.step.report}`,
    c.from === 'bar' && c.comesBack && 'They asked from the bar on the page itself, with the walkthrough paused. Your guide say shows there. When they continue, the page is put back on the step, so you need not put it back.',
    c.from === 'bar' && !c.comesBack && 'No walkthrough is playing. They asked from the bar on the page itself, and your guide say shows there. The page stays where you leave it: go to the page that answers them and point at what you mean.',
    c.playing && `Only if they ask to go to another part of this walkthrough: guide walk goto <number>. Its steps: ${c.steps.map((title, n) => `${n + 1}. ${title}`).join('; ')}.`,
    !c.playing && c.walks.length && `Only if they ask for a walkthrough: guide walk start <name>. There are: ${c.walks.map((made) => `${made.name} (${made.title})`).join('; ')}.`,
    (c.playing || c.walks.length) && 'A start or a jump plays once your guide say has been heard, so say in one sentence what is about to play.',
    c.page && `The page now: ${c.page.address}${c.page.dialog ? `, with the dialog "${c.page.dialog}" open` : ''}${c.page.clicks.length ? `. Their last clicks: ${c.page.clicks.join('; ')}` : ''}.`,
    // what the page says, read a moment ago, so that most questions need no looking first
    c.page?.shows && `What ${c.page.dialog ? 'the open dialog' : 'the page'} shows now:\n${c.page.shows}\n(That is the end of what it shows. guide find or guide read gets a part that was cut off.)`,
    `They ask: ${c.question}`,
  ]
    .filter(Boolean)
    .join('\n');

async function answer(text, where) {
  if (!askCommand) return { ok: false, why: 'This session has nothing to answer questions with. Start it with --ask.' };
  if (!text?.trim()) return { ok: false, why: 'There was no question.' };
  if (answering) return { ok: false, why: 'Still answering the last question.' };
  answering = true;
  saidNow = [];
  add({ who: 'you', text });
  const from = count;
  try {
    const soon = (asked, ms) => Promise.race([asked, new Promise((done) => setTimeout(() => done(null), ms))]);
    const page = bridge ? await soon(toBridge('cmd', { cmd: 'where' }), 4000) : null;
    const shown = page?.ok ? await soon(toBridge('cmd', { cmd: 'read', most: 4000 }), 4500) : null;
    const context = contextFor(text, where, page, shown);
    const printed = await new Promise((done, fail) => {
      const env = { ...process.env, WAG_ASK_ID: talkId, WAG_ASK_N: String(++questions), WAG_ASK_CONTEXT: JSON.stringify(context), GUIDE_SESSION: `http://127.0.0.1:${port}`, GUIDE_KEY_FILE: keyFile };
      const child = spawn('bash', ['-c', askCommand], { stdio: ['pipe', 'pipe', 'inherit'], env });
      let out = '';
      child.stdout.on('data', (chunk) => (out += chunk));
      const timer = setTimeout(() => {
        child.kill();
        fail(new Error('No answer in two minutes.'));
      }, 120000);
      child.on('error', fail);
      child.on('exit', () => {
        clearTimeout(timer);
        done(out.trim());
      });
      child.stdin.on('error', () => {});
      child.stdin.end(promptFor(context));
    });
    // what the guide said while it answered; if it only printed, that is the answer
    let said = lines.filter((line) => line.n > from && line.who === 'guide');
    if (!said.length && printed) said = [await sayLine(printed)];
    if (!said.length) return { ok: false, why: 'No answer came back.' };
    return { ok: true, said: said.map((line) => ({ text: line.text, audio: line.audio, seconds: line.seconds })) };
  } catch (error) {
    return { ok: false, why: error.message.split('\n')[0] };
  } finally {
    answering = false;
  }
}

// ---- rehearsal --------------------------------------------------------------------------------------
// --rehearse NAME plays a walk's steps with nobody watching: no voice, no bar, no waiting for Next.
// Each step's Show me is done and its Check is read. A step's own click is never pressed: the
// rehearsal only looks whether its button is there, and leaves that step's check unread. It prints
// which steps work, writes the same with more detail to rehearsal.md in the session folder, and
// ends: with 0 when no step failed, with 1 when one did. rehearsal.json is the same for a program:
// { deck, title, at, ok, steps: [{ step, name, title, state, reason, seconds, checks, did }] }, where
// state is "works", "words only", "your click", "failed", "stopped" (the guide would not do it) or
// "check differs", and reason is null for the first two.

// Filming and rehearsal never perform a viewer's click. Only read a dependent check
// when the page has already reached the requested state.
async function previewTurn(turn, app) {
  const seen = await toBridge('turn', { live: { turn }, app, peek: true });
  if (!seen?.ok) return { state: 'failed', why: seen?.why ?? 'no answer about your click' };
  if (seen.reached) return { state: 'works' };
  const there = turn.point ? await toBridge('cmd', { cmd: 'highlight', target: turn.point }) : { ok: true };
  if (!there?.ok) return { state: 'failed', why: `the button for your click is not there: ${there?.why ?? 'no answer'}` };
  return { state: 'your click' };
}

async function readChecks(check) {
  const read = await toBridge('check', { live: { check } });
  if (!read?.ok || !Array.isArray(read.results) || (check.length && !read.results.length)) {
    return { state: 'failed', results: [], why: `the check got no answer: ${read?.why ?? 'no results'}` };
  }
  const bad = read.results.filter((r) => !r.skipped && !r.ok);
  return { state: bad.length ? 'check differs' : 'works', results: read.results, bad };
}

// A practice page on this machine can hand over its workbook with nobody watching, so the checks on
// it can be read. Only the download the step declares is done, through the bridge's guarded action.
// On any other page, and in a live walk, it stays the viewer's own click.
async function practiceDownload(live) {
  const file = live?.turn?.until?.file;
  const action = live?.demo?.[0];
  if (!file || live.show || live.demo.length !== 1 || !action?.download || action.as !== file.as) return false;
  const now = await toBridge('cmd', { cmd: 'where' });
  return Boolean(now?.ok) && ['127.0.0.1', 'localhost'].includes(new URL(now.address).hostname);
}
const takeDownload = (live, app) => toBridge('demo', { app, live: { demo: live.demo } });

async function rehearse(name) {
  const file = name && findWalk(name);
  if (!file) {
    console.log(`Rehearsal: no walk called "${name}".`);
    return stop(1);
  }
  const made = JSON.parse(readFileSync(file, 'utf8'));
  const rows = [];
  // the first step that did not work since a page was last opened: the steps after it lean on it
  let broken = 0;
  for (const [n, step] of made.steps.entries()) {
    const began = Date.now();
    const row = { n: n + 1, name: step.name, title: step.title, result: step.live ? 'works' : 'words only', notes: [], did: [], checks: [] };
    rows.push(row);
    const live = step.live ?? {};
    if (live.show?.some((action) => 'go' in action)) broken = 0;
    const download = await practiceDownload(live);
    if (download || live.show) {
      const did = await (download ? takeDownload(live, made.app) : toBridge('show', { live: { show: live.show }, app: made.app, quick: true }));
      row.did = did?.done ?? [];
      if (!did?.ok) {
        row.result = did?.refused ? 'stopped' : 'failed';
        row.notes.push(did?.why ?? 'no answer from the bridge');
        const now = await toBridge('cmd', { cmd: 'where' });
        if (now?.ok) row.notes.push(`the page was on ${now.address}${now.dialog ? `, with the dialog "${now.dialog}" open` : ''}`);
      }
    }
    if (row.result === 'works' && live.turn && !download) {
      const turn = await previewTurn(live.turn, made.app);
      row.result = turn.state;
      if (turn.state !== 'works') {
        await toBridge('cmd', { cmd: 'clear' });
        row.notes.push(turn.why ?? `not pressed in a rehearsal: ${live.turn.says}`);
      }
    }
    if (live.check && row.result === 'your click') row.notes.push('its check comes after your click, so it was not read');
    if (live.check && row.result === 'works') {
      const read = await readChecks(live.check);
      row.result = read.state;
      if (read.why) row.notes.push(read.why);
      row.checks = read.results.map((r) => ({ label: r.label, state: r.skipped ? 'left out' : r.ok ? 'matches' : 'differs', got: r.got, want: r.want }));
      for (const r of read.results) {
        if (r.skipped) row.notes.push(`${r.label}: left out, that part is not on this page`);
        else if (r.ok) row.notes.push(`${r.label}: ${r.got}${r.want ? ` matches ${r.want}` : ''}`);
        else row.notes.push(`${r.label}: ${r.got}${r.want ? ` does not match ${r.want}` : ''}`);
      }
    }
    row.seconds = Math.round((Date.now() - began) / 100) / 10;
    const bad = ['failed', 'stopped', 'check differs'].includes(row.result);
    if (bad && broken) row.notes.push(`this may only be because step ${broken} before it did not work`);
    if (bad && !broken) broken = row.n;
    console.log(`${String(row.n).padStart(3)}. ${row.result.padEnd(13)} ${String(row.seconds).padStart(5)} s  ${row.title}${bad ? `\n       ${row.notes.join('\n       ')}` : ''}`);
  }
  await toBridge('cmd', { cmd: 'clear' });
  const count = (result) => rows.filter((row) => row.result === result).length;
  const bad = count('failed') + count('stopped') + count('check differs');
  const sum = `${count('works')} of ${rows.length} steps work${count('words only') ? `, ${count('words only')} with words only` : ''}${count('your click') ? `, ${count('your click')} waiting for your own click` : ''}${bad ? `, ${bad} that did not work` : ''}.`;
  console.log(`Rehearsal of "${made.title}": ${sum}`);
  writeFileSync(
    join(dir, 'rehearsal.md'),
    `# Rehearsal: ${made.title}\n\n${new Date().toLocaleString('en-US')}. ${sum}\n\n${rows.map((row) => `## ${row.n}. ${row.title}: ${row.result} (${row.seconds} s)\n\n${[...row.notes.map((note) => `- ${note}`), ...row.did.map((did) => `- did: ${did}`)].join('\n')}\n`).join('\n')}`,
  );
  // the same for a program to read: one record a step, with its state and, when it is not "works", the reason
  const reason = (row) => (['works', 'words only'].includes(row.result) ? null : row.result === 'check differs' ? row.checks.filter((check) => check.state === 'differs').map((check) => `${check.label}: ${check.got}${check.want ? ` does not match ${check.want}` : ''}`).join('; ') : (row.notes[0] ?? null));
  writeFileSync(
    join(dir, 'rehearsal.json'),
    JSON.stringify({ deck: made.deck, title: made.title, at: new Date().toISOString(), ok: !bad, steps: rows.map((row) => ({ step: row.n, name: row.name, title: row.title, state: row.result, reason: reason(row), seconds: row.seconds, checks: row.checks, did: row.did })) }, null, 1),
  );
  console.log(`In full: ${join(dir, 'rehearsal.md')} (and rehearsal.json, the same for a program)`);
  stop(bad ? 1 : 0);
}

// ---- film ----------------------------------------------------------------------------------------
// --film NAME plays a walk on the page with nobody watching and makes a video of it: an app demo, a
// training video. Each step's Show me is done while its lines are heard (the audio `npm run make`
// wrote), the bar on the page shows the words, a step's own click is rung and not pressed (as in a
// rehearsal, and the guard refuses it anyway), and its Check is shown on the bar and said aloud.
// The tab is filmed as the browser draws it, so it is as smooth as the page. It ends with 0 when
// every step worked.

async function film(name) {
  const file = name && findWalk(name);
  if (!file) {
    console.log(`Film: no walk called "${name}". Run "npm run make ${name}", build, and give the session its --deck.`);
    return stop(1);
  }
  const made = JSON.parse(readFileSync(file, 'utf8'));
  const [width, height] = option('size', '1920x1080').split('x').map(Number);
  const out = resolve(option('out', join(dir, `${made.deck}.mp4`)));
  walk = { ...made, dir: dirname(file), at: 0, run: 0, auto: false, done: false, shown: -1, report: '', timer: null };
  settle();
  const first = walk.steps.flatMap((step) => step.live?.show ?? []).find((action) => 'go' in action)?.go;
  if (first) {
    const there = await toBridge('cmd', { cmd: 'goto', to: first, app: walk.app });
    if (!there?.ok) {
      console.log(`Film: the first page did not open: ${there?.why}`);
      return stop(1);
    }
  }
  const folder = join(dir, 'film');
  const on = await toBridge('cmd', { cmd: 'film', on: true, preset: made.filmPreset, folder: join(folder, 'frames'), width, height });
  if (!on?.ok) {
    console.log(`Film: the tab could not be filmed: ${on?.why}. Filming needs the bridge on this machine.`);
    return stop(1);
  }
  const said = [];
  const failed = [];
  const bare = args.includes('--no-bar');
  // filming: the bar is the words alone, with no buttons; or no bar at all
  const show = (patch) => (bare ? Promise.resolve() : draw({ ...patch, film: true }));
  const hold = async (seconds) => sleep(seconds * 1000);
  await hold(0.6);
  for (const [at, step] of walk.steps.entries()) {
    walk.at = at;
    const text = stepText(step);
    await show({ head: stepHead(), caption: text, asked: '', mark: '', back: false, next: '', auto: undefined, busy: false, menu: undefined });
    const download = await practiceDownload(step.live);
    const moving = download ? takeDownload(step.live, walk.app) : (step.live?.show ? toBridge('show', { live: { show: step.live.show }, app: walk.app }) : null);
    for (const line of step.lines) {
      const audio = line.audio && join(walk.dir, 'audio', line.audio);
      const heard = Boolean(audio && existsSync(audio));
      const seconds = heard ? (line.seconds ?? reading(line.text)) : reading(line.text);
      said.push({ t: Date.now() / 1000, seconds, text: line.text, file: heard ? audio : undefined });
      await hold(seconds);
    }
    const shown = moving && (await moving);
    if (shown && !shown.ok) {
      failed.push(`${at + 1}. ${step.title}: ${shown.why}`);
      await show({ caption: `${text}\n\nThe page did not get there: ${shown.why}` });
      await hold(2);
      continue;
    }
    const turn = step.live?.turn && !download && await previewTurn(step.live.turn, walk.app);
    if (turn && turn.state !== 'works') {
      if (turn.why) failed.push(`${at + 1}. ${step.title}: ${turn.why}`);
      await show({ caption: `${text}\n\n${turn.why ?? `Your click: ${step.live.turn.says}`}`, mark: turn.why ? 'Failed' : 'Your click' });
      await hold(3);
      await toBridge('cmd', { cmd: 'clear' });
      await show({ mark: '' });
    } else if (step.live?.check) {
      const read = await readChecks(step.live.check);
      const results = read.results.filter((r) => !r.skipped);
      const bad = read.bad ?? [];
      if (read.state !== 'works') failed.push(`${at + 1}. ${step.title}: ${read.why ?? `check differs: ${bad.map((r) => r.label).join(', ')}`}`);
      if (read.why) await show({ caption: `${text}\n\nCheck: ${read.why}` });
      if (results.length) {
        const line = checkLine(results.length, bad.length);
        const id = nextLineId();
        const made = await speak(id, line);
        const seconds = made.seconds ?? reading(line);
        await show({ caption: `${text}\n\nCheck: ${bad.length ? bad.map((r) => `${r.label}: ${r.got}${r.want ? ` does not match ${r.want}` : ''}`).join('; ') : results.length === 1 ? `${results[0].label}: ${results[0].got}${results[0].want ? ` matches ${results[0].want}` : ''}` : `all ${results.length} match`}.` });
        said.push({ t: Date.now() / 1000, seconds, text: line, file: made.seconds ? join(dir, 'audio', `${id}.wav`) : undefined });
        await hold(Math.max(2.5, seconds));
      }
    }
    await hold(1);
    if (made.filmPreset === 'subtle') await toBridge('cmd', { cmd: 'clear' });
  }
  await show({ mark: 'End of the walkthrough' });
  await hold(1.5);
  const shot = await toBridge('cmd', { cmd: 'film', on: false });
  walk = null;
  if (!shot?.ok || !shot.frames?.length) {
    console.log(`Film: no pictures of the page were taken${shot?.why ? `: ${shot.why}` : ''}.`);
    return stop(1);
  }
  // each picture is held until the next one; the sound is laid in from when each line began
  const { frames, until } = shot;
  if (shot.sizes?.some((size) => size !== `${width}x${height}`)) console.log(`Film: some pictures were ${shot.sizes.join(', ')}; they are fitted to ${width}x${height}.`);
  const list = frames.map((f, i) => `file '${f.file}'\nduration ${Math.max(0.001, (frames[i + 1]?.t ?? until) - f.t).toFixed(4)}`).join('\n');
  writeFileSync(join(folder, 'frames.txt'), `${list}\nfile '${frames.at(-1).file}'\n`);
  const start = frames[0].t;
  const music = option('music') ? { file: resolve(option('music')), volume: Number(option('music-volume', -12)), duck: !args.includes('--no-duck') } : undefined;
  mkdirSync(dirname(out), { recursive: true });
  const lines = said.map((l) => ({ ...l, at: l.t - start }));
  try {
    await assemble({ pictures: { list: join(folder, 'frames.txt') }, length: until - start, out, lines, music, captions: option('captions'), label, width, height }).end();
  } catch (error) {
    console.log(`Film: the video was not made: ${error.message}`);
    return stop(1);
  }
  console.log(`Film of "${made.title}": ${made.steps.length} steps, ${Math.round(until - start)} s, ${said.filter((l) => l.file).length} lines heard${failed.length ? `, ${failed.length} steps did not work:\n  ${failed.join('\n  ')}` : ''}.`);
  console.log(`Wrote ${out}`);
  stop(failed.length ? 1 : 0);
}

server.on('request', async (req, res) => {
  const url = new URL(req.url, 'http://x');
  // the key arrives in the address once; after that the browser carries it in a cookie, so a deck's
  // own files and audio are as closed to other programs as the bridge is
  const cookie = /(?:^|;\s*)wagkey=([a-f0-9]+)/.exec(req.headers.cookie ?? '')?.[1];
  const given = req.headers['x-wag-key'] ?? url.searchParams.get('key') ?? cookie;
  if (given !== key()) {
    res.writeHead(401);
    return res.end();
  }
  if (url.searchParams.get('key')) res.setHeader('Set-Cookie', `wagkey=${key()}; Path=/; HttpOnly; SameSite=Strict`);
  const json = (body) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (req.method === 'POST') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const live = /^\/live\/(\w+)$/.exec(url.pathname)?.[1];
    if (live) {
      const sent = JSON.parse(body || '{}');
      const got = await toBridge(live, sent);
      if (answering) {
        // while a question is being answered: whether the page was moved, and anything the bridge would not do
        if (live === 'cmd' && got?.ok && ['click', 'close'].includes(sent.cmd)) moved.clicked = true;
        if (live === 'cmd' && got?.ok && ['goto', 'choose'].includes(sent.cmd)) moved.went = true;
        if (got?.refused) keep(question ? `Asked: "${question}"` : 'While answering a question', `The guide would not do it. ${got.why}`);
      }
      // a deck's own buttons drove the page: the bar goes there too, so a question can be asked on the page
      if (!view && !walk && ['show', 'turn'].includes(live) && got?.ok) await draw({ head: 'Guide', caption: '', next: '' });
      return json(got);
    }
    if (url.pathname === '/walk') {
      const { go, deck, to } = JSON.parse(body || '{}');
      const steps = () => walk.steps.map((step, n) => `${n + 1}. ${step.title}`);
      if (go === 'list') return json({ ok: true, walks: walks(), playing: walk ? { deck: walk.deck, at: walk.at + 1, steps: steps() } : null });
      if (go === 'start') {
        const name = deck ?? walkName;
        if (!name || !findWalk(name)) return json({ ok: false, why: `No walk called "${name ?? ''}". There are: ${walks().map((made) => made.name).join(', ') || 'none'}.` });
        // asked for in the middle of an answer: it plays once the answer has been said
        if (answering) {
          after = () => startWalk(name);
          return json({ ok: true, when: 'once your answer has been said' });
        }
        return json(await startWalk(name));
      }
      if (go === 'stop') return json(await stopWalk());
      if (!walk) return json({ ok: false, why: 'no walk is running' });
      if (go === 'goto') {
        const at = stepAt(to);
        if (at < 0) return json({ ok: false, why: `No step like "${to ?? ''}". The steps: ${steps().join('; ')}` });
        if (answering) {
          after = () => jump(at);
          return json({ ok: true, when: 'once your answer has been said', step: walk.steps[at].title });
        }
        return json(await jump(at));
      }
      await onPage({ kind: go });
      return json({ ok: true, at: walk ? walk.at + 1 : null, of: walk?.steps.length, step: walk?.steps[walk.at]?.title, paused });
    }
    if (url.pathname === '/open') {
      const { text, why } = JSON.parse(body || '{}');
      return json(keep(text ? `Asked: ${text}` : question ? `Asked: "${question}"` : 'A question', `Open: ${why || 'the pages do not show the answer'}`));
    }
    if (url.pathname === '/record') {
      const asked = JSON.parse(body || '{}');
      return json(asked.on ? startRecording() : await stopRecording(asked).catch((error) => ({ ok: false, why: error.message.split('\n')[0] })));
    }
    const { text, where } = JSON.parse(body || '{}');
    if (url.pathname === '/heard') return json({ ok: true, n: add({ who: 'you', text }).n });
    if (url.pathname === '/say') {
      const line = await sayLine(text);
      return json({ ok: true, n: line.n, seconds: line.seconds ?? null });
    }
    if (url.pathname === '/ask') {
      const result = await answer(text, where);
      void thenGo(result);
      return json(result);
    }
  }
  if (url.pathname === '/ask') return json({ ok: true, can: Boolean(askCommand), busy: answering });
  if (deckDir && (url.pathname === '/' ? url.searchParams.has('deck') : !['/console', '/lines', '/events', '/mirror'].includes(url.pathname) && !url.pathname.startsWith('/audio/line-'))) {
    const file = join(deckDir, normalize(decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
    if (file.startsWith(deckDir) && existsSync(file) && statSync(file).isFile()) {
      const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'text/html' });
      return createReadStream(file).pipe(res);
    }
  }
  if (url.pathname === '/' || url.pathname === '/console') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    return res.end(CONSOLE);
  }
  if (url.pathname === '/lines') return json(lines);
  if (url.pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    const send = (line) => res.write(`data: ${JSON.stringify(line)}\n\n`);
    listeners.add(send);
    return req.on('close', () => listeners.delete(send));
  }
  const audio = /^\/audio\/(line-\d+\.(?:wav|mp3))$/.exec(url.pathname)?.[1];
  if (audio && existsSync(join(dir, 'audio', audio))) {
    res.writeHead(200, { 'Content-Type': audio.endsWith('.mp3') ? 'audio/mpeg' : 'audio/wav' });
    return createReadStream(join(dir, 'audio', audio)).pipe(res);
  }
  if (url.pathname === '/mirror') {
    const shot = await toBridge('cmd', { cmd: 'frame' });
    if (!shot?.ok) {
      res.writeHead(503);
      return res.end();
    }
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' });
    return res.end(Buffer.from(shot.jpeg, 'base64'));
  }
  res.writeHead(404);
  res.end();
});
console.log(`Session console: http://127.0.0.1:${port}/?key=${token}\nTranscript: ${join(dir, 'transcript.jsonl')}   Key file: ${keyFile}`);
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  clearTimeout(startup);
  voice?.kill();
  // closing its input is how the bridge is told to stop and tidy the page
  bridge?.stdin.end();
  setTimeout(() => process.exit(code), 1500);
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
