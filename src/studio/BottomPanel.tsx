import { useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { Segmented } from '../ui';
import { useBeat, useJam, type BottomTab } from './store';
import { MELODY, TRACK_META } from './song';
import { Piano, ChordName } from './Piano';
import { PitchEditor, offCount } from './PitchEditor';
import { DrumGrid } from './DrumGrid';
import './bottompanel.css';

function KeysLabel() {
  const { state, actions } = useJam();
  const joined = state.friend === 'joined';
  if (!joined) {
    return (
      <div className="lj-bp-label">
        <div><b>Studio Grand</b><span className="lj-bp-sub">Invite a friend to play the chords</span></div>
        <button type="button" className="lj-bp-btn" disabled={state.friend === 'calling'} onClick={actions.inviteFriend}>
          {state.friend === 'calling' ? 'Calling' : 'Invite'}
        </button>
      </div>
    );
  }
  return (
    <div className="lj-bp-label">
      <span className="lj-live-dot" /><b>Sam is playing</b>
      <ChordName state={state} />
    </div>
  );
}

function PitchLabel() {
  const { state, actions } = useJam();
  const none = state.takeBeats === 0;
  const off = offCount(state.takeBeats);
  let status = <span className="lj-bp-sub">Record a take first</span>;
  if (!none) {
    if (state.pitchFix === 'working') status = <span className="lj-bp-sub">Tuning</span>;
    else if (state.pitchFix === 'on') status = <span className="lj-bp-ok">All notes in tune</span>;
    else status = <span className="lj-bp-sub">{off === 0 ? 'All notes in tune' : `Off pitch in ${off} notes`}</span>;
  }
  return (
    <div className="lj-bp-label">
      <div><b>Your take</b>{status}</div>
      <button type="button" className="lj-bp-btn is-primary" disabled={none || state.pitchFix === 'working'} onClick={actions.fixPitch}>
        {state.pitchFix === 'on' ? 'Undo fix' : 'Fix pitch'}
      </button>
    </div>
  );
}

export function BottomPanel() {
  const { state, actions } = useJam();
  const [octave, setOctave] = useState(3);
  const [sustain, setSustain] = useState(false);
  void useBeat; void MELODY; void TRACK_META;
  const tab = state.bottomTab;
  return (
    <section className="lj-bp" aria-label="Instrument panel">
      <header className="lj-bp-head">
        <Segmented<BottomTab> label="Instrument" value={tab} onPick={actions.setBottomTab}
          options={[['keys', 'Keys'], ['pitch', 'Pitch'], ['drums', 'Drums']]} />
        {tab === 'keys' && <KeysLabel />}
        {tab === 'pitch' && <PitchLabel />}
        <div className="lj-bp-spacer" />
        {tab === 'keys' && (
          <div className="lj-bp-ctrls">
            <div className="lj-bp-oct">
              <button type="button" aria-label="Octave down" onClick={() => setOctave((o) => Math.max(1, o - 1))}><Minus size={12} strokeWidth={1.75} /></button>
              <span>Octave {octave}</span>
              <button type="button" aria-label="Octave up" onClick={() => setOctave((o) => Math.min(6, o + 1))}><Plus size={12} strokeWidth={1.75} /></button>
            </div>
            <button type="button" className={`lj-bp-pill ${sustain ? 'is-on' : ''}`} aria-pressed={sustain} onClick={() => setSustain((s) => !s)}>Sustain</button>
          </div>
        )}
      </header>
      <div className="lj-bp-body">
        {tab === 'keys' && <Piano state={state} />}
        {tab === 'pitch' && <PitchEditor state={state} />}
        {tab === 'drums' && <DrumGrid state={state} />}
      </div>
    </section>
  );
}
