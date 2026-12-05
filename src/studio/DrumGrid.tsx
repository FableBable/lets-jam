import { memo } from 'react';
import { useBeat, useJam, type JamState } from './store';
import { DEFAULT_BPM, DRUM_GROOVE, TRACK_META } from './song';

const Cells = memo(function Cells({ step }: { step: number }) {
  return (
    <>
      {DRUM_GROOVE.map((lane) => (
        <div className="lj-dg-lane" key={lane.lane}>
          <span className="lj-dg-name">{lane.lane}</span>
          <div className="lj-dg-steps">
            {lane.steps.map((on, i) => (
              <i key={i} className={`lj-dg-cell ${on ? 'is-on' : ''} ${i % 4 === 0 ? 'is-beat' : ''} ${step === i ? 'is-cur' : ''} ${on && step === i ? 'is-hit' : ''}`} />
            ))}
          </div>
        </div>
      ))}
    </>
  );
});

export function DrumGrid({ state }: { state: JamState }) {
  const beat = useBeat();
  const { actions } = useJam();
  const has = state.drumsStart !== null;
  const live = has && (state.phase === 'recording' || state.phase === 'playing') && beat >= 0 && beat >= (state.drumsStart ?? 0);
  const step = live ? Math.floor((beat % 4) * 4) : -1;
  return (
    <div className="lj-dg" style={{ ['--lj-drums' as string]: TRACK_META.drums.color }}>
      <div className="lj-dg-head">
        <b>Sleigh shuffle</b>
        <span className="lj-bp-sub">{has ? `Playing at ${state.bpm ?? DEFAULT_BPM} bpm` : 'Not in the song yet'}</span>
        <span className="lj-bp-spacer" />
        {has
          ? <button type="button" className="lj-bp-btn" onClick={() => actions.removeDrums()}>Remove</button>
          : <button type="button" className="lj-bp-btn is-primary" onClick={() => actions.addDrums()}>Add drums</button>}
      </div>
      <Cells step={step} />
    </div>
  );
}
