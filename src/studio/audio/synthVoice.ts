import { MELODY, TAKE_BEATS } from '../song.js';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SynthVoiceOptions {
  sampleRate: number;
  bpm: number;
  /** Pitch class of the key root, 0 = C. */
  rootPc: number;
  /** Seconds of near silence before the first note. Default 0. */
  leadIn?: number;
  /** Random timing error per note, in seconds (plus or minus). Default 0. */
  jitter?: number;
  /** Seed for the jitter and noise, so tests repeat. Default 1. */
  seed?: number;
}

/** A synthetic singer: the 8 bar Jingle Bells chorus as mono PCM in -1..1, vowel-like tone with a consonant at each note start. */
export function synthVoice(opts: SynthVoiceOptions): Float32Array {
  const { sampleRate: sr, bpm, rootPc } = opts;
  const leadIn = opts.leadIn ?? 0;
  const jitter = opts.jitter ?? 0;
  const rand = mulberry32(opts.seed ?? 1);
  const secPerBeat = 60 / bpm;
  const out = new Float32Array(Math.round((leadIn + TAKE_BEATS * secPerBeat + 0.5) * sr));
  let t = (rootPc - 7 + 12) % 12;
  if (t > 5) t -= 12;
  const amps = [1, 0.6, 0.45, 0.3, 0.2, 0.12, 0.08];
  const ampSum = amps.reduce((a, b) => a + b, 0);
  const attack = 0.025;
  const release = 0.06;
  for (const note of MELODY) {
    const start = leadIn + note.beat * secPerBeat + (rand() * 2 - 1) * jitter;
    const len = Math.max(0.05, note.dur * secPerBeat - 0.04);
    const f0 = 440 * Math.pow(2, (note.midi + t - 69) / 12);
    const s0 = Math.max(0, Math.round(start * sr));
    const n = Math.round(len * sr);
    const phase0 = rand() * Math.PI * 2;
    let phase = phase0;
    for (let i = 0; i < n && s0 + i < out.length; i++) {
      const ts = i / sr;
      const vib = ts > 0.15 ? Math.pow(2, (15 * Math.sin(2 * Math.PI * 5.5 * (ts - 0.15))) / 1200) : 1;
      phase += (2 * Math.PI * f0 * vib) / sr;
      let v = 0;
      for (let h = 0; h < amps.length; h++) v += amps[h] * Math.sin(phase * (h + 1));
      const env = Math.min(1, ts / attack) * Math.min(1, (len - ts) / release);
      out[s0 + i] += (0.5 * env * v) / ampSum * 1.6;
    }
    const nb = Math.round(0.02 * sr);
    for (let i = 0; i < nb && s0 + i < out.length; i++) {
      out[s0 + i] += (rand() * 2 - 1) * 0.04 * (1 - i / nb);
    }
  }
  for (let i = 0; i < out.length; i++) {
    const v = out[i] + (rand() * 2 - 1) * 0.002;
    out[i] = Math.max(-1, Math.min(1, v));
  }
  return out;
}
