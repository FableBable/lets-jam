import { Monogram, Icon } from '../ui';
import { useBeat, useJam, trackAudible } from './store';
import { chordAtBeat, ED_G, TRACK_META } from './song';
import { Music } from 'lucide-react';

const WHITE_KEYS = 14;
const KEY_X0 = 30;
const KEY_W = 18;
// White keys that light up on a press (a G chord shape).
const LIT = [4, 6, 8];

function Scene({ pressed, sounding }: { pressed: boolean; sounding: boolean }) {
  return (
    <svg className={`lj-scene${pressed ? ' is-pressed' : ''}${sounding ? ' is-sounding' : ''}`} viewBox="0 0 312 195" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect className="lj-scene__wall" width="312" height="195" />
      <circle className="lj-scene__glow" cx="70" cy="50" r="90" />
      <rect className="lj-scene__shelf" x="228" y="34" width="56" height="5" rx="2" />
      <rect className="lj-scene__plant" x="240" y="18" width="10" height="16" rx="3" />
      <rect className="lj-scene__plant lj-scene__plant--b" x="258" y="22" width="14" height="12" rx="3" />
      <g className="lj-scene__body">
        <path className="lj-scene__shirt" d="M72 195 C72 140 100 118 156 116 C212 118 240 140 240 195 Z" />
        <rect className="lj-scene__skin" x="145" y="100" width="22" height="22" rx="8" />
        <path className="lj-scene__collar" d="M142 118 Q156 130 170 118" />
        <g className="lj-scene__head">
          <circle className="lj-scene__skin" cx="124" cy="82" r="7" />
          <circle className="lj-scene__skin" cx="188" cy="82" r="7" />
          <ellipse className="lj-scene__skin" cx="156" cy="80" rx="32" ry="34" />
          <path className="lj-scene__beard" d="M126 86 C128 108 142 116 156 116 C170 116 184 108 186 86 C180 96 172 94 166 93 Q156 89 146 93 C140 94 132 96 126 86 Z" />
          <path className="lj-scene__hair" d="M123 80 C116 62 122 48 132 46 C130 38 142 34 148 40 C152 30 168 32 170 40 C180 32 192 44 186 52 C196 56 194 70 189 80 C186 68 182 62 176 60 C170 66 160 58 154 62 C146 68 140 56 134 64 C128 68 126 72 123 80 Z" />
          <path className="lj-scene__brow" d="M135 71 Q142 67 149 71 M163 71 Q170 67 177 71" />
          <circle className="lj-scene__eye" cx="142" cy="81" r="3.2" />
          <circle className="lj-scene__eye" cx="170" cy="81" r="3.2" />
          <circle className="lj-scene__shine" cx="143.2" cy="79.8" r="1" />
          <circle className="lj-scene__shine" cx="171.2" cy="79.8" r="1" />
          <path className="lj-scene__glasses" d="M131 76 h22 v8 a6 6 0 0 1 -6 6 h-10 a6 6 0 0 1 -6 -6 Z M159 76 h22 v8 a6 6 0 0 1 -6 6 h-10 a6 6 0 0 1 -6 -6 Z M153 79 Q156 77 159 79 M131 79 L125 78 M181 79 L187 78" />
          <ellipse className="lj-scene__cheek" cx="134" cy="93" rx="5" ry="3" />
          <ellipse className="lj-scene__cheek" cx="178" cy="93" rx="5" ry="3" />
          <path className="lj-scene__smile" d="M144 96 Q156 99 168 96 Q165 108 156 108 Q147 108 144 96 Z" />
        </g>
        <g className="lj-scene__arm lj-scene__arm--l">
          <path className="lj-scene__sleeve" d="M92 132 C80 150 90 168 118 166 L124 152 C108 154 104 146 108 136 Z" />
          <ellipse className="lj-scene__skin" cx="126" cy="162" rx="12" ry="8" />
        </g>
        <g className="lj-scene__arm lj-scene__arm--r">
          <path className="lj-scene__sleeve" d="M220 132 C232 150 222 168 194 166 L188 152 C204 154 208 146 204 136 Z" />
          <ellipse className="lj-scene__skin" cx="186" cy="162" rx="12" ry="8" />
        </g>
      </g>
      <rect className="lj-scene__deck" x="20" y="164" width="272" height="31" rx="4" />
      {Array.from({ length: WHITE_KEYS }, (_, i) => (
        <rect key={i} className={`lj-scene__key${LIT.includes(i) ? ' is-lit' : ''}`} x={KEY_X0 + i * KEY_W - 8} y="167" width={KEY_W - 1.5} height="28" rx="2" />
      ))}
      {Array.from({ length: WHITE_KEYS - 1 }, (_, i) => (i % 7 === 2 || i % 7 === 6) ? null : (
        <rect key={i} className="lj-scene__black" x={KEY_X0 + (i + 1) * KEY_W - 8 - 5} y="167" width="10" height="17" rx="1.5" />
      ))}
    </svg>
  );
}

/** Reads the playhead so only this small subtree re-renders every frame. */
function LiveLayer() {
  const beat = useBeat();
  const { state } = useJam();
  const playing = state.phase === 'recording' || state.phase === 'playing';
  const sounding = state.keysStart !== null && playing && beat >= state.keysStart && trackAudible(state, 'keys');
  const pressed = sounding && beat % 2 < 0.35;
  const chord = sounding && chordAtBeat(beat, state.transpose, state.introBeats) ? ED_G : null;
  const inIntro = playing && state.introBeats > 0 && beat < state.introBeats;
  return (
    <>
      <Scene pressed={pressed} sounding={sounding} />
      <div className="lj-vid__name">
        <Music size={12} strokeWidth={1.75} />
        <span>Ed</span>
        <span className="lj-vid__chord">Cartoon · Simulated</span>
        {inIntro && <span className="lj-vid__chord">Intro · you're in on bar {Math.floor(state.introBeats / 4) + 1}</span>}
        {chord && <span className="lj-vid__chord">playing {chord.name}</span>}
      </div>
      <div className={`lj-vid__meter${sounding ? ' is-on' : ''}`} aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => <i key={i} style={{ animationDelay: `${i * 90}ms` }} />)}
      </div>
    </>
  );
}

export function FriendVideo({ camOn }: { camOn: boolean }) {
  const { state } = useJam();
  const recording = state.phase === 'recording';
  return (
    <div className="lj-vid">
      <LiveLayer />
      <span className="lj-vid__live"><i />Live</span>
      <span className="lj-vid__sim">Simulated</span>
      <div className="lj-vid__self" style={{ ['--keys' as string]: TRACK_META.keys.color }}>
        {camOn ? <Monogram id="you" name="You" size={22} /> : <Icon name="user" size={16} />}
        <span className={`lj-vid__selfmic${recording ? ' is-rec' : ''}`}><Icon name="mic" size={11} /></span>
        <span className="lj-vid__selflabel">You</span>
      </div>
    </div>
  );
}
