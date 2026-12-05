#!/usr/bin/env node
/**
 * Zero-dependency Standard MIDI File (Format 1, 480 ticks/quarter) generator
 * for "Jingle Bells" (Chorus) by James Lord Pierpont (1857) — Public Domain.
 *
 * Tracks (4):
 *   1. Soprano Melody (Ch 0, GM Flute 73) + Tempo/TimeSig/KeySig/Lyrics
 *   2. Alto Harmony   (Ch 1, GM Clarinet 71)
 *   3. Keys Chords    (Ch 2, GM Electric Piano 4)
 *   4. Guitar Bass    (Ch 3, GM Acoustic Guitar 24)
 *
 * Usage:
 *   node scripts/generate-midi.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TICKS_PER_QUARTER = 480;
const BEATS_PER_BAR = 4;
const DEFAULT_BPM = 100;
const MICROSECONDS_PER_QUARTER = Math.round(60_000_000 / DEFAULT_BPM); // 600000

// Public Domain 1857 "Jingle Bells" (Chorus) in C Major, 4/4, 8 bars
const SOPRANO_NOTES = [
  { bar: 1, beat: 0, durationBeats: 1, midi: 64, lyric: 'Jin-' },
  { bar: 1, beat: 1, durationBeats: 1, midi: 64, lyric: 'gle ' },
  { bar: 1, beat: 2, durationBeats: 2, midi: 64, lyric: 'bells, ' },

  { bar: 2, beat: 0, durationBeats: 1, midi: 64, lyric: 'jin-' },
  { bar: 2, beat: 1, durationBeats: 1, midi: 64, lyric: 'gle ' },
  { bar: 2, beat: 2, durationBeats: 2, midi: 64, lyric: 'bells, ' },

  { bar: 3, beat: 0, durationBeats: 1, midi: 64, lyric: 'jin-' },
  { bar: 3, beat: 1, durationBeats: 1, midi: 67, lyric: 'gle ' },
  { bar: 3, beat: 2, durationBeats: 1.5, midi: 60, lyric: 'all ' },
  { bar: 3, beat: 3.5, durationBeats: 0.5, midi: 62, lyric: 'the ' },

  { bar: 4, beat: 0, durationBeats: 4, midi: 64, lyric: 'way! ' },

  { bar: 5, beat: 0, durationBeats: 1, midi: 65, lyric: 'Oh ' },
  { bar: 5, beat: 1, durationBeats: 1, midi: 65, lyric: 'what ' },
  { bar: 5, beat: 2, durationBeats: 1.5, midi: 65, lyric: 'fun ' },
  { bar: 5, beat: 3.5, durationBeats: 0.5, midi: 65, lyric: 'it ' },

  { bar: 6, beat: 0, durationBeats: 1, midi: 65, lyric: 'is ' },
  { bar: 6, beat: 1, durationBeats: 1, midi: 64, lyric: 'to ' },
  { bar: 6, beat: 2, durationBeats: 1, midi: 64, lyric: 'ride ' },
  { bar: 6, beat: 3, durationBeats: 0.5, midi: 64, lyric: 'in ' },
  { bar: 6, beat: 3.5, durationBeats: 0.5, midi: 64, lyric: 'a ' },

  { bar: 7, beat: 0, durationBeats: 1, midi: 67, lyric: 'one-' },
  { bar: 7, beat: 1, durationBeats: 1, midi: 67, lyric: 'horse ' },
  { bar: 7, beat: 2, durationBeats: 1, midi: 65, lyric: 'o-' },
  { bar: 7, beat: 3, durationBeats: 1, midi: 62, lyric: 'pen ' },

  { bar: 8, beat: 0, durationBeats: 3, midi: 60, lyric: 'sleigh, ' },
  { bar: 8, beat: 3, durationBeats: 1, midi: 67, lyric: 'hey!' },
];

const ALTO_NOTES = [
  { bar: 1, beat: 0, durationBeats: 1, midi: 60 },
  { bar: 1, beat: 1, durationBeats: 1, midi: 60 },
  { bar: 1, beat: 2, durationBeats: 2, midi: 60 },

  { bar: 2, beat: 0, durationBeats: 1, midi: 60 },
  { bar: 2, beat: 1, durationBeats: 1, midi: 60 },
  { bar: 2, beat: 2, durationBeats: 2, midi: 60 },

  { bar: 3, beat: 0, durationBeats: 1, midi: 60 },
  { bar: 3, beat: 1, durationBeats: 1, midi: 64 },
  { bar: 3, beat: 2, durationBeats: 1.5, midi: 55 },
  { bar: 3, beat: 3.5, durationBeats: 0.5, midi: 59 },

  { bar: 4, beat: 0, durationBeats: 4, midi: 60 },

  { bar: 5, beat: 0, durationBeats: 1, midi: 60 },
  { bar: 5, beat: 1, durationBeats: 1, midi: 60 },
  { bar: 5, beat: 2, durationBeats: 1.5, midi: 60 },
  { bar: 5, beat: 3.5, durationBeats: 0.5, midi: 60 },

  { bar: 6, beat: 0, durationBeats: 1, midi: 60 },
  { bar: 6, beat: 1, durationBeats: 1, midi: 60 },
  { bar: 6, beat: 2, durationBeats: 1, midi: 60 },
  { bar: 6, beat: 3, durationBeats: 0.5, midi: 60 },
  { bar: 6, beat: 3.5, durationBeats: 0.5, midi: 60 },

  { bar: 7, beat: 0, durationBeats: 1, midi: 59 },
  { bar: 7, beat: 1, durationBeats: 1, midi: 59 },
  { bar: 7, beat: 2, durationBeats: 1, midi: 60 },
  { bar: 7, beat: 3, durationBeats: 1, midi: 59 },

  { bar: 8, beat: 0, durationBeats: 3, midi: 55 },
  { bar: 8, beat: 3, durationBeats: 1, midi: 60 },
];

const KEYS_CHORDS = [
  { bar: 1, beat: 0, durationBeats: 2, notes: [48, 55, 60, 64, 67] }, // C
  { bar: 1, beat: 2, durationBeats: 2, notes: [48, 55, 60, 64, 67] }, // C
  { bar: 2, beat: 0, durationBeats: 2, notes: [48, 55, 60, 64, 67] }, // C
  { bar: 2, beat: 2, durationBeats: 2, notes: [48, 55, 60, 64, 67] }, // C
  { bar: 3, beat: 0, durationBeats: 2, notes: [48, 55, 60, 64, 67] }, // C
  { bar: 3, beat: 2, durationBeats: 2, notes: [48, 55, 60, 64, 67] }, // C
  { bar: 4, beat: 0, durationBeats: 4, notes: [48, 55, 58, 64, 67] }, // C7
  { bar: 5, beat: 0, durationBeats: 2, notes: [53, 57, 60, 65, 69] }, // F
  { bar: 5, beat: 2, durationBeats: 2, notes: [53, 57, 60, 65, 69] }, // F
  { bar: 6, beat: 0, durationBeats: 2, notes: [48, 55, 60, 64, 67] }, // C
  { bar: 6, beat: 2, durationBeats: 2, notes: [48, 55, 60, 64, 67] }, // C
  { bar: 7, beat: 0, durationBeats: 2, notes: [43, 53, 59, 62, 67] }, // G7
  { bar: 7, beat: 2, durationBeats: 2, notes: [43, 53, 59, 62, 67] }, // G7
  { bar: 8, beat: 0, durationBeats: 4, notes: [48, 55, 60, 64, 72] }, // C
];

const GUITAR_BASS_NOTES = [
  { bar: 1, beat: 0, durationBeats: 1, midi: 48 },
  { bar: 1, beat: 2, durationBeats: 1, midi: 55 },
  { bar: 2, beat: 0, durationBeats: 1, midi: 48 },
  { bar: 2, beat: 2, durationBeats: 1, midi: 55 },
  { bar: 3, beat: 0, durationBeats: 1, midi: 48 },
  { bar: 3, beat: 2, durationBeats: 1, midi: 55 },
  { bar: 4, beat: 0, durationBeats: 2, midi: 48 },
  { bar: 5, beat: 0, durationBeats: 1, midi: 53 },
  { bar: 5, beat: 2, durationBeats: 1, midi: 60 },
  { bar: 6, beat: 0, durationBeats: 1, midi: 48 },
  { bar: 6, beat: 2, durationBeats: 1, midi: 55 },
  { bar: 7, beat: 0, durationBeats: 1, midi: 43 },
  { bar: 7, beat: 2, durationBeats: 1, midi: 50 },
  { bar: 8, beat: 0, durationBeats: 3, midi: 48 },
];

function encodeVarLen(value) {
  let v = Math.max(0, Math.round(value));
  const bytes = [v & 0x7f];
  v >>= 7;
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v >>= 7;
  }
  return bytes;
}

function uint16BE(val) {
  return [(val >> 8) & 0xff, val & 0xff];
}

function uint32BE(val) {
  return [(val >>> 24) & 0xff, (val >>> 16) & 0xff, (val >>> 8) & 0xff, val & 0xff];
}

function asciiBytes(str) {
  return Array.from(Buffer.from(str, 'utf8'));
}

function metaEvent(typeByte, dataBytes) {
  return [0xff, typeByte, ...encodeVarLen(dataBytes.length), ...dataBytes];
}

function barBeatToTick(bar, beat) {
  return Math.round(((bar - 1) * BEATS_PER_BAR + beat) * TICKS_PER_QUARTER);
}

/**
 * Builds a single MTrk chunk from absolute-tick events.
 * @param {string} trackName
 * @param {number} channel 0..15
 * @param {number} program GM program 0..127
 * @param {Array<{ tick: number, priority: number, bytes: number[] }>} events
 */
function buildTrackChunk(trackName, channel, program, events) {
  const allEvents = [
    { tick: 0, priority: 0, bytes: metaEvent(0x03, asciiBytes(trackName)) },
    { tick: 0, priority: 1, bytes: [0xc0 | (channel & 0x0f), program & 0x7f] },
    ...events,
  ];

  // Stable sort by tick ascending, then priority (meta < program < noteOff < lyric < noteOn)
  allEvents.sort((a, b) => a.tick - b.tick || a.priority - b.priority);

  const trackData = [];
  let prevTick = 0;
  for (const ev of allEvents) {
    const delta = Math.max(0, ev.tick - prevTick);
    trackData.push(...encodeVarLen(delta), ...ev.bytes);
    prevTick = ev.tick;
  }

  // End of Track meta event
  trackData.push(0x00, 0xff, 0x2f, 0x00);

  return Buffer.from([
    ...asciiBytes('MTrk'),
    ...uint32BE(trackData.length),
    ...trackData,
  ]);
}

function noteEventsToMidiEvents(notes, channel, velocity = 92) {
  const events = [];
  for (const note of notes) {
    const startTick = barBeatToTick(note.bar, note.beat);
    const durTicks = Math.max(1, Math.round(note.durationBeats * TICKS_PER_QUARTER));
    // Slight articulation gap (12 ticks) keeps repeated notes distinct in all players
    const endTick = Math.max(startTick + 1, startTick + durTicks - 12);

    if (note.lyric) {
      events.push({
        tick: startTick,
        priority: 3,
        bytes: metaEvent(0x05, asciiBytes(note.lyric)),
      });
    }
    events.push({
      tick: startTick,
      priority: 4,
      bytes: [0x90 | (channel & 0x0f), note.midi & 0x7f, velocity & 0x7f],
    });
    events.push({
      tick: endTick,
      priority: 2,
      bytes: [0x80 | (channel & 0x0f), note.midi & 0x7f, 0x00],
    });
  }
  return events;
}

function chordEventsToMidiEvents(chords, channel, velocity = 72) {
  const events = [];
  for (const chord of chords) {
    const startTick = barBeatToTick(chord.bar, chord.beat);
    const durTicks = Math.max(1, Math.round(chord.durationBeats * TICKS_PER_QUARTER));
    const endTick = Math.max(startTick + 1, startTick + durTicks - 16);

    for (const midi of chord.notes) {
      events.push({
        tick: startTick,
        priority: 4,
        bytes: [0x90 | (channel & 0x0f), midi & 0x7f, velocity & 0x7f],
      });
      events.push({
        tick: endTick,
        priority: 2,
        bytes: [0x80 | (channel & 0x0f), midi & 0x7f, 0x00],
      });
    }
  }
  return events;
}

export function buildJingleBellsMidiBuffer() {
  // Global meta events placed at tick 0 of Track 1 (standard Format 1)
  const tempoBytes = [
    (MICROSECONDS_PER_QUARTER >> 16) & 0xff,
    (MICROSECONDS_PER_QUARTER >> 8) & 0xff,
    MICROSECONDS_PER_QUARTER & 0xff,
  ];
  const globalMeta = [
    {
      tick: 0,
      priority: 0,
      bytes: metaEvent(0x02, asciiBytes('Public Domain - Jingle Bells (James Lord Pierpont, 1857)')),
    },
    {
      tick: 0,
      priority: 0,
      bytes: metaEvent(0x58, [0x04, 0x02, 0x18, 0x08]), // 4/4 time signature
    },
    {
      tick: 0,
      priority: 0,
      bytes: metaEvent(0x59, [0x00, 0x00]), // C major (0 sharps/flats, major)
    },
    {
      tick: 0,
      priority: 0,
      bytes: metaEvent(0x51, tempoBytes), // 100 BPM
    },
  ];

  const track1Soprano = buildTrackChunk(
    'Soprano Melody',
    0,
    73, // GM Flute
    [...globalMeta, ...noteEventsToMidiEvents(SOPRANO_NOTES, 0, 96)],
  );
  const track2Alto = buildTrackChunk(
    'Alto Harmony',
    1,
    71, // GM Clarinet
    noteEventsToMidiEvents(ALTO_NOTES, 1, 88),
  );
  const track3Keys = buildTrackChunk(
    'Keys Chords',
    2,
    4, // GM Electric Piano 1
    chordEventsToMidiEvents(KEYS_CHORDS, 2, 70),
  );
  const track4Guitar = buildTrackChunk(
    'Guitar Bass',
    3,
    24, // GM Acoustic Guitar (Nylon)
    noteEventsToMidiEvents(GUITAR_BASS_NOTES, 3, 82),
  );

  const tracks = [track1Soprano, track2Alto, track3Keys, track4Guitar];

  const header = Buffer.from([
    ...asciiBytes('MThd'),
    ...uint32BE(6),
    ...uint16BE(1), // Format 1 (multi-track synchronous)
    ...uint16BE(tracks.length), // 4 tracks
    ...uint16BE(TICKS_PER_QUARTER), // 480 ticks/quarter
  ]);

  return Buffer.concat([header, ...tracks]);
}

function main() {
  const outPath = path.resolve(__dirname, '../public/midi/jingle-bells-1857.mid');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const midiBuffer = buildJingleBellsMidiBuffer();
  fs.writeFileSync(outPath, midiBuffer);
  console.log(
    `Generated ${outPath} (${midiBuffer.length} bytes, Format 1, 4 tracks, ${TICKS_PER_QUARTER} ticks/quarter)`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main();
}
