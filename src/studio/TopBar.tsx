import { useEffect, useRef, useState } from 'react';
import { Activity, Gauge, Headphones, LoaderCircle, Minus, Pause, Play, Plus, Repeat, SkipBack, Square, UserPlus, Volume2, WandSparkles, X } from 'lucide-react';
import { Icon } from '../ui';
import { useBeat, useJam } from './store';
import { BEATS_PER_BAR, DEFAULT_BPM, MAX_BPM, MIN_BPM, fmtTime } from './song';
import './topbar.css';

const SW = 1.75;

function Timer({ bpm }: { bpm: number }) {
  const beat = useBeat();
  const bar = Math.max(1, Math.floor(beat / BEATS_PER_BAR) + 1);
  return (
    <div className="lj-tb-timer">
      <span className="lj-tb-time">{fmtTime((Math.max(0, beat) * 60) / bpm)}</span>
      <span className="lj-tb-bar">{`Bar ${bar}`}</span>
    </div>
  );
}

function KeyHint({ show }: { show: boolean }) {
  const beat = useBeat();
  return <span className="lj-tb-val is-dim"><span className={show && beat >= 0 ? 'lj-tb-listen' : undefined}>{show && beat >= 0 ? 'Hearing' : 'Key'}</span></span>;
}

function BeatDots({ active }: { active: boolean }) {
  const beat = useBeat();
  const cur = ((Math.floor(beat) % BEATS_PER_BAR) + BEATS_PER_BAR) % BEATS_PER_BAR;
  return (
    <span className="lj-tb-beats" aria-hidden="true">
      {Array.from({ length: BEATS_PER_BAR }, (_, i) => (
        <span key={i} className={`lj-tb-beat${i === 0 ? ' is-down' : ''}${active && i === cur ? ' is-lit' : ''}`} />
      ))}
    </span>
  );
}

const dbText = (v: number) => {
  const db = v <= 0 ? -Infinity : -60 + (v / 0.8) * 60 * (v <= 0.8 ? 1 : 0) + (v > 0.8 ? ((v - 0.8) / 0.2) * 6 : 0);
  if (!isFinite(db) || db <= -60) return '-inf dB';
  return `${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`;
};

export function TopBar() {
  const { state, actions } = useJam();
  const { phase, takeBeats, locked, bpm, key, pitchFix, friend, master, metronome, arming, headphones, micError } = state;
  const tempo = bpm ?? DEFAULT_BPM;
  const tempoEditable = phase === 'idle' && takeBeats === 0 && !arming;
  const setTempo = (n: number) => actions.setBpm(Math.min(MAX_BPM, Math.max(MIN_BPM, n)));
  const recording = phase === 'recording';
  const playing = phase === 'playing';
  const canPlay = takeBeats > 0 || recording;

  // Replay the lock highlight each time the lock happens.
  const [flash, setFlash] = useState(false);
  const wasLocked = useRef(locked);
  useEffect(() => {
    if (locked && !wasLocked.current) {
      setFlash(true);
      const t = window.setTimeout(() => setFlash(false), 1800);
      wasLocked.current = true;
      return () => clearTimeout(t);
    }
    wasLocked.current = locked;
  }, [locked]);

  const togglePlay = () => { if (playing) actions.stop(); else if (canPlay && !recording) actions.play(); };
  const toggleRec = () => { if (arming) return; if (recording) actions.stop(); else actions.record(); };

  const toggleMetro = () => actions.toggleMetronome();
  const latest = useRef({ togglePlay, toggleRec, toggleMetro });
  latest.current = { togglePlay, toggleRec, toggleMetro };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'Space') { e.preventDefault(); latest.current.togglePlay(); }
      else if (e.key === 'r' || e.key === 'R') { e.preventDefault(); latest.current.toggleRec(); }
      else if (e.key === 'm' || e.key === 'M') { e.preventDefault(); latest.current.toggleMetro(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const status = recording ? 'Recording' : takeBeats === 0 ? 'Not recorded yet' : 'Take 1';

  return (
    <header className="lj-tb">
      <div className="lj-tb-pill lj-tb-title">
        <div className="lj-tb-seg lj-tb-name">
          <span className="lj-tb-h">Jingle Jam</span>
          <span className={`lj-tb-status${recording ? ' is-rec' : ''}`}>{status}</span>
        </div>
        <div className="lj-tb-seg lj-tb-optional">
          <button className="lj-tb-icon" disabled aria-label="Undo"><Icon name="undo" size={16} /></button>
          <button className="lj-tb-icon" disabled aria-label="Redo"><Icon name="redo" size={16} /></button>
        </div>
      </div>

      <div className="lj-tb-pill">
        <div className="lj-tb-seg"><Gauge size={16} strokeWidth={SW} className="lj-tb-muted" /></div>
        <div className="lj-tb-seg lj-tb-stack">
          <div className="lj-tb-tempo">
            {tempoEditable && <button className="lj-tb-step" onClick={() => setTempo(tempo - 2)} disabled={tempo <= MIN_BPM} aria-label="Slower"><Minus size={12} strokeWidth={SW} /></button>}
            <span className="lj-tb-val lj-tb-bpm" onWheel={tempoEditable ? (e) => setTempo(tempo + (e.deltaY < 0 ? 2 : -2)) : undefined}>{tempo}</span>
            {tempoEditable && <button className="lj-tb-step" onClick={() => setTempo(tempo + 2)} disabled={tempo >= MAX_BPM} aria-label="Faster"><Plus size={12} strokeWidth={SW} /></button>}
          </div>
          <span className="lj-tb-sub">bpm</span>
        </div>
        <div className="lj-tb-seg lj-tb-stack">
          <span className="lj-tb-val">4 / 4</span>
          <span className="lj-tb-sub">time</span>
        </div>
        <div className="lj-tb-seg lj-tb-metro">
          <button className={`lj-tb-icon${metronome ? ' is-on' : ''}`} onClick={toggleMetro} aria-pressed={metronome} aria-label={metronome ? 'Metronome on' : 'Metronome off'}>
            <Activity size={16} strokeWidth={SW} />
          </button>
          <BeatDots active={metronome && (recording || playing)} />
        </div>
        <div className={`lj-tb-seg lj-tb-stack${flash ? ' is-flash' : ''}`}>
          {locked && key ? <span className="lj-tb-val">{key} major</span> : <KeyHint show={recording} />}
          <span className="lj-tb-sub">key</span>
        </div>
      </div>

      <div className="lj-tb-pill lj-tb-transport">
        <div className="lj-tb-seg">
          <button className="lj-tb-icon" onClick={() => actions.rewind()} aria-label="Back to start"><SkipBack size={16} strokeWidth={SW} /></button>
          <button className="lj-tb-icon lj-tb-play" disabled={!canPlay || recording} onClick={togglePlay} aria-label={playing ? 'Stop' : 'Play'}>
            {playing ? <Pause size={18} strokeWidth={SW} /> : <Play size={18} strokeWidth={SW} />}
          </button>
          <button className={`lj-tb-icon lj-tb-rec${recording ? ' is-rec' : ''}${arming ? ' is-wait' : ''}`} onClick={toggleRec} disabled={arming} aria-label={arming ? 'Waiting for the microphone' : recording ? 'Stop recording' : 'Record'} title={arming ? 'Waiting for the microphone' : undefined}>
            {arming ? <LoaderCircle size={16} strokeWidth={SW} className="lj-tb-spin" /> : recording ? <Square size={14} strokeWidth={SW} fill="currentColor" /> : <span className="lj-tb-dot" />}
          </button>
          <button className="lj-tb-icon" aria-label="Loop" aria-pressed="false"><Repeat size={16} strokeWidth={SW} /></button>
        </div>
        <div className="lj-tb-seg"><Timer bpm={tempo} /></div>
      </div>

      <div className="lj-tb-pill">
        <div className="lj-tb-seg">
          <button
            className={`lj-tb-btn${pitchFix === 'on' ? ' is-on' : ''}`}
            disabled={takeBeats === 0 || pitchFix === 'working'}
            onClick={() => actions.fixPitch()}
          >
            {pitchFix === 'working' ? <LoaderCircle size={16} strokeWidth={SW} className="lj-tb-spin" />
              : pitchFix === 'on' ? <Icon name="check" size={16} className="lj-tb-ok" />
              : <WandSparkles size={16} strokeWidth={SW} />}
            {pitchFix === 'working' ? 'Tuning' : pitchFix === 'on' ? 'Pitch fixed' : 'Fix pitch'}
          </button>
        </div>
      </div>

      <div className="lj-tb-pill lj-tb-optional-pill">
        <div className="lj-tb-seg lj-tb-vol">
          <Volume2 size={16} strokeWidth={SW} className="lj-tb-muted" />
          <input type="range" min={0} max={1} step={0.01} value={master} onChange={(e) => actions.setMaster(Number(e.target.value))} aria-label="Master volume" style={{ ['--lj-fill' as string]: `${master * 100}%` }} />
          <span className="lj-tb-db lj-tb-optional">{dbText(master)}</span>
        </div>
        <div className="lj-tb-seg lj-tb-hp">
          <button className={`lj-tb-icon${headphones ? ' is-on' : ''}`} disabled={recording || arming} aria-pressed={headphones} aria-label="Headphones" title={headphones ? 'Headphones on: recording the raw mic' : 'I am wearing headphones'} onClick={() => actions.setHeadphones(!headphones)}>
            <Headphones size={16} strokeWidth={SW} />
          </button>
        </div>
      </div>

      <div className="lj-tb-right">
        <button className={`lj-tb-btn lj-tb-invite${friend === 'joined' ? ' is-joined' : ''}`} disabled={friend !== 'none'} onClick={() => actions.inviteFriend()}>
          {friend === 'joined' ? <span className="lj-tb-live" /> : <UserPlus size={16} strokeWidth={SW} />}
          {friend === 'calling' ? 'Calling' : friend === 'joined' ? 'Sam is here' : 'Invite friend'}
        </button>
        <span className="lj-tb-badge lj-tb-optional">Powered by Gemini Live</span>
      </div>
      {micError && takeBeats > 0 && (
        <div className="lj-tb-alert" role="alert">
          <span className="lj-tb-alert-msg">{micError}</span>
          <button className="lj-tb-btn lj-tb-alert-btn" onClick={() => actions.record({ demo: true })}>Use the demo voice</button>
          <button className="lj-tb-icon lj-tb-alert-x" onClick={() => actions.clearMicError()} aria-label="Dismiss"><X size={14} strokeWidth={SW} /></button>
        </div>
      )}
    </header>
  );
}
