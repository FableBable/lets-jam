import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBeat, trackAudible, type JamState } from './store';
import { engine } from './engine';
import { CHORDS, TRACK_META, chordAtBeat, noteName } from './song';

const LOW = 48;
const HIGH = 72;
const BLACK_PC = new Set([1, 3, 6, 8, 10]);
const isBlack = (m: number) => BLACK_PC.has(m % 12);
const WHITES: number[] = [];
for (let m = LOW; m <= HIGH; m++) if (!isBlack(m)) WHITES.push(m);
const BLACKS: number[] = [];
for (let m = LOW; m <= HIGH; m++) if (isBlack(m)) BLACKS.push(m);
const W = 100 / WHITES.length;
const whiteIdx = (m: number) => WHITES.indexOf(m);

const WHITE_KEYS = ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'];
const BLACK_KEYS: Record<number, string> = { 49: 'w', 51: 'e', 54: 't', 56: 'y', 58: 'u', 61: 'o', 63: 'p' };
const KEY_TO_MIDI: Record<string, number> = {};
WHITE_KEYS.forEach((k, i) => { KEY_TO_MIDI[k] = WHITES[i]; });
Object.entries(BLACK_KEYS).forEach(([m, k]) => { KEY_TO_MIDI[k] = Number(m); });

interface KeyProps { midi: number; sounding: boolean; held: boolean; hint?: string; label?: string; onDown(m: number): void; onUp(m: number): void }

const Key = memo(function Key({ midi, sounding, held, hint, label, onDown, onUp }: KeyProps) {
  const black = isBlack(midi);
  const style = black
    ? { left: `${(whiteIdx(midi - 1) + 1) * W - W * 0.3}%`, width: `${W * 0.6}%` }
    : { left: `${whiteIdx(midi) * W}%`, width: `${W}%` };
  return (
    <div
      className={`lj-key ${black ? 'is-black' : 'is-white'} ${sounding ? 'is-sound' : ''} ${held ? 'is-held' : ''}`}
      style={style}
      onPointerDown={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); onDown(midi); }}
      onPointerUp={() => onUp(midi)}
      onPointerCancel={() => onUp(midi)}
    >
      {sounding && <span className="lj-key-note">{noteName(midi).replace(/\d/, '')}</span>}
      {hint && <span className="lj-key-hint">{hint.toUpperCase()}</span>}
      {label && <span className="lj-key-c">{label}</span>}
    </div>
  );
});

const EMPTY = new Set<number>();

function soundingSet(state: JamState, beat: number): Set<number> {
  const live = state.friend === 'joined' && state.keysStart !== null
    && (state.phase === 'recording' || state.phase === 'playing')
    && beat >= 0 && beat >= state.keysStart && trackAudible(state, 'keys');
  if (!live || beat % 2 >= 1.5) return EMPTY;
  const c = chordAtBeat(beat, state.transpose, state.introBeats);
  return c ? new Set(c.notes) : EMPTY;
}

/** Live chord name, re-renders per frame but is tiny. */
export function ChordName({ state }: { state: JamState }) {
  const beat = useBeat();
  const s = soundingSet(state, beat);
  const c = chordAtBeat(beat, state.transpose, state.introBeats);
  return <span className="lj-chord">{s.size > 0 && c ? c.name : ' '}</span>;
}

function useHeld() {
  const [held, setHeld] = useState<Set<number>>(new Set());
  const now = useRef(new Set<number>());
  const down = useCallback((m: number) => {
    if (now.current.has(m)) return;
    now.current.add(m);
    engine.pressKey(m);
    setHeld(new Set(now.current));
  }, []);
  const up = useCallback((m: number) => {
    if (!now.current.delete(m)) return;
    engine.releaseKey(m);
    setHeld(new Set(now.current));
  }, []);
  const keysDown = useRef(new Set<string>());
  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const m = KEY_TO_MIDI[e.key.toLowerCase()];
      if (m === undefined) return;
      keysDown.current.add(e.key.toLowerCase());
      down(m);
    };
    const ku = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const m = KEY_TO_MIDI[k];
      if (m === undefined) return;
      keysDown.current.delete(k);
      up(m);
    };
    const clear = () => [...now.current].forEach(up);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', clear);
    window.addEventListener('pointerup', clear);
    return () => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); window.removeEventListener('blur', clear); window.removeEventListener('pointerup', clear); };
  }, [down, up]);
  return { held, down, up };
}

function hintFor(m: number): string | undefined {
  const i = whiteIdx(m);
  if (!isBlack(m) && i >= 0 && i < WHITE_KEYS.length) return WHITE_KEYS[i];
  return BLACK_KEYS[m];
}

export function Piano({ state }: { state: JamState }) {
  const beat = useBeat();
  const lit = soundingSet(state, beat);
  const { held, down, up } = useHeld();
  const all = useMemo(() => [...WHITES, ...BLACKS], []);
  void CHORDS; void TRACK_META;
  return (
    <div className="lj-piano" style={{ ['--lj-keys' as string]: TRACK_META.keys.color }}>
      {all.map((m) => (
        <Key key={m} midi={m} sounding={lit.has(m)} held={held.has(m)} hint={hintFor(m)}
          label={m % 12 === 0 ? noteName(m) : undefined} onDown={down} onUp={up} />
      ))}
    </div>
  );
}
