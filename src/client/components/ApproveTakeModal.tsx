import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Minus,
  ShieldCheck,
  X,
} from 'lucide-react';
import { formatKeyName } from '../../shared/songData.js';
import type { PitchStatus, TakeMetadata } from '../../shared/types.js';

interface ApproveTakeModalProps {
  take: TakeMetadata | null;
  isSubmitting: boolean;
  onCancel: () => void;
  onConfirmApprove: (takeId: string) => void;
}

function renderStatusPill(status: PitchStatus) {
  if (status === 'flat') {
    return (
      <span className="pitch-status-label" style={{ color: '#7dd3fc' }}>
        <ArrowDown size={12} /> Flat
      </span>
    );
  }
  if (status === 'sharp') {
    return (
      <span className="pitch-status-label" style={{ color: '#fda4af' }}>
        <ArrowUp size={12} /> Sharp
      </span>
    );
  }
  if (status === 'no-input') {
    return (
      <span className="pitch-status-label" style={{ color: 'var(--text-muted)' }}>
        <Minus size={12} /> Quiet
      </span>
    );
  }
  return (
    <span className="pitch-status-label" style={{ color: '#6ee7b7' }}>
      <Check size={12} /> On pitch
    </span>
  );
}

export const ApproveTakeModal: React.FC<ApproveTakeModalProps> = ({
  take,
  isSubmitting,
  onCancel,
  onConfirmApprove,
}) => {
  if (!take) return null;

  const reviewBars = take.review?.bars ?? [];

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="approve-take-title"
    >
      <div className="approve-modal">
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <span className="section-label" style={{ marginBottom: 4 }}>
              Explicit Approval Required
            </span>
            <h2 id="approve-take-title" className="approve-modal-title">
              Send your &ldquo;{take.label}&rdquo; to the band mix?
            </h2>
          </div>
          <button
            type="button"
            className="btn-icon"
            onClick={onCancel}
            aria-label="Close approval dialog"
          >
            <X size={17} />
          </button>
        </div>

        <div className="approve-safety-note">
          <ShieldCheck size={18} style={{ flexShrink: 0, marginTop: 1 }} />
          <div>
            Nothing is shared with the band automatically. Listen back below and tap{' '}
            <strong>Approve &amp; Send to Band Mix</strong> when you are happy with this take.
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <span className="badge badge-pd" style={{ textTransform: 'capitalize' }}>
            Part: {take.part}
          </span>
          <span className="badge badge-sample">
            Bars {take.startBar}–{take.endBar}
          </span>
          <span className="badge badge-sample">{take.bpm} BPM</span>
          <span className="badge badge-sample">{formatKeyName(take.keySemitones)}</span>
        </div>

        <div>
          <span className="section-label">Preview Your Take</span>
          <audio
            controls
            preload="metadata"
            src={take.audioUrl}
            className="audio-preview"
            aria-label={`Preview audio for ${take.label}`}
          />
        </div>

        {take.review && (
          <div>
            <span className="section-label">Pitch Strip Summary</span>
            <div className="pitch-strip" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(105px, 1fr))' }}>
              {reviewBars.map((b) => (
                <div key={b.bar} className={`pitch-bar-cell status-${b.agreedStatus}`} style={{ cursor: 'default' }}>
                  <div className="pitch-bar-head">
                    <span>Bar {b.bar}</span>
                    {renderStatusPill(b.agreedStatus)}
                  </div>
                  <div className="pitch-bar-lyric">{b.lyric}</div>
                </div>
              ))}
            </div>
            {take.review.coachSummary && (
              <p className="card-subtitle" style={{ marginTop: 8, color: 'var(--text-primary)' }}>
                Coach Noel: “{take.review.coachSummary}”
              </p>
            )}
          </div>
        )}

        <div className="modal-actions">
          <button
            type="button"
            className="btn-secondary"
            disabled={isSubmitting}
            onClick={onCancel}
          >
            Not Yet — Keep Rehearsing
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={isSubmitting}
            onClick={() => onConfirmApprove(take.id)}
          >
            <CheckCircle2 size={18} />
            {isSubmitting ? 'Sending to Band Mix...' : 'Approve & Send to Band Mix'}
          </button>
        </div>
      </div>
    </div>
  );
};
