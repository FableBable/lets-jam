import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Disc3,
  Mic,
  Minus,
  Play,
  Send,
  Sparkles,
  Square,
  Volume2,
  Wand2,
} from 'lucide-react';
import {
  JINGLE_BELLS_SONG,
  formatKeyName,
  midiToNoteName,
  transposeChordName,
} from '../../shared/songData.js';
import type {
  BandPart,
  BarReviewAgreement,
  PitchStatus,
  PlaybackPosition,
  RoomState,
  TakeMetadata,
} from '../../shared/types.js';
import type { LyriaStatus } from '../audio/lyriaClient.js';

interface RehearseScreenProps {
  room: RoomState;
  activePart: BandPart;
  playbackPos: PlaybackPosition;
  isRecording: boolean;
  countInBeat: number | null;
  recordingPhaseText: string | null;
  lyriaEnabled: boolean;
  lyriaStatus: LyriaStatus;
  lyriaVolume: number;
  selectedTakeId: string | null;
  reviewingTakeId: string | null;
  onSelectTake: (takeId: string) => void;
  onTogglePlay: () => void;
  onChangeBpm: (bpm: number) => void;
  onChangeKey: (semitones: number) => void;
  onLoopSection: (startBar: number | null, endBar: number | null) => void;
  onToggleLyria: () => void;
  onChangeLyriaVolume: (vol: number) => void;
  onStartRecord: () => void;
  onStopRecord: () => void;
  onReviewTake: (take: TakeMetadata) => void;
  onRequestApproveTake: (take: TakeMetadata) => void;
}

const LOOP_PILLS: Array<{ id: string; label: string; startBar: number | null; endBar: number | null }> = [
  { id: 'full', label: 'Full Chorus 1–8', startBar: null, endBar: null },
  { id: 'opening', label: 'Opening 1–4', startBar: 1, endBar: 4 },
  { id: 'jingle-way', label: '"Jingle all the way" 3–4', startBar: 3, endBar: 4 },
  { id: 'sleigh', label: '"One-horse sleigh" 5–8', startBar: 5, endBar: 8 },
];

function renderPitchStatusBadge(status: PitchStatus) {
  if (status === 'flat') {
    return (
      <span className="pitch-status-label">
        <ArrowDown size={13} /> Flat
      </span>
    );
  }
  if (status === 'sharp') {
    return (
      <span className="pitch-status-label">
        <ArrowUp size={13} /> Sharp
      </span>
    );
  }
  if (status === 'no-input') {
    return (
      <span className="pitch-status-label">
        <Minus size={13} /> Quiet
      </span>
    );
  }
  return (
    <span className="pitch-status-label">
      <Check size={13} /> On pitch
    </span>
  );
}

export const RehearseScreen: React.FC<RehearseScreenProps> = ({
  room,
  activePart,
  playbackPos,
  isRecording,
  countInBeat,
  recordingPhaseText,
  lyriaEnabled,
  lyriaStatus,
  lyriaVolume,
  selectedTakeId,
  reviewingTakeId,
  onSelectTake,
  onTogglePlay,
  onChangeBpm,
  onChangeKey,
  onLoopSection,
  onToggleLyria,
  onChangeLyriaVolume,
  onStartRecord,
  onStopRecord,
  onReviewTake,
  onRequestApproveTake,
}) => {
  const [expandedPitchBar, setExpandedPitchBar] = useState<number | null>(null);

  const rangeStart = room.loopStartBar ?? 1;
  const rangeEnd = room.loopEndBar ?? JINGLE_BELLS_SONG.totalBars;

  const userTakes = [...room.takes]
    .filter((t) => !t.isSample)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const activeTake: TakeMetadata | null =
    userTakes.find((t) => t.id === selectedTakeId) ?? userTakes[0] ?? null;

  const isLoopActive = (startBar: number | null, endBar: number | null) => {
    if (startBar === null && endBar === null) {
      return room.loopStartBar === null || (room.loopStartBar === 1 && room.loopEndBar === 8);
    }
    return room.loopStartBar === startBar && room.loopEndBar === endBar;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* 1. Guide Track Transport */}
      <section className="studio-card transport-bar" aria-label="Guide Track Transport">
        <div className="transport-top">
          <div className="transport-controls">
            <button
              type="button"
              className={playbackPos.isPlaying ? 'btn-primary' : 'btn-gold'}
              onClick={onTogglePlay}
              disabled={isRecording}
            >
              {playbackPos.isPlaying ? <Square size={17} /> : <Play size={17} />}
              {playbackPos.isPlaying ? 'Stop Guide' : 'Play Guide Track'}
            </button>

            <span className="badge badge-pd" style={{ textTransform: 'capitalize' }}>
              Part: {activePart}
            </span>

            {playbackPos.isPlaying && (
              <span className="badge badge-sample" style={{ fontFamily: 'var(--font-mono)' }}>
                Bar {playbackPos.bar} · Beat {Math.floor(playbackPos.beat) + 1}
              </span>
            )}
          </div>

          <div className="mini-stat-group">
            <div className="mini-control" aria-label="Tempo control">
              <button
                type="button"
                aria-label="Slower"
                onClick={() => onChangeBpm(Math.max(40, room.bpm - 5))}
              >
                −
              </button>
              <span style={{ fontFamily: 'var(--font-mono)', minWidth: 66, textAlign: 'center' }}>
                {room.bpm} BPM
              </span>
              <button
                type="button"
                aria-label="Faster"
                onClick={() => onChangeBpm(Math.min(160, room.bpm + 5))}
              >
                +
              </button>
            </div>

            <div className="mini-control" aria-label="Key control">
              <button
                type="button"
                aria-label="Key down"
                onClick={() => onChangeKey(Math.max(-6, room.keySemitones - 1))}
              >
                −
              </button>
              <span style={{ fontFamily: 'var(--font-mono)', minWidth: 96, textAlign: 'center' }}>
                {formatKeyName(room.keySemitones).replace(' Major', '')}
              </span>
              <button
                type="button"
                aria-label="Key up"
                onClick={() => onChangeKey(Math.min(6, room.keySemitones + 1))}
              >
                +
              </button>
            </div>
          </div>
        </div>

        <div>
          <span className="section-label">Loop Section</span>
          <div className="section-pills" role="group" aria-label="Loop section presets">
            {LOOP_PILLS.map((pill) => (
              <button
                key={pill.id}
                type="button"
                className={`section-pill ${isLoopActive(pill.startBar, pill.endBar) ? 'active' : ''}`}
                onClick={() => onLoopSection(pill.startBar, pill.endBar)}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        <div className="lyria-row">
          <button
            type="button"
            className="toggle-switch"
            role="switch"
            aria-checked={lyriaEnabled}
            onClick={onToggleLyria}
          >
            <span className={`switch-track ${lyriaEnabled ? 'on' : ''}`}>
              <span className="switch-thumb" />
            </span>
            <Sparkles size={15} color="#f5c451" />
            <span>Christmas Vibe Pad (Lyria)</span>
            {lyriaEnabled && (
              <span className="badge badge-pd" style={{ fontSize: '0.68rem' }}>
                {lyriaStatus}
              </span>
            )}
          </button>

          {lyriaEnabled && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 150 }}>
              <Volume2 size={15} color="var(--text-secondary)" />
              <input
                type="range"
                className="range-slider"
                min={0}
                max={0.6}
                step={0.02}
                value={lyriaVolume}
                aria-label="Lyria ambient pad volume"
                onChange={(e) => onChangeLyriaVolume(Number(e.target.value))}
              />
            </div>
          )}
        </div>
      </section>

      {/* 2. Scrolling Lyrics & Chords 8-Bar Timeline */}
      <section className="studio-card" aria-label="Lyrics and Chords Timeline">
        <div className="card-header">
          <div>
            <h3 className="card-title">8-Bar Rehearsal Timeline</h3>
            <p className="card-subtitle">
              Transposed to {formatKeyName(room.keySemitones)} · Target notes for{' '}
              <strong style={{ color: 'var(--gold-bright)', textTransform: 'capitalize' }}>
                {activePart}
              </strong>{' '}
              · Active range: Bars {rangeStart}–{rangeEnd}
            </p>
          </div>
        </div>

        <div className="bars-grid">
          {JINGLE_BELLS_SONG.bars.map((barDef) => {
            const inLoop = barDef.bar >= rangeStart && barDef.bar <= rangeEnd;
            const isCurrentBar = (playbackPos.isPlaying || isRecording) && playbackPos.bar === barDef.bar;
            const activeBeatIdx = isCurrentBar ? Math.floor(playbackPos.beat) : -1;
            const transposedChord = transposeChordName(barDef.chord, room.keySemitones);

            const partNotes =
              activePart === 'drums'
                ? []
                : JINGLE_BELLS_SONG.parts[activePart].filter((n) => n.bar === barDef.bar);

            const uniqueNotes = partNotes.map((n) => midiToNoteName(n.midi + room.keySemitones));

            return (
              <div
                key={barDef.bar}
                className={`bar-card ${inLoop ? 'in-loop' : 'outside-loop'} ${isCurrentBar ? 'active-playhead' : ''}`}
                onClick={() => onLoopSection(barDef.bar, barDef.bar)}
                title={`Click to loop Bar ${barDef.bar}`}
              >
                <div className="bar-card-top">
                  <span className="bar-num">BAR {barDef.bar}</span>
                  <span className="bar-chord">{transposedChord}</span>
                </div>

                <div className="bar-lyrics">{barDef.lyrics}</div>

                <div className="bar-notes">
                  {activePart === 'drums' ? (
                    <span className="note-tag">Sleigh 4/4</span>
                  ) : (
                    uniqueNotes.slice(0, 5).map((note, idx) => (
                      <span key={`${barDef.bar}-${idx}`} className="note-tag">
                        {note}
                      </span>
                    ))
                  )}
                </div>

                <div className="beat-dots" aria-hidden="true">
                  {[0, 1, 2, 3].map((bIdx) => (
                    <div
                      key={bIdx}
                      className={`beat-dot ${
                        activeBeatIdx === bIdx ? (isRecording ? 'lit-rec' : 'lit') : ''
                      }`}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. Big Mic / Record Take Control */}
      <section className="record-hero" aria-label="Record Take">
        {countInBeat !== null ? (
          <>
            <div className="countin-bubble" role="status" aria-live="assertive">
              {countInBeat}
            </div>
            <div style={{ fontWeight: 700, fontSize: '0.96rem', color: 'var(--gold-bright)' }}>
              Get ready on {activePart.toUpperCase()} — recording Bars {rangeStart}–{rangeEnd}...
            </div>
          </>
        ) : (
          <>
            <button
              type="button"
              className={`record-btn-big ${isRecording ? 'recording' : ''}`}
              onClick={isRecording ? onStopRecord : onStartRecord}
            >
              {isRecording ? <Square size={20} /> : <Mic size={22} />}
              {isRecording
                ? 'Stop Recording Take'
                : `Record My ${activePart.charAt(0).toUpperCase() + activePart.slice(1)} Take (Bars ${rangeStart}–${rangeEnd})`}
            </button>
            <div className="card-subtitle" style={{ margin: 0 }}>
              {recordingPhaseText ??
                `Includes 4-beat count-in at ${room.bpm} BPM, browser pitch analysis & Coach Noel review.`}
            </div>
          </>
        )}
      </section>

      {/* 4. Per-Bar Pitch & Timing Strip */}
      {activeTake && (
        <section className="studio-card studio-card-gold" aria-label="Pitch and Timing Review">
          <div className="card-header">
            <div>
              <h3 className="card-title">
                <Wand2 size={18} color="#f5c451" />
                Pitch &amp; Timing Strip — {activeTake.label}
              </h3>
              <p className="card-subtitle">
                Dual-agreement verified: pitch flags appear only when browser Hz detector &amp; Gemini audio review agree.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-secondary"
                disabled={reviewingTakeId === activeTake.id}
                onClick={() => onReviewTake(activeTake)}
              >
                {reviewingTakeId === activeTake.id ? 'Reviewing...' : 'Re-run Coach Review'}
              </button>
              {!activeTake.approved && (
                <button
                  type="button"
                  className="btn-gold"
                  onClick={() => onRequestApproveTake(activeTake)}
                >
                  <Send size={15} />
                  Send to Band Mix...
                </button>
              )}
            </div>
          </div>

          {activeTake.review ? (
            <>
              <div className="coach-quote-banner">
                <div className="coach-avatar" aria-hidden="true">
                  <Sparkles size={18} />
                </div>
                <div>
                  <p className="coach-quote-text">“{activeTake.review.coachSummary}”</p>
                  {activeTake.review.timingFeedback && (
                    <p className="coach-timing-note">
                      Timing: {activeTake.review.timingFeedback} · Model: {activeTake.review.modelUsed}
                    </p>
                  )}
                </div>
              </div>

              <div className="pitch-strip">
                {activeTake.review.bars.map((barReview: BarReviewAgreement) => {
                  const browserMetric = activeTake.browserPitch?.bars.find((b) => b.bar === barReview.bar);
                  const isExpanded = expandedPitchBar === barReview.bar;
                  const centsText =
                    barReview.agreedStatus === 'no-input'
                      ? 'no signal'
                      : `${barReview.centsOffset >= 0 ? '+' : ''}${Math.round(barReview.centsOffset)}¢`;

                  return (
                    <button
                      key={barReview.bar}
                      type="button"
                      className={`pitch-bar-cell status-${barReview.agreedStatus}`}
                      onClick={() => setExpandedPitchBar(isExpanded ? null : barReview.bar)}
                      title={`Bar ${barReview.bar}: Browser=${barReview.browserStatus} (${centsText}), Gemini=${barReview.geminiStatus}, Agreed=${barReview.agreedStatus}`}
                    >
                      <div className="pitch-bar-head">
                        <span>Bar {barReview.bar}</span>
                        {renderPitchStatusBadge(barReview.agreedStatus)}
                      </div>
                      <div className="pitch-bar-lyric">{barReview.lyric}</div>
                      <div className="pitch-bar-detail">
                        {centsText} · {barReview.browserStatus === barReview.geminiStatus ? 'Agreed' : 'Checked'}
                      </div>
                      {isExpanded && (
                        <div
                          style={{
                            marginTop: 4,
                            paddingTop: 4,
                            borderTop: '1px solid rgba(255,255,255,0.1)',
                            fontSize: '0.68rem',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <div>Browser: {barReview.browserStatus} ({centsText})</div>
                          <div>Gemini: {barReview.geminiStatus}</div>
                          {browserMetric?.expectedNote && (
                            <div>
                              Target: {browserMetric.expectedNote}
                              {browserMetric.expectedHz ? ` (${Math.round(browserMetric.expectedHz)}Hz)` : ''}
                            </div>
                          )}
                          {browserMetric?.detectedHz && (
                            <div>Detected: {Math.round(browserMetric.detectedHz)}Hz</div>
                          )}
                          {barReview.timingNote && <div>Note: {barReview.timingNote}</div>}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </>
          ) : activeTake.browserPitch ? (
            <div className="pitch-strip">
              {activeTake.browserPitch.bars.map((b) => (
                <div key={b.bar} className={`pitch-bar-cell status-${b.status}`} style={{ cursor: 'default' }}>
                  <div className="pitch-bar-head">
                    <span>Bar {b.bar}</span>
                    {renderPitchStatusBadge(b.status)}
                  </div>
                  <div className="pitch-bar-lyric">{b.lyric}</div>
                  <div className="pitch-bar-detail">
                    Browser preview ({Math.round(b.centsOffset)}¢) — awaiting Coach review
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="card-subtitle">Tap “Re-run Coach Review” to analyze this take.</p>
          )}
        </section>
      )}

      {/* 5. Recent Takes List */}
      <section className="studio-card" aria-label="Recent Takes">
        <div className="card-header">
          <div>
            <h3 className="card-title">
              <Disc3 size={18} color="#f5c451" />
              Your Recent Takes ({userTakes.length})
            </h3>
            <p className="card-subtitle">
              All takes stay private in rehearsal until you explicitly approve them for the Band Mix.
            </p>
          </div>
        </div>

        {userTakes.length === 0 ? (
          <p className="card-subtitle" style={{ margin: 0 }}>
            No takes recorded yet. Hit the red <strong>Record</strong> button above or tell Coach Noel{' '}
            <em>“Record my take”</em>!
          </p>
        ) : (
          <div className="takes-list">
            {userTakes.map((take) => (
              <div
                key={take.id}
                className={`take-item ${activeTake?.id === take.id ? 'selected' : ''}`}
              >
                <div className="take-item-top">
                  <div className="take-title-row">
                    <button
                      type="button"
                      className="chip active"
                      onClick={() => onSelectTake(take.id)}
                    >
                      {take.label}
                    </button>
                    <span className="badge badge-pd">
                      Bars {take.startBar}–{take.endBar}
                    </span>
                    <span className="badge badge-sample">{take.bpm} BPM</span>
                    {take.approved ? (
                      <span className="badge badge-user-new">In Band Mix</span>
                    ) : (
                      <span className="status-pill status-rehearsing">Private Draft</span>
                    )}
                  </div>

                  <div className="take-actions">
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={reviewingTakeId === take.id}
                      onClick={() => {
                        onSelectTake(take.id);
                        onReviewTake(take);
                      }}
                    >
                      {reviewingTakeId === take.id ? 'Reviewing...' : 'Review'}
                    </button>
                    {!take.approved && (
                      <button
                        type="button"
                        className="btn-gold"
                        style={{ minHeight: 38, padding: '6px 14px', fontSize: '0.82rem' }}
                        onClick={() => onRequestApproveTake(take)}
                      >
                        <Send size={14} />
                        Send to Band Mix...
                      </button>
                    )}
                  </div>
                </div>

                <audio
                  controls
                  preload="metadata"
                  src={take.audioUrl}
                  className="audio-preview"
                  aria-label={`Play ${take.label}`}
                />
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
