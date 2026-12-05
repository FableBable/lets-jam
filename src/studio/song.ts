// Shared constants and song data for the studio UI.

export const BEATS_PER_BAR = 4;
/** Length of one take: the Jingle Bells chorus, 8 bars. */
export const TAKE_BARS = 8;
export const TAKE_BEATS = TAKE_BARS * BEATS_PER_BAR;
/** Bars drawn on the timeline ruler. */
export const TIMELINE_BARS = 14;
/** Bars the singer needs before tempo and key lock. */
export const LOCK_BARS = 2;
export const LOCK_BEAT = LOCK_BARS * BEATS_PER_BAR;

/** Layout sizes shared by the track list and the timeline so rows line up. */
export const TRACK_H = 104;
export const RULER_H = 48;
export const TRACKLIST_W = 300;
export const BAR_W = 106;

export type TrackId = 'voice' | 'drums' | 'keys';

export const TRACK_META: Record<TrackId, { no: string; name: string; sub: string; color: string }> = {
  voice: { no: '01', name: 'Voice', sub: 'You', color: 'var(--ui-accent)' },
  drums: { no: '02', name: 'Drums', sub: 'Sleigh shuffle', color: 'var(--ui-warn)' },
  keys: { no: '03', name: 'Keys', sub: 'Ed, live', color: 'var(--ui-success)' },
};

export interface Chord {
  bar: number; name: string; notes: number[];
  /** Beat inside the bar where the chord starts (default 0) and how many beats it lasts (default a whole bar). */
  at?: number; len?: number;
}

/**
 * Chorus chords in G, in order. "Jingle bells, jingle bells, jingle ALL the WAY": G G | G then C on "all" | G on "way".
 * Then "Oh what fun it is to ride in a one horse open sleigh": C G A7 D7. MIDI notes sit in C3..C5 for the on-screen piano.
 */
export const CHORDS: Chord[] = [
  { bar: 1, name: 'G', notes: [55, 59, 62] },
  { bar: 2, name: 'G', notes: [55, 59, 62] },
  { bar: 3, name: 'G', notes: [55, 59, 62], len: 2 },
  { bar: 3, name: 'C', notes: [60, 64, 67], at: 2, len: 2 },
  { bar: 4, name: 'G', notes: [55, 59, 62] },
  { bar: 5, name: 'C', notes: [60, 64, 67] },
  { bar: 6, name: 'G', notes: [55, 59, 62] },
  { bar: 7, name: 'A7', notes: [57, 61, 64, 67] },
  { bar: 8, name: 'D7', notes: [50, 54, 57, 60] },
];

export interface MelodyNote {
  /** Start, in beats from the top of the take. */
  beat: number;
  /** Length in beats. */
  dur: number;
  /** The correct note (MIDI). */
  midi: number;
  /** How far off the singer was, in cents. Pitch fix moves this to 0. */
  cents: number;
  lyric: string;
}

/** Jingle Bells chorus melody in G, with a made-up "sung" offset per note for the pitch view. */
export const MELODY: MelodyNote[] = [
  { beat: 0, dur: 1, midi: 71, cents: -34, lyric: 'Jin' },
  { beat: 1, dur: 1, midi: 71, cents: 18, lyric: 'gle' },
  { beat: 2, dur: 2, midi: 71, cents: -46, lyric: 'bells' },
  { beat: 4, dur: 1, midi: 71, cents: 22, lyric: 'jin' },
  { beat: 5, dur: 1, midi: 71, cents: 41, lyric: 'gle' },
  { beat: 6, dur: 2, midi: 71, cents: -20, lyric: 'bells' },
  { beat: 8, dur: 1, midi: 71, cents: 12, lyric: 'jin' },
  { beat: 9, dur: 1, midi: 74, cents: -58, lyric: 'gle' },
  { beat: 10, dur: 1.5, midi: 67, cents: 36, lyric: 'all' },
  { beat: 11.5, dur: 0.5, midi: 69, cents: -25, lyric: 'the' },
  { beat: 12, dur: 4, midi: 71, cents: 30, lyric: 'way' },
  { beat: 16, dur: 1, midi: 72, cents: -42, lyric: 'Oh' },
  { beat: 17, dur: 1, midi: 72, cents: 16, lyric: 'what' },
  { beat: 18, dur: 1.5, midi: 72, cents: 48, lyric: 'fun' },
  { beat: 19.5, dur: 0.5, midi: 72, cents: -14, lyric: 'it' },
  { beat: 20, dur: 1, midi: 72, cents: 27, lyric: 'is' },
  { beat: 21, dur: 1, midi: 71, cents: -38, lyric: 'to' },
  { beat: 22, dur: 1, midi: 71, cents: 20, lyric: 'ride' },
  { beat: 23, dur: 0.5, midi: 71, cents: -52, lyric: 'in' },
  { beat: 23.5, dur: 0.5, midi: 71, cents: 15, lyric: 'a' },
  { beat: 24, dur: 1, midi: 71, cents: 44, lyric: 'one' },
  { beat: 25, dur: 1, midi: 69, cents: -28, lyric: 'horse' },
  { beat: 26, dur: 1, midi: 69, cents: 33, lyric: 'o' },
  { beat: 27, dur: 1, midi: 71, cents: -40, lyric: 'pen' },
  { beat: 28, dur: 2, midi: 69, cents: 24, lyric: 'sleigh' },
  { beat: 30, dur: 2, midi: 74, cents: -62, lyric: 'hey!' },
];

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (midi: number): string => `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;

/** The metronome tempo a new project starts at. The singer follows the click. */
export const DEFAULT_BPM = 112;
export const MIN_BPM = 60;
export const MAX_BPM = 160;
/** Metronome beats before the take starts. 0 = recording starts on beat 1 as soon as record is pressed. */
export const COUNT_IN_BEATS: number = 0;
/** Friend-led take: one bar of drums, then one bar of drums and keys, then the singer comes in. */
export const INTRO_BEATS = 2 * 4;

/** Key names by pitch class. The chart above is written in G (pitch class 7). */
export const KEY_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const CHART_ROOT_PC = 7;

/** Semitones to move the G chart so it sits in the key with this root pitch class (0 = C). Result is -6..5. */
export function transposeForKey(rootPc: number): number {
  let t = (((rootPc - CHART_ROOT_PC) % 12) + 12) % 12;
  if (t > 5) t -= 12;
  return t;
}

/** A chord moved by `semitones`, renamed, with its notes folded back into C3..C5 so the on-screen piano can show them. */
export function transposeChord(c: Chord, semitones: number): Chord {
  if (!semitones) return c;
  const m = /^([A-G][#b]?)(.*)$/.exec(c.name);
  const rootPc = m ? KEY_NAMES.indexOf(m[1] === 'C#' ? 'Db' : m[1]) : -1;
  const name = m && rootPc >= 0 ? `${KEY_NAMES[(((rootPc + semitones) % 12) + 12) % 12]}${m[2]}` : c.name;
  const notes = c.notes.map((n) => { let v = n + semitones; while (v < 48) v += 12; while (v > 72) v -= 12; return v; }).sort((x, y) => x - y);
  return { ...c, name, notes };
}

/** The whole chart in another key. */
export const chordsFor = (transpose = 0): Chord[] => CHORDS.map((c) => transposeChord(c, transpose));

/** The chord under a beat, or null outside the take. `transpose` moves it from G to the singer's key. */
export function chordAtBeat(beat: number, transpose = 0, intro = 0): Chord | null {
  if (beat < 0 || beat >= TAKE_BEATS + intro) return null;
  // Band intro: the home chord, G, so the singer hears the key before coming in.
  if (beat < intro) return transposeChord(CHORDS[0], transpose);
  const sb = beat - intro;
  let c: Chord | null = null;
  for (const ch of CHORDS) if ((ch.bar - 1) * BEATS_PER_BAR + (ch.at ?? 0) <= sb) c = ch;
  return c ? transposeChord(c, transpose) : null;
}

/** The melody note sounding at a beat, or null in a gap. */
export function melodyAtBeat(beat: number): MelodyNote | null {
  return MELODY.find((n) => beat >= n.beat && beat < n.beat + n.dur) ?? null;
}

/**
 * Deterministic fake vocal waveform: `count` peaks in 0..1 across the whole take,
 * louder on sung notes and quiet in the gaps. Same output every call.
 */
export function voicePeaks(count: number): number[] {
  const out: number[] = [];
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < count; i++) {
    const beat = (i / count) * TAKE_BEATS;
    const n = melodyAtBeat(beat);
    if (!n) { out.push(0.03 + rand() * 0.04); continue; }
    const t = (beat - n.beat) / n.dur;
    const env = Math.min(1, t * 9) * (1 - 0.55 * t);
    out.push(Math.max(0.05, env * (0.55 + rand() * 0.45)));
  }
  return out;
}

/** Drum hits per bar for the one groove we ship: 16 steps, 1 = hit. */
export const DRUM_GROOVE: { lane: string; steps: number[] }[] = [
  { lane: 'Sleigh bells', steps: [1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1] },
  { lane: 'Hat', steps: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0] },
  { lane: 'Snare', steps: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0] },
  { lane: 'Kick', steps: [1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0] },
];

export const fmtTime = (sec: number): string => {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
};

/** Ed's keys: a G chord only, an octave above the old voicing (G4 B4 D4+), no chord changes. */
export const ED_G: Chord = { bar: 1, name: 'G', notes: [67, 71, 74] };
