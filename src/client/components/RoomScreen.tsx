import React from 'react';
import {
  ArrowRight,
  Download,
  Gauge,
  Music,
  Music2,
  Sliders,
  Sparkles,
  Users,
} from 'lucide-react';
import { JINGLE_BELLS_SONG, formatKeyName } from '../../shared/songData.js';
import type { BandPart, RoomState } from '../../shared/types.js';

interface RoomScreenProps {
  room: RoomState;
  activePart: BandPart;
  memberName: string;
  onSelectPart: (part: BandPart) => void;
  onChangeName: (name: string) => void;
  onChangeBpm: (bpm: number) => void;
  onChangeKey: (semitones: number) => void;
  onJumpToRehearse: () => void;
}

const PART_OPTIONS: Array<{ id: BandPart; label: string; desc: string }> = [
  { id: 'alto', label: 'Alto', desc: 'Warm lower harmony' },
  { id: 'soprano', label: 'Soprano', desc: 'Lead chorus melody' },
  { id: 'keys', label: 'Keys', desc: 'Electric piano chords' },
  { id: 'guitar', label: 'Guitar', desc: 'Acoustic rhythm strum' },
  { id: 'drums', label: 'Drums', desc: 'Sleigh-bell groove' },
];

const BPM_PRESETS = [60, 80, 100, 120];

export const RoomScreen: React.FC<RoomScreenProps> = ({
  room,
  activePart,
  memberName,
  onSelectPart,
  onChangeName,
  onChangeBpm,
  onChangeKey,
  onJumpToRehearse,
}) => {
  return (
    <div className="room-grid">
      {/* Left Column: Song + Key/Tempo + Part Picker */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <section className="studio-card studio-card-gold song-hero" aria-label="Song information">
          <div className="card-header" style={{ marginBottom: 4 }}>
            <div>
              <span className="section-label">Active Rehearsal Chart</span>
              <h2 className="card-title">
                <Music2 size={20} color="#f5c451" />
                {JINGLE_BELLS_SONG.title}
              </h2>
              <p className="card-subtitle">
                {JINGLE_BELLS_SONG.composer} ({JINGLE_BELLS_SONG.year}) · {JINGLE_BELLS_SONG.totalBars} Bars · 4/4 Time
              </p>
            </div>
            <span className="badge badge-pd">Public Domain</span>
          </div>

          <div className="song-meta-row">
            <a
              className="song-download-link"
              href="/midi/jingle-bells-1857.mid"
              download="jingle-bells-1857.mid"
            >
              <Download size={14} />
              Download 1857 MIDI Chart
            </a>
            <span className="badge badge-sample">
              <Sparkles size={11} />3 Pre-Recorded Sample Stems Ready
            </span>
          </div>
        </section>

        <section className="studio-card" aria-label="Room Key and Tempo">
          <div className="card-header">
            <h3 className="card-title">
              <Sliders size={18} color="#f5c451" />
              Room Key &amp; Tempo
            </h3>
            <span className="card-subtitle" style={{ margin: 0 }}>
              Synced across Guide Track &amp; Band Mix
            </span>
          </div>

          <div className="control-grid">
            <div className="control-box">
              <div className="control-top">
                <span className="section-label" style={{ margin: 0 }}>
                  <Music size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                  Room Key
                </span>
                <span className="control-value">{formatKeyName(room.keySemitones)}</span>
              </div>
              <div className="stepper-row">
                <button
                  type="button"
                  className="btn-icon"
                  aria-label="Transpose key down"
                  onClick={() => onChangeKey(Math.max(-6, room.keySemitones - 1))}
                >
                  −
                </button>
                <input
                  type="range"
                  className="range-slider"
                  min={-6}
                  max={6}
                  step={1}
                  value={room.keySemitones}
                  aria-label="Room key transpose semitones"
                  onChange={(e) => onChangeKey(Number(e.target.value))}
                />
                <button
                  type="button"
                  className="btn-icon"
                  aria-label="Transpose key up"
                  onClick={() => onChangeKey(Math.min(6, room.keySemitones + 1))}
                >
                  +
                </button>
              </div>
              <div className="preset-chips">
                {[-3, -2, 0, 2, 4].map((st) => (
                  <button
                    key={st}
                    type="button"
                    className={`chip ${room.keySemitones === st ? 'active' : ''}`}
                    onClick={() => onChangeKey(st)}
                  >
                    {st === 0 ? 'C (0)' : st > 0 ? `+${st} st` : `${st} st`}
                  </button>
                ))}
              </div>
            </div>

            <div className="control-box">
              <div className="control-top">
                <span className="section-label" style={{ margin: 0 }}>
                  <Gauge size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                  Room Tempo
                </span>
                <span className="control-value">{room.bpm} BPM</span>
              </div>
              <div className="stepper-row">
                <button
                  type="button"
                  className="btn-icon"
                  aria-label="Decrease tempo by 5 BPM"
                  onClick={() => onChangeBpm(Math.max(40, room.bpm - 5))}
                >
                  −
                </button>
                <input
                  type="range"
                  className="range-slider"
                  min={40}
                  max={160}
                  step={1}
                  value={room.bpm}
                  aria-label="Room tempo BPM"
                  onChange={(e) => onChangeBpm(Number(e.target.value))}
                />
                <button
                  type="button"
                  className="btn-icon"
                  aria-label="Increase tempo by 5 BPM"
                  onClick={() => onChangeBpm(Math.min(160, room.bpm + 5))}
                >
                  +
                </button>
              </div>
              <div className="preset-chips">
                {BPM_PRESETS.map((bpm) => (
                  <button
                    key={bpm}
                    type="button"
                    className={`chip ${room.bpm === bpm ? 'active' : ''}`}
                    onClick={() => onChangeBpm(bpm)}
                  >
                    {bpm} BPM
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="studio-card" aria-label="Your Part and Name">
          <div className="card-header">
            <div>
              <h3 className="card-title">Your Part &amp; Band Seat</h3>
              <p className="card-subtitle">Pick what you are rehearsing tonight</p>
            </div>
          </div>

          <div style={{ marginBottom: 14 }}>
            <label htmlFor="member-name-input" className="section-label">
              Your Name
            </label>
            <input
              id="member-name-input"
              type="text"
              className="text-input"
              value={memberName}
              maxLength={32}
              onChange={(e) => onChangeName(e.target.value)}
              placeholder="Enter your name"
            />
          </div>

          <span className="section-label">Your Part</span>
          <div className="part-grid" role="radiogroup" aria-label="Select your band part">
            {PART_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={activePart === opt.id}
                className={`part-card ${activePart === opt.id ? 'selected' : ''}`}
                onClick={() => onSelectPart(opt.id)}
              >
                <span className="part-name">{opt.label}</span>
                <span className="part-desc">{opt.desc}</span>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Right Column: Band Roster + CTA */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <section className="studio-card" aria-label="Band Members">
          <div className="card-header">
            <div>
              <h3 className="card-title">
                <Users size={18} color="#f5c451" />
                Band Roster
              </h3>
              <p className="card-subtitle">
                Room <code style={{ fontFamily: 'var(--font-mono)', color: '#f5c451' }}>{room.id}</code> · {room.members.length} musicians
              </p>
            </div>
          </div>

          <div className="member-list">
            {room.members.map((member) => {
              const isYou = !member.isSample && (member.id === 'member-you' || member.name === memberName || member.name === 'You');
              const initial = (member.name || '?').slice(0, 1).toUpperCase();
              return (
                <div key={member.id} className={`member-row ${isYou ? 'is-you' : ''}`}>
                  <div className="member-info">
                    <div className="member-avatar" aria-hidden="true">
                      {initial}
                    </div>
                    <div>
                      <div className="member-name-row">
                        <span className="member-name">
                          {isYou ? memberName || member.name : member.name}
                        </span>
                        {isYou && <span className="badge badge-user-new">You</span>}
                        {member.isSample && <span className="badge badge-sample">SAMPLE</span>}
                      </div>
                      <div className="member-part">
                        Part: {isYou ? activePart : member.part}
                      </div>
                    </div>
                  </div>
                  <span className={`status-pill status-${member.status}`}>
                    {member.status}
                  </span>
                </div>
              );
            })}
          </div>

          <div style={{ marginTop: 18 }}>
            <button
              type="button"
              className="btn-primary"
              style={{ width: '100%' }}
              onClick={onJumpToRehearse}
            >
              Jump to Rehearse
              <ArrowRight size={18} />
            </button>
          </div>
        </section>

        <div className="notice-box">
          <Sparkles size={18} color="#f5c451" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong style={{ color: 'var(--text-primary)' }}>Hands-free Rehearsal Tip:</strong>{' '}
            Try saying or tapping{' '}
            <em>“I’m alto, slow it to 60 and loop the ‘jingle all the way’ bit”</em> in the Coach Noel dock below!
          </div>
        </div>
      </div>
    </div>
  );
};
