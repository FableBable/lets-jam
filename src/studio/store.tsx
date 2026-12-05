// One store for the studio UI. The demo flow:
// record -> sing to the click (really recorded) -> key heard after 2 bars
// -> add drums (they join on the next bar, at the same tempo) -> friend joins on keys -> play the take back.
// The clock and all sound come from ./engine. The friend, the video call and pitch fix are still simulated.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_SETTINGS, normalizeSettings } from '../ui';
import type { AppSettings } from '../ui';
import { BEATS_PER_BAR, DEFAULT_BPM, INTRO_BEATS, KEY_NAMES, LOCK_BEAT, MAX_BPM, MIN_BPM, TAKE_BEATS, transposeForKey, type TrackId } from './song';
import { engine } from './engine';

export type Phase = 'idle' | 'recording' | 'stopped' | 'playing';
export type FriendState = 'none' | 'calling' | 'joined';
export type PitchFixState = 'off' | 'working' | 'on';
export type View = 'studio' | 'settings';
export type BottomTab = 'keys' | 'pitch' | 'drums';

export interface TrackMix { muted: boolean; solo: boolean; volume: number; pan: number }

export interface ChatMsg {
  id: string;
  from: 'me' | 'sam' | 'band';
  text: string;
  /** Tool call shown under a bandleader message, e.g. "add_drums()". */
  tool?: string;
  at: number;
}

export interface JamState {
  phase: Phase;
  /** The metronome tempo. Always set; the singer follows the click. */
  bpm: number | null;
  /** null until the key has been heard (two bars into the take). */
  key: string | null;
  /** True once the key has been heard. */
  locked: boolean;
  /** Semitones from G for the chords, from the heard key. */
  transpose: number;
  /** Waiting for the microphone before the count-in starts. */
  arming: boolean;
  /** Why recording could not start, in plain words. null = fine. */
  micError: string | null;
  /** True: the singer wears headphones, so the mic is recorded raw. False: echo cancellation is on, for speakers. */
  headphones: boolean;
  /** Length of the recorded take in beats; 0 = nothing recorded yet. */
  takeBeats: number;
  /** Beat where each band track enters; null = track not in the project yet. */
  drumsStart: number | null;
  keysStart: number | null;
  /** Beats of band intro (drums, then the friend's keys) before the singer comes in. 0 = singer leads. */
  introBeats: number;
  friend: FriendState;
  pitchFix: PitchFixState;
  /** 4/4 click on every beat while recording or playing. On by default. */
  metronome: boolean;
  mix: Record<TrackId, TrackMix>;
  master: number;
  chat: ChatMsg[];
  sidebarOpen: boolean;
  view: View;
  bottomTab: BottomTab;
  dockOpen: boolean;
  settings: AppSettings;
}

export interface JamActions {
  /** Count in, then record the mic. `demo: true` uses a built-in stand-in singer instead of the mic. */
  record(opts?: { demo?: boolean }): void;
  /** Bring the drums in: on the next bar while recording, from the top otherwise. */
  addDrums(): void;
  removeDrums(): void;
  setHeadphones(on: boolean): void;
  /** Change the metronome tempo (60 to 160). Only before a take is recorded. */
  setBpm(bpm: number): void;
  clearMicError(): void;
  stop(): void;
  play(): void;
  rewind(): void;
  inviteFriend(): void;
  endCall(): void;
  fixPitch(): void;
  toggleMetronome(): void;
  toggleMute(id: TrackId): void;
  toggleSolo(id: TrackId): void;
  setVolume(id: TrackId, v: number): void;
  setPan(id: TrackId, v: number): void;
  setMaster(v: number): void;
  sendChat(text: string): void;
  toggleSidebar(): void;
  setView(v: View): void;
  setBottomTab(t: BottomTab): void;
  toggleDock(): void;
  updateSettings(patch: Partial<AppSettings>): void;
  /** Wipe the take and the band, keep the friend on the call. */
  newProject(): void;
}

const SETTINGS_KEY = 'lj.settings.v3';

function loadSettings(): AppSettings {
  try {
    const saved = localStorage.getItem(SETTINGS_KEY);
    return saved ? normalizeSettings(JSON.parse(saved)) : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

const freshMix = (): Record<TrackId, TrackMix> => ({
  voice: { muted: false, solo: false, volume: 0.8, pan: 0 },
  drums: { muted: false, solo: false, volume: 0.6, pan: 0 },
  keys: { muted: false, solo: false, volume: 0.9, pan: 0 },
});

const initial = (): JamState => ({
  phase: 'idle', bpm: DEFAULT_BPM, key: null, locked: false, takeBeats: 0,
  transpose: 0, arming: false, micError: null, headphones: false,
  drumsStart: null, keysStart: null, introBeats: 0, friend: 'none', pitchFix: 'off', metronome: true,
  mix: freshMix(), master: 0.8,
  chat: [{ id: 'm0', from: 'band', text: 'Hit record and sing. I will follow you.', at: Date.now() }],
  sidebarOpen: true, view: 'studio', bottomTab: 'keys', dockOpen: true,
  settings: loadSettings(),
});

const JamCtx = createContext<{ state: JamState; actions: JamActions } | null>(null);
const BeatCtx = createContext(0);

/** Add ?demo to the address to record a built-in stand-in singer instead of the mic (for checking the flow without one). */
const DEMO_VOICE = typeof location !== 'undefined' && new URLSearchParams(location.search).has('demo');

/** The first beat of the next bar, a little ahead of `beat` so the band has time to come in. During the count-in that is the top. */
const nextDownbeat = (beat: number): number => (beat < 0 ? 0 : Math.ceil((beat + 0.15) / BEATS_PER_BAR) * BEATS_PER_BAR);

let msgSeq = 1;
const msg = (from: ChatMsg['from'], text: string, tool?: string): ChatMsg => ({ id: `m${msgSeq++}`, from, text, tool, at: Date.now() });

const SAM_REPLIES = ['Sounds good, keep going.', 'Nice. Take it from the top?', 'I will hold the chords, you lead.', 'Love it.'];

export function JamProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<JamState>(initial);
  const [beat, setBeat] = useState(0);
  const stateRef = useRef(state);
  stateRef.current = state;
  const beatRef = useRef(0);
  const timers = useRef<number[]>([]);
  const later = (ms: number, fn: () => void) => { timers.current.push(window.setTimeout(fn, ms)); };
  const patch = useCallback((p: Partial<JamState> | ((s: JamState) => Partial<JamState>)) => {
    setState((s) => ({ ...s, ...(typeof p === 'function' ? p(s) : p) }));
  }, []);
  const say = useCallback((m: ChatMsg) => setState((s) => ({ ...s, chat: [...s.chat, m] })), []);

  useEffect(() => () => { timers.current.forEach(clearTimeout); }, []);
  useEffect(() => { localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings)); }, [state.settings]);

  // The engine reads the band's state at the moment each note is due.
  useEffect(() => {
    engine.setGate(() => {
      const s = stateRef.current;
      return { metronome: s.metronome, drumsStart: s.drumsStart, keysStart: s.friend === 'joined' ? s.keysStart : null, transpose: s.transpose, introBeats: s.introBeats };
    });
    const unlock = () => engine.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); engine.clear(); };
  }, []);

  // Mute, solo, volume and pan go straight to the mixer.
  useEffect(() => {
    const level = (id: TrackId) => ({ gain: trackAudible(state, id) ? state.mix[id].volume : 0, pan: state.mix[id].pan });
    engine.setLevels({ voice: level('voice'), drums: level('drums'), keys: level('keys'), master: state.master });
  }, [state.mix, state.master, state.drumsStart, state.friend]); // eslint-disable-line react-hooks/exhaustive-deps

  const finishRecording = useCallback((takeBeats: number) => {
    const ok = engine.stopRecording();
    beatRef.current = 0; setBeat(0);
    setState((c) => ok
      ? { ...c, phase: 'stopped', takeBeats, chat: [...c.chat, msg('band', 'Got the take. Press play to hear it.', 'stop()')] }
      : { ...c, phase: 'idle', takeBeats: 0, chat: [...c.chat, msg('band', 'I did not catch anything. Try again.')] });
  }, []);

  // The clock: the engine's audio time, read every frame while recording or playing.
  const running = state.phase === 'recording' || state.phase === 'playing';
  useEffect(() => {
    if (!running) return;
    let raf = 0;
    const tick = () => {
      const b = engine.beat();
      beatRef.current = b;
      setBeat(b);
      const s = stateRef.current;
      if (s.phase === 'recording') {
        if (!s.locked && b >= LOCK_BEAT + s.introBeats + 0.6) {
          // Two bars in: the opening notes are all the third of the key, so the key can be read off them.
          const k = engine.detectKey();
          const name = k ? KEY_NAMES[k.rootPc] : (s.key ?? KEY_NAMES[(7 + s.transpose + 12) % 12]);
          const transpose = k ? transposeForKey(k.rootPc) : s.transpose;
          const hint = s.drumsStart === null ? ' Add drums when you are ready.' : '';
          setState((c) => ({
            ...c, locked: true, key: name, transpose,
            chat: [...c.chat, msg('band', k ? `You are in ${name} major.${hint}` : `Staying in ${name} major.${hint}`, k ? `set_key("${name}")` : undefined)],
          }));
        }
        if (b >= TAKE_BEATS + s.introBeats + 0.3) { finishRecording(TAKE_BEATS + s.introBeats); return; }
      } else if (s.phase === 'playing' && b >= s.takeBeats + 0.1) {
        engine.halt();
        beatRef.current = 0; setBeat(0);
        setState((c) => ({ ...c, phase: 'stopped' }));
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running, finishRecording]);

  const actions = useMemo<JamActions>(() => ({
    record(opts) {
      const s = stateRef.current;
      if (s.phase === 'recording' || s.arming) return;
      engine.halt();
      beatRef.current = 0; setBeat(0);
      const demo = opts?.demo ?? DEMO_VOICE;
      patch({ arming: true, micError: null, phase: s.phase === 'playing' ? 'stopped' : s.phase });
      engine.startRecording({ bpm: s.bpm ?? DEFAULT_BPM, headphones: s.headphones, demo }).then(() => {
        patch((c) => c.introBeats > 0 ? {
          // Friend-led take: the band plays the intro, the key is already set, the singer comes in after it.
          arming: false, phase: 'recording', locked: true, key: c.key ?? KEY_NAMES[(7 + c.transpose + 12) % 12], takeBeats: 0, pitchFix: 'off',
          drumsStart: 0, keysStart: BEATS_PER_BAR,
          chat: [...c.chat, msg('band', `Drums first, Sam on keys from bar 2. You sing from bar ${c.introBeats / BEATS_PER_BAR + 1}.`, 'band_intro()')],
        } : {
          arming: false, phase: 'recording', locked: false, key: null, takeBeats: 0, pitchFix: 'off',
          // Anything already in the band plays from the top of the new take.
          drumsStart: c.drumsStart !== null ? 0 : null, keysStart: c.friend === 'joined' ? 0 : null,
          chat: [...c.chat, msg('band', demo ? 'A stand-in voice is singing this one.' : 'Recording. Sing along to the click.', 'record_take()')],
        });
      }).catch((err: unknown) => {
        const name = err instanceof Error ? err.name : '';
        const micError = name === 'NotAllowedError' || name === 'SecurityError' ? 'The microphone is blocked. Allow it for this page, then press record again.'
          : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'No microphone found. Plug one in, then press record again.'
          : name === 'NotSupportedError' ? 'This browser cannot record. Try Chrome on a laptop.'
          : 'Recording could not start. Press record to try again.';
        patch((c) => ({ arming: false, micError, chat: [...c.chat, msg('band', micError)] }));
      });
    },
    stop() {
      const s = stateRef.current;
      if (s.phase === 'recording') {
        const b = beatRef.current;
        if (b < 1) {
          // Stopped during the count-in or on the first beat: nothing worth keeping.
          engine.cancelRecording();
          beatRef.current = 0; setBeat(0);
          patch({ phase: 'idle', takeBeats: 0 });
          return;
        }
        finishRecording(Math.min(TAKE_BEATS + s.introBeats, Math.max(BEATS_PER_BAR, Math.ceil(b / BEATS_PER_BAR) * BEATS_PER_BAR)));
      } else if (s.phase === 'playing') {
        engine.halt();
        patch({ phase: 'stopped' });
      }
    },
    play() {
      const s = stateRef.current;
      if (s.takeBeats <= 0 || s.phase === 'recording' || s.arming) return;
      if (beatRef.current >= s.takeBeats || beatRef.current < 0) { beatRef.current = 0; setBeat(0); }
      void engine.play(beatRef.current, s.bpm ?? DEFAULT_BPM).then(() => patch({ phase: 'playing' }));
    },
    rewind() {
      const s = stateRef.current;
      if (s.phase === 'recording') return;
      beatRef.current = 0; setBeat(0);
      if (s.phase === 'playing') void engine.play(0, s.bpm ?? DEFAULT_BPM);
    },
    addDrums() {
      const s = stateRef.current;
      if (s.drumsStart !== null) return;
      const b = beatRef.current;
      const start = s.phase === 'recording' ? nextDownbeat(b) : 0;
      if (start >= TAKE_BEATS) return;
      const when = s.phase === 'recording' && start > 0 ? `Drums in on bar ${start / BEATS_PER_BAR + 1}.` : 'Drums are in.';
      patch((c) => ({ drumsStart: start, chat: [...c.chat, msg('band', when, 'add_instrument("drums")')] }));
    },
    removeDrums() { patch({ drumsStart: null }); },
    setHeadphones(on) { patch({ headphones: on }); },
    setBpm(bpm) {
      const s = stateRef.current;
      if (s.phase !== 'idle' || s.takeBeats > 0 || s.arming || !Number.isFinite(bpm)) return;
      patch({ bpm: Math.round(Math.min(MAX_BPM, Math.max(MIN_BPM, bpm))) });
    },
    clearMicError() { patch({ micError: null }); },
    inviteFriend() {
      if (stateRef.current.friend !== 'none') return;
      patch({ friend: 'calling', dockOpen: true });
      later(1800, () => {
        // Calling Sam starts a fresh project that Sam's band leads: drums, then keys, then the singer.
        engine.clear();
        beatRef.current = 0; setBeat(0);
        patch((c) => ({
          friend: 'joined', phase: 'idle', locked: false, key: null, transpose: 0, arming: false, takeBeats: 0, pitchFix: 'off', mix: freshMix(),
          drumsStart: 0, keysStart: BEATS_PER_BAR, introBeats: INTRO_BEATS,
          chat: [...c.chat,
            msg('band', 'Sam joined on keys. New project: Jingle Jam with Sam.', 'new_project("Jingle Jam with Sam")'),
            msg('band', 'Press record. Drums start, Sam comes in on keys, then you sing.', 'band_intro()')],
        }));
        later(900, () => say(msg('sam', 'Hey! I will play you in. Sing after my two bars.')));
      });
    },
    endCall() { patch((s) => ({ friend: 'none', keysStart: null, introBeats: 0, chat: [...s.chat, msg('band', 'Sam left the call.')] })); },
    fixPitch() {
      const s = stateRef.current;
      if (s.takeBeats <= 0 || s.pitchFix === 'working') return;
      if (s.pitchFix === 'on') { patch({ pitchFix: 'off' }); return; }
      patch((c) => ({ pitchFix: 'working', bottomTab: 'pitch', chat: [...c.chat, msg('band', 'Tuning your take.', 'pitch_fix("take_1")')] }));
      later(1600, () => patch((c) => ({ pitchFix: 'on', chat: [...c.chat, msg('band', 'Pitch fixed. Have a listen.')] })));
    },
    toggleMetronome() { patch((s) => ({ metronome: !s.metronome })); },
    toggleMute(id) { patch((s) => ({ mix: { ...s.mix, [id]: { ...s.mix[id], muted: !s.mix[id].muted } } })); },
    toggleSolo(id) { patch((s) => ({ mix: { ...s.mix, [id]: { ...s.mix[id], solo: !s.mix[id].solo } } })); },
    setVolume(id, v) { patch((s) => ({ mix: { ...s.mix, [id]: { ...s.mix[id], volume: v } } })); },
    setPan(id, v) { patch((s) => ({ mix: { ...s.mix, [id]: { ...s.mix[id], pan: v } } })); },
    setMaster(v) { patch({ master: v }); },
    sendChat(text) {
      const t = text.trim();
      if (!t) return;
      say(msg('me', t));
      if (stateRef.current.friend === 'joined') later(1000, () => say(msg('sam', SAM_REPLIES[msgSeq % SAM_REPLIES.length])));
    },
    toggleSidebar() { patch((s) => ({ sidebarOpen: !s.sidebarOpen })); },
    setView(v) { patch({ view: v }); },
    setBottomTab(t) { patch({ bottomTab: t }); },
    toggleDock() { patch((s) => ({ dockOpen: !s.dockOpen })); },
    updateSettings(p) { patch((s) => ({ settings: { ...s.settings, ...p } })); },
    newProject() {
      engine.clear();
      beatRef.current = 0; setBeat(0);
      patch((s) => ({
        phase: 'idle', locked: false, bpm: s.bpm ?? DEFAULT_BPM, key: null, transpose: 0, arming: false, micError: null, takeBeats: 0, drumsStart: null, keysStart: null, introBeats: 0, pitchFix: 'off', mix: freshMix(),
        chat: [msg('band', 'New project. Hit record and sing.')], friend: s.friend,
      }));
    },
  }), [patch, say, finishRecording]);

  const value = useMemo(() => ({ state, actions }), [state, actions]);
  return <JamCtx.Provider value={value}><BeatCtx.Provider value={beat}>{children}</BeatCtx.Provider></JamCtx.Provider>;
}

/** State and actions. Re-renders on state changes only, not on every clock frame. */
export function useJam(): { state: JamState; actions: JamActions } {
  const v = useContext(JamCtx);
  if (!v) throw new Error('useJam must be used inside JamProvider');
  return v;
}

/** The playhead in beats from the top of the take. Updates every animation frame while recording or playing. */
export const useBeat = (): number => useContext(BeatCtx);

/** How much of a track has been drawn so far, in beats: grows while recording, full once stopped. */
export function trackExtent(state: JamState, beat: number, id: TrackId): { start: number; end: number } | null {
  const end = state.phase === 'recording' ? Math.min(beat, TAKE_BEATS + state.introBeats) : state.takeBeats;
  const start = id === 'voice' ? 0 : id === 'drums' ? state.drumsStart : state.keysStart;
  // Nothing to draw during the count-in (negative beats) or before the track has come in.
  if (start === null || end <= start) return null;
  return { start, end };
}

/** Whether a track is in the project (has a row). Voice is always there. */
export function trackPresent(state: JamState, id: TrackId): boolean {
  if (id === 'voice') return true;
  if (id === 'drums') return state.drumsStart !== null;
  return state.friend === 'joined';
}

/** Whether a track would be heard, given mute and solo across all tracks. */
export function trackAudible(state: JamState, id: TrackId): boolean {
  const anySolo = (Object.keys(state.mix) as TrackId[]).some((t) => trackPresent(state, t) && state.mix[t].solo);
  return !state.mix[id].muted && (!anySolo || state.mix[id].solo);
}
