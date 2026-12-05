// The sound engine. One AudioContext drives everything, so the metronome, the band, the mic recording and the
// playback of the take all sit on the same clock:
//   beat b happens at ctx time  tBeat0 + b * secPerBeat.
// Steps are scheduled a little ahead at exact times (not from animation frames), which keeps the groove tight.
import * as Tone from 'tone';
import { MicCapture, PEAK_RATE } from './audio/capture';
import { detectKey, type KeyResult } from './audio/key';
import { synthVoice } from './audio/synthVoice';
import { PIANO_ROOTS, pianoSample } from './audio/piano';
import { BEATS_PER_BAR, CHORDS, COUNT_IN_BEATS, DRUM_GROOVE, ED_G, chordAtBeat, transposeChord, type TrackId } from './song';

/** What the scheduler needs to know at the moment a step is due. Read fresh for every step. */
export interface EngineGate {
  metronome: boolean;
  /** Beat where each band track enters; null = not playing. */
  drumsStart: number | null;
  keysStart: number | null;
  /** Semitones from G for the chord chart. */
  transpose: number;
  /** Beats of band intro before the song's first bar. 0 = no intro. */
  introBeats: number;
}

export interface Level { gain: number; pan: number }
export type Levels = Record<TrackId, Level> & { master: number };

/** The vocal waveform, live while recording and kept after. Sample `i` of `peaks` is at beat (i / rate - beat0Sec) / secPerBeat. */
export interface Wave { peaks: number[]; rate: number; beat0Sec: number; secPerBeat: number }

interface Kit {
  click: Tone.MembraneSynth;
  cue: Tone.PolySynth;
  kick: Tone.MembraneSynth;
  snare: Tone.NoiseSynth;
  hat: Tone.MetalSynth;
  bells: Tone.MetalSynth;
  keys: Tone.Sampler;
  drumsBus: Tone.Channel;
  keysBus: Tone.Channel;
  voiceBus: Tone.Channel;
}

interface Take { buffer: AudioBuffer; beat0Sec: number; secPerBeat: number; peaks: number[] }

const mod = (x: number, n: number) => ((x % n) + n) % n;
const gainDb = (g: number) => (g <= 0.001 ? -Infinity : Tone.gainToDb(g));
const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);
const LOOKAHEAD = 0.15;
/** The demo singer's key (A), so it is plain that the key is heard and not assumed. */
const DEMO_ROOT_PC = 9;

function makeKit(): Kit {
  const drumsBus = new Tone.Channel().toDestination();
  const keysBus = new Tone.Channel().toDestination();
  const voiceBus = new Tone.Channel().toDestination();
  const metal = (freq: number, decay: number, vol: number) => {
    const m = new Tone.MetalSynth({
      envelope: { attack: 0.001, decay, release: 0.01 },
      harmonicity: 5.1, modulationIndex: 32, resonance: freq, octaves: 1.5,
    }).connect(drumsBus);
    m.frequency.value = freq;
    m.volume.value = vol;
    return m;
  };
  // Ed's keyboard: a soft piano with a little room around it.
  const raw = Tone.getContext().rawContext;
  const urls: Record<string, AudioBuffer> = {};
  for (const m of PIANO_ROOTS) {
    const pcm = pianoSample(raw.sampleRate, m);
    const buf = raw.createBuffer(1, pcm.length, raw.sampleRate);
    buf.copyToChannel(pcm as Float32Array<ArrayBuffer>, 0);
    urls[Tone.Frequency(m, 'midi').toNote()] = buf;
  }
  const room = new Tone.Reverb({ decay: 1.6, wet: 0.16 }).connect(keysBus);
  const warm = new Tone.Filter(4200, 'lowpass').connect(room);
  const keys = new Tone.Sampler({ urls, release: 0.7 }).connect(warm);
  keys.volume.value = 0;
  const kick = new Tone.MembraneSynth({ pitchDecay: 0.05, octaves: 6, envelope: { attack: 0.001, decay: 0.3, sustain: 0, release: 0.1 } }).connect(drumsBus);
  kick.volume.value = -6;
  const snare = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.15, sustain: 0, release: 0.05 } }).connect(drumsBus);
  snare.volume.value = -14;
  const cue = new Tone.PolySynth(Tone.Synth, { oscillator: { type: 'triangle' }, envelope: { attack: 0.01, decay: 0.3, sustain: 0.4, release: 0.5 } }).toDestination();
  cue.volume.value = -16;
  return {
    click: new Tone.MembraneSynth({ pitchDecay: 0.008, octaves: 2, envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.02 } }).toDestination(),
    cue, kick, snare, hat: metal(250, 0.04, -32), bells: metal(500, 0.06, -42), keys, drumsBus, keysBus, voiceBus,
  };
}

class JamEngine {
  private ctx: AudioContext | null = null;
  private kit: Kit | null = null;
  private gate: () => EngineGate = () => ({ metronome: true, drumsStart: null, keysStart: null, transpose: 0, introBeats: 0 });
  private levels: Levels | null = null;

  private timer: number | null = null;
  private tBeat0 = 0;
  private spb = 0.5;
  private nextStep = 0;
  private cue = false;

  private capture: MicCapture | null = null;
  /** Seconds the recorded voice runs behind the clock: what the singer hears is late, and so is the mic. */
  private comp = 0;
  private take: Take | null = null;
  private voice: AudioBufferSourceNode | null = null;

  /** The store hands over a live view of its state. */
  setGate(fn: () => EngineGate): void { this.gate = fn; }

  private async ensure(): Promise<{ ctx: AudioContext; kit: Kit }> {
    if (!this.ctx) {
      // A native context that Tone adopts, so the mic worklet and the synths share one clock.
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      Tone.setContext(this.ctx);
    }
    if (this.ctx.state !== 'running') await this.ctx.resume();
    if (!this.kit) { this.kit = makeKit(); this.applyLevels(); }
    return { ctx: this.ctx, kit: this.kit };
  }

  /** Call from a click or key press so the browser lets audio start. */
  unlock(): void { void this.ensure().catch(() => undefined); }

  private get outLatency(): number {
    const c = this.ctx;
    if (!c) return 0;
    const out = Number.isFinite(c.outputLatency) ? c.outputLatency : 0;
    return Math.min(0.3, Math.max(0, out + (c.baseLatency || 0)));
  }

  /** The on-screen piano and the computer keys. */
  pressKey(midi: number): void { void this.ensure().then(({ kit }) => kit.keys.triggerAttack(hz(midi), undefined, 0.8)).catch(() => undefined); }
  releaseKey(midi: number): void { this.kit?.keys.triggerRelease(hz(midi)); }

  get running(): boolean { return this.timer !== null; }

  /** Where we are, in beats from the top of the take, as the listener hears it. Negative during the count-in. */
  beat(): number {
    if (!this.ctx || this.timer === null) return 0;
    return (this.ctx.currentTime - this.outLatency - this.tBeat0) / this.spb;
  }

  private startClock(tBeat0: number, spb: number, fromStep: number): void {
    this.stopClock();
    this.tBeat0 = tBeat0;
    this.spb = spb;
    this.nextStep = fromStep;
    this.pump();
    this.timer = window.setInterval(() => this.pump(), 25);
  }

  private stopClock(): void {
    if (this.timer !== null) { clearInterval(this.timer); this.timer = null; }
  }

  private pump(): void {
    const ctx = this.ctx; const kit = this.kit;
    if (!ctx || !kit) return;
    const now = ctx.currentTime;
    const stepDur = this.spb / 4;
    for (;;) {
      const t = this.tBeat0 + this.nextStep * stepDur;
      if (t > now + LOOKAHEAD) break;
      // A step we are too late for is dropped, not played late.
      if (t >= now - 0.01) this.trigger(kit, this.nextStep, Math.max(t, now + 0.005));
      this.nextStep++;
    }
  }

  private trigger(kit: Kit, step: number, t: number): void {
    const g = this.gate();
    const beat = step / 4;
    const onBeat = mod(step, 4) === 0;
    const countIn = COUNT_IN_BEATS > 0 && beat < 0;

    if (onBeat && (countIn || g.metronome)) {
      const down = mod(beat, BEATS_PER_BAR) === 0;
      kit.click.volume.value = down ? -16 : -22;
      kit.click.triggerAttackRelease(down ? 'C5' : 'G4', 0.03, t);
    }
    if (beat < 0) {
      // Give the singer their note: the key chord, then the first sung note (the third of the key).
      if (this.cue && beat === -COUNT_IN_BEATS) kit.cue.triggerAttackRelease(transposeChord(CHORDS[0], g.transpose).notes.map(hz), this.spb * 1.6, t, 0.5);
      if (this.cue && beat === -2) kit.cue.triggerAttackRelease(hz(71 + g.transpose), this.spb * 1.5, t, 0.9);
      return;
    }

    if (g.drumsStart !== null && beat >= g.drumsStart) {
      const sub = mod(step, 16);
      const hit = (lane: string) => DRUM_GROOVE.find((l) => l.lane === lane)?.steps[sub] === 1;
      if (hit('Kick')) kit.kick.triggerAttackRelease('C1', 0.2, t);
      if (hit('Snare')) kit.snare.triggerAttackRelease(0.1, t);
      if (hit('Hat')) kit.hat.triggerAttackRelease('16n', t, 0.6);
      if (hit('Sleigh bells')) kit.bells.triggerAttackRelease('32n', t, 0.4);
    }

    if (g.keysStart !== null && beat >= g.keysStart && mod(step, 8) === 0) {
      // Ed plays G all the way through: no C or other chord changes.
      const c = chordAtBeat(beat, g.transpose, g.introBeats) ? ED_G : null;
      if (c) {
        const len = this.spb * 1.5;
        // Rolled very slightly, like fingers landing on the keys.
        c.notes.forEach((note, i) => kit.keys.triggerAttackRelease(hz(note), len, t + i * 0.012, 0.8));
        if (mod(beat, BEATS_PER_BAR) === 0) kit.keys.triggerAttackRelease(hz(c.notes[0] - 12), len, t, 0.7);
      }
    }
  }

  /**
   * Ask for the mic, then count in for one bar and record. Resolves once the count-in has started.
   * Rejects with the getUserMedia error when the mic is refused or missing.
   */
  async startRecording(opts: { bpm: number; headphones: boolean; demo: boolean }): Promise<void> {
    const { ctx } = await this.ensure();
    this.halt();
    this.take = null;
    const spb = 60 / opts.bpm;
    let tBeat0: number;
    if (opts.demo) {
      // The stand-in singer has to be told when beat 0 is before it is opened.
      tBeat0 = ctx.currentTime + 0.5 + COUNT_IN_BEATS * spb;
      const pcm = synthVoice({ sampleRate: ctx.sampleRate, bpm: opts.bpm, rootPc: DEMO_ROOT_PC, leadIn: 0, jitter: 0.012 });
      const buf = ctx.createBuffer(1, Math.max(1, pcm.length), ctx.sampleRate);
      buf.copyToChannel(pcm as Float32Array<ArrayBuffer>, 0);
      this.capture = await MicCapture.open({ ctx, headphones: true, demo: buf, demoAt: tBeat0 });
      this.comp = 0;
    } else {
      this.capture = await MicCapture.open({ ctx, headphones: opts.headphones });
      tBeat0 = ctx.currentTime + 0.15 + COUNT_IN_BEATS * spb;
      this.comp = Math.min(0.3, this.outLatency + this.capture.inputLatency);
    }
    this.capture.start();
    this.cue = !opts.demo;
    this.startClock(tBeat0, spb, -COUNT_IN_BEATS * 4);
  }

  /** The key of what has been sung so far, or null when it is not clear yet. */
  detectKey(): KeyResult | null {
    if (!this.capture) return null;
    const snap = this.capture.snapshot();
    if (snap.pcm.length === 0) return null;
    return detectKey(snap.pcm, snap.sampleRate, snap.startTime, this.tBeat0 + this.comp, this.spb);
  }

  /** Stop recording and keep the take. Returns false when nothing was captured. */
  stopRecording(): boolean {
    const ctx = this.ctx; const cap = this.capture;
    this.stopClock();
    this.capture = null;
    if (!ctx || !cap) return false;
    const peaks = cap.peaks.slice();
    const got = cap.stop();
    cap.close();
    if (got.pcm.length < got.sampleRate * 0.2) return false;
    const buffer = ctx.createBuffer(1, got.pcm.length, got.sampleRate);
    buffer.copyToChannel(got.pcm as Float32Array<ArrayBuffer>, 0);
    this.take = { buffer, beat0Sec: this.tBeat0 + this.comp - got.startTime, secPerBeat: this.spb, peaks };
    return true;
  }

  /** Throw the recording away (stopped during the count-in). */
  cancelRecording(): void {
    this.stopClock();
    if (this.capture) { this.capture.stop(); this.capture.close(); this.capture = null; }
  }

  get hasTake(): boolean { return this.take !== null; }

  /** Play the take with the band from `fromBeat`. */
  async play(fromBeat: number, bpm: number): Promise<void> {
    const { ctx, kit } = await this.ensure();
    this.halt();
    const spb = this.take?.secPerBeat ?? 60 / bpm;
    const at = ctx.currentTime + 0.1;
    if (this.take) {
      const src = ctx.createBufferSource();
      src.buffer = this.take.buffer;
      Tone.connect(src, kit.voiceBus);
      let offset = this.take.beat0Sec + fromBeat * spb;
      let when = at;
      if (offset < 0) { when = at - offset; offset = 0; }
      if (offset < this.take.buffer.duration) src.start(when, offset);
      this.voice = src;
    }
    this.cue = false;
    this.startClock(at - fromBeat * spb, spb, Math.ceil(fromBeat * 4 - 1e-6));
  }

  /** Stop the clock and whatever is sounding. Keeps the take. */
  halt(): void {
    this.stopClock();
    if (this.voice) { try { this.voice.stop(); } catch { /* never started */ } this.voice.disconnect(); this.voice = null; }
    this.kit?.keys.releaseAll();
    this.kit?.cue.releaseAll();
  }

  /** Forget the take (new project). */
  clear(): void {
    this.cancelRecording();
    this.halt();
    this.take = null;
  }

  setLevels(levels: Levels): void { this.levels = levels; this.applyLevels(); }

  private applyLevels(): void {
    const k = this.kit; const l = this.levels;
    if (!k || !l) return;
    const set = (ch: Tone.Channel, v: Level) => { ch.volume.rampTo(gainDb(v.gain), 0.03); ch.pan.rampTo(Math.max(-1, Math.min(1, v.pan)), 0.03); };
    set(k.voiceBus, l.voice);
    set(k.drumsBus, l.drums);
    set(k.keysBus, l.keys);
    Tone.getDestination().volume.rampTo(gainDb(l.master), 0.03);
  }

  /** The vocal waveform: live while recording, then the finished take. null when there is nothing yet. */
  wave(): Wave | null {
    if (this.capture) {
      const start = this.capture.startTime;
      if (start === null) return null;
      return { peaks: this.capture.peaks, rate: PEAK_RATE, beat0Sec: this.tBeat0 + this.comp - start, secPerBeat: this.spb };
    }
    if (this.take) return { peaks: this.take.peaks, rate: PEAK_RATE, beat0Sec: this.take.beat0Sec, secPerBeat: this.take.secPerBeat };
    return null;
  }
}

/** The one engine for the app. */
export const engine = new JamEngine();

/** Peak (0..1) of the vocal between two beats, for drawing. 0 where nothing was recorded. */
export function wavePeak(w: Wave, fromBeat: number, toBeat: number): number {
  const a = Math.max(0, Math.floor((w.beat0Sec + fromBeat * w.secPerBeat) * w.rate));
  const b = Math.min(w.peaks.length, Math.max(a + 1, Math.ceil((w.beat0Sec + toBeat * w.secPerBeat) * w.rate)));
  let m = 0;
  for (let i = a; i < b; i++) if (w.peaks[i] > m) m = w.peaks[i];
  return m;
}
