import test from 'node:test';
import assert from 'node:assert/strict';
import OpusScript from 'opusscript';
import { FRAME_BYTES, LiveBuffer, opusStream, setLevel } from './audio.js';

const frame = (v) => Buffer.alloc(FRAME_BYTES, v);
const silent = (b) => b.every((x) => x === 0);

test('silence quand rien ne joue, puis démarre avec un peu d\'avance', () => {
  const live = new LiveBuffer();
  assert.ok(silent(live.next()));
  for (let i = 0; i < 9; i++) live.push(frame(1));
  assert.ok(silent(live.next()));
  live.push(frame(1));
  assert.equal(live.next()[0], 1);
});

test('reste en direct : jette le plus vieux', () => {
  const live = new LiveBuffer();
  for (let i = 1; i <= 100; i++) live.push(frame(i));
  assert.equal(live.next()[0], 61);
});

test('le flux donne des trames Opus lisibles', async () => {
  const live = new LiveBuffer();
  const stream = opusStream(live);
  const decoder = new OpusScript(48000, 2, OpusScript.Application.AUDIO);
  let n = 0;
  for await (const packet of stream) {
    assert.equal(decoder.decode(packet).length, FRAME_BYTES);
    if (++n === 50) break;
  }
});

test('/volume : 100 = moitié, 200 = plein, 0 = rien', () => {
  const pcm = Buffer.from(new Int16Array([20000, -20000]).buffer);
  const at = (v) => { const b = setLevel(pcm, v); return [b.readInt16LE(0), b.readInt16LE(2)]; };
  assert.deepEqual(at(100), [10000, -10000]);
  assert.deepEqual(at(200), [20000, -20000]);
  assert.deepEqual(at(0), [0, 0]);
});
