import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Mic,
  MicOff,
  Radio,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
  Hand,
} from 'lucide-react';
import type { CoachTranscriptEntry } from '../hooks/useLiveCoach.js';

interface CoachDockProps {
  wsState: 'disconnected' | 'connecting' | 'live' | 'fallback';
  modelName: string;
  forceFallback: boolean;
  onToggleFallback: () => void;
  isMicStreaming: boolean;
  isCoachSpeaking: boolean;
  isPttListening: boolean;
  isBusy: boolean;
  coachMuted: boolean;
  onToggleMute: () => void;
  transcript: CoachTranscriptEntry[];
  onToggleLiveMic: () => void;
  onTogglePushToTalk: () => void;
  onSendCommand: (text: string) => void;
  onInterrupt: () => void;
}

const QUICK_COMMANDS = [
  {
    label: 'Alto · 60 BPM · "Jingle all the way"',
    command: "I'm alto, slow it to 60 and loop the 'jingle all the way' bit",
  },
  {
    label: 'Record my take',
    command: 'Record my take',
  },
  {
    label: 'Again',
    command: 'Again',
  },
  {
    label: 'Send it to the band',
    command: 'Send it to the band',
  },
];

export const CoachDock: React.FC<CoachDockProps> = ({
  wsState,
  modelName,
  forceFallback,
  onToggleFallback,
  isMicStreaming,
  isCoachSpeaking,
  isPttListening,
  isBusy,
  coachMuted,
  onToggleMute,
  transcript,
  onToggleLiveMic,
  onTogglePushToTalk,
  onSendCommand,
  onInterrupt,
}) => {
  const [inputText, setInputText] = useState('');
  const [expanded, setExpanded] = useState(false);

  const isLiveConnected = wsState === 'live' && !forceFallback;
  const latestCoachMsg = [...transcript].reverse().find((m) => m.role === 'coach') ?? transcript[transcript.length - 1];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || isBusy) return;
    onSendCommand(inputText);
    setInputText('');
  };

  const dotClass = isCoachSpeaking
    ? 'live-dot speaking'
    : isMicStreaming || isPttListening
      ? 'live-dot listening'
      : isLiveConnected
        ? 'live-dot connected'
        : 'live-dot';

  return (
    <aside className="coach-dock" aria-label="Voice Coach Noel">
      <div className="coach-dock-inner">
        <div className="coach-dock-top">
          <div className="coach-status-left">
            <span className={dotClass} aria-hidden="true" />
            <Sparkles size={15} color="#f5c451" />
            <strong style={{ fontSize: '0.84rem', whiteSpace: 'nowrap' }}>Coach Noel</strong>
            <span className="badge badge-pd" style={{ textTransform: 'none', fontSize: '0.68rem' }}>
              {isLiveConnected ? `Gemini Live (${modelName})` : 'Command / PTT Mode'}
            </span>
            {latestCoachMsg && !expanded && (
              <span className="coach-latest-line" title={latestCoachMsg.text}>
                “{latestCoachMsg.text}”
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {isCoachSpeaking && (
              <button
                type="button"
                className="chip active"
                onClick={onInterrupt}
                title="Interrupt coach audio immediately (barge-in)"
              >
                <Hand size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
                Barge In
              </button>
            )}
            <button
              type="button"
              className="chip"
              onClick={onToggleFallback}
              title="Switch between Gemini 4 Live WebSocket and Push-to-Talk/Text fallback"
            >
              {forceFallback ? 'Try Live WS' : 'Fallback Mode'}
            </button>
            <button
              type="button"
              className="btn-icon"
              style={{ width: 32, height: 32 }}
              onClick={onToggleMute}
              aria-label={coachMuted ? 'Unmute coach voice' : 'Mute coach voice'}
              title={coachMuted ? 'Unmute coach voice' : 'Mute coach voice'}
            >
              {coachMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>
            <button
              type="button"
              className="btn-icon"
              style={{ width: 32, height: 32 }}
              onClick={() => setExpanded((v) => !v)}
              aria-label={expanded ? 'Collapse transcript' : 'Expand transcript'}
              title={expanded ? 'Hide transcript' : 'Show transcript'}
            >
              {expanded ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
            </button>
          </div>
        </div>

        {expanded && (
          <div className="coach-transcript-drawer" role="log" aria-live="polite">
            {transcript.map((entry) => (
              <div key={entry.id} className={`transcript-msg ${entry.role}`}>
                {entry.role === 'user' && <strong>You: </strong>}
                {entry.role === 'coach' && <strong>Coach Noel: </strong>}
                {entry.text}
              </div>
            ))}
          </div>
        )}

        <div className="coach-chips-scroll" aria-label="Quick voice commands">
          {QUICK_COMMANDS.map((item) => (
            <button
              key={item.label}
              type="button"
              className="quick-chip"
              disabled={isBusy}
              onClick={() => onSendCommand(item.command)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <form className="coach-input-row" onSubmit={handleSubmit}>
          {isLiveConnected ? (
            <button
              type="button"
              className={`btn-mic-live ${isMicStreaming ? 'active' : ''}`}
              onClick={onToggleLiveMic}
              aria-pressed={isMicStreaming}
              title="Stream live voice to Gemini 4 Live (barge-in supported)"
            >
              {isMicStreaming ? <MicOff size={15} /> : <Radio size={15} />}
              {isMicStreaming ? 'Live Mic On' : 'Talk Live'}
            </button>
          ) : (
            <button
              type="button"
              className={`btn-mic-live ${isPttListening ? 'active' : ''}`}
              onClick={onTogglePushToTalk}
              aria-pressed={isPttListening}
              title="Push-to-Talk voice command"
            >
              {isPttListening ? <MicOff size={15} /> : <Mic size={15} />}
              {isPttListening ? 'Listening...' : 'Push to Talk'}
            </button>
          )}

          <input
            type="text"
            className="text-input"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder='Tell Coach Noel: "I’m alto, slow it to 60 and loop jingle all the way"...'
            aria-label="Voice or text command for Coach Noel"
          />

          <button
            type="submit"
            className="btn-gold"
            style={{ minHeight: 40, padding: '0 14px' }}
            disabled={isBusy || !inputText.trim()}
            aria-label="Send command to Coach Noel"
          >
            <Send size={15} />
          </button>
        </form>
      </div>
    </aside>
  );
};
