import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Layers,
  Mic,
  Music2,
  Share2,
  Users,
} from 'lucide-react';
import {
  JINGLE_BELLS_SONG,
  formatKeyName,
  resolveSectionByPhrase,
} from '../shared/songData.js';
import type {
  BandPart,
  CoachToolName,
  PlaybackPosition,
  TakeMetadata,
} from '../shared/types.js';
import { guideTrack } from './audio/guideTrack.js';
import { lyriaPad, type LyriaStatus } from './audio/lyriaClient.js';
import { mixPlayer } from './audio/mixPlayer.js';
import { analyzeTakePitch } from './audio/pitchDetector.js';
import { takeRecorder } from './audio/recorder.js';
import { ApproveTakeModal } from './components/ApproveTakeModal.js';
import { CoachDock } from './components/CoachDock.js';
import { MixScreen } from './components/MixScreen.js';
import { RehearseScreen } from './components/RehearseScreen.js';
import { RoomScreen } from './components/RoomScreen.js';
import { useLiveCoach } from './hooks/useLiveCoach.js';
import { useRoom } from './hooks/useRoom.js';

type ActiveTab = 'room' | 'rehearse' | 'mix';

const VALID_PARTS: BandPart[] = ['soprano', 'alto', 'keys', 'guitar', 'drums'];

function normalizePart(val: unknown, fallback: BandPart): BandPart {
  if (typeof val !== 'string') return fallback;
  const lower = val.trim().toLowerCase() as BandPart;
  return VALID_PARTS.includes(lower) ? lower : fallback;
}

export const App: React.FC = () => {
  const {
    roomId,
    room,
    loading,
    error,
    activePart,
    memberName,
    setActivePart,
    setMemberName,
    patchRoom,
    uploadTake,
    reviewTake,
    approveTake,
    sendCoachCommand,
  } = useRoom();

  const [activeTab, setActiveTab] = useState<ActiveTab>('room');
  const [toast, setToast] = useState<string | null>(null);

  // Playback & Recording State
  const [playbackPos, setPlaybackPos] = useState<PlaybackPosition>({
    isPlaying: false,
    bar: 1,
    beat: 0,
    progress: 0,
  });
  const [mixPos, setMixPos] = useState<PlaybackPosition>({
    isPlaying: false,
    bar: 1,
    beat: 0,
    progress: 0,
  });
  const [isRecording, setIsRecording] = useState(false);
  const [countInBeat, setCountInBeat] = useState<number | null>(null);
  const [recordingPhaseText, setRecordingPhaseText] = useState<string | null>(null);

  // Lyria Vibe Pad State
  const [lyriaEnabled, setLyriaEnabled] = useState(false);
  const [lyriaStatus, setLyriaStatus] = useState<LyriaStatus>('idle');
  const [lyriaVolume, setLyriaVolume] = useState(0.22);

  // Takes, Review & CRITICAL Safety Gate State
  const [selectedTakeId, setSelectedTakeId] = useState<string | null>(null);
  const [reviewingTakeId, setReviewingTakeId] = useState<string | null>(null);
  const [pendingApprovalTake, setPendingApprovalTake] = useState<TakeMetadata | null>(null);
  const [isApproving, setIsApproving] = useState(false);
  const [highlightedTakeId, setHighlightedTakeId] = useState<string | null>(null);
  const [mixVolumes, setMixVolumes] = useState<Record<string, number>>({});

  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3200);
  }, []);

  // Keep refs to latest room & activePart for stable tool-call callbacks
  const roomRef = useRef(room);
  const activePartRef = useRef(activePart);
  useEffect(() => {
    roomRef.current = room;
  }, [room]);
  useEffect(() => {
    activePartRef.current = activePart;
  }, [activePart]);

  // Sync audio engines with room state
  useEffect(() => {
    if (!room) return;
    guideTrack.setTempo(room.bpm);
    guideTrack.setKey(room.keySemitones);
    guideTrack.loopSection(room.loopStartBar, room.loopEndBar);
  }, [room?.bpm, room?.keySemitones, room?.loopStartBar, room?.loopEndBar]);

  useEffect(() => {
    guideTrack.setActivePart(activePart);
  }, [activePart]);

  // Subscribe to playback position & Lyria status
  useEffect(() => {
    const unsubGuide = guideTrack.onPosition((pos) => setPlaybackPos(pos));
    const unsubMix = mixPlayer.onPosition((pos) => setMixPos(pos));
    const unsubLyria = lyriaPad.onStatus((status, message) => {
      setLyriaStatus(status);
      if (status === 'unavailable') {
        setLyriaEnabled(false);
        showToast(message || 'Lyria Christmas pad unavailable (set GEMINI_API_KEY)');
      }
    });
    return () => {
      unsubGuide();
      unsubMix();
      unsubLyria();
      guideTrack.stop();
      mixPlayer.stopMix();
      lyriaPad.stop();
    };
  }, [showToast]);

  const approvedTakes = useMemo(
    () => (room?.takes ?? []).filter((t) => t.approved),
    [room?.takes],
  );

  const userTakes = useMemo(
    () =>
      [...(room?.takes ?? [])]
        .filter((t) => !t.isSample)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [room?.takes],
  );

  const latestUserTake = userTakes[0];

  // Room/Audio Handlers
  const handleSelectPart = useCallback(
    (part: BandPart) => {
      activePartRef.current = part;
      setActivePart(part);
      guideTrack.setActivePart(part);
    },
    [setActivePart],
  );

  const handleChangeBpm = useCallback(
    (bpm: number) => {
      const clamped = Math.max(40, Math.min(160, Math.round(bpm)));
      if (roomRef.current) {
        roomRef.current = { ...roomRef.current, bpm: clamped };
      }
      guideTrack.setTempo(clamped);
      void patchRoom({ bpm: clamped });
    },
    [patchRoom],
  );

  const handleChangeKey = useCallback(
    (semitones: number) => {
      const clamped = Math.max(-6, Math.min(6, Math.round(semitones)));
      if (roomRef.current) {
        roomRef.current = { ...roomRef.current, keySemitones: clamped };
      }
      guideTrack.setKey(clamped);
      void patchRoom({ keySemitones: clamped });
    },
    [patchRoom],
  );

  const handleLoopSection = useCallback(
    (startBar: number | null, endBar: number | null) => {
      if (roomRef.current) {
        roomRef.current = {
          ...roomRef.current,
          loopStartBar: startBar,
          loopEndBar: endBar,
        };
      }
      guideTrack.loopSection(startBar, endBar);
      void patchRoom({ loopStartBar: startBar, loopEndBar: endBar });
    },
    [patchRoom],
  );

  const handleToggleGuidePlay = useCallback(async () => {
    if (guideTrack.getState().isPlaying) {
      guideTrack.stop();
      return;
    }
    mixPlayer.stopMix();
    await guideTrack.init();
    const currentRoom = roomRef.current;
    if (currentRoom) {
      guideTrack.setTempo(currentRoom.bpm);
      guideTrack.setKey(currentRoom.keySemitones);
      guideTrack.loopSection(currentRoom.loopStartBar, currentRoom.loopEndBar);
    }
    guideTrack.setActivePart(activePartRef.current);
    await guideTrack.play();
    void patchRoom({ memberStatus: 'rehearsing', status: 'rehearsing' });
  }, [patchRoom]);

  const handleToggleLyria = useCallback(() => {
    if (lyriaEnabled || lyriaPad.isActive()) {
      lyriaPad.stop();
      setLyriaEnabled(false);
      setLyriaStatus('idle');
    } else {
      setLyriaEnabled(true);
      lyriaPad.setVolume(lyriaVolume);
      void lyriaPad.start(roomRef.current?.bpm ?? 100);
    }
  }, [lyriaEnabled, lyriaVolume]);

  const handleChangeLyriaVolume = useCallback((vol: number) => {
    setLyriaVolume(vol);
    lyriaPad.setVolume(vol);
  }, []);

  const handleReviewTake = useCallback(
    async (take: TakeMetadata) => {
      setReviewingTakeId(take.id);
      try {
        const review = await reviewTake(take.id, take.browserPitch);
        showToast(`Coach Noel reviewed ${take.label}`);
        return review;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Review failed');
        return null;
      } finally {
        setReviewingTakeId(null);
      }
    },
    [reviewTake, showToast],
  );

  const handleStartRecord = useCallback(
    async (overridePart?: BandPart) => {
      const currentRoom = roomRef.current;
      if (!currentRoom || isRecording) return;

      const part = overridePart ?? activePartRef.current;
      const startBar = currentRoom.loopStartBar ?? 1;
      const endBar = currentRoom.loopEndBar ?? JINGLE_BELLS_SONG.totalBars;

      mixPlayer.stopMix();
      guideTrack.stop();
      setActiveTab('rehearse');
      setIsRecording(true);
      setCountInBeat(4);
      setRecordingPhaseText(`Count-in starting for ${part} (Bars ${startBar}–${endBar})...`);
      void patchRoom({ memberStatus: 'recording', status: 'recording' });

      try {
        const localTake = await takeRecorder.recordTake({
          part,
          bpm: currentRoom.bpm,
          keySemitones: currentRoom.keySemitones,
          startBar,
          endBar,
          countInBeats: 4,
          onCountIn: (beatRemaining) => {
            if (beatRemaining > 0) {
              setCountInBeat(beatRemaining);
            } else {
              setCountInBeat(null);
              setRecordingPhaseText(`Recording ${part} (Bars ${startBar}–${endBar})... Sing or play now!`);
            }
          },
        });

        setCountInBeat(null);
        setRecordingPhaseText('Analyzing pitch & getting Coach Noel review...');

        const browserPitch = analyzeTakePitch(
          localTake.pcmFloat32,
          localTake.sampleRate,
          part,
          localTake.bpm,
          localTake.keySemitones,
          localTake.startBar,
          localTake.endBar,
        );

        const uploaded = await uploadTake(localTake, part, browserPitch);
        setSelectedTakeId(uploaded.id);
        setReviewingTakeId(uploaded.id);

        try {
          await reviewTake(uploaded.id, browserPitch);
          showToast(`${uploaded.label} recorded & reviewed!`);
        } catch (reviewErr) {
          console.warn('Auto review failed:', reviewErr);
          showToast(`${uploaded.label} saved! Tap Review to retry Coach feedback.`);
        } finally {
          setReviewingTakeId(null);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Microphone recording failed';
        showToast(msg);
      } finally {
        setIsRecording(false);
        setCountInBeat(null);
        setRecordingPhaseText(null);
        void patchRoom({ memberStatus: 'rehearsing', status: 'rehearsing' });
      }
    },
    [isRecording, patchRoom, uploadTake, reviewTake, showToast],
  );

  const handleStopRecord = useCallback(() => {
    takeRecorder.stopRecording();
  }, []);

  // CRITICAL SAFETY GATE: ApproveTakeModal confirm handler
  const handleConfirmApprove = useCallback(
    async (takeId: string) => {
      setIsApproving(true);
      try {
        const approved = await approveTake(takeId);
        setPendingApprovalTake(null);
        setHighlightedTakeId(approved.id);
        setActiveTab('mix');
        showToast(`${approved.label} is now live in the Band Mix!`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Approval failed');
      } finally {
        setIsApproving(false);
      }
    },
    [approveTake, showToast],
  );

  // Mix Player handlers
  const handleToggleMixPlay = useCallback(
    async (effectiveVolumes: Record<string, number>) => {
      if (mixPlayer.isPlaying()) {
        mixPlayer.stopMix();
        return;
      }
      const currentRoom = roomRef.current;
      if (!currentRoom) return;
      guideTrack.stop();
      await mixPlayer.playMix(
        currentRoom.takes.filter((t) => t.approved),
        effectiveVolumes,
        currentRoom.bpm,
        currentRoom.keySemitones,
        (pos) => setMixPos(pos),
      );
    },
    [],
  );

  const handleChangeTrackVolume = useCallback((takeId: string, vol: number) => {
    setMixVolumes((prev) => ({ ...prev, [takeId]: vol }));
  }, []);

  const handleApplyEffectiveVolumes = useCallback((effectiveVolumes: Record<string, number>) => {
    for (const [id, vol] of Object.entries(effectiveVolumes)) {
      mixPlayer.setVolume(id, vol);
    }
  }, []);

  // Gemini Live / Fallback Coach Tool Executor
  const handleCoachToolCall = useCallback(
    async (name: CoachToolName, args: Record<string, unknown>): Promise<Record<string, unknown>> => {
      const currentRoom = roomRef.current;

      switch (name) {
        case 'set_part': {
          const part = normalizePart(args.part, activePartRef.current);
          handleSelectPart(part);
          return { ok: true, part };
        }

        case 'set_tempo': {
          const rawBpm = Number(args.bpm ?? args.tempo ?? currentRoom?.bpm ?? 100);
          const bpm = Math.max(40, Math.min(160, Math.round(Number.isFinite(rawBpm) ? rawBpm : 100)));
          handleChangeBpm(bpm);
          return { ok: true, bpm };
        }

        case 'set_key': {
          const rawKey = Number(args.semitones ?? args.key ?? 0);
          const semitones = Math.max(-6, Math.min(6, Math.round(Number.isFinite(rawKey) ? rawKey : 0)));
          handleChangeKey(semitones);
          return { ok: true, keySemitones: semitones, keyName: formatKeyName(semitones) };
        }

        case 'loop_section': {
          let startBar: number | null = null;
          let endBar: number | null = null;
          const rawStart = args.start_bar ?? args.startBar;
          const rawEnd = args.end_bar ?? args.endBar;

          if (rawStart !== undefined && rawStart !== null && rawEnd !== undefined && rawEnd !== null) {
            startBar = Math.max(1, Math.min(8, Math.floor(Number(rawStart))));
            endBar = Math.max(startBar, Math.min(8, Math.floor(Number(rawEnd))));
          } else if (typeof args.section === 'string' || typeof args.phrase === 'string') {
            const resolved = resolveSectionByPhrase(String(args.section ?? args.phrase));
            startBar = resolved.startBar;
            endBar = resolved.endBar;
          }

          handleLoopSection(startBar, endBar);
          setActiveTab('rehearse');
          return { ok: true, startBar: startBar ?? 1, endBar: endBar ?? 8 };
        }

        case 'play': {
          setActiveTab('rehearse');
          mixPlayer.stopMix();
          await guideTrack.init();
          const latestRoom = roomRef.current;
          if (latestRoom) {
            guideTrack.setTempo(latestRoom.bpm);
            guideTrack.setKey(latestRoom.keySemitones);
            guideTrack.loopSection(latestRoom.loopStartBar, latestRoom.loopEndBar);
          }
          guideTrack.setActivePart(activePartRef.current);
          await guideTrack.play();
          return { ok: true, playing: true };
        }

        case 'stop': {
          guideTrack.stop();
          mixPlayer.stopMix();
          if (takeRecorder.isRecording()) {
            takeRecorder.stopRecording();
          }
          return { ok: true, playing: false };
        }

        case 'record_take': {
          const part = normalizePart(args.part, activePartRef.current);
          if (part !== activePartRef.current) {
            handleSelectPart(part);
          }
          setActiveTab('rehearse');
          void handleStartRecord(part);
          return {
            ok: true,
            status: 'recording_started',
            part,
            startBar: currentRoom?.loopStartBar ?? 1,
            endBar: currentRoom?.loopEndBar ?? 8,
          };
        }

        case 'review_take': {
          const requestedId = typeof args.take_id === 'string' ? args.take_id : typeof args.takeId === 'string' ? args.takeId : undefined;
          const candidate =
            currentRoom?.takes.find((t) => t.id === requestedId) ??
            [...(currentRoom?.takes ?? [])]
              .filter((t) => !t.isSample)
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];

          if (!candidate) {
            return { ok: false, error: 'No recorded take found yet. Record a take first!' };
          }
          setSelectedTakeId(candidate.id);
          setActiveTab('rehearse');
          const review = await handleReviewTake(candidate);
          return {
            ok: Boolean(review),
            takeId: candidate.id,
            label: candidate.label,
            coachSummary: review?.coachSummary ?? 'Review complete',
          };
        }

        case 'submit_take': {
          // CRITICAL SAFETY GATE: NEVER approve or submit automatically!
          // ONLY open the ApproveTakeModal so the user explicitly taps Approve.
          const requestedId = typeof args.take_id === 'string' ? args.take_id : typeof args.takeId === 'string' ? args.takeId : undefined;
          const allUserTakes = [...(currentRoom?.takes ?? [])]
            .filter((t) => !t.isSample)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

          const target =
            allUserTakes.find((t) => t.id === requestedId) ??
            allUserTakes.find((t) => !t.approved) ??
            allUserTakes[0];

          if (!target) {
            showToast('Record a take first before sending to the band mix!');
            return {
              ok: false,
              status: 'no_take_available',
              note: 'No recorded take found yet.',
            };
          }

          setPendingApprovalTake(target);
          return {
            ok: true,
            status: 'awaiting_user_tap',
            takeId: target.id,
            label: target.label,
            note: `Approve card opened for "${target.label}". Waiting for user to tap Approve & Send to Band Mix.`,
          };
        }

        default:
          return { ok: false, error: `Unknown tool: ${String(name)}` };
      }
    },
    [
      handleSelectPart,
      handleChangeBpm,
      handleChangeKey,
      handleLoopSection,
      handleStartRecord,
      handleReviewTake,
      showToast,
    ],
  );

  const liveContext = useMemo(
    () => ({
      roomId,
      activePart,
      bpm: room?.bpm ?? 100,
      keySemitones: room?.keySemitones ?? 0,
      loopStartBar: room?.loopStartBar ?? null,
      loopEndBar: room?.loopEndBar ?? null,
      latestTakeId: latestUserTake?.id,
      latestTakeLabel: latestUserTake?.label,
    }),
    [
      roomId,
      activePart,
      room?.bpm,
      room?.keySemitones,
      room?.loopStartBar,
      room?.loopEndBar,
      latestUserTake?.id,
      latestUserTake?.label,
    ],
  );

  const coach = useLiveCoach({
    context: liveContext,
    isRecordingTake: isRecording,
    onToolCall: handleCoachToolCall,
    sendFallbackCommand: sendCoachCommand,
  });

  const handleShareRoom = async () => {
    const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(roomId)}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast(`Room link copied! (?room=${roomId})`);
    } catch {
      showToast(`Share URL: ?room=${roomId}`);
    }
  };

  return (
    <div className="app-shell">
      {toast && (
        <div className="toast-banner" role="status" aria-live="polite">
          <Check size={16} color="#22c58b" />
          <span>{toast}</span>
        </div>
      )}

      {/* Top Header + Navigation Tabs */}
      <header className="top-header">
        <div className="header-inner">
          <div className="header-row">
            <div className="brand-group">
              <div className="brand-mark" aria-hidden="true">
                <Music2 size={20} />
              </div>
              <h1 className="brand-title">Let&apos;s Jam</h1>
              <span className="song-pill">
                Jingle Bells (1857 · Public Domain)
              </span>
            </div>

            <div className="header-actions">
              <button
                type="button"
                className="btn-share"
                onClick={handleShareRoom}
                title={`Copy invite link for ?room=${roomId}`}
              >
                <Share2 size={14} />
                Share Room (?room={roomId})
              </button>
            </div>
          </div>

          <nav className="nav-tabs" aria-label="Studio screens">
            <button
              type="button"
              className={`nav-tab ${activeTab === 'room' ? 'active' : ''}`}
              aria-current={activeTab === 'room' ? 'page' : undefined}
              onClick={() => setActiveTab('room')}
            >
              <Users size={16} />
              Room
            </button>
            <button
              type="button"
              className={`nav-tab ${activeTab === 'rehearse' ? 'active' : ''}`}
              aria-current={activeTab === 'rehearse' ? 'page' : undefined}
              onClick={() => setActiveTab('rehearse')}
            >
              <Mic size={16} />
              Rehearse
            </button>
            <button
              type="button"
              className={`nav-tab ${activeTab === 'mix' ? 'active' : ''}`}
              aria-current={activeTab === 'mix' ? 'page' : undefined}
              onClick={() => setActiveTab('mix')}
            >
              <Layers size={16} />
              Mix
              <span className="tab-badge" aria-label={`${approvedTakes.length} approved takes`}>
                {approvedTakes.length}
              </span>
            </button>
          </nav>
        </div>
      </header>

      {/* Active Screen */}
      <main className="main-container">
        {loading && !room ? (
          <div className="studio-card" style={{ textAlign: 'center', padding: 36 }}>
            <p className="card-title" style={{ justifyContent: 'center' }}>
              Warming up the Christmas rehearsal studio...
            </p>
            <p className="card-subtitle">Loading room {roomId} and 1857 public-domain score</p>
          </div>
        ) : error && !room ? (
          <div className="error-box" role="alert">
            <strong>Studio Connection Error:</strong> {error}
          </div>
        ) : room ? (
          <>
            {activeTab === 'room' && (
              <RoomScreen
                room={room}
                activePart={activePart}
                memberName={memberName}
                onSelectPart={handleSelectPart}
                onChangeName={setMemberName}
                onChangeBpm={handleChangeBpm}
                onChangeKey={handleChangeKey}
                onJumpToRehearse={() => setActiveTab('rehearse')}
              />
            )}

            {activeTab === 'rehearse' && (
              <RehearseScreen
                room={room}
                activePart={activePart}
                playbackPos={playbackPos}
                isRecording={isRecording}
                countInBeat={countInBeat}
                recordingPhaseText={recordingPhaseText}
                lyriaEnabled={lyriaEnabled}
                lyriaStatus={lyriaStatus}
                lyriaVolume={lyriaVolume}
                selectedTakeId={selectedTakeId}
                reviewingTakeId={reviewingTakeId}
                onSelectTake={setSelectedTakeId}
                onTogglePlay={handleToggleGuidePlay}
                onChangeBpm={handleChangeBpm}
                onChangeKey={handleChangeKey}
                onLoopSection={handleLoopSection}
                onToggleLyria={handleToggleLyria}
                onChangeLyriaVolume={handleChangeLyriaVolume}
                onStartRecord={() => void handleStartRecord()}
                onStopRecord={handleStopRecord}
                onReviewTake={(t) => void handleReviewTake(t)}
                onRequestApproveTake={(t) => setPendingApprovalTake(t)}
              />
            )}

            {activeTab === 'mix' && (
              <MixScreen
                room={room}
                mixPos={mixPos}
                highlightedTakeId={highlightedTakeId}
                volumes={mixVolumes}
                onToggleMixPlay={(eff) => void handleToggleMixPlay(eff)}
                onChangeTrackVolume={handleChangeTrackVolume}
                onApplyEffectiveVolumes={handleApplyEffectiveVolumes}
              />
            )}
          </>
        ) : null}
      </main>

      {/* Persistent Voice Coach Dock */}
      <CoachDock
        wsState={coach.wsState}
        modelName={coach.modelName}
        forceFallback={coach.forceFallback}
        onToggleFallback={() => coach.setForceFallback((v) => !v)}
        isMicStreaming={coach.isMicStreaming}
        isCoachSpeaking={coach.isCoachSpeaking}
        isPttListening={coach.isPttListening}
        isBusy={coach.isBusy}
        coachMuted={coach.coachMuted}
        onToggleMute={() => coach.setCoachMuted((v) => !v)}
        transcript={coach.transcript}
        onToggleLiveMic={() => void coach.toggleLiveMic()}
        onTogglePushToTalk={coach.togglePushToTalk}
        onSendCommand={(text) => void coach.sendCommandText(text)}
        onInterrupt={coach.interruptPlayback}
      />

      {/* CRITICAL SAFETY GATE — Approve Take Modal */}
      <ApproveTakeModal
        take={pendingApprovalTake}
        isSubmitting={isApproving}
        onCancel={() => setPendingApprovalTake(null)}
        onConfirmApprove={(takeId) => void handleConfirmApprove(takeId)}
      />
    </div>
  );
};

export default App;
