import { describe, expect, it } from 'vitest';
import { detectKey } from '../src/studio/audio/key.js';
import { synthVoice } from '../src/studio/audio/synthVoice.js';

const SR = 44100;

describe('studio key detection', () => {
  for (const bpm of [80, 112, 140]) {
    for (const rootPc of [0, 2, 5, 7, 9, 10]) {
      it(`finds root ${rootPc} at ${bpm} bpm`, () => {
        const pcm = synthVoice({ sampleRate: SR, bpm, rootPc, leadIn: 0.5, jitter: 0.02 });
        const spb = 60 / bpm;
        const cut = pcm.subarray(0, Math.round((0.5 + 9 * spb) * SR));
        expect(detectKey(cut, SR, 0, 0.5, spb)?.rootPc).toBe(rootPc);
      });
    }
  }

  it('honours a pcmStartTime offset', () => {
    const bpm = 112;
    const pcm = synthVoice({ sampleRate: SR, bpm, rootPc: 5, leadIn: 0.5, jitter: 0.02 });
    const cut = pcm.subarray(0, Math.round((0.5 + 9 * 60 / bpm) * SR));
    expect(detectKey(cut, SR, 100, 100.5, 60 / bpm)?.rootPc).toBe(5);
  });

  it('returns null for silence', () => {
    expect(detectKey(new Float32Array(SR * 10), SR, 0, 0.5, 0.5)).toBeNull();
  });

  it('synthVoice is deterministic, sized and in range', () => {
    const o = { sampleRate: SR, bpm: 112, rootPc: 7, leadIn: 0.5, jitter: 0.02, seed: 3 };
    const a = synthVoice(o);
    const b = synthVoice(o);
    expect(a.length).toBe(Math.round((0.5 + 32 * 60 / 112 + 0.5) * SR));
    expect(Buffer.from(a.buffer).equals(Buffer.from(b.buffer))).toBe(true);
    let peak = 0;
    for (const v of a) peak = Math.max(peak, Math.abs(v));
    expect(peak).toBeGreaterThan(0.2);
    expect(peak).toBeLessThanOrEqual(1);
  });
});
