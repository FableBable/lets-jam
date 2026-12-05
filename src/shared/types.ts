export type BandPart = 'soprano' | 'alto' | 'keys' | 'guitar' | 'drums';

export type MemberStatus = 'idle' | 'rehearsing' | 'recording' | 'approved';

export type PitchStatus = 'on-pitch' | 'flat' | 'sharp' | 'no-input';

export interface NoteEvent {
  /** Bar number (1-indexed: 1..8) */
  bar: number;
  /** Beat offset within the bar (0-indexed: 0..3.99 in 4/4) */
  beat: number;
  /** Duration in beats */
  durationBeats: number;
  /** MIDI note number in base key (C major: C4 = 60, A4 = 69) */
  midi: number;
  /** Scientific pitch name in base key, e.g. "E4" */
  noteName: string;
  /** Lyric syllable if applicable */
  lyric?: string;
}

export interface BarDefinition {
  bar: number;
  chord: string;
  chordMidi: number[];
  lyrics: string;
  sectionId: string;
  sectionLabel: string;
}

export interface SongDefinition {
  id: string;
  title: string;
  composer: string;
  year: number;
  license: 'PUBLIC_DOMAIN';
  baseKey: string;
  defaultBpm: number;
  timeSignature: [number, number];
  totalBars: number;
  bars: BarDefinition[];
  parts: Record<'soprano' | 'alto' | 'keys' | 'guitar', NoteEvent[]>;
  sections: Array<{
    id: string;
    label: string;
    keywords: string[];
    startBar: number;
    endBar: number;
  }>;
}

export interface BandMember {
  id: string;
  name: string;
  part: BandPart;
  status: MemberStatus;
  isSample?: boolean;
  latestApprovedTakeId?: string;
}

export interface BarPitchMetric {
  bar: number;
  lyric: string;
  expectedNote?: string;
  expectedHz?: number;
  detectedHz?: number | null;
  centsOffset: number;
  timingOffsetMs: number;
  status: PitchStatus;
}

export interface BrowserPitchReport {
  part: BandPart;
  bpm: number;
  keySemitones: number;
  startBar: number;
  endBar: number;
  overallCentsOffset: number;
  entryTimingOffsetMs: number;
  bars: BarPitchMetric[];
}

export interface BarReviewAgreement {
  bar: number;
  lyric: string;
  browserStatus: PitchStatus;
  geminiStatus: PitchStatus;
  /**
   * STRICT AGREEMENT RULE:
   * Only 'flat' or 'sharp' if browserStatus === geminiStatus.
   * Otherwise 'on-pitch' (or 'no-input' if browser had no signal).
   */
  agreedStatus: PitchStatus;
  centsOffset: number;
  timingNote?: string;
}

export interface TakeReviewResult {
  takeId: string;
  coachSummary: string;
  timingFeedback: string;
  bars: BarReviewAgreement[];
  modelUsed: string;
  createdAt: string;
}

export interface TakeMetadata {
  id: string;
  roomId: string;
  takeNumber: number;
  label: string; // e.g. "Alto - take 3" or "Keys (SAMPLE — Electric Piano)"
  part: BandPart;
  memberName: string;
  isSample: boolean;
  sampleDescription?: string;
  approved: boolean;
  bpm: number;
  keySemitones: number;
  startBar: number;
  endBar: number;
  durationSec: number;
  audioUrl: string;
  mimeType: string;
  browserPitch?: BrowserPitchReport;
  review?: TakeReviewResult;
  createdAt: string;
}

export interface RoomState {
  id: string;
  name: string;
  songId: string;
  songTitle: string;
  bpm: number;
  keySemitones: number;
  loopStartBar: number | null;
  loopEndBar: number | null;
  members: BandMember[];
  takes: TakeMetadata[];
  updatedAt: string;
}

export interface PlaybackPosition {
  isPlaying: boolean;
  bar: number;
  beat: number;
  progress: number; // 0..1 within active range
}

export interface GuideTrackState {
  isPlaying: boolean;
  bpm: number;
  keySemitones: number;
  loopStartBar: number | null;
  loopEndBar: number | null;
  currentBar: number;
  currentBeat: number;
}

export interface RecordTakeOptions {
  part: BandPart;
  bpm: number;
  keySemitones: number;
  startBar: number;
  endBar: number;
  countInBeats?: number;
  onCountIn?: (beatRemaining: number) => void;
}

export interface RecordedTakeLocal {
  blob: Blob;
  mimeType: string;
  pcmFloat32: Float32Array;
  sampleRate: number;
  durationSec: number;
  startBar: number;
  endBar: number;
  bpm: number;
  keySemitones: number;
}

export type CoachToolName =
  | 'set_part'
  | 'set_tempo'
  | 'set_key'
  | 'loop_section'
  | 'play'
  | 'stop'
  | 'record_take'
  | 'review_take'
  | 'submit_take';

export interface CoachToolCall {
  id: string;
  name: CoachToolName;
  args: Record<string, unknown>;
}

export type LiveClientFrame =
  | { type: 'audio'; data: string }
  | { type: 'text'; text: string }
  | {
      type: 'context';
      roomId: string;
      activePart: BandPart;
      bpm: number;
      keySemitones: number;
      loopStartBar: number | null;
      loopEndBar: number | null;
      latestTakeId?: string;
      latestTakeLabel?: string;
    }
  | { type: 'tool_result'; id: string; name: string; result: Record<string, unknown> };

export type LiveServerFrame =
  | { type: 'connected'; mode: 'live' | 'fallback'; model: string }
  | { type: 'audio'; data: string }
  | { type: 'interrupted' }
  | { type: 'transcript'; role: 'user' | 'coach'; text: string; final?: boolean }
  | { type: 'tool_call'; id: string; name: CoachToolName; args: Record<string, unknown> }
  | { type: 'error'; message: string };
