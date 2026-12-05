import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { Drum, Magnet, MoreVertical, Piano, Plus, Spline, X } from 'lucide-react';
import { Icon } from '../ui';
import { engine, wavePeak } from './engine';
import { useBeat, useJam, trackAudible, trackExtent, trackPresent } from './store';
import {
  BAR_W, BEATS_PER_BAR, chordsFor, ED_G, DRUM_GROOVE, LOCK_BEAT, MELODY, RULER_H, TAKE_BARS, TAKE_BEATS,
  TIMELINE_BARS, TRACKLIST_W, TRACK_H, TRACK_META, type TrackId,
} from './song';
import './tracks.css';

const IDS: TrackId[] = ['voice', 'drums', 'keys'];
const BEAT_W = BAR_W / BEATS_PER_BAR;
const takeW = (intro: number) => (TAKE_BEATS + intro) * BEAT_W;
const REG_H = TRACK_H - 16;
const TAB_H = 18;
const MID = TAB_H + (REG_H - TAB_H) / 2;
const REGION_NAME: Record<TrackId, string> = { voice: 'Take 1', drums: TRACK_META.drums.sub, keys: 'Ed, keys' };
const stripe = (c: string) => ({ '--c': c }) as CSSProperties;

/* ---------- left column ---------- */

function TrackIcon({ id }: { id: TrackId }) {
  const p = { size: 18, strokeWidth: 1.75 };
  return id === 'voice' ? <Icon name="mic" size={18} /> : id === 'drums' ? <Drum {...p} /> : <Piano {...p} />;
}

function PanKnob({ id }: { id: TrackId }) {
  const { state, actions } = useJam();
  const pan = state.mix[id].pan;
  const drag = useRef<{ x: number; p: number } | null>(null);
  return (
    <div className="lj-pan">
      <span>L</span>
      <div
        className="lj-pan-knob" role="slider" aria-label={`${TRACK_META[id].name} pan`} aria-valuemin={-1} aria-valuemax={1} aria-valuenow={pan}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, p: pan }; }}
        onPointerMove={(e) => { if (drag.current) actions.setPan(id, Math.max(-1, Math.min(1, drag.current.p + (e.clientX - drag.current.x) / 50))); }}
        onPointerUp={() => { drag.current = null; }}
        onDoubleClick={() => actions.setPan(id, 0)}
      >
        <i style={{ transform: `rotate(${pan * 135}deg)` }} />
      </div>
      <span>R</span>
    </div>
  );
}

function FxChip({ id }: { id: TrackId }) {
  const { state, actions } = useJam();
  if (id !== 'voice') return <button className="lj-chip" type="button"><Plus size={12} strokeWidth={1.75} /> Fx</button>;
  const pf = state.pitchFix;
  return (
    <button
      type="button" className={`lj-chip ${pf === 'on' ? 'on' : ''} ${pf === 'working' ? 'busy' : ''}`}
      disabled={state.takeBeats === 0} onClick={() => actions.fixPitch()}
    >
      {pf === 'on' ? <><Icon name="check" size={14} /> Pitch fixed</> : pf === 'working' ? 'Tuning' : <><Plus size={12} strokeWidth={1.75} /> Pitch fix</>}
    </button>
  );
}

function TrackHeader({ id, selected, onSelect }: { id: TrackId; selected: boolean; onSelect(): void }) {
  const { state, actions } = useJam();
  const meta = TRACK_META[id];
  const mix = state.mix[id];
  const audible = trackAudible(state, id);
  return (
    <div className={`lj-th lj-in ${selected ? 'sel' : ''} ${audible ? '' : 'dim'}`} style={stripe(meta.color)} onClick={onSelect}>
      <div className="lj-th-top">
        <span className="lj-th-icon"><TrackIcon id={id} /></span>
        <div className="lj-th-name">
          <b><span className="lj-th-no">{meta.no}</span> {meta.name}</b>
          <small>{meta.sub}</small>
        </div>
        {id === 'drums' ? (
          <button className="lj-rbtn flat" type="button" aria-label="Remove drums" title="Remove drums" onClick={(e) => { e.stopPropagation(); actions.removeDrums(); }}><X size={16} strokeWidth={1.75} /></button>
        ) : (
          <button className="lj-rbtn flat" type="button" aria-label="Track options"><MoreVertical size={16} strokeWidth={1.75} /></button>
        )}
      </div>
      <div className="lj-th-mid">
        <button type="button" className={`lj-ms m ${mix.muted ? 'on' : ''}`} aria-pressed={mix.muted} onClick={(e) => { e.stopPropagation(); actions.toggleMute(id); }}>M</button>
        <button type="button" className={`lj-ms s ${mix.solo ? 'on' : ''}`} aria-pressed={mix.solo} onClick={(e) => { e.stopPropagation(); actions.toggleSolo(id); }}>S</button>
        <FxChip id={id} />
      </div>
      <div className="lj-th-bot" onClick={(e) => e.stopPropagation()}>
        <input
          className="lj-vol" type="range" min={0} max={1} step={0.01} value={mix.volume} aria-label={`${meta.name} volume`}
          style={{ '--v': `${mix.volume * 100}%` } as CSSProperties}
          onChange={(e) => actions.setVolume(id, Number(e.target.value))}
        />
        <PanKnob id={id} />
      </div>
    </div>
  );
}

function AddTrack() {
  const { state, actions } = useJam();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', off);
    return () => document.removeEventListener('mousedown', off);
  }, [open]);
  return (
    <div className="lj-add" ref={ref}>
      <button type="button" className="lj-addbtn" onClick={() => setOpen((o) => !o)} aria-expanded={open}><Plus size={14} strokeWidth={1.75} /> Add track</button>
      {open && (
        <div className="lj-menu" role="menu">
          <button type="button" role="menuitem" disabled={state.drumsStart !== null} onClick={() => { actions.addDrums(); setOpen(false); }}>
            <Drum size={16} strokeWidth={1.75} /> Drums, join on the next bar
          </button>
          <button type="button" role="menuitem" disabled={state.friend !== 'none'} onClick={() => { actions.inviteFriend(); setOpen(false); }}>
            <Piano size={16} strokeWidth={1.75} /> Invite friend on keys
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------- timeline pieces ---------- */

function Ruler() {
  const { state } = useJam();
  const beat = useBeat();
  const intro = state.introBeats;
  const listening = state.phase === 'recording' && beat >= intro && !state.locked;
  return (
    <div className="lj-ruler" style={{ height: RULER_H }}>
      {Array.from({ length: TIMELINE_BARS }, (_, i) => <span key={i} className="lj-bar" style={{ left: i * BAR_W, width: BAR_W }}>{i + 1}</span>)}
      {intro > 0 && (
        <>
          <div className="lj-intro" style={{ width: intro * BEAT_W }}>Intro: drums, then Ed on keys</div>
          <div className="lj-enter" style={{ left: intro * BEAT_W }}>You sing</div>
        </>
      )}
      {listening && <div className="lj-listen" style={{ left: intro * BEAT_W, width: LOCK_BEAT * BEAT_W }}>Hearing your key</div>}
      {state.locked && state.key && (
        <div className="lj-flag" style={{ left: (LOCK_BEAT + intro) * BEAT_W }}>{state.key} major</div>
      )}
    </div>
  );
}

const VoiceWave = memo(function VoiceWave({ start, end, intro }: { start: number; end: number; intro: number }) {
  const d = useMemo(() => {
    const w = engine.wave();
    if (!w) return '';
    const step = 1 / 16; // 4 slices per 16th note
    const amp = (REG_H - TAB_H) / 2 - 6;
    let out = '';
    for (let t = start; t < end; t += step) {
      const p = wavePeak(w, t, Math.min(end, t + step));
      const h = Math.max(1, Math.min(1, p * 2.5) * amp);
      const x = (t + step / 2) * BEAT_W;
      out += `M${x.toFixed(1)} ${(MID - h).toFixed(1)}V${(MID + h).toFixed(1)}`;
    }
    return out;
  }, [start, end]);
  if (!d) return null;
  return <svg className="lj-art" width={takeW(intro)} height={REG_H}><path d={d} className="lj-wave" /></svg>;
});

const PitchLine = memo(function PitchLine({ intro }: { intro: number }) {
  const d = useMemo(() => {
    const y = (m: number) => MID - (m - 70) * 4;
    let s = '';
    let px = 0; let py = 0;
    MELODY.forEach((n, i) => {
      const x0 = (n.beat + intro) * BEAT_W; const x1 = (n.beat + n.dur + intro) * BEAT_W; const yy = y(n.midi);
      if (i === 0) s += `M${x0} ${yy}`;
      else { const mx = (px + x0) / 2; s += `C${mx} ${py} ${mx} ${yy} ${x0} ${yy}`; }
      s += `L${x1} ${yy}`; px = x1; py = yy;
    });
    return s;
  }, [intro]);
  return <svg className="lj-art" width={takeW(intro)} height={REG_H}><path d={d} className="lj-pitch" /></svg>;
});

const DrumHits = memo(function DrumHits({ intro }: { intro: number }) {
  const dots = useMemo(() => {
    const out: { x: number; y: number; k: string }[] = [];
    const rowH = (REG_H - TAB_H - 14) / DRUM_GROOVE.length;
    for (let b = 0; b < TAKE_BARS + intro / BEATS_PER_BAR; b++) {
      DRUM_GROOVE.forEach((row, r) => row.steps.forEach((on, s) => {
        if (on) out.push({ x: b * BAR_W + (s + 0.5) * (BAR_W / 16), y: TAB_H + 7 + (r + 0.5) * rowH, k: `${b}-${r}-${s}` });
      }));
    }
    return out;
  }, [intro]);
  return (
    <svg className="lj-art" width={takeW(intro)} height={REG_H}>
      {dots.map((d) => <rect key={d.k} className="lj-hit" x={d.x - 1.5} y={d.y - 1.5} width={3} height={3} rx={1.5} />)}
    </svg>
  );
});

const KeysRoll = memo(function KeysRoll({ transpose, intro, keysStart }: { transpose: number; intro: number; keysStart: number }) {
  const song = useMemo(() => chordsFor(transpose).map((c) => ({ ...c, name: ED_G.name, notes: ED_G.notes })), [transpose]);
  const ib = intro / BEATS_PER_BAR;
  // Intro bars where Ed comes in before the singer: G.
  const vamp = useMemo(() => {
    const out: typeof song = [];
    for (let b = Math.floor(keysStart / BEATS_PER_BAR); b < ib; b++) out.push({ ...song[0], bar: b - ib + 1 });
    return out;
  }, [song, ib, keysStart]);
  const chords = intro > 0 ? [...vamp, ...song] : song;
  const lo = 60; const hi = 79; const top = TAB_H + 10; const h = REG_H - top - 8;
  const ny = (m: number) => top + (1 - (m - lo) / (hi - lo)) * h;
  return (
    <svg className="lj-art" width={takeW(intro)} height={REG_H}>
      {chords.map((c) => (
        <g key={`${c.bar}-${c.at ?? 0}`}>
          <text className="lj-chord" x={(c.bar - 1 + ib) * BAR_W + (c.at ?? 0) * BEAT_W + 6} y={TAB_H + 9}>{c.name}</text>
          {c.notes.map((m) => <rect key={m} className="lj-note" x={(c.bar - 1 + ib) * BAR_W + (c.at ?? 0) * BEAT_W + 4} y={ny(m) - 2} width={(c.len ?? BEATS_PER_BAR) * BEAT_W - 8} height={4} rx={2} />)}
        </g>
      ))}
    </svg>
  );
});

function Region({ id }: { id: TrackId }) {
  const { state } = useJam();
  const beat = useBeat();
  const ext = trackExtent(state, beat, id);
  if (!ext) return null;
  const x0 = ext.start * BEAT_W;
  const vEnd = state.phase === 'recording' ? Math.round(ext.end * 8) / 8 : ext.end;
  const w = (ext.end - ext.start) * BEAT_W;
  const pf = id === 'voice' ? state.pitchFix : 'off';
  return (
    <div className={`lj-reg ${pf === 'working' ? 'shimmer' : ''}`} style={{ left: x0, width: w, ...stripe(TRACK_META[id].color) }}>
      <div className="lj-reg-art" style={{ left: -x0 }}>
        {id === 'voice' && <VoiceWave start={ext.start} end={vEnd} intro={state.introBeats} />}
        {id === 'voice' && pf === 'on' && <PitchLine intro={state.introBeats} />}
        {id === 'drums' && <DrumHits intro={state.introBeats} />}
        {id === 'keys' && <KeysRoll transpose={state.transpose} intro={state.introBeats} keysStart={state.keysStart ?? 0} />}
      </div>
      <span className="lj-reg-tab">{REGION_NAME[id]}</span>
      {pf === 'on' && <span className="lj-reg-tag"><Icon name="check" size={14} /> Pitch fixed</span>}
    </div>
  );
}

function Playhead({ scrollRef }: { scrollRef: RefObject<HTMLDivElement> }) {
  const { state } = useJam();
  const beat = useBeat();
  const x = Math.max(0, beat) * BEAT_W;
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const vx = TRACKLIST_W + x;
    if (vx > el.scrollLeft + el.clientWidth - 48) el.scrollLeft = vx - el.clientWidth + 160;
    else if (vx < el.scrollLeft + TRACKLIST_W) el.scrollLeft = Math.max(0, x - 40);
  }, [x, scrollRef]);
  return (
    <div className={`lj-ph ${state.phase === 'recording' ? 'rec' : ''}`} style={{ transform: `translateX(${x}px)` }}>
      <i className="lj-ph-handle" />
    </div>
  );
}

function Lane({ id, selected, onSelect }: { id: TrackId; selected: boolean; onSelect(): void }) {
  const { state, actions } = useJam();
  const empty = id === 'voice' && state.phase === 'idle' && state.takeBeats === 0;
  return (
    <div className={`lj-lane lj-in ${selected ? 'sel' : ''} ${trackAudible(state, id) ? '' : 'dim'}`} style={{ height: TRACK_H, ...stripe(TRACK_META[id].color) }} onClick={onSelect}>
      <Region id={id} />
      {empty && (
        <div className="lj-empty">
          <Icon name="mic" size={20} />
          {state.micError ? (
            <div>
              <b className="lj-err">{state.micError}</b>
              <button type="button" className="lj-ghost" onClick={(e) => { e.stopPropagation(); actions.record({ demo: true }); }}>Use the demo voice</button>
            </div>
          ) : state.introBeats > 0 ? (
            <div><b>Press record. Drums start, then Ed plays the keys</b><small>You sing from bar {state.introBeats / BEATS_PER_BAR + 1}</small></div>
          ) : (
            <div><b>Press record, then sing Jingle Bells</b><small>Follow the metronome</small></div>
          )}
        </div>
      )}
    </div>
  );
}

function MicWait() {
  const { state } = useJam();
  return state.arming ? <div className="lj-count"><span className="lj-count-cap">Waiting for the microphone</span></div> : null;
}

/* ---------- root ---------- */

export function Tracks() {
  const { state, actions } = useJam();
  const [selected, setSelected] = useState<TrackId>('voice');
  const scrollRef = useRef<HTMLDivElement>(null);
  const present = IDS.filter((id) => trackPresent(state, id));
  const drumsAbsent = state.drumsStart === null;
  const friendAbsent = state.friend !== 'joined';
  const beat = useBeat();
  return (
    <div className="lj-tk" ref={scrollRef} style={{ '--bar-w': `${BAR_W}px`, '--beat-w': `${BEAT_W}px`, '--tl-w': `${TRACKLIST_W}px` } as CSSProperties}>
      <div className="lj-tk-inner" style={{ minWidth: TRACKLIST_W + TIMELINE_BARS * BAR_W }}>
        <div className="lj-tk-list" style={{ width: TRACKLIST_W }}>
          <div className="lj-tk-head" style={{ height: RULER_H }}>
            <AddTrack />
            <button type="button" className="lj-rbtn" aria-label="Automation"><Spline size={14} strokeWidth={1.75} /></button>
            <button type="button" className="lj-rbtn" aria-label="Snap to grid"><Magnet size={14} strokeWidth={1.75} /></button>
          </div>
          {present.map((id) => <TrackHeader key={id} id={id} selected={selected === id} onSelect={() => setSelected(id)} />)}
          {(drumsAbsent || friendAbsent) && (
            <div className="lj-hints row">
              {drumsAbsent && (
                <button type="button" className={`lj-ghost ${state.phase === 'recording' && beat >= 0 ? 'lj-attn' : ''}`} onClick={() => actions.addDrums()}>
                  <Drum size={14} strokeWidth={1.75} /> Add drums
                </button>
              )}
              {friendAbsent && (
                <button type="button" className="lj-ghost" disabled={state.friend === 'calling'} onClick={() => actions.inviteFriend()}>
                  <Plus size={14} strokeWidth={1.75} /> {state.friend === 'calling' ? 'Calling Ed' : 'Invite friend'}
                </button>
              )}
            </div>
          )}
        </div>
        <div className="lj-tk-time" style={{ width: TIMELINE_BARS * BAR_W }}>
          <Ruler />
          {state.phase === 'recording' && !state.locked && <div className="lj-listen-wash" style={{ left: state.introBeats * BEAT_W, width: LOCK_BEAT * BEAT_W, top: RULER_H }} />}
          {present.map((id) => <Lane key={id} id={id} selected={selected === id} onSelect={() => setSelected(id)} />)}
          <div className="lj-tk-rest" />
          <MicWait />
          <Playhead scrollRef={scrollRef} />
        </div>
      </div>
    </div>
  );
}
