import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepare } from './build.mjs';

test('test preparation isolates both the guided walk and the build from private settings', () => {
  const calls = [];
  prepare((_, args, { env }) => calls.push({ args, env }), {
    WAG_DECKS: 'private', WAG_OUT: 'private/out', WAG_TTS: 'elevenlabs',
    ELEVENLABS_API_KEY: 'fixture', WAG_VOICE: 'local.onnx', PATH: 'bin',
  });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].args, ['scripts/make.mjs', 'guided']);
  for (const { env } of calls) {
    assert.equal(env.WAG_DECKS, '');
    assert.equal(env.WAG_OUT, 'tests/.out');
    assert.equal(env.ELEVENLABS_API_KEY, undefined);
    assert.equal(env.WAG_TTS, 'piper');
    assert.equal(env.WAG_VOICE, '');
  }
});
