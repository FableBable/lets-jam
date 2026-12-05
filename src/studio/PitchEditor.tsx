import { memo, useMemo } from 'react';
import { useBeat, type JamState } from './store';
import { MELODY, TAKE_BEATS, TRACK_META, noteName } from './song';

export const ROW_LO = 66;
export const ROW_HI = 75;
const ROWS = ROW_HI - ROW_LO + 1;
const ROW_H = 22;
const BLOB_H = 16;
const G_MAJOR = new Set([0, 2, 4, 6, 7, 9, 11]);
const pct = (b: number) => `${(b / TAKE_BEATS) * 100}%`;

export const offCount = (n: number) => MELODY.filter((m) => m.beat < n && Math.abs(m.cents) > 25).length;

const Grid = memo(function Grid({ transpose }: { transpose: number }) {
  const rows = [];
  for (let m = ROW_HI; m >= ROW_LO; m--) {
    rows.push(
      <div key={m} className={`lj-pr-row ${G_MAJOR.has(m % 12) ? 'is-scale' : ''}`} style={{ height: ROW_H }}>
        <span className="lj-pr-gutter">{noteName(m + transpose)}</span>
      </div>,
    );
  }
  const bars = [];
  for (let b = 0; b < TAKE_BEATS; b += 4) bars.push(<i key={b} className="lj-pr-bar" style={{ left: pct(b) }} />);
  return <><div className="lj-pr-rows">{rows}</div><div className="lj-pr-plot">{bars}</div></>;
});

const Notes = memo(function Notes({ visible, fix }: { visible: number; fix: JamState['pitchFix'] }) {
  const top = (midi: number) => (ROW_HI - midi) * ROW_H;
  return (
    <div className="lj-pr-plot lj-pr-notes">
      {MELODY.map((n, i) => {
        if (n.beat >= visible) return null;
        const bad = Math.abs(n.cents) > 25;
        const fixed = fix === 'on';
        const y = top(n.midi) + (ROW_H - BLOB_H) / 2 - (fixed ? 0 : (n.cents / 100) * ROW_H);
        const left = pct(n.beat);
        const width = `calc(${(n.dur / TAKE_BEATS) * 100}% - 3px)`;
        return (
          <div key={i}>
            <div className="lj-pr-target" style={{ left, width, top: top(n.midi) + 2, height: ROW_H - 4 }} />
            <div className={`lj-pr-blob ${fixed ? 'is-fixed' : bad ? 'is-off' : ''}`}
              style={{ left, width, top: y, height: BLOB_H, transitionDelay: fixed ? `${i * 22}ms` : '0ms', ['--lj-voice' as string]: TRACK_META.voice.color }}>
              <span>{n.lyric}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
});

function Playhead({ active, intro }: { active: boolean; intro: number }) {
  const beat = useBeat() - intro;
  if (!active || beat < 0) return null;
  return <div className="lj-pr-playhead" style={{ left: pct(Math.min(beat, TAKE_BEATS)) }} />;
}

function Live({ state }: { state: JamState }) {
  const beat = useBeat();
  const recording = state.phase === 'recording';
  const visible = Math.max(0, (recording ? beat : state.takeBeats) - state.introBeats);
  // Quantise so Notes only re-renders when a new note appears.
  const v = useMemo(() => { const n = MELODY.filter((m) => m.beat < visible).length; return n ? MELODY[n - 1].beat + 0.001 : 0; }, [visible]);
  return <Notes visible={v} fix={state.pitchFix} />;
}

export function PitchEditor({ state }: { state: JamState }) {
  const running = state.phase === 'recording' || state.phase === 'playing';
  return (
    <div className="lj-pr" style={{ height: ROWS * ROW_H }}>
      <Grid transpose={state.transpose} />
      <div className="lj-pr-plot lj-pr-over">
        <Live state={state} />
        {state.pitchFix === 'working' && <div className="lj-pr-scan" />}
        <Playhead active={running} intro={state.introBeats} />
      </div>
    </div>
  );
}
