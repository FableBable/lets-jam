import { JINGLE_BELLS_SONG } from '../../shared/songData.js';
import type { PlaybackPosition, TakeMetadata } from '../../shared/types.js';
import { synthesizePartSamplePcm } from './wavUtils.js';

interface ActiveTrackNode {
  takeId: string;
  part: string;
  source: AudioBufferSourceNode;
  gain: GainNode;
}

export class MixPlayerEngine {
  private audioCtx: AudioContext | null = null;
  private activeNodes: ActiveTrackNode[] = [];
  private volumes = new Map<string, number>();
  private mutedKeys = new Set<string>();
  private playing = false;

  private baseStartTime = 0;
  private barDurationSec = 2.4;
  private totalDurationSec = 19.2;
  private rafId: number | null = null;
  private lastEmitMs = 0;
  private playSessionId = 0;

  private positionListeners = new Set<(pos: PlaybackPosition) => void>();
  private sessionPosCallback: ((pos: PlaybackPosition) => void) | null = null;

  isPlaying(): boolean {
    return this.playing;
  }

  onPosition(cb: (pos: PlaybackPosition) => void): () => void {
    this.positionListeners.add(cb);
    return () => {
      this.positionListeners.delete(cb);
    };
  }

  /**
   * Set volume (0..1) for a take ID or part name (e.g. 'alto', 'keys', or take.id).
   */
  setVolume(key: string, vol: number): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(vol) ? vol : 0.85));
    this.volumes.set(key, clamped);
    this.applyGains();
  }

  setMuted(key: string, muted: boolean): void {
    if (muted) {
      this.mutedKeys.add(key);
    } else {
      this.mutedKeys.delete(key);
    }
    this.applyGains();
  }

  /**
   * Layer all approved takes in lockstep sync across the 8-bar song at `roomBpm` and `roomKeySemitones`.
   */
  async playMix(
    takes: TakeMetadata[],
    volumes: Record<string, number> = {},
    roomBpm = JINGLE_BELLS_SONG.defaultBpm,
    roomKeySemitones = 0,
    onPos?: (pos: PlaybackPosition) => void,
  ): Promise<void> {
    this.stopMix();
    const mySession = ++this.playSessionId;

    const approvedTakes = takes.filter((t) => t.approved);
    if (approvedTakes.length === 0) {
      return;
    }

    for (const [k, v] of Object.entries(volumes)) {
      if (Number.isFinite(v)) {
        this.volumes.set(k, Math.max(0, Math.min(1, v)));
      }
    }

    const safeBpm = Math.max(40, Math.min(180, roomBpm || JINGLE_BELLS_SONG.defaultBpm));
    const safeKey = Math.max(-6, Math.min(6, Math.round(roomKeySemitones || 0)));

    const ctx = await this.ensureAudioContext();
    this.barDurationSec = 4 * (60 / safeBpm);
    this.totalDurationSec = JINGLE_BELLS_SONG.totalBars * this.barDurationSec;
    this.sessionPosCallback = onPos ?? null;

    // Decode/synthesize all stems in parallel before scheduling so they lock tightly to the same clock
    const prepared = await Promise.all(
      approvedTakes.map(async (take) => {
        const buffer = await this.prepareTakeBuffer(ctx, take, safeBpm, safeKey);
        return { take, buffer };
      }),
    );

    // Abort if stopMix() or another playMix() happened while decoding
    if (mySession !== this.playSessionId) return;

    const validStems = prepared.filter(
      (item): item is { take: TakeMetadata; buffer: AudioBuffer } => item.buffer !== null,
    );
    if (validStems.length === 0) return;

    this.baseStartTime = ctx.currentTime + 0.08;
    this.activeNodes = [];

    for (const { take, buffer } of validStems) {
      const source = ctx.createBufferSource();
      source.buffer = buffer;

      // Time-scale recorded user takes if room BPM differs from take BPM
      if (!take.isSample && take.bpm > 0 && Math.abs(safeBpm - take.bpm) > 0.5) {
        const ratio = safeBpm / take.bpm;
        source.playbackRate.value = Math.max(0.5, Math.min(2.0, ratio));
      }

      const gain = ctx.createGain();
      gain.gain.value = this.resolveEffectiveGain(take.id, take.part);

      source.connect(gain);
      gain.connect(ctx.destination);

      const startBar = Math.max(1, Math.min(JINGLE_BELLS_SONG.totalBars, take.startBar || 1));
      const startOffsetSec = (startBar - 1) * this.barDurationSec;
      const maxPlayDur = Math.max(0.1, this.totalDurationSec - startOffsetSec);

      source.start(this.baseStartTime + startOffsetSec, 0, maxPlayDur);
      this.activeNodes.push({ takeId: take.id, part: take.part, source, gain });
    }

    this.playing = true;
    this.emitPosition(1, 0, 0, true);
    this.startPositionLoop(mySession);
  }

  stopMix(): void {
    this.playSessionId++;
    this.playing = false;

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    for (const node of this.activeNodes) {
      try {
        node.source.stop();
      } catch {
        // already stopped
      }
      try {
        node.source.disconnect();
        node.gain.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeNodes = [];

    this.emitPosition(1, 0, 0, false);
    this.sessionPosCallback = null;
  }

  private async ensureAudioContext(): Promise<AudioContext> {
    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AudioCtxCtor();
    }
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  private async prepareTakeBuffer(
    ctx: AudioContext,
    take: TakeMetadata,
    roomBpm: number,
    roomKeySemitones: number,
  ): Promise<AudioBuffer | null> {
    // Always synthesize sample stems freshly at roomBpm & roomKeySemitones so they stay 100% locked in tempo & key
    if (take.isSample && take.part !== 'drums') {
      const startBar = take.startBar || 1;
      const endBar = take.endBar || JINGLE_BELLS_SONG.totalBars;
      const pcm = synthesizePartSamplePcm(
        take.part,
        roomBpm,
        roomKeySemitones,
        startBar,
        endBar,
        ctx.sampleRate,
      );
      const buffer = ctx.createBuffer(1, pcm.length, ctx.sampleRate);
      buffer.getChannelData(0).set(pcm);
      return buffer;
    }

    if (!take.audioUrl) return null;

    try {
      const response = await fetch(take.audioUrl);
      if (!response.ok) return null;
      const arrayBuf = await response.arrayBuffer();
      return await ctx.decodeAudioData(arrayBuf.slice(0));
    } catch {
      return null;
    }
  }

  private resolveEffectiveGain(takeId: string, part: string): number {
    if (this.mutedKeys.has(takeId) || this.mutedKeys.has(part)) {
      return 0;
    }
    if (this.volumes.has(takeId)) {
      return this.volumes.get(takeId) ?? 0.85;
    }
    if (this.volumes.has(part)) {
      return this.volumes.get(part) ?? 0.85;
    }
    return 0.85;
  }

  private applyGains(): void {
    const now = this.audioCtx?.currentTime ?? 0;
    for (const node of this.activeNodes) {
      const target = this.resolveEffectiveGain(node.takeId, node.part);
      if (this.audioCtx) {
        node.gain.gain.setTargetAtTime(target, now, 0.015);
      } else {
        node.gain.gain.value = target;
      }
    }
  }

  private startPositionLoop(sessionId: number): void {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);

    const tick = (nowMs: number) => {
      if (!this.playing || sessionId !== this.playSessionId || !this.audioCtx) {
        this.rafId = null;
        return;
      }

      const elapsed = Math.max(0, this.audioCtx.currentTime - this.baseStartTime);
      if (elapsed >= this.totalDurationSec) {
        this.stopMix();
        return;
      }

      if (nowMs - this.lastEmitMs >= 50) {
        this.lastEmitMs = nowMs;
        const barFloat = elapsed / this.barDurationSec;
        const bar = Math.min(JINGLE_BELLS_SONG.totalBars, Math.floor(barFloat) + 1);
        const beat = Math.min(3, Math.floor((barFloat - Math.floor(barFloat)) * 4));
        const progress = Math.max(0, Math.min(1, elapsed / this.totalDurationSec));
        this.emitPosition(bar, beat, progress, true);
      }

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  private emitPosition(bar: number, beat: number, progress: number, isPlaying: boolean): void {
    const pos: PlaybackPosition = { isPlaying, bar, beat, progress };
    try {
      this.sessionPosCallback?.(pos);
    } catch {
      // ignore
    }
    for (const cb of this.positionListeners) {
      try {
        cb(pos);
      } catch {
        // ignore
      }
    }
  }
}

export const mixPlayer = new MixPlayerEngine();
