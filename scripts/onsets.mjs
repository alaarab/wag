// Stream mono PCM in 10 ms windows. Compare each attack with the preceding
// 100 ms, then leave 120 ms for the same note to ring out.
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const file = process.argv[2];
if (!file) {
  console.error('Usage: wag onsets <music>');
  process.exit(2);
}
const decoder = spawn('ffmpeg', ['-v', 'error', '-nostdin', '-i', resolve(file),
  '-vn', '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], { stdio: ['ignore', 'pipe', 'inherit'] });
decoder.on('error', error => {
  console.error(error.message);
  process.exitCode = 1;
});

const hits = [];
const history = Array(10).fill(0);
let pending = Buffer.alloc(0);
let tick = 0;
for await (const chunk of decoder.stdout) {
  const data = Buffer.concat([pending, chunk]);
  let i = 0;
  while (i + 320 <= data.length) {
    let energy = 0;
    for (let n = 0; n < 160; n++, i += 2) energy += data.readInt16LE(i) ** 2;
    const rms = Math.sqrt(energy / 160) / 32768;
    const baseline = history.reduce((sum, v) => sum + v) / history.length;
    if (rms > Math.max(0.01, baseline * 1.8) && tick - (hits.at(-1) ?? -12) >= 12) hits.push(tick);
    history[tick++ % history.length] = rms;
  }
  pending = data.subarray(i);
}
if (decoder.exitCode === null && !process.exitCode) await new Promise(done => decoder.once('close', done));
if (decoder.exitCode !== 0) process.exitCode = 1;
else console.log(JSON.stringify(hits.map(t => t / 100)));
