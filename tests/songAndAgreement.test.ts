import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  JINGLE_BELLS_SONG,
  centsBetweenHz,
  classifyCentsOffset,
  computeAgreedPitchStatus,
  formatKeyName,
  hzToMidiFloat,
  mergeBrowserAndGeminiReview,
  midiToHz,
  midiToNoteName,
  resolveSectionByPhrase,
  summarizeReferenceForPrompt,
  transposeChordName,
} from '../src/shared/songData.js';
import type { BarPitchMetric } from '../src/shared/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('Public-domain Jingle Bells (1857) song structure', () => {
  it('defines the 1857 James Lord Pierpont public-domain 8-bar chorus', () => {
    expect(JINGLE_BELLS_SONG.id).toBe('jingle-bells-1857');
    expect(JINGLE_BELLS_SONG.composer).toBe('James Lord Pierpont');
    expect(JINGLE_BELLS_SONG.year).toBe(1857);
    expect(JINGLE_BELLS_SONG.license).toBe('PUBLIC_DOMAIN');
    expect(JINGLE_BELLS_SONG.totalBars).toBe(8);
    expect(JINGLE_BELLS_SONG.bars).toHaveLength(8);
    expect(JINGLE_BELLS_SONG.timeSignature).toEqual([4, 4]);
  });

  it('includes "way!" on bar 4 in both bar lyrics and vocal parts', () => {
    const bar4 = JINGLE_BELLS_SONG.bars.find((b) => b.bar === 4);
    expect(bar4).toBeDefined();
    expect(bar4?.lyrics).toContain('way!');

    const sopranoBar4 = JINGLE_BELLS_SONG.parts.soprano.find((n) => n.bar === 4);
    const altoBar4 = JINGLE_BELLS_SONG.parts.alto.find((n) => n.bar === 4);
    expect(sopranoBar4?.lyric).toContain('way!');
    expect(altoBar4?.lyric).toContain('way!');
  });

  it('populates all 4 pitched parts across all 8 bars', () => {
    for (const part of ['soprano', 'alto', 'keys', 'guitar'] as const) {
      const notes = JINGLE_BELLS_SONG.parts[part];
      expect(notes.length).toBeGreaterThan(0);
      const barsCovered = new Set(notes.map((n) => n.bar));
      expect(barsCovered.size).toBe(8);
    }
  });

  it('maps natural phrases to exact bar ranges via resolveSectionByPhrase', () => {
    expect(resolveSectionByPhrase('jingle all the way')).toMatchObject({
      startBar: 3,
      endBar: 4,
    });
    expect(
      resolveSectionByPhrase("I'm alto, slow it to 60 and loop the 'jingle all the way' bit"),
    ).toMatchObject({
      startBar: 3,
      endBar: 4,
    });
    expect(resolveSectionByPhrase('full chorus')).toMatchObject({
      startBar: 1,
      endBar: 8,
    });
    expect(resolveSectionByPhrase('one horse open sleigh')).toMatchObject({
      startBar: 5,
      endBar: 8,
    });
    expect(resolveSectionByPhrase('first half')).toMatchObject({
      startBar: 1,
      endBar: 4,
    });
  });

  it('summarizes reference notes for Gemini prompts with key transposition', () => {
    const summary = summarizeReferenceForPrompt('alto', 2, 3, 4);
    expect(summary).toContain('Bar 3 [D]');
    expect(summary).toContain('Bar 4 [D7]');
    expect(summary).toContain('D4');
    expect(summary).toContain('way!');

    const drumSummary = summarizeReferenceForPrompt('drums', 0, 1, 2);
    expect(drumSummary).toContain('steady 4/4 sleigh-bell groove');
  });
});

describe('Transposition and pitch math helpers', () => {
  it('transposes chord roots while preserving chord qualities', () => {
    expect(transposeChordName('C', 0)).toBe('C');
    expect(transposeChordName('C', 2)).toBe('D');
    expect(transposeChordName('C7', 2)).toBe('D7');
    expect(transposeChordName('G7', -2)).toBe('F7');
    expect(transposeChordName('F', 1)).toBe('F#');
    expect(transposeChordName('C', -1)).toBe('B');
    expect(transposeChordName('Bb7', 2)).toBe('C7');
  });

  it('formats room key labels cleanly', () => {
    expect(formatKeyName(0)).toBe('C Major (Original)');
    expect(formatKeyName(2)).toBe('D Major (+2 st)');
    expect(formatKeyName(-2)).toBe('Bb Major (-2 st)');
  });

  it('converts MIDI note numbers to Hz and back accurately', () => {
    expect(midiToHz(69)).toBeCloseTo(440, 5);
    expect(midiToHz(57)).toBeCloseTo(220, 5);
    expect(midiToHz(60)).toBeCloseTo(261.6256, 3);
    expect(midiToHz(72)).toBeCloseTo(midiToHz(60) * 2, 5);

    expect(hzToMidiFloat(440)).toBeCloseTo(69, 5);
    expect(hzToMidiFloat(midiToHz(60))).toBeCloseTo(60, 5);

    expect(midiToNoteName(60)).toBe('C4');
    expect(midiToNoteName(69)).toBe('A4');
    expect(midiToNoteName(58)).toBe('Bb3');
  });

  it('computes cents offset between frequencies accurately', () => {
    expect(centsBetweenHz(440, 440)).toBeCloseTo(0, 5);
    expect(centsBetweenHz(880, 440)).toBeCloseTo(1200, 5);
    expect(centsBetweenHz(220, 440)).toBeCloseTo(-1200, 5);
    expect(centsBetweenHz(midiToHz(59), midiToHz(60))).toBeCloseTo(-100, 4);
    expect(centsBetweenHz(midiToHz(61), midiToHz(60))).toBeCloseTo(100, 4);
  });

  it('classifies cents offsets against the +-30 cent threshold', () => {
    expect(classifyCentsOffset(-45)).toBe('flat');
    expect(classifyCentsOffset(-30)).toBe('flat');
    expect(classifyCentsOffset(-29.9)).toBe('on-pitch');
    expect(classifyCentsOffset(0)).toBe('on-pitch');
    expect(classifyCentsOffset(29.9)).toBe('on-pitch');
    expect(classifyCentsOffset(30)).toBe('sharp');
    expect(classifyCentsOffset(52)).toBe('sharp');
    expect(classifyCentsOffset(Number.NaN)).toBe('no-input');
  });
});

describe('Dual-agreement pitch rule (computeAgreedPitchStatus & mergeBrowserAndGeminiReview)', () => {
  it('reports flat or sharp ONLY when browser and Gemini agree on direction', () => {
    expect(computeAgreedPitchStatus('flat', 'flat')).toBe('flat');
    expect(computeAgreedPitchStatus('sharp', 'sharp')).toBe('sharp');
  });

  it('suppresses single-sided pitch disagreements to on-pitch', () => {
    expect(computeAgreedPitchStatus('flat', 'on-pitch')).toBe('on-pitch');
    expect(computeAgreedPitchStatus('on-pitch', 'flat')).toBe('on-pitch');
    expect(computeAgreedPitchStatus('sharp', 'on-pitch')).toBe('on-pitch');
    expect(computeAgreedPitchStatus('on-pitch', 'sharp')).toBe('on-pitch');
    expect(computeAgreedPitchStatus('on-pitch', 'on-pitch')).toBe('on-pitch');
  });

  it('suppresses opposite-direction disagreements (flat vs sharp) to on-pitch', () => {
    expect(computeAgreedPitchStatus('flat', 'sharp')).toBe('on-pitch');
    expect(computeAgreedPitchStatus('sharp', 'flat')).toBe('on-pitch');
  });

  it('preserves browser no-input regardless of Gemini status', () => {
    expect(computeAgreedPitchStatus('no-input', 'flat')).toBe('no-input');
    expect(computeAgreedPitchStatus('no-input', 'sharp')).toBe('no-input');
    expect(computeAgreedPitchStatus('no-input', 'on-pitch')).toBe('no-input');
  });

  it('merges per-bar browser pitch metrics with Gemini review strictly under dual agreement', () => {
    const browserBars: BarPitchMetric[] = [
      {
        bar: 3,
        lyric: 'jin-gle all the',
        expectedNote: 'C4',
        expectedHz: 261.63,
        detectedHz: 262.1,
        centsOffset: 3,
        timingOffsetMs: -40,
        status: 'on-pitch',
      },
      {
        bar: 4,
        lyric: 'way!',
        expectedNote: 'C4',
        expectedHz: 261.63,
        detectedHz: 255.1,
        centsOffset: -44,
        timingOffsetMs: 10,
        status: 'flat',
      },
      {
        bar: 5,
        lyric: 'Oh what fun it',
        expectedNote: 'C4',
        expectedHz: 261.63,
        detectedHz: 254.0,
        centsOffset: -51,
        timingOffsetMs: 0,
        status: 'flat',
      },
      {
        bar: 6,
        lyric: 'is to ride in a',
        expectedNote: 'C4',
        expectedHz: 261.63,
        detectedHz: 269.5,
        centsOffset: 51,
        timingOffsetMs: 0,
        status: 'sharp',
      },
      {
        bar: 7,
        lyric: 'one-horse o-pen',
        expectedNote: 'B3',
        expectedHz: 246.94,
        detectedHz: 240.0,
        centsOffset: -49,
        timingOffsetMs: 0,
        status: 'flat',
      },
    ];

    const geminiBars = [
      { bar: 3, status: 'flat' as const, timingNote: 'slightly rushed' }, // browser on-pitch vs Gemini flat -> suppressed
      { bar: 4, status: 'flat' as const, timingNote: 'settled on beat 1' }, // BOTH flat -> reported flat!
      { bar: 5, status: 'sharp' as const }, // opposite directions -> suppressed
      { bar: 6, status: 'sharp' as const }, // BOTH sharp -> reported sharp!
      // bar 7 intentionally omitted -> defaults to on-pitch -> browser flat suppressed!
    ];

    const merged = mergeBrowserAndGeminiReview(browserBars, geminiBars);
    expect(merged).toHaveLength(5);

    expect(merged[0]).toMatchObject({
      bar: 3,
      browserStatus: 'on-pitch',
      geminiStatus: 'flat',
      agreedStatus: 'on-pitch',
      timingNote: 'slightly rushed',
    });
    expect(merged[1]).toMatchObject({
      bar: 4,
      lyric: 'way!',
      browserStatus: 'flat',
      geminiStatus: 'flat',
      agreedStatus: 'flat',
      centsOffset: -44,
    });
    expect(merged[2]).toMatchObject({
      bar: 5,
      browserStatus: 'flat',
      geminiStatus: 'sharp',
      agreedStatus: 'on-pitch',
    });
    expect(merged[3]).toMatchObject({
      bar: 6,
      browserStatus: 'sharp',
      geminiStatus: 'sharp',
      agreedStatus: 'sharp',
    });
    expect(merged[4]).toMatchObject({
      bar: 7,
      browserStatus: 'flat',
      geminiStatus: 'on-pitch',
      agreedStatus: 'on-pitch',
    });
  });
});

describe('Public-domain MIDI asset (public/midi/jingle-bells-1857.mid)', () => {
  const midiPath = path.resolve(__dirname, '../public/midi/jingle-bells-1857.mid');

  it('exists and begins with a valid Standard MIDI File Format 1 MThd header', () => {
    expect(fs.existsSync(midiPath)).toBe(true);
    const buf = fs.readFileSync(midiPath);
    expect(buf.length).toBeGreaterThan(14);

    // MThd magic bytes
    expect(buf.subarray(0, 4).toString('ascii')).toBe('MThd');
    // Header data length = 6
    expect(buf.readUInt32BE(4)).toBe(6);
    // Format = 1 (multi-track)
    expect(buf.readUInt16BE(8)).toBe(1);
    // Track count = 4 (Soprano Melody, Alto Harmony, Keys Chords, Guitar Bass)
    expect(buf.readUInt16BE(10)).toBe(4);
    // Division = 480 ticks per quarter note
    expect(buf.readUInt16BE(12)).toBe(480);
  });

  it('contains 4 well-formed MTrk chunks ending cleanly at EOF with End-of-Track markers', () => {
    const buf = fs.readFileSync(midiPath);
    let offset = 14;
    let trackCount = 0;

    while (offset < buf.length) {
      expect(buf.subarray(offset, offset + 4).toString('ascii')).toBe('MTrk');
      const trackLen = buf.readUInt32BE(offset + 4);
      const trackEnd = offset + 8 + trackLen;
      expect(trackEnd).toBeLessThanOrEqual(buf.length);

      // Every valid MIDI track ends with End-of-Track meta event: FF 2F 00
      expect(buf[trackEnd - 3]).toBe(0xff);
      expect(buf[trackEnd - 2]).toBe(0x2f);
      expect(buf[trackEnd - 1]).toBe(0x00);

      offset = trackEnd;
      trackCount += 1;
    }

    expect(trackCount).toBe(4);
    expect(offset).toBe(buf.length);
  });
});
