// Before the tests: only the made-up decks, built into tests/.out. Make the
// guided walk without a voice, even on a machine set up for paid narration.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url));
export function prepare(run = execFileSync, parent = process.env) {
  const env = Object.fromEntries(Object.entries(parent).filter(([key]) => !/^(WAG_|ELEVENLABS_)/i.test(key)));
  // An empty model path explicitly disables local synthesis too.
  Object.assign(env, { WAG_DECKS: '', WAG_TTS: 'piper', WAG_VOICE: '', WAG_OUT: 'tests/.out' });
  const options = { cwd: repo, stdio: ['ignore', 'ignore', 'inherit'], env };
  run(process.execPath, ['scripts/make.mjs', 'guided'], options);
  run(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'warn'], options);
}

if (import.meta.main) prepare();
