// Pure signal analysis, no Web Audio.
import { detectPitchHz } from '../../client/audio/pitchDetector.js';

const median = (xs: number[]): number => {
  const a = [...xs].sort((x, y) => x - y);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

export interface KeyResult {
  /** Pitch class of the key's root, 0 = C. */
  rootPc: number;
  /** MIDI note the singer actually sang on the opening notes (the major third of the key), fractional. */
  sungMidi: number;
}

/**
 * The key, from the opening of Jingle Bells. The singer follows a metronome, so the beat grid is known:
 * beat b is at time `beat0Time + b * secPerBeat`. The first six notes (beats 0, 1, 2, 4, 5, 6; the
 * notes on 2 and 6 last two beats) are all the major third of the key, so take the median pitch over
 * the voiced frames in beats 0..8 and go down a major third.
 * `pcm[0]` is at time `pcmStartTime` (same clock). Returns null when no steady pitch is found.
 */
export function detectKey(pcm: Float32Array, sampleRate: number, pcmStartTime: number, beat0Time: number, secPerBeat: number): KeyResult | null {
  const frameLen = Math.round((2048 * sampleRate) / 44100);
  const hop = Math.round(0.02 * sampleRate);
  const from = Math.max(0, Math.round((beat0Time - pcmStartTime) * sampleRate));
  const to = Math.min(pcm.length, Math.round((beat0Time + 8 * secPerBeat - pcmStartTime) * sampleRate));
  const midis: number[] = [];
  for (let s = from; s + frameLen <= to; s += hop) {
    const frame = pcm.subarray(s, s + frameLen);
    let e = 0;
    for (let i = 0; i < frame.length; i++) e += frame[i] * frame[i];
    if (Math.sqrt(e / frame.length) < 0.01) continue;
    const hz = detectPitchHz(frame, sampleRate);
    if (hz === null || !(hz > 0)) continue;
    const m = 69 + 12 * Math.log2(hz / 440);
    if (m >= 40 && m <= 88) midis.push(m);
  }
  if (midis.length < 15) return null;
  const med = median(midis);
  const folded = midis.map((m) => {
    let v = m;
    while (v - med > 6) v -= 12;
    while (med - v > 6) v += 12;
    return v;
  });
  const sungMidi = median(folded);
  return { rootPc: (((Math.round(sungMidi) - 4) % 12) + 12) % 12, sungMidi };
}
