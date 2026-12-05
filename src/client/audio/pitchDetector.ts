import {
  JINGLE_BELLS_SONG,
  centsBetweenHz,
  classifyCentsOffset,
  midiToHz,
  midiToNoteName,
} from '../../shared/songData.js';
import type { BandPart, BarPitchMetric, BrowserPitchReport, NoteEvent } from '../../shared/types.js';

const MIN_PITCH_HZ = 75;
const MAX_PITCH_HZ = 1000;
const SILENCE_RMS_THRESHOLD = 0.01;
const NSDF_CLARITY_THRESHOLD = 0.45;
const NSDF_RELATIVE_PEAK_THRESHOLD = 0.85;

/**
 * Zero-dependency McLeod Pitch Method (NSDF) pitch detector for vocal & melodic range (75Hz..1000Hz).
 * Returns fundamental frequency in Hz, or null when silent or unvoiced.
 */
export function detectPitchHz(frame: Float32Array, sampleRate: number): number | null {
  const n = frame.length;
  if (n < 64 || sampleRate <= 0) return null;

  // Compute mean (DC removal) and RMS energy for silence gating
  let mean = 0;
  for (let i = 0; i < n; i++) {
    mean += frame[i];
  }
  mean /= n;

  let sumSq = 0;
  const centered = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = frame[i] - mean;
    centered[i] = v;
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / n);
  if (rms < SILENCE_RMS_THRESHOLD) return null;

  const minLag = Math.max(2, Math.floor(sampleRate / MAX_PITCH_HZ));
  const maxLag = Math.min(Math.floor(n / 2), Math.ceil(sampleRate / MIN_PITCH_HZ));
  if (maxLag <= minLag + 2) return null;

  // Normalized Square Difference Function (NSDF)
  const nsdf = new Float32Array(maxLag + 2);
  for (let tau = minLag - 1; tau <= maxLag + 1; tau++) {
    if (tau < 1 || tau >= n) continue;
    let acf = 0;
    let m = 0;
    const limit = n - tau;
    for (let j = 0; j < limit; j++) {
      const a = centered[j];
      const b = centered[j + tau];
      acf += a * b;
      m += a * a + b * b;
    }
    nsdf[tau] = m > 0 ? (2 * acf) / m : 0;
  }

  // Extract key maxima (highest peak in each positive lobe after a zero crossing)
  const keyMaxima: Array<{ tau: number; val: number }> = [];
  let inPositiveLobe = false;
  let currentMaxTau = -1;
  let currentMaxVal = -Infinity;

  for (let tau = minLag; tau <= maxLag; tau++) {
    const val = nsdf[tau];
    if (val > 0) {
      if (!inPositiveLobe) {
        inPositiveLobe = true;
        currentMaxTau = tau;
        currentMaxVal = val;
      } else if (val > currentMaxVal) {
        currentMaxVal = val;
        currentMaxTau = tau;
      }
    } else if (inPositiveLobe) {
      if (currentMaxTau >= minLag) {
        keyMaxima.push({ tau: currentMaxTau, val: currentMaxVal });
      }
      inPositiveLobe = false;
      currentMaxTau = -1;
      currentMaxVal = -Infinity;
    }
  }
  if (inPositiveLobe && currentMaxTau >= minLag) {
    keyMaxima.push({ tau: currentMaxTau, val: currentMaxVal });
  }

  if (keyMaxima.length === 0) return null;

  let highestPeak = -Infinity;
  for (const peak of keyMaxima) {
    if (peak.val > highestPeak) highestPeak = peak.val;
  }
  if (highestPeak < NSDF_CLARITY_THRESHOLD) return null;

  const threshold = highestPeak * NSDF_RELATIVE_PEAK_THRESHOLD;
  const chosen = keyMaxima.find((p) => p.val >= threshold);
  if (!chosen) return null;

  // Parabolic interpolation around chosen lag
  const t = chosen.tau;
  const left = nsdf[t - 1] ?? chosen.val;
  const center = nsdf[t];
  const right = nsdf[t + 1] ?? chosen.val;
  const denom = left - 2 * center + right;
  let delta = 0;
  if (Math.abs(denom) > 1e-12) {
    delta = (0.5 * (left - right)) / denom;
    delta = Math.max(-0.5, Math.min(0.5, delta));
  }

  const refinedLag = t + delta;
  if (refinedLag <= 0) return null;

  const hz = sampleRate / refinedLag;
  if (!Number.isFinite(hz) || hz < MIN_PITCH_HZ || hz > MAX_PITCH_HZ) return null;
  return hz;
}

/**
 * Analyze a recorded PCM take bar-by-bar against transposed JINGLE_BELLS_SONG target notes.
 */
export function analyzeTakePitch(
  pcm: Float32Array,
  sampleRate: number,
  part: BandPart,
  bpm: number,
  keySemitones: number,
  startBar: number,
  endBar: number,
): BrowserPitchReport {
  const safeBpm = Math.max(40, Math.min(180, bpm || JINGLE_BELLS_SONG.defaultBpm));
  const safeStart = Math.max(1, Math.min(JINGLE_BELLS_SONG.totalBars, Math.floor(startBar)));
  const safeEnd = Math.max(safeStart, Math.min(JINGLE_BELLS_SONG.totalBars, Math.floor(endBar)));

  const beatSec = 60 / safeBpm;
  const barSec = 4 * beatSec;
  const frameSize = Math.min(2048, Math.max(512, nearestPowerOfTwo(Math.round(sampleRate * 0.046))));
  const hopSize = Math.max(128, Math.floor(frameSize / 4));

  const entryTimingOffsetMs = detectEntryTimingOffsetMs(pcm, sampleRate, part, safeStart, beatSec);

  const barMetrics: BarPitchMetric[] = [];
  const voicedBarCents: number[] = [];

  for (let b = safeStart; b <= safeEnd; b++) {
    const barDef = JINGLE_BELLS_SONG.bars.find((x) => x.bar === b);
    const lyric = barDef?.lyrics ?? `Bar ${b}`;
    const barStartSec = (b - safeStart) * barSec;
    const barEndSec = barStartSec + barSec;
    const barStartIdx = Math.max(0, Math.floor(barStartSec * sampleRate));
    const barEndIdx = Math.min(pcm.length, Math.floor(barEndSec * sampleRate));

    if (part === 'drums') {
      const barSlice = pcm.subarray(barStartIdx, barEndIdx);
      const rms = computeRms(barSlice);
      const timingOffsetMs = detectBarOnsetOffsetMs(pcm, sampleRate, barStartSec, 0, beatSec);
      barMetrics.push({
        bar: b,
        lyric,
        centsOffset: 0,
        timingOffsetMs,
        status: rms >= SILENCE_RMS_THRESHOLD ? 'on-pitch' : 'no-input',
      });
      continue;
    }

    const barNotes = JINGLE_BELLS_SONG.parts[part].filter((n) => n.bar === b);
    const primaryNote = pickPrimaryNote(barNotes);
    const expectedMidi = primaryNote ? primaryNote.midi + keySemitones : 60 + keySemitones;
    const expectedHz = midiToHz(expectedMidi);
    const expectedNote = midiToNoteName(expectedMidi);
    const firstBeat = barNotes.length > 0 ? barNotes[0].beat : 0;
    const timingOffsetMs = detectBarOnsetOffsetMs(pcm, sampleRate, barStartSec, firstBeat, beatSec);

    const frameCents: number[] = [];
    const primaryDetectedHzList: number[] = [];

    for (const note of barNotes) {
      const noteStartSec = barStartSec + note.beat * beatSec;
      const noteDurSec = note.durationBeats * beatSec;
      // Trim tiny consonant/attack edge on longer notes for cleaner steady-state pitch reading
      const trimSec = noteDurSec > 0.25 ? Math.min(0.05, noteDurSec * 0.1) : 0;
      const segStart = Math.max(0, Math.floor((noteStartSec + trimSec) * sampleRate));
      const segEnd = Math.min(pcm.length, Math.floor((noteStartSec + noteDurSec - trimSec) * sampleRate));
      const targetHz = midiToHz(note.midi + keySemitones);

      if (segEnd - segStart < frameSize) {
        if (segEnd - segStart >= 256) {
          const hz = detectPitchHz(pcm.subarray(segStart, segEnd), sampleRate);
          if (hz !== null) {
            const c = centsBetweenHz(hz, targetHz);
            if (Math.abs(c) <= 600) {
              frameCents.push(c);
              if (note === primaryNote) primaryDetectedHzList.push(hz);
            }
          }
        }
        continue;
      }

      for (let pos = segStart; pos + frameSize <= segEnd; pos += hopSize) {
        const hz = detectPitchHz(pcm.subarray(pos, pos + frameSize), sampleRate);
        if (hz === null) continue;
        const c = centsBetweenHz(hz, targetHz);
        // Ignore wild octave/noise glitches beyond half an octave
        if (Math.abs(c) <= 600) {
          frameCents.push(c);
          if (note === primaryNote) primaryDetectedHzList.push(hz);
        }
      }
    }

    if (frameCents.length === 0) {
      barMetrics.push({
        bar: b,
        lyric,
        expectedNote,
        expectedHz: round1(expectedHz),
        detectedHz: null,
        centsOffset: 0,
        timingOffsetMs,
        status: 'no-input',
      });
      continue;
    }

    const medianCents = round1(median(frameCents));
    const detectedHz =
      primaryDetectedHzList.length > 0
        ? round1(median(primaryDetectedHzList))
        : round1(expectedHz * Math.pow(2, medianCents / 1200));

    const status = classifyCentsOffset(medianCents, 30);
    voicedBarCents.push(medianCents);

    barMetrics.push({
      bar: b,
      lyric,
      expectedNote,
      expectedHz: round1(expectedHz),
      detectedHz,
      centsOffset: medianCents,
      timingOffsetMs,
      status,
    });
  }

  const overallCentsOffset = voicedBarCents.length > 0 ? round1(median(voicedBarCents)) : 0;

  return {
    part,
    bpm: safeBpm,
    keySemitones,
    startBar: safeStart,
    endBar: safeEnd,
    overallCentsOffset,
    entryTimingOffsetMs,
    bars: barMetrics,
  };
}

/**
 * Deterministic helper for automated tests & offline demos.
 */
export function createDemoPitchReport(
  scenario: 'flat-on-way' | 'clean',
  part: BandPart,
  bpm: number,
  keySemitones: number,
  startBar: number,
  endBar: number,
): BrowserPitchReport {
  const safeStart = Math.max(1, Math.min(JINGLE_BELLS_SONG.totalBars, Math.floor(startBar)));
  const safeEnd = Math.max(safeStart, Math.min(JINGLE_BELLS_SONG.totalBars, Math.floor(endBar)));
  const bars: BarPitchMetric[] = [];

  for (let b = safeStart; b <= safeEnd; b++) {
    const barDef = JINGLE_BELLS_SONG.bars.find((x) => x.bar === b);
    const lyric = barDef?.lyrics ?? `Bar ${b}`;
    const barNotes = part === 'drums' ? [] : JINGLE_BELLS_SONG.parts[part].filter((n) => n.bar === b);
    const primary = pickPrimaryNote(barNotes);
    const expectedMidi = (primary?.midi ?? 60) + keySemitones;
    const expectedHz = round1(midiToHz(expectedMidi));
    const expectedNote = part === 'drums' ? undefined : midiToNoteName(expectedMidi);

    const isFlatWayBar = scenario === 'flat-on-way' && b === 4 && part !== 'drums';
    const centsOffset = isFlatWayBar ? -48 : scenario === 'clean' ? 4 : -8;
    const timingOffsetMs = scenario === 'flat-on-way' && b === safeStart ? -145 : isFlatWayBar ? -40 : 12;
    const detectedHz =
      part === 'drums' ? null : round1(expectedHz * Math.pow(2, centsOffset / 1200));

    bars.push({
      bar: b,
      lyric,
      expectedNote,
      expectedHz: part === 'drums' ? undefined : expectedHz,
      detectedHz,
      centsOffset,
      timingOffsetMs,
      status: classifyCentsOffset(centsOffset, 30),
    });
  }

  const overallCentsOffset =
    bars.length > 0 ? round1(median(bars.map((b) => b.centsOffset))) : 0;

  return {
    part,
    bpm,
    keySemitones,
    startBar: safeStart,
    endBar: safeEnd,
    overallCentsOffset,
    entryTimingOffsetMs: scenario === 'flat-on-way' ? -145 : 12,
    bars,
  };
}

function detectEntryTimingOffsetMs(
  pcm: Float32Array,
  sampleRate: number,
  part: BandPart,
  startBar: number,
  beatSec: number,
): number {
  const firstNoteBeat =
    part === 'drums'
      ? 0
      : (JINGLE_BELLS_SONG.parts[part].find((n) => n.bar === startBar)?.beat ?? 0);
  const expectedOnsetSec = firstNoteBeat * beatSec;

  const winSamples = Math.max(1, Math.floor(0.01 * sampleRate)); // 10ms energy frames
  const searchEnd = Math.min(pcm.length, Math.floor(Math.max(1.5, 2 * beatSec) * sampleRate));
  const onsetThreshold = 0.016;

  let consecutive = 0;
  for (let i = 0; i + winSamples <= searchEnd; i += winSamples) {
    const rms = computeRms(pcm.subarray(i, i + winSamples));
    if (rms >= onsetThreshold) {
      consecutive++;
      if (consecutive >= 2) {
        const onsetSec = (i - winSamples) / sampleRate;
        return Math.round((onsetSec - expectedOnsetSec) * 1000);
      }
    } else {
      consecutive = 0;
    }
  }
  return 0;
}

function detectBarOnsetOffsetMs(
  pcm: Float32Array,
  sampleRate: number,
  barStartSec: number,
  firstBeat: number,
  beatSec: number,
): number {
  const expectedSec = barStartSec + firstBeat * beatSec;
  // Look slightly ahead of bar boundary (up to 0.35 beats early) to detect early entries (negative ms)
  const lookBeforeSec = Math.min(expectedSec, 0.35 * beatSec);
  const searchStartSec = Math.max(0, expectedSec - lookBeforeSec);
  const searchEndSec = expectedSec + 0.85 * beatSec;

  const winSamples = Math.max(1, Math.floor(0.01 * sampleRate));
  const startIdx = Math.floor(searchStartSec * sampleRate);
  const endIdx = Math.min(pcm.length, Math.floor(searchEndSec * sampleRate));
  if (endIdx - startIdx < winSamples * 2) return 0;

  // Detect either transition from silence or sharp energy rise
  let prevRms = computeRms(pcm.subarray(Math.max(0, startIdx - winSamples), startIdx));
  for (let i = startIdx; i + winSamples <= endIdx; i += winSamples) {
    const rms = computeRms(pcm.subarray(i, i + winSamples));
    const isFreshOnset = (prevRms < 0.014 && rms >= 0.018) || (rms >= 0.025 && rms > prevRms * 1.9);
    if (isFreshOnset) {
      const onsetSec = i / sampleRate;
      return Math.round((onsetSec - expectedSec) * 1000);
    }
    prevRms = rms;
  }
  return 0;
}

function pickPrimaryNote(notes: NoteEvent[]): NoteEvent | undefined {
  if (notes.length === 0) return undefined;
  let best = notes[0];
  for (const n of notes) {
    if (n.durationBeats >= best.durationBeats) {
      best = n;
    }
  }
  return best;
}

function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i] * samples[i];
  }
  return Math.sqrt(sum / samples.length);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function nearestPowerOfTwo(v: number): number {
  let p = 1;
  while (p < v) p <<= 1;
  return p;
}
