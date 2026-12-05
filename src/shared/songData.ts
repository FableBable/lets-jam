import type { BarPitchMetric, PitchStatus, SongDefinition } from './types.js';

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function hzToMidiFloat(hz: number): number {
  return 69 + 12 * Math.log2(hz / 440);
}

export function centsBetweenHz(detectedHz: number, targetHz: number): number {
  return 1200 * Math.log2(detectedHz / targetHz);
}

export function midiToNoteName(midi: number): string {
  const rounded = Math.round(midi);
  const name = NOTE_NAMES[((rounded % 12) + 12) % 12];
  const octave = Math.floor(rounded / 12) - 1;
  return `${name}${octave}`;
}

export function transposeChordName(chord: string, semitones: number): string {
  if (semitones === 0) return chord;
  return chord.replace(/^([A-G])(#|b)?/, (_match, root: string, accidental?: string) => {
    const baseMap: Record<string, number> = {
      C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11,
    };
    let idx = baseMap[root] ?? 0;
    if (accidental === '#') idx += 1;
    if (accidental === 'b') idx -= 1;
    const shifted = (((idx + semitones) % 12) + 12) % 12;
    return NOTE_NAMES[shifted];
  });
}

export function formatKeyName(semitones: number): string {
  const shifted = (((0 + semitones) % 12) + 12) % 12;
  const diff = semitones === 0 ? 'Original' : semitones > 0 ? `+${semitones} st` : `${semitones} st`;
  return `${NOTE_NAMES[shifted]} Major (${diff})`;
}

/**
 * Public Domain Song: "Jingle Bells" (Chorus)
 * Composer: James Lord Pierpont (1857) — Public Domain worldwide.
 * Arranged in C Major, 4/4 time, 8 bars:
 *  Bar 1: "Jin-gle bells," (C)
 *  Bar 2: "jin-gle bells," (C)
 *  Bar 3: "jin-gle all the" (C)
 *  Bar 4: "way!" (C7)
 *  Bar 5: "Oh what fun it" (F)
 *  Bar 6: "is to ride in a" (C)
 *  Bar 7: "one-horse o-pen" (G7)
 *  Bar 8: "sleigh, hey!" (C)
 */
export const JINGLE_BELLS_SONG: SongDefinition = {
  id: 'jingle-bells-1857',
  title: 'Jingle Bells (Chorus)',
  composer: 'James Lord Pierpont',
  year: 1857,
  license: 'PUBLIC_DOMAIN',
  baseKey: 'C Major',
  defaultBpm: 100,
  timeSignature: [4, 4],
  totalBars: 8,
  sections: [
    {
      id: 'full-chorus',
      label: 'Full Chorus (Bars 1–8)',
      keywords: ['full chorus', 'whole chorus', 'whole song', 'full song', 'all bars'],
      startBar: 1,
      endBar: 8,
    },
    {
      id: 'jingle-opening',
      label: 'Jingle Bells Opening (Bars 1–4)',
      keywords: ['opening', 'first half', 'jingle bells'],
      startBar: 1,
      endBar: 4,
    },
    {
      id: 'jingle-all-the-way',
      label: '"Jingle all the way" (Bars 3–4)',
      keywords: ['jingle all the way', 'all the way', 'chorus ending', 'way bit'],
      startBar: 3,
      endBar: 4,
    },
    {
      id: 'one-horse-sleigh',
      label: '"One-horse open sleigh" (Bars 5–8)',
      keywords: ['oh what fun', 'one horse', 'one-horse', 'open sleigh', 'second half'],
      startBar: 5,
      endBar: 8,
    },
  ],
  bars: [
    {
      bar: 1,
      chord: 'C',
      chordMidi: [48, 55, 60, 64, 67],
      lyrics: 'Jin-gle bells,',
      sectionId: 'jingle-opening',
      sectionLabel: 'Chorus Opening',
    },
    {
      bar: 2,
      chord: 'C',
      chordMidi: [48, 55, 60, 64, 67],
      lyrics: 'jin-gle bells,',
      sectionId: 'jingle-opening',
      sectionLabel: 'Chorus Opening',
    },
    {
      bar: 3,
      chord: 'C',
      chordMidi: [48, 55, 60, 64, 67],
      lyrics: 'jin-gle all the',
      sectionId: 'jingle-all-the-way',
      sectionLabel: 'Jingle all the way',
    },
    {
      bar: 4,
      chord: 'C7',
      chordMidi: [48, 55, 58, 64, 67],
      lyrics: 'way!',
      sectionId: 'jingle-all-the-way',
      sectionLabel: 'Jingle all the way',
    },
    {
      bar: 5,
      chord: 'F',
      chordMidi: [53, 57, 60, 65, 69],
      lyrics: 'Oh what fun it',
      sectionId: 'one-horse-sleigh',
      sectionLabel: 'One-horse open sleigh',
    },
    {
      bar: 6,
      chord: 'C',
      chordMidi: [48, 55, 60, 64, 67],
      lyrics: 'is to ride in a',
      sectionId: 'one-horse-sleigh',
      sectionLabel: 'One-horse open sleigh',
    },
    {
      bar: 7,
      chord: 'G7',
      chordMidi: [43, 53, 59, 62, 67],
      lyrics: 'one-horse o-pen',
      sectionId: 'one-horse-sleigh',
      sectionLabel: 'One-horse open sleigh',
    },
    {
      bar: 8,
      chord: 'C',
      chordMidi: [48, 55, 60, 64, 72],
      lyrics: 'sleigh, hey!',
      sectionId: 'one-horse-sleigh',
      sectionLabel: 'One-horse open sleigh',
    },
  ],
  parts: {
    // Soprano: Classic melody in C4..G4
    soprano: [
      { bar: 1, beat: 0, durationBeats: 1, midi: 64, noteName: 'E4', lyric: 'Jin-' },
      { bar: 1, beat: 1, durationBeats: 1, midi: 64, noteName: 'E4', lyric: 'gle' },
      { bar: 1, beat: 2, durationBeats: 2, midi: 64, noteName: 'E4', lyric: 'bells,' },

      { bar: 2, beat: 0, durationBeats: 1, midi: 64, noteName: 'E4', lyric: 'jin-' },
      { bar: 2, beat: 1, durationBeats: 1, midi: 64, noteName: 'E4', lyric: 'gle' },
      { bar: 2, beat: 2, durationBeats: 2, midi: 64, noteName: 'E4', lyric: 'bells,' },

      { bar: 3, beat: 0, durationBeats: 1, midi: 64, noteName: 'E4', lyric: 'jin-' },
      { bar: 3, beat: 1, durationBeats: 1, midi: 67, noteName: 'G4', lyric: 'gle' },
      { bar: 3, beat: 2, durationBeats: 1.5, midi: 60, noteName: 'C4', lyric: 'all' },
      { bar: 3, beat: 3.5, durationBeats: 0.5, midi: 62, noteName: 'D4', lyric: 'the' },

      { bar: 4, beat: 0, durationBeats: 4, midi: 64, noteName: 'E4', lyric: 'way!' },

      { bar: 5, beat: 0, durationBeats: 1, midi: 65, noteName: 'F4', lyric: 'Oh' },
      { bar: 5, beat: 1, durationBeats: 1, midi: 65, noteName: 'F4', lyric: 'what' },
      { bar: 5, beat: 2, durationBeats: 1.5, midi: 65, noteName: 'F4', lyric: 'fun' },
      { bar: 5, beat: 3.5, durationBeats: 0.5, midi: 65, noteName: 'F4', lyric: 'it' },

      { bar: 6, beat: 0, durationBeats: 1, midi: 65, noteName: 'F4', lyric: 'is' },
      { bar: 6, beat: 1, durationBeats: 1, midi: 64, noteName: 'E4', lyric: 'to' },
      { bar: 6, beat: 2, durationBeats: 1, midi: 64, noteName: 'E4', lyric: 'ride' },
      { bar: 6, beat: 3, durationBeats: 0.5, midi: 64, noteName: 'E4', lyric: 'in' },
      { bar: 6, beat: 3.5, durationBeats: 0.5, midi: 64, noteName: 'E4', lyric: 'a' },

      { bar: 7, beat: 0, durationBeats: 1, midi: 67, noteName: 'G4', lyric: 'one-' },
      { bar: 7, beat: 1, durationBeats: 1, midi: 67, noteName: 'G4', lyric: 'horse' },
      { bar: 7, beat: 2, durationBeats: 1, midi: 65, noteName: 'F4', lyric: 'o-' },
      { bar: 7, beat: 3, durationBeats: 1, midi: 62, noteName: 'D4', lyric: 'pen' },

      { bar: 8, beat: 0, durationBeats: 3, midi: 60, noteName: 'C4', lyric: 'sleigh,' },
      { bar: 8, beat: 3, durationBeats: 1, midi: 67, noteName: 'G4', lyric: 'hey!' },
    ],

    // Alto: Warm diatonic lower-third harmony (G3..E4)
    alto: [
      { bar: 1, beat: 0, durationBeats: 1, midi: 60, noteName: 'C4', lyric: 'Jin-' },
      { bar: 1, beat: 1, durationBeats: 1, midi: 60, noteName: 'C4', lyric: 'gle' },
      { bar: 1, beat: 2, durationBeats: 2, midi: 60, noteName: 'C4', lyric: 'bells,' },

      { bar: 2, beat: 0, durationBeats: 1, midi: 60, noteName: 'C4', lyric: 'jin-' },
      { bar: 2, beat: 1, durationBeats: 1, midi: 60, noteName: 'C4', lyric: 'gle' },
      { bar: 2, beat: 2, durationBeats: 2, midi: 60, noteName: 'C4', lyric: 'bells,' },

      { bar: 3, beat: 0, durationBeats: 1, midi: 60, noteName: 'C4', lyric: 'jin-' },
      { bar: 3, beat: 1, durationBeats: 1, midi: 64, noteName: 'E4', lyric: 'gle' },
      { bar: 3, beat: 2, durationBeats: 1.5, midi: 55, noteName: 'G3', lyric: 'all' },
      { bar: 3, beat: 3.5, durationBeats: 0.5, midi: 59, noteName: 'B3', lyric: 'the' },

      { bar: 4, beat: 0, durationBeats: 4, midi: 60, noteName: 'C4', lyric: 'way!' },

      { bar: 5, beat: 0, durationBeats: 1, midi: 60, noteName: 'C4', lyric: 'Oh' },
      { bar: 5, beat: 1, durationBeats: 1, midi: 60, noteName: 'C4', lyric: 'what' },
      { bar: 5, beat: 2, durationBeats: 1.5, midi: 60, noteName: 'C4', lyric: 'fun' },
      { bar: 5, beat: 3.5, durationBeats: 0.5, midi: 60, noteName: 'C4', lyric: 'it' },

      { bar: 6, beat: 0, durationBeats: 1, midi: 60, noteName: 'C4', lyric: 'is' },
      { bar: 6, beat: 1, durationBeats: 1, midi: 60, noteName: 'C4', lyric: 'to' },
      { bar: 6, beat: 2, durationBeats: 1, midi: 60, noteName: 'C4', lyric: 'ride' },
      { bar: 6, beat: 3, durationBeats: 0.5, midi: 60, noteName: 'C4', lyric: 'in' },
      { bar: 6, beat: 3.5, durationBeats: 0.5, midi: 60, noteName: 'C4', lyric: 'a' },

      { bar: 7, beat: 0, durationBeats: 1, midi: 59, noteName: 'B3', lyric: 'one-' },
      { bar: 7, beat: 1, durationBeats: 1, midi: 59, noteName: 'B3', lyric: 'horse' },
      { bar: 7, beat: 2, durationBeats: 1, midi: 60, noteName: 'C4', lyric: 'o-' },
      { bar: 7, beat: 3, durationBeats: 1, midi: 59, noteName: 'B3', lyric: 'pen' },

      { bar: 8, beat: 0, durationBeats: 3, midi: 55, noteName: 'G3', lyric: 'sleigh,' },
      { bar: 8, beat: 3, durationBeats: 1, midi: 60, noteName: 'C4', lyric: 'hey!' },
    ],

    // Keys: Rhythmic comping root/fifth/third patterns
    keys: [
      { bar: 1, beat: 0, durationBeats: 2, midi: 60, noteName: 'C4' },
      { bar: 1, beat: 2, durationBeats: 2, midi: 64, noteName: 'E4' },
      { bar: 2, beat: 0, durationBeats: 2, midi: 60, noteName: 'C4' },
      { bar: 2, beat: 2, durationBeats: 2, midi: 67, noteName: 'G4' },
      { bar: 3, beat: 0, durationBeats: 2, midi: 60, noteName: 'C4' },
      { bar: 3, beat: 2, durationBeats: 2, midi: 64, noteName: 'E4' },
      { bar: 4, beat: 0, durationBeats: 4, midi: 58, noteName: 'Bb3' },
      { bar: 5, beat: 0, durationBeats: 2, midi: 65, noteName: 'F4' },
      { bar: 5, beat: 2, durationBeats: 2, midi: 69, noteName: 'A4' },
      { bar: 6, beat: 0, durationBeats: 2, midi: 64, noteName: 'E4' },
      { bar: 6, beat: 2, durationBeats: 2, midi: 60, noteName: 'C4' },
      { bar: 7, beat: 0, durationBeats: 2, midi: 59, noteName: 'B3' },
      { bar: 7, beat: 2, durationBeats: 2, midi: 62, noteName: 'D4' },
      { bar: 8, beat: 0, durationBeats: 4, midi: 60, noteName: 'C4' },
    ],

    // Guitar: Root-fifth acoustic strum guide notes
    guitar: [
      { bar: 1, beat: 0, durationBeats: 1, midi: 48, noteName: 'C3' },
      { bar: 1, beat: 2, durationBeats: 1, midi: 55, noteName: 'G3' },
      { bar: 2, beat: 0, durationBeats: 1, midi: 48, noteName: 'C3' },
      { bar: 2, beat: 2, durationBeats: 1, midi: 55, noteName: 'G3' },
      { bar: 3, beat: 0, durationBeats: 1, midi: 48, noteName: 'C3' },
      { bar: 3, beat: 2, durationBeats: 1, midi: 55, noteName: 'G3' },
      { bar: 4, beat: 0, durationBeats: 2, midi: 48, noteName: 'C3' },
      { bar: 5, beat: 0, durationBeats: 1, midi: 53, noteName: 'F3' },
      { bar: 5, beat: 2, durationBeats: 1, midi: 60, noteName: 'C4' },
      { bar: 6, beat: 0, durationBeats: 1, midi: 48, noteName: 'C3' },
      { bar: 6, beat: 2, durationBeats: 1, midi: 55, noteName: 'G3' },
      { bar: 7, beat: 0, durationBeats: 1, midi: 43, noteName: 'G2' },
      { bar: 7, beat: 2, durationBeats: 1, midi: 50, noteName: 'D3' },
      { bar: 8, beat: 0, durationBeats: 3, midi: 48, noteName: 'C3' },
    ],
  },
};

export function resolveSectionByPhrase(phrase: string): { startBar: number; endBar: number; label: string } {
  const lower = phrase.toLowerCase();
  let bestMatch: { startBar: number; endBar: number; label: string; kwLen: number } | null = null;
  for (const sec of JINGLE_BELLS_SONG.sections) {
    for (const kw of sec.keywords) {
      if (lower.includes(kw) && (!bestMatch || kw.length > bestMatch.kwLen)) {
        bestMatch = { startBar: sec.startBar, endBar: sec.endBar, label: sec.label, kwLen: kw.length };
      }
    }
  }
  if (bestMatch) {
    return { startBar: bestMatch.startBar, endBar: bestMatch.endBar, label: bestMatch.label };
  }
  return { startBar: 3, endBar: 4, label: '"Jingle all the way" (Bars 3–4)' };
}

/**
 * Dual-agreement helper:
 * Coach only reports a pitch problem ('flat' or 'sharp') if BOTH browser pitch detector
 * AND Gemini 4 audio analysis agree on the direction for that bar.
 */
export function computeAgreedPitchStatus(
  browserStatus: PitchStatus,
  geminiStatus: PitchStatus,
): PitchStatus {
  if (browserStatus === 'no-input') return 'no-input';
  if (browserStatus === 'flat' && geminiStatus === 'flat') return 'flat';
  if (browserStatus === 'sharp' && geminiStatus === 'sharp') return 'sharp';
  return 'on-pitch';
}

export function classifyCentsOffset(cents: number, thresholdCents = 30): PitchStatus {
  if (!Number.isFinite(cents)) return 'no-input';
  if (cents <= -thresholdCents) return 'flat';
  if (cents >= thresholdCents) return 'sharp';
  return 'on-pitch';
}

export function summarizeReferenceForPrompt(
  part: 'soprano' | 'alto' | 'keys' | 'guitar' | 'drums',
  keySemitones: number,
  startBar: number,
  endBar: number,
): string {
  const lines: string[] = [];
  for (let b = startBar; b <= endBar; b++) {
    const barDef = JINGLE_BELLS_SONG.bars.find((x) => x.bar === b);
    if (!barDef) continue;
    const chord = transposeChordName(barDef.chord, keySemitones);
    if (part === 'drums') {
      lines.push(`Bar ${b} [${chord}] "${barDef.lyrics}": steady 4/4 sleigh-bell groove`);
      continue;
    }
    const notes = JINGLE_BELLS_SONG.parts[part]
      .filter((n) => n.bar === b)
      .map((n) => `${midiToNoteName(n.midi + keySemitones)} (${midiToHz(n.midi + keySemitones).toFixed(1)}Hz${n.lyric ? ` "${n.lyric}"` : ''})`)
      .join(', ');
    lines.push(`Bar ${b} [${chord}] lyrics="${barDef.lyrics}": ${notes}`);
  }
  return lines.join('\n');
}

export function mergeBrowserAndGeminiReview(
  browserBars: BarPitchMetric[],
  geminiBars: Array<{ bar: number; status: PitchStatus; timingNote?: string }>,
) {
  return browserBars.map((bMetric) => {
    const gBar = geminiBars.find((g) => g.bar === bMetric.bar);
    const geminiStatus: PitchStatus = gBar?.status ?? 'on-pitch';
    const agreedStatus = computeAgreedPitchStatus(bMetric.status, geminiStatus);
    return {
      bar: bMetric.bar,
      lyric: bMetric.lyric,
      browserStatus: bMetric.status,
      geminiStatus,
      agreedStatus,
      centsOffset: bMetric.centsOffset,
      timingNote: gBar?.timingNote,
    };
  });
}
