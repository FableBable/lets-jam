import { JINGLE_BELLS_SONG, midiToHz } from '../shared/songData.js';
import type { BandPart, TakeMetadata } from '../shared/types.js';

export const SAMPLE_RATE = 24000;

export interface SampleTakeTemplate {
  id: 'sample-keys-1' | 'sample-guitar-1' | 'sample-soprano-1';
  part: Extract<BandPart, 'keys' | 'guitar' | 'soprano'>;
  label: string;
  memberName: string;
  sampleDescription: string;
}

export const SAMPLE_TAKE_TEMPLATES: readonly SampleTakeTemplate[] = [
  {
    id: 'sample-keys-1',
    part: 'keys',
    label: 'Keys (SAMPLE — Festive Electric Piano)',
    memberName: 'Sample Track (Keys)',
    sampleDescription:
      'Synthesized festive electric piano accompaniment from the 1857 public-domain Jingle Bells score.',
  },
  {
    id: 'sample-guitar-1',
    part: 'guitar',
    label: 'Guitar (SAMPLE — Acoustic Strum)',
    memberName: 'Sample Track (Guitar)',
    sampleDescription:
      'Synthesized acoustic guitar rhythm strum from the 1857 public-domain Jingle Bells score.',
  },
  {
    id: 'sample-soprano-1',
    part: 'soprano',
    label: 'Soprano (SAMPLE — Synth Melody Guide)',
    memberName: 'Sample Track (Soprano)',
    sampleDescription:
      'Pure instrumental triangle/flute synth guide playing the 1857 public-domain Jingle Bells melody (non-vocal).',
  },
] as const;

const SAMPLE_ID_SET = new Set<string>(SAMPLE_TAKE_TEMPLATES.map((t) => t.id));
const wavCache = new Map<string, Buffer>();
const MAX_CACHE_ENTRIES = 36;

export function isSampleTakeId(takeId: string): boolean {
  return SAMPLE_ID_SET.has(takeId);
}

export function buildSeededSampleTakes(
  roomId: string,
  bpm: number,
  keySemitones: number,
  createdAt: string,
): TakeMetadata[] {
  const durationSec = Number(((JINGLE_BELLS_SONG.totalBars * 4 * 60) / bpm).toFixed(2));
  return SAMPLE_TAKE_TEMPLATES.map((tpl, index) => ({
    id: tpl.id,
    roomId,
    takeNumber: index + 1,
    label: tpl.label,
    part: tpl.part,
    memberName: tpl.memberName,
    isSample: true,
    sampleDescription: tpl.sampleDescription,
    approved: true,
    bpm,
    keySemitones,
    startBar: 1,
    endBar: JINGLE_BELLS_SONG.totalBars,
    durationSec,
    audioUrl: `/api/rooms/${encodeURIComponent(roomId)}/takes/${encodeURIComponent(tpl.id)}/audio`,
    mimeType: 'audio/wav',
    createdAt,
  }));
}

/**
 * Encodes mono Float32 PCM samples (-1..1) into a standard 16-bit PCM RIFF WAV Buffer.
 */
export function encodePcm16Wav(samples: Float32Array, sampleRate = SAMPLE_RATE): Buffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16); // PCM fmt chunk size
  buffer.writeUInt16LE(1, 20); // AudioFormat = PCM
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    buffer.writeInt16LE(int16, 44 + i * 2);
  }

  return buffer;
}

function addElectricPianoNote(
  out: Float32Array,
  startSec: number,
  durationSec: number,
  freqHz: number,
  velocity: number,
): void {
  const startSample = Math.max(0, Math.floor(startSec * SAMPLE_RATE));
  const releaseTail = 0.25;
  const totalSamples = Math.floor((durationSec + releaseTail) * SAMPLE_RATE);
  const endSample = Math.min(out.length, startSample + totalSamples);
  const attackSamples = Math.max(1, Math.floor(0.008 * SAMPLE_RATE));
  const twoPiF = 2 * Math.PI * freqHz;

  for (let i = startSample; i < endSample; i++) {
    const localIdx = i - startSample;
    const t = localIdx / SAMPLE_RATE;
    const attack = localIdx < attackSamples ? localIdx / attackSamples : 1;
    const decay = Math.exp(-t * 2.1);
    const release =
      t > durationSec ? Math.max(0, 1 - (t - durationSec) / releaseTail) : 1;

    // Warm electric piano: fundamental + gentle 2nd harmonic + sparkling tine chime
    const tine = Math.sin(twoPiF * 4 * t) * Math.exp(-t * 14) * 0.16;
    const body =
      Math.sin(twoPiF * t) * 0.72 +
      Math.sin(twoPiF * 2 * t) * 0.2 * Math.exp(-t * 3.5) +
      Math.sin(twoPiF * 3 * t) * 0.06 * Math.exp(-t * 5.5);

    out[i] += (body + tine) * attack * decay * release * velocity;
  }
}

function addAcousticStrumNote(
  out: Float32Array,
  startSec: number,
  durationSec: number,
  freqHz: number,
  velocity: number,
): void {
  const startSample = Math.max(0, Math.floor(startSec * SAMPLE_RATE));
  const totalSamples = Math.floor((durationSec + 0.18) * SAMPLE_RATE);
  const endSample = Math.min(out.length, startSample + totalSamples);
  const attackSamples = Math.max(1, Math.floor(0.004 * SAMPLE_RATE));
  const twoPiF = 2 * Math.PI * freqHz;

  for (let i = startSample; i < endSample; i++) {
    const localIdx = i - startSample;
    const t = localIdx / SAMPLE_RATE;
    const attack = localIdx < attackSamples ? localIdx / attackSamples : 1;
    const env = Math.exp(-t * 3.8);
    const release =
      t > durationSec ? Math.max(0, 1 - (t - durationSec) / 0.18) : 1;

    // Plucked string harmonic spectrum with faster damping on upper partials
    const sample =
      Math.sin(twoPiF * t) * 0.56 +
      Math.sin(twoPiF * 2 * t) * 0.28 * Math.exp(-t * 2.4) +
      Math.sin(twoPiF * 3 * t) * 0.14 * Math.exp(-t * 4.8) +
      Math.sin(twoPiF * 4 * t) * 0.07 * Math.exp(-t * 7.5);

    out[i] += sample * attack * env * release * velocity;
  }
}

function addSynthFluteNote(
  out: Float32Array,
  startSec: number,
  durationSec: number,
  freqHz: number,
  velocity: number,
): void {
  const startSample = Math.max(0, Math.floor(startSec * SAMPLE_RATE));
  const noteDur = Math.max(0.05, durationSec * 0.92);
  const totalSamples = Math.floor((noteDur + 0.06) * SAMPLE_RATE);
  const endSample = Math.min(out.length, startSample + totalSamples);
  const attackSamples = Math.max(1, Math.floor(0.018 * SAMPLE_RATE));
  const twoPiF = 2 * Math.PI * freqHz;

  for (let i = startSample; i < endSample; i++) {
    const localIdx = i - startSample;
    const t = localIdx / SAMPLE_RATE;
    const attack = localIdx < attackSamples ? localIdx / attackSamples : 1;
    const sustain = 0.85 + 0.15 * Math.exp(-t * 3);
    const release =
      t > noteDur ? Math.max(0, 1 - (t - noteDur) / 0.06) : 1;

    // Pure instrumental triangle + sine blend (flute-like synth guide, never vocal)
    const phase = (freqHz * t) % 1;
    const triangle = 4 * Math.abs(phase - 0.5) - 1;
    const sine = Math.sin(twoPiF * t);
    const third = Math.sin(twoPiF * 3 * t) * 0.06;

    out[i] += (triangle * 0.45 + sine * 0.52 + third) * attack * sustain * release * velocity;
  }
}

function normalizeSoftClip(samples: Float32Array, targetPeak = 0.82): void {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i]);
    if (abs > peak) peak = abs;
  }
  if (peak <= 0.0001) return;
  const gain = targetPeak / peak;
  for (let i = 0; i < samples.length; i++) {
    samples[i] = Math.tanh(samples[i] * gain * 1.05);
  }
}

function clampBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return JINGLE_BELLS_SONG.defaultBpm;
  return Math.max(40, Math.min(180, Math.round(bpm)));
}

function clampKey(semitones: number): number {
  if (!Number.isFinite(semitones)) return 0;
  return Math.max(-12, Math.min(12, Math.round(semitones)));
}

/**
 * Dynamically synthesizes a real, playable 16-bit PCM WAV Buffer for one of the
 * 3 pre-recorded LABELLED SAMPLE stems at any requested BPM and key transposition.
 */
export function generateSampleTakeWav(
  takeId: string,
  bpmInput: number,
  keySemitonesInput: number,
): Buffer | null {
  if (!isSampleTakeId(takeId)) return null;

  const bpm = clampBpm(bpmInput);
  const keySemitones = clampKey(keySemitonesInput);
  const cacheKey = `${takeId}:${bpm}:${keySemitones}`;
  const cached = wavCache.get(cacheKey);
  if (cached) return cached;

  const secPerBeat = 60 / bpm;
  const totalBeats = JINGLE_BELLS_SONG.totalBars * 4;
  const totalDurationSec = totalBeats * secPerBeat;
  const totalSamples = Math.ceil(totalDurationSec * SAMPLE_RATE);
  const pcm = new Float32Array(totalSamples);

  if (takeId === 'sample-keys-1') {
    // Festive Electric Piano: chord comping on beats 0 & 2 + keys guide notes
    for (const barDef of JINGLE_BELLS_SONG.bars) {
      const barStartBeat = (barDef.bar - 1) * 4;
      for (const beatOffset of [0, 2]) {
        const startSec = (barStartBeat + beatOffset) * secPerBeat;
        const durSec = 1.85 * secPerBeat;
        barDef.chordMidi.forEach((midi, idx) => {
          const vel = idx === 0 ? 0.24 : 0.16;
          addElectricPianoNote(pcm, startSec + idx * 0.006, durSec, midiToHz(midi + keySemitones), vel);
        });
      }
    }
    for (const note of JINGLE_BELLS_SONG.parts.keys) {
      const startSec = ((note.bar - 1) * 4 + note.beat) * secPerBeat;
      const durSec = note.durationBeats * secPerBeat;
      addElectricPianoNote(pcm, startSec, durSec, midiToHz(note.midi + keySemitones), 0.32);
    }
  } else if (takeId === 'sample-guitar-1') {
    // Acoustic Strum: steady festive strum pattern + root-fifth bass accents
    const strumBeats = [0, 1, 2, 2.5, 3, 3.5];
    for (const barDef of JINGLE_BELLS_SONG.bars) {
      const barStartBeat = (barDef.bar - 1) * 4;
      for (const beatOffset of strumBeats) {
        const startSec = (barStartBeat + beatOffset) * secPerBeat;
        const isDownbeat = beatOffset === 0 || beatOffset === 2;
        const isUpstroke = beatOffset === 2.5 || beatOffset === 3.5;
        const strings = isUpstroke ? [...barDef.chordMidi].reverse() : barDef.chordMidi;
        const vel = isDownbeat ? 0.22 : isUpstroke ? 0.13 : 0.16;
        strings.forEach((midi, idx) => {
          const freq = midiToHz(midi + keySemitones);
          addAcousticStrumNote(pcm, startSec + idx * 0.011, 0.85 * secPerBeat, freq, vel);
        });
      }
    }
    for (const note of JINGLE_BELLS_SONG.parts.guitar) {
      const startSec = ((note.bar - 1) * 4 + note.beat) * secPerBeat;
      const durSec = Math.max(0.75, note.durationBeats) * secPerBeat;
      addAcousticStrumNote(pcm, startSec, durSec, midiToHz(note.midi + keySemitones), 0.3);
    }
  } else if (takeId === 'sample-soprano-1') {
    // Soprano Synth Melody Guide: pure instrumental triangle/flute tone (never vocal)
    for (const note of JINGLE_BELLS_SONG.parts.soprano) {
      const startSec = ((note.bar - 1) * 4 + note.beat) * secPerBeat;
      const durSec = note.durationBeats * secPerBeat;
      addSynthFluteNote(pcm, startSec, durSec, midiToHz(note.midi + keySemitones), 0.55);
    }
  }

  normalizeSoftClip(pcm, 0.82);
  const wav = encodePcm16Wav(pcm, SAMPLE_RATE);

  if (wavCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = wavCache.keys().next().value;
    if (oldestKey !== undefined) wavCache.delete(oldestKey);
  }
  wavCache.set(cacheKey, wav);
  return wav;
}
