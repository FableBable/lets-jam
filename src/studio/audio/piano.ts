// A soft piano tone made in code, so the keys sound like a keyboard without downloading sample files.
// Each sample is a struck string: a few harmonics that fade (the high ones first) with two slightly detuned strings.

/** One sample every 4 semitones from C2 to E5; the sampler stretches them to cover the notes between. */
export const PIANO_ROOTS = [36, 40, 44, 48, 52, 56, 60, 64, 68, 72, 76];

const SECONDS = 3;

export function pianoSample(sampleRate: number, midi: number): Float32Array {
  const f0 = 440 * Math.pow(2, (midi - 69) / 12);
  const n = Math.floor(sampleRate * SECONDS);
  const out = new Float32Array(n);
  const amps = [1, 0.42, 0.2, 0.11, 0.06, 0.035, 0.02];
  // Low strings ring longer than high ones.
  const ring = 1.8 * Math.pow(2, (60 - midi) / 30);
  amps.forEach((amp, i) => {
    const k = i + 1;
    const f = f0 * k * Math.sqrt(1 + 0.0003 * k * k);
    if (f > sampleRate * 0.4) return;
    const tau = ring / (1 + 0.9 * i);
    for (const detune of [-0.0007, 0.0007]) {
      const w = (2 * Math.PI * f * (1 + detune)) / sampleRate;
      for (let s = 0; s < n; s++) {
        const t = s / sampleRate;
        // A quick strike that settles into a long fade.
        const env = 0.7 * Math.exp(-t / tau) + 0.3 * Math.exp(-t / (tau * 0.12));
        out[s] += amp * 0.5 * env * Math.sin(w * s);
      }
    }
  });
  let peak = 0;
  for (let s = 0; s < n; s++) {
    const t = s / sampleRate;
    out[s] *= Math.min(1, t / 0.006) * Math.min(1, (SECONDS - t) / 0.3);
    peak = Math.max(peak, Math.abs(out[s]));
  }
  for (let s = 0; s < n; s++) out[s] *= 0.6 / (peak || 1);
  return out;
}
