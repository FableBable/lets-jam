import { JINGLE_BELLS_SONG, midiToHz } from '../../shared/songData.js';

export type SynthesizablePart = 'keys' | 'guitar' | 'soprano' | 'alto';

/**
 * Encode mono Float32 PCM samples (-1..1) into a standard 16-bit PCM WAV ArrayBuffer.
 */
export function encodeWavBuffer(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');

  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);

  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  return buffer;
}

/**
 * Encode mono Float32 PCM samples (-1..1) into a playable `audio/wav` Blob.
 */
export function encodeWavMono(samples: Float32Array, sampleRate: number): Blob {
  const buffer = encodeWavBuffer(samples, sampleRate);
  return new Blob([buffer], { type: 'audio/wav' });
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/**
 * Offline synthesizer for sample band stems & reference guides derived strictly
 * from the 1857 public-domain "Jingle Bells" score.
 * Uses pure instrumental timbres (never imitating a human singer).
 */
export function synthesizePartSamplePcm(
  part: SynthesizablePart,
  bpm: number,
  keySemitones: number,
  startBar = 1,
  endBar = JINGLE_BELLS_SONG.totalBars,
  sampleRate = 44100,
): Float32Array {
  const safeBpm = Math.max(40, Math.min(180, bpm || JINGLE_BELLS_SONG.defaultBpm));
  const safeStart = Math.max(1, Math.min(JINGLE_BELLS_SONG.totalBars, Math.floor(startBar)));
  const safeEnd = Math.max(safeStart, Math.min(JINGLE_BELLS_SONG.totalBars, Math.floor(endBar)));

  const beatSec = 60 / safeBpm;
  const barSec = 4 * beatSec;
  const totalBars = safeEnd - safeStart + 1;
  const totalSamples = Math.max(1, Math.ceil(totalBars * barSec * sampleRate));
  const output = new Float32Array(totalSamples);

  if (part === 'keys') {
    synthesizeKeys(output, sampleRate, beatSec, barSec, keySemitones, safeStart, safeEnd);
  } else if (part === 'guitar') {
    synthesizeGuitar(output, sampleRate, beatSec, barSec, keySemitones, safeStart, safeEnd);
  } else {
    synthesizeInstrumentalGuide(output, part, sampleRate, beatSec, barSec, keySemitones, safeStart, safeEnd);
  }

  normalizePeak(output, 0.82);
  return output;
}

/**
 * Render a sample part directly into a playable mono WAV Blob at the requested BPM and key.
 */
export function synthesizePartSampleWav(
  part: SynthesizablePart,
  bpm: number,
  keySemitones: number,
  startBar = 1,
  endBar = JINGLE_BELLS_SONG.totalBars,
): Blob {
  const sampleRate = 44100;
  const pcm = synthesizePartSamplePcm(part, bpm, keySemitones, startBar, endBar, sampleRate);
  return encodeWavMono(pcm, sampleRate);
}

function synthesizeKeys(
  out: Float32Array,
  sr: number,
  beatSec: number,
  barSec: number,
  keySemitones: number,
  startBar: number,
  endBar: number,
): void {
  // Warm electric-piano chords on beats 0 and 2 of each bar
  for (let b = startBar; b <= endBar; b++) {
    const barDef = JINGLE_BELLS_SONG.bars.find((x) => x.bar === b);
    if (!barDef) continue;
    const barOffsetSec = (b - startBar) * barSec;

    for (const beat of [0, 2]) {
      const startSec = barOffsetSec + beat * beatSec;
      const durSec = 2 * beatSec * 0.96;
      const velocity = beat === 0 ? 0.24 : 0.17;
      for (const midi of barDef.chordMidi) {
        addElectricPianoNote(out, sr, midiToHz(midi + keySemitones), startSec, durSec, velocity);
      }
    }
  }

  // Rhythmic comping voice from score
  const notes = JINGLE_BELLS_SONG.parts.keys.filter((n) => n.bar >= startBar && n.bar <= endBar);
  for (const n of notes) {
    const startSec = (n.bar - startBar) * barSec + n.beat * beatSec;
    const durSec = n.durationBeats * beatSec * 0.95;
    addElectricPianoNote(out, sr, midiToHz(n.midi + keySemitones), startSec, durSec, 0.28);
  }
}

function addElectricPianoNote(
  out: Float32Array,
  sr: number,
  hz: number,
  startSec: number,
  durSec: number,
  amp: number,
): void {
  const startIdx = Math.max(0, Math.floor(startSec * sr));
  const len = Math.floor(durSec * sr);
  const endIdx = Math.min(out.length, startIdx + len);
  const attackSamples = Math.max(1, Math.floor(0.012 * sr));
  const releaseSamples = Math.max(1, Math.floor(0.06 * sr));
  const twoPi = 2 * Math.PI;

  for (let i = startIdx; i < endIdx; i++) {
    const n = i - startIdx;
    const t = n / sr;

    let env = Math.exp(-t * 2.1);
    if (n < attackSamples) {
      env *= n / attackSamples;
    }
    const rem = endIdx - i;
    if (rem < releaseSamples) {
      env *= rem / releaseSamples;
    }

    // Warm Rhodes-like fundamental + 2nd harmonic + gentle bell tine attack (3rd & 7th fast decay)
    const tine = Math.exp(-t * 18) * (0.18 * Math.sin(twoPi * hz * 3 * t) + 0.06 * Math.sin(twoPi * hz * 7 * t));
    const body =
      0.78 * Math.sin(twoPi * hz * t) +
      0.22 * Math.exp(-t * 3.5) * Math.sin(twoPi * hz * 2 * t) +
      tine;

    out[i] += body * env * amp;
  }
}

function synthesizeGuitar(
  out: Float32Array,
  sr: number,
  beatSec: number,
  barSec: number,
  keySemitones: number,
  startBar: number,
  endBar: number,
): void {
  // Acoustic chord strums with subtle per-string arpeggio delay
  for (let b = startBar; b <= endBar; b++) {
    const barDef = JINGLE_BELLS_SONG.bars.find((x) => x.bar === b);
    if (!barDef) continue;
    const barOffsetSec = (b - startBar) * barSec;

    const strumBeats = [
      { beat: 0, amp: 0.22, dur: 1.4 },
      { beat: 1, amp: 0.14, dur: 0.9 },
      { beat: 2, amp: 0.2, dur: 1.4 },
      { beat: 3, amp: 0.13, dur: 0.9 },
    ];

    for (const s of strumBeats) {
      const baseStart = barOffsetSec + s.beat * beatSec;
      const durSec = s.dur * beatSec;
      barDef.chordMidi.forEach((midi, stringIdx) => {
        const strumDelay = stringIdx * 0.011;
        addPluckedGuitarNote(out, sr, midiToHz(midi + keySemitones), baseStart + strumDelay, durSec, s.amp);
      });
    }
  }

  // Root-fifth bass plucks from guitar part
  const notes = JINGLE_BELLS_SONG.parts.guitar.filter((n) => n.bar >= startBar && n.bar <= endBar);
  for (const n of notes) {
    const startSec = (n.bar - startBar) * barSec + n.beat * beatSec;
    const durSec = Math.max(0.45, n.durationBeats * beatSec * 1.1);
    addPluckedGuitarNote(out, sr, midiToHz(n.midi + keySemitones), startSec, durSec, 0.34);
  }
}

function addPluckedGuitarNote(
  out: Float32Array,
  sr: number,
  hz: number,
  startSec: number,
  durSec: number,
  amp: number,
): void {
  const startIdx = Math.max(0, Math.floor(startSec * sr));
  const len = Math.floor(durSec * sr);
  const endIdx = Math.min(out.length, startIdx + len);
  const attackSamples = Math.max(1, Math.floor(0.005 * sr));
  const releaseSamples = Math.max(1, Math.floor(0.04 * sr));
  const twoPi = 2 * Math.PI;

  for (let i = startIdx; i < endIdx; i++) {
    const n = i - startIdx;
    const t = n / sr;

    let env = 1;
    if (n < attackSamples) {
      env = n / attackSamples;
    }
    const rem = endIdx - i;
    if (rem < releaseSamples) {
      env *= rem / releaseSamples;
    }

    // Decaying harmonic series simulating acoustic string brightness damping over time
    const h1 = 0.62 * Math.exp(-t * 3.0) * Math.sin(twoPi * hz * t);
    const h2 = 0.34 * Math.exp(-t * 5.2) * Math.sin(twoPi * hz * 2 * t);
    const h3 = 0.18 * Math.exp(-t * 8.5) * Math.sin(twoPi * hz * 3 * t);
    const h4 = 0.1 * Math.exp(-t * 13.0) * Math.sin(twoPi * hz * 4 * t);
    const h5 = 0.05 * Math.exp(-t * 19.0) * Math.sin(twoPi * hz * 5 * t);

    out[i] += (h1 + h2 + h3 + h4 + h5) * env * amp;
  }
}

function synthesizeInstrumentalGuide(
  out: Float32Array,
  part: 'soprano' | 'alto',
  sr: number,
  beatSec: number,
  barSec: number,
  keySemitones: number,
  startBar: number,
  endBar: number,
): void {
  // Pure soft triangle/flute-like instrumental synth guide — never imitating a human voice.
  const notes = JINGLE_BELLS_SONG.parts[part].filter((n) => n.bar >= startBar && n.bar <= endBar);
  for (const n of notes) {
    const startSec = (n.bar - startBar) * barSec + n.beat * beatSec;
    const durSec = n.durationBeats * beatSec * 0.92;
    const hz = midiToHz(n.midi + keySemitones);
    addSoftTriangleGuideNote(out, sr, hz, startSec, durSec, 0.45);
  }
}

function addSoftTriangleGuideNote(
  out: Float32Array,
  sr: number,
  hz: number,
  startSec: number,
  durSec: number,
  amp: number,
): void {
  const startIdx = Math.max(0, Math.floor(startSec * sr));
  const len = Math.floor(durSec * sr);
  const endIdx = Math.min(out.length, startIdx + len);
  const attackSamples = Math.max(1, Math.floor(0.022 * sr));
  const releaseSamples = Math.max(1, Math.floor(0.045 * sr));
  const twoPi = 2 * Math.PI;

  for (let i = startIdx; i < endIdx; i++) {
    const n = i - startIdx;
    const t = n / sr;

    let env = 0.85 + 0.15 * Math.exp(-t * 4);
    if (n < attackSamples) {
      env *= 0.5 * (1 - Math.cos((Math.PI * n) / attackSamples));
    }
    const rem = endIdx - i;
    if (rem < releaseSamples) {
      env *= rem / releaseSamples;
    }

    // Soft flute/triangle harmonic blend (fundamental + gentle 2nd & 3rd odd partial)
    const sample =
      0.8 * Math.sin(twoPi * hz * t) +
      0.14 * Math.sin(twoPi * hz * 2 * t) -
      0.09 * Math.sin(twoPi * hz * 3 * t) +
      0.03 * Math.sin(twoPi * hz * 5 * t);

    out[i] += sample * env * amp;
  }
}

function normalizePeak(samples: Float32Array, targetPeak: number): void {
  let maxAbs = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > maxAbs) maxAbs = a;
  }
  if (maxAbs > targetPeak && maxAbs > 0) {
    const scale = targetPeak / maxAbs;
    for (let i = 0; i < samples.length; i++) {
      samples[i] *= scale;
    }
  }
}
