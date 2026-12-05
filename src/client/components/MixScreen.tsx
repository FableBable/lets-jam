import React, { useMemo, useState } from 'react';
import {
  Info,
  Layers,
  Play,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import { JINGLE_BELLS_SONG, formatKeyName, transposeChordName } from '../../shared/songData.js';
import type { PlaybackPosition, RoomState, TakeMetadata } from '../../shared/types.js';

interface MixScreenProps {
  room: RoomState;
  mixPos: PlaybackPosition;
  highlightedTakeId: string | null;
  volumes: Record<string, number>;
  onToggleMixPlay: (effectiveVolumes: Record<string, number>) => void;
  onChangeTrackVolume: (takeId: string, vol: number) => void;
  onApplyEffectiveVolumes: (effectiveVolumes: Record<string, number>) => void;
}

export const MixScreen: React.FC<MixScreenProps> = ({
  room,
  mixPos,
  highlightedTakeId,
  volumes,
  onToggleMixPlay,
  onChangeTrackVolume,
  onApplyEffectiveVolumes,
}) => {
  const [mutedIds, setMutedIds] = useState<Record<string, boolean>>({});
  const [soloIds, setSoloIds] = useState<Record<string, boolean>>({});

  const approvedTakes: TakeMetadata[] = useMemo(() => {
    const list = room.takes.filter((t) => t.approved);
    // Show user takes first (highlighted / newest), then sample stems
    return [...list].sort((a, b) => {
      if (a.isSample !== b.isSample) return a.isSample ? 1 : -1;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [room.takes]);

  const computeEffectiveVolumes = (
    nextVolumes: Record<string, number>,
    nextMuted: Record<string, boolean>,
    nextSolo: Record<string, boolean>,
  ): Record<string, number> => {
    const anySolo = approvedTakes.some((t) => nextSolo[t.id]);
    const result: Record<string, number> = {};
    for (const take of approvedTakes) {
      const base = nextVolumes[take.id] ?? 0.85;
      const isMuted = Boolean(nextMuted[take.id]);
      const isSolo = Boolean(nextSolo[take.id]);
      if (isMuted) {
        result[take.id] = 0;
      } else if (anySolo && !isSolo) {
        result[take.id] = 0;
      } else {
        result[take.id] = base;
      }
    }
    return result;
  };

  const handleSliderChange = (takeId: string, vol: number) => {
    const nextVolumes = { ...volumes, [takeId]: vol };
    onChangeTrackVolume(takeId, vol);
    const effective = computeEffectiveVolumes(nextVolumes, mutedIds, soloIds);
    onApplyEffectiveVolumes(effective);
  };

  const handleToggleMute = (takeId: string) => {
    const nextMuted = { ...mutedIds, [takeId]: !mutedIds[takeId] };
    setMutedIds(nextMuted);
    const effective = computeEffectiveVolumes(volumes, nextMuted, soloIds);
    onApplyEffectiveVolumes(effective);
  };

  const handleToggleSolo = (takeId: string) => {
    const nextSolo = { ...soloIds, [takeId]: !soloIds[takeId] };
    setSoloIds(nextSolo);
    const effective = computeEffectiveVolumes(volumes, mutedIds, nextSolo);
    onApplyEffectiveVolumes(effective);
  };

  const currentEffectiveVolumes = computeEffectiveVolumes(volumes, mutedIds, soloIds);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Master Mix Transport */}
      <section className="studio-card studio-card-gold" aria-label="Master Band Mix Transport">
        <div className="card-header">
          <div>
            <span className="section-label">Layered 8-Bar Band Mix</span>
            <h2 className="card-title">
              <Layers size={20} color="#f5c451" />
              Christmas Party Band Mix ({approvedTakes.length} tracks)
            </h2>
            <p className="card-subtitle">
              Locked at {room.bpm} BPM · {formatKeyName(room.keySemitones)} · Jingle Bells (1857)
            </p>
          </div>

          <button
            type="button"
            className={mixPos.isPlaying ? 'btn-primary' : 'btn-gold'}
            disabled={approvedTakes.length === 0}
            onClick={() => onToggleMixPlay(currentEffectiveVolumes)}
          >
            {mixPos.isPlaying ? <Square size={18} /> : <Play size={18} />}
            {mixPos.isPlaying ? 'Stop Band Mix' : 'Play Layered Mix'}
          </button>
        </div>

        <div className="mix-playhead-bar" aria-label="8-bar mix playhead">
          {JINGLE_BELLS_SONG.bars.map((b) => {
            const isActive = mixPos.isPlaying && mixPos.bar === b.bar;
            return (
              <div key={b.bar} className={`mix-bar-pip ${isActive ? 'active' : ''}`}>
                <div>Bar {b.bar}</div>
                <div style={{ fontSize: '0.68rem', opacity: 0.85 }}>
                  {transposeChordName(b.chord, room.keySemitones)}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="notice-box">
        <Info size={18} color="#f5c451" style={{ flexShrink: 0, marginTop: 2 }} />
        <div>
          <strong style={{ color: 'var(--text-primary)' }}>Transparent Sample Disclosure:</strong>{' '}
          Tracks marked <span className="badge badge-sample" style={{ padding: '1px 7px' }}>SAMPLE</span>{' '}
          are pre-recorded instrumental stems synthesized directly from the 1857 public-domain{' '}
          <em>Jingle Bells</em> score (never imitating real singers) and dynamically aligned to your room’s key and tempo.
        </div>
      </div>

      {/* Per-Track Mixer */}
      <section className="studio-card" aria-label="Approved Mix Tracks">
        <div className="card-header">
          <h3 className="card-title">Approved Stems &amp; Band Takes</h3>
          <span className="card-subtitle" style={{ margin: 0 }}>
            Adjust level, Mute (M), or Solo (S) live while playing
          </span>
        </div>

        <div className="mixer-tracks">
          {approvedTakes.map((take) => {
            const rawVol = volumes[take.id] ?? 0.85;
            const isMuted = Boolean(mutedIds[take.id]);
            const isSolo = Boolean(soloIds[take.id]);
            const isHighlighted = !take.isSample && (highlightedTakeId === take.id || true);

            return (
              <div
                key={take.id}
                className={`mixer-track ${isHighlighted && !take.isSample ? 'highlight-new' : ''}`}
              >
                <div className="mixer-track-top">
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '0.96rem' }}>{take.label}</strong>
                      {take.isSample ? (
                        <span className="badge badge-sample">SAMPLE</span>
                      ) : (
                        <span className="badge badge-user-new">
                          <Sparkles size={11} />
                          NEW · YOUR TAKE
                        </span>
                      )}
                      <span className="badge badge-pd" style={{ textTransform: 'capitalize' }}>
                        {take.part}
                      </span>
                      <span
                        style={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.74rem',
                          color: 'var(--text-muted)',
                        }}
                      >
                        Bars {take.startBar}–{take.endBar}
                      </span>
                    </div>
                    <p className="card-subtitle" style={{ margin: '3px 0 0', fontSize: '0.78rem' }}>
                      {take.isSample
                        ? take.sampleDescription ||
                          'Synthesized instrumental sample stem from the 1857 public-domain score.'
                        : `Recorded by ${take.memberName} at ${take.bpm} BPM (${formatKeyName(take.keySemitones)})`}
                    </p>
                  </div>
                </div>

                <div className="mixer-controls">
                  <button
                    type="button"
                    className={`btn-ms ${isMuted ? 'mute-on' : ''}`}
                    aria-pressed={isMuted}
                    aria-label={`Mute ${take.label}`}
                    onClick={() => handleToggleMute(take.id)}
                  >
                    M
                  </button>
                  <button
                    type="button"
                    className={`btn-ms ${isSolo ? 'solo-on' : ''}`}
                    aria-pressed={isSolo}
                    aria-label={`Solo ${take.label}`}
                    onClick={() => handleToggleSolo(take.id)}
                  >
                    S
                  </button>
                  <Volume2 size={16} color="var(--text-secondary)" />
                  <input
                    type="range"
                    className="range-slider"
                    min={0}
                    max={1}
                    step={0.01}
                    value={rawVol}
                    aria-label={`Volume for ${take.label}`}
                    onChange={(e) => handleSliderChange(take.id, Number(e.target.value))}
                  />
                  <span className="vol-readout">{Math.round(rawVol * 100)}%</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
