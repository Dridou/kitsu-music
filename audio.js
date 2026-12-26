import { Readable } from 'node:stream';
import OpusScript from 'opusscript';

// 20 ms de son à 48 kHz, stéréo, 16 bits
export const SAMPLES = 960;
export const FRAME_BYTES = SAMPLES * 4;
const PREBUFFER = 10;  // 200 ms d'avance avant de jouer
const MAX_FRAMES = 40; // 800 ms : au-delà on jette le plus vieux pour rester en direct
const SILENCE = Buffer.alloc(FRAME_BYTES);

/** Reçoit le PCM au fil de l'eau et rend toujours une trame de 20 ms (silence si rien ne joue). */
export class LiveBuffer {
  #data = Buffer.alloc(0);
  #playing = false;

  push(chunk) {
    this.#data = Buffer.concat([this.#data, chunk]);
    const extra = this.#data.length - MAX_FRAMES * FRAME_BYTES;
    if (extra > 0) this.#data = this.#data.subarray(Math.ceil(extra / FRAME_BYTES) * FRAME_BYTES);
  }

  next() {
    const frames = Math.floor(this.#data.length / FRAME_BYTES);
    if (!this.#playing && frames >= PREBUFFER) this.#playing = true;
    if (frames === 0) this.#playing = false;
    if (!this.#playing) return SILENCE;
    const frame = this.#data.subarray(0, FRAME_BYTES);
    this.#data = this.#data.subarray(FRAME_BYTES);
    return frame;
  }
}

/** Volume du stream. 100 % = la musique comme si le curseur était à la moitié, 200 % = à fond. */
export function setLevel(pcm, percent) {
  const out = Buffer.alloc(pcm.length);
  for (let i = 0; i + 1 < pcm.length; i += 2) out.writeInt16LE(Math.round(pcm.readInt16LE(i) * percent / 200), i);
  return out;
}

/** Flux Opus tiré par le lecteur Discord, une trame toutes les 20 ms. */
export function opusStream(live) {
  const encoder = new OpusScript(48000, 2, OpusScript.Application.AUDIO);
  encoder.encoderCTL(4002, 128000); // 4002 = OPUS_SET_BITRATE
  return new Readable({
    objectMode: true,
    highWaterMark: 1,
    read() { this.push(Buffer.from(encoder.encode(live.next(), SAMPLES))); },
    destroy(error, done) { encoder.delete(); done(error); },
  });
}
