import * as Tone from 'tone';
import { JINGLE_BELLS_SONG, midiToHz } from '../../shared/songData.js';
import type { BandPart, GuideTrackState, PlaybackPosition } from '../../shared/types.js';

const STEPS_PER_BAR = 8; // 8th-note grid (0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5)

export class GuideTrackEngine {
  private initialized = false;
  private isPlayingState = false;
  private bpm = JINGLE_BELLS_SONG.defaultBpm;
  private keySemitones = 0;
  private loopStartBar: number | null = null;
  private loopEndBar: number | null = null;
  private activePart: BandPart = 'alto';
  private guideMelodyEnabled = true;

  private currentBar = 1;
  private currentBeat = 0;
  private currentStep = 0; // 0..(totalBars*8 - 1)
  private stepStartTimeSec = 0;

  private oneShotStartStep: number | null = null;
  private oneShotEndStep: number | null = null;
  private oneShotOnComplete: (() => void) | null = null;

  private repeatEventId: number | null = null;
  private rafId: number | null = null;
  private lastPositionEmitMs = 0;
  private positionListeners = new Set<(pos: PlaybackPosition) => void>();

  // Tone.js instruments
  private chordSynth: Tone.PolySynth | null = null;
  private bassSynth: Tone.Synth | null = null;
  private guideSynth: Tone.Synth | null = null;
  private clickSynth: Tone.MembraneSynth | null = null;
  private sleighSynth: Tone.NoiseSynth | null = null;
  private sleighFilter: Tone.Filter | null = null;
  private masterGain: Tone.Gain | null = null;

  async init(): Promise<void> {
    await Tone.start();
    if (this.initialized) return;

    this.masterGain = new Tone.Gain(0.85).toDestination();

    // Warm electric-piano style chords
    this.chordSynth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.02, decay: 0.35, sustain: 0.32, release: 0.65 },
    });
    this.chordSynth.volume.value = -10;
    this.chordSynth.connect(this.masterGain);

    // Subtle acoustic bass pulse
    this.bassSynth = new Tone.Synth({
      oscillator: { type: 'sine' },
      envelope: { attack: 0.01, decay: 0.25, sustain: 0.25, release: 0.3 },
    });
    this.bassSynth.volume.value = -9;
    this.bassSynth.connect(this.masterGain);

    // Gentle instrumental reference guide for user's active part
    this.guideSynth = new Tone.Synth({
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.018, decay: 0.15, sustain: 0.55, release: 0.2 },
    });
    this.guideSynth.volume.value = -7;
    this.guideSynth.connect(this.masterGain);

    // Crisp woodblock/kick click on beats
    this.clickSynth = new Tone.MembraneSynth({
      pitchDecay: 0.015,
      octaves: 2.5,
      envelope: { attack: 0.002, decay: 0.09, sustain: 0, release: 0.05 },
    });
    this.clickSynth.volume.value = -11;
    this.clickSynth.connect(this.masterGain);

    // Festive soft sleigh-bell shimmer on 8th notes
    this.sleighFilter = new Tone.Filter({ type: 'bandpass', frequency: 7200, Q: 2.4 });
    this.sleighFilter.connect(this.masterGain);
    this.sleighSynth = new Tone.NoiseSynth({
      noise: { type: 'white' },
      envelope: { attack: 0.003, decay: 0.065, sustain: 0, release: 0.03 },
    });
    this.sleighSynth.volume.value = -24;
    this.sleighSynth.connect(this.sleighFilter);

    Tone.getTransport().bpm.value = this.bpm;
    this.initialized = true;
  }

  setTempo(bpm: number): void {
    const clamped = Math.max(40, Math.min(180, Math.round(bpm)));
    this.bpm = clamped;
    if (this.initialized) {
      Tone.getTransport().bpm.value = clamped;
    }
  }

  setKey(semitones: number): void {
    const clamped = Math.max(-6, Math.min(6, Math.round(semitones)));
    this.keySemitones = clamped;
  }

  loopSection(startBar: number | null, endBar: number | null): void {
    if (startBar === null || endBar === null) {
      this.loopStartBar = null;
      this.loopEndBar = null;
      return;
    }
    const clampedStart = Math.max(1, Math.min(JINGLE_BELLS_SONG.totalBars, Math.floor(startBar)));
    const clampedEnd = Math.max(
      clampedStart,
      Math.min(JINGLE_BELLS_SONG.totalBars, Math.floor(endBar)),
    );
    this.loopStartBar = clampedStart;
    this.loopEndBar = clampedEnd;

    // If currently outside the new loop range, jump smoothly to start of range
    const [rangeStartStep, rangeEndStep] = this.getActiveStepRange();
    if (this.currentStep < rangeStartStep || this.currentStep > rangeEndStep) {
      this.currentStep = rangeStartStep;
      this.currentBar = clampedStart;
      this.currentBeat = 0;
    }
  }

  setActivePart(part: BandPart): void {
    this.activePart = part;
    if (this.guideSynth) {
      // Gentle reference boost for vocal parts; slightly softer for keys/guitar, muted for drums
      this.guideSynth.volume.value = part === 'drums' ? -60 : part === 'alto' || part === 'soprano' ? -6 : -10;
    }
  }

  setGuideMelodyEnabled(enabled: boolean): void {
    this.guideMelodyEnabled = enabled;
  }

  /**
   * Play a single metronome click (used for recording count-in).
   */
  playClick(accent = false): void {
    if (!this.initialized || !this.clickSynth) return;
    const now = Tone.now();
    this.clickSynth.triggerAttackRelease(accent ? 'G4' : 'C4', '32n', now, accent ? 0.95 : 0.65);
    if (accent && this.sleighSynth) {
      this.sleighSynth.triggerAttackRelease('32n', now, 0.5);
    }
  }

  async play(): Promise<void> {
    await this.init();
    this.stopInternal(false);

    const [startStep] = this.getActiveStepRange();
    this.oneShotStartStep = null;
    this.oneShotEndStep = null;
    this.oneShotOnComplete = null;
    this.startTransportFromStep(startStep);
  }

  /**
   * Play exactly one pass of `startBar..endBar` without looping, invoking `onEnded` when finished.
   * Used by TakeRecorder for sample-aligned guide playback during recording.
   */
  async playOnceRange(startBar: number, endBar: number, onEnded?: () => void): Promise<void> {
    await this.init();
    this.stopInternal(false);

    const safeStart = Math.max(1, Math.min(JINGLE_BELLS_SONG.totalBars, Math.floor(startBar)));
    const safeEnd = Math.max(safeStart, Math.min(JINGLE_BELLS_SONG.totalBars, Math.floor(endBar)));
    const startStep = (safeStart - 1) * STEPS_PER_BAR;
    const endStep = safeEnd * STEPS_PER_BAR - 1;

    this.oneShotStartStep = startStep;
    this.oneShotEndStep = endStep;
    this.oneShotOnComplete = onEnded ?? null;
    this.startTransportFromStep(startStep);
  }

  stop(): void {
    this.stopInternal(true);
  }

  onPosition(cb: (pos: PlaybackPosition) => void): () => void {
    this.positionListeners.add(cb);
    return () => {
      this.positionListeners.delete(cb);
    };
  }

  getState(): GuideTrackState {
    return {
      isPlaying: this.isPlayingState,
      bpm: this.bpm,
      keySemitones: this.keySemitones,
      loopStartBar: this.loopStartBar,
      loopEndBar: this.loopEndBar,
      currentBar: this.currentBar,
      currentBeat: this.currentBeat,
    };
  }

  private getActiveStepRange(): [number, number] {
    const startBar = this.loopStartBar ?? 1;
    const endBar = this.loopEndBar ?? JINGLE_BELLS_SONG.totalBars;
    return [(startBar - 1) * STEPS_PER_BAR, endBar * STEPS_PER_BAR - 1];
  }

  private startTransportFromStep(startStep: number): void {
    const transport = Tone.getTransport();
    transport.bpm.value = this.bpm;

    this.currentStep = startStep;
    this.currentBar = Math.floor(startStep / STEPS_PER_BAR) + 1;
    this.currentBeat = Math.floor((startStep % STEPS_PER_BAR) / 2);
    this.isPlayingState = true;
    this.stepStartTimeSec = Tone.now();

    let nextStepToSchedule = startStep;
    let oneShotFinished = false;

    this.repeatEventId = transport.scheduleRepeat((time) => {
      if (!this.isPlayingState || oneShotFinished) return;

      const step = nextStepToSchedule;
      const bar = Math.floor(step / STEPS_PER_BAR) + 1;
      const beatFloat = (step % STEPS_PER_BAR) / 2;

      this.triggerStepAudio(bar, beatFloat, time);

      // Update tracked playhead state on Tone's draw/clock boundary
      Tone.getDraw().schedule(() => {
        if (!this.isPlayingState) return;
        this.currentStep = step;
        this.currentBar = bar;
        this.currentBeat = Math.floor(beatFloat);
        this.stepStartTimeSec = Tone.now();
      }, time);

      // Advance step cursor (one-shot vs loop)
      if (this.oneShotEndStep !== null) {
        if (step >= this.oneShotEndStep) {
          oneShotFinished = true;
          const doneCb = this.oneShotOnComplete;
          const eighthSec = 60 / this.bpm / 2;
          Tone.getDraw().schedule(() => {
            if (this.isPlayingState) {
              this.stopInternal(true);
              doneCb?.();
            }
          }, time + eighthSec);
          this.oneShotOnComplete = null;
          return;
        }
        nextStepToSchedule = step + 1;
      } else {
        const [rangeStart, rangeEnd] = this.getActiveStepRange();
        nextStepToSchedule = step >= rangeEnd ? rangeStart : step + 1;
      }
    }, '8n');

    transport.start('+0.02');
    this.emitPosition(true);
    this.startPositionLoop();
  }

  private triggerStepAudio(bar: number, beatFloat: number, time: number): void {
    const beatSec = 60 / this.bpm;
    const barDef = JINGLE_BELLS_SONG.bars.find((b) => b.bar === bar);
    const isWholeBeat = Math.abs(beatFloat - Math.round(beatFloat)) < 0.01;

    // 1. Click + sleigh bells
    if (isWholeBeat) {
      const beatInt = Math.round(beatFloat);
      if (this.clickSynth) {
        const note = beatInt === 0 ? 'G3' : beatInt === 2 ? 'E3' : 'C3';
        const vel = beatInt === 0 ? 0.72 : beatInt === 2 ? 0.5 : 0.35;
        this.clickSynth.triggerAttackRelease(note, '32n', time, vel);
      }
      if (this.sleighSynth) {
        this.sleighSynth.triggerAttackRelease('32n', time, beatInt === 0 || beatInt === 2 ? 0.65 : 0.42);
      }
    } else if (this.sleighSynth) {
      // Gentle upbeat sleigh jingle
      this.sleighSynth.triggerAttackRelease('64n', time, 0.25);
    }

    // 2. Chord accompaniment on beats 0 and 2
    if (barDef && this.chordSynth && (beatFloat === 0 || beatFloat === 2)) {
      const freqs = barDef.chordMidi.map((m) => midiToHz(m + this.keySemitones));
      const dur = Math.max(0.1, beatSec * 1.85);
      this.chordSynth.triggerAttackRelease(freqs, dur, time, beatFloat === 0 ? 0.45 : 0.3);
    }

    // 3. Bass root/fifth pulse on guitar guide notes
    if (this.bassSynth) {
      const bassNotes = JINGLE_BELLS_SONG.parts.guitar.filter(
        (n) => n.bar === bar && Math.abs(n.beat - beatFloat) < 0.01,
      );
      for (const n of bassNotes) {
        const dur = Math.max(0.1, n.durationBeats * beatSec * 0.9);
        this.bassSynth.triggerAttackRelease(midiToHz(n.midi + this.keySemitones), dur, time, 0.5);
      }
    }

    // 4. Gentle reference melody/harmony guide for user's active part
    if (this.guideMelodyEnabled && this.guideSynth && this.activePart !== 'drums') {
      const partNotes = JINGLE_BELLS_SONG.parts[this.activePart].filter(
        (n) => n.bar === bar && Math.abs(n.beat - beatFloat) < 0.01,
      );
      for (const n of partNotes) {
        const dur = Math.max(0.08, n.durationBeats * beatSec * 0.88);
        this.guideSynth.triggerAttackRelease(midiToHz(n.midi + this.keySemitones), dur, time, 0.62);
      }
    }
  }

  private stopInternal(emit: boolean): void {
    const transport = Tone.getTransport();
    if (this.repeatEventId !== null) {
      transport.clear(this.repeatEventId);
      this.repeatEventId = null;
    }
    try {
      transport.stop();
      transport.position = 0;
    } catch {
      // Ignore if AudioContext has not started yet
    }

    this.chordSynth?.releaseAll();
    this.isPlayingState = false;
    this.oneShotStartStep = null;
    this.oneShotEndStep = null;
    this.oneShotOnComplete = null;

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    const [rangeStart] = this.getActiveStepRange();
    this.currentStep = rangeStart;
    this.currentBar = Math.floor(rangeStart / STEPS_PER_BAR) + 1;
    this.currentBeat = 0;

    if (emit) {
      this.emitPosition(true);
    }
  }

  private startPositionLoop(): void {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    const tick = (nowMs: number) => {
      if (!this.isPlayingState) {
        this.rafId = null;
        return;
      }
      if (nowMs - this.lastPositionEmitMs >= 50) {
        this.lastPositionEmitMs = nowMs;
        this.emitPosition(false);
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private emitPosition(force: boolean): void {
    if (!force && this.positionListeners.size === 0) return;

    const [rangeStart, rangeEnd] =
      this.oneShotStartStep !== null && this.oneShotEndStep !== null
        ? [this.oneShotStartStep, this.oneShotEndStep]
        : this.getActiveStepRange();
    const totalSteps = Math.max(1, rangeEnd - rangeStart + 1);
    const eighthSec = 60 / this.bpm / 2;
    const fractionalStep = this.isPlayingState
      ? Math.max(0, Math.min(1, (Tone.now() - this.stepStartTimeSec) / eighthSec))
      : 0;
    const progress = this.isPlayingState
      ? Math.max(0, Math.min(1, (this.currentStep - rangeStart + fractionalStep) / totalSteps))
      : 0;

    const pos: PlaybackPosition = {
      isPlaying: this.isPlayingState,
      bar: this.currentBar,
      beat: this.currentBeat,
      progress,
    };

    for (const cb of this.positionListeners) {
      try {
        cb(pos);
      } catch {
        // Keep listener errors isolated
      }
    }
  }
}

export const guideTrack = new GuideTrackEngine();
