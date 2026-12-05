import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BandPart,
  CoachToolName,
  LiveClientFrame,
  LiveServerFrame,
} from '../../shared/types.js';
import type { CoachCommandResponse } from './useRoom.js';

export interface CoachTranscriptEntry {
  id: string;
  role: 'user' | 'coach' | 'system';
  text: string;
  ts: number;
  streaming?: boolean;
}

export interface LiveCoachContext {
  roomId: string;
  activePart: BandPart;
  bpm: number;
  keySemitones: number;
  loopStartBar: number | null;
  loopEndBar: number | null;
  latestTakeId?: string;
  latestTakeLabel?: string;
}

export type ToolCallHandler = (
  name: CoachToolName,
  args: Record<string, unknown>,
) => Promise<Record<string, unknown>> | Record<string, unknown>;

interface UseLiveCoachOptions {
  context: LiveCoachContext;
  isRecordingTake: boolean;
  onToolCall: ToolCallHandler;
  sendFallbackCommand: (text: string, ctx: Omit<LiveCoachContext, 'roomId'>) => Promise<CoachCommandResponse>;
}

function downsampleTo16kPcm16(input: Float32Array, inputSampleRate: number): Int16Array {
  const targetRate = 16000;
  if (inputSampleRate === targetRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputSampleRate / targetRate;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
      count++;
    }
    const sample = count > 0 ? sum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  return out;
}

function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const numSamples = Math.floor(len / 2);
  const out = new Float32Array(numSamples);
  for (let i = 0; i < numSamples; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function useLiveCoach({
  context,
  isRecordingTake,
  onToolCall,
  sendFallbackCommand,
}: UseLiveCoachOptions) {
  const [wsState, setWsState] = useState<'disconnected' | 'connecting' | 'live' | 'fallback'>('disconnected');
  const [modelName, setModelName] = useState<string>('gemini-4-live');
  const [forceFallback, setForceFallback] = useState<boolean>(false);
  const [isMicStreaming, setIsMicStreaming] = useState<boolean>(false);
  const [isCoachSpeaking, setIsCoachSpeaking] = useState<boolean>(false);
  const [isPttListening, setIsPttListening] = useState<boolean>(false);
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [coachMuted, setCoachMuted] = useState<boolean>(false);
  const [transcript, setTranscript] = useState<CoachTranscriptEntry[]>([
    {
      id: 'welcome',
      role: 'coach',
      text: 'Hey band! I am Coach Noel. Tell me your part, tempo, or say "loop the jingle all the way bit" and let\'s rehearse!',
      ts: Date.now(),
    },
  ]);

  const wsRef = useRef<WebSocket | null>(null);
  const onToolCallRef = useRef<ToolCallHandler>(onToolCall);
  const contextRef = useRef<LiveCoachContext>(context);
  const isRecordingTakeRef = useRef<boolean>(isRecordingTake);
  const coachMutedRef = useRef<boolean>(coachMuted);

  // Audio playback queue refs (24kHz PCM16 from Gemini Live)
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const nextPlayTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());

  // Mic capture refs (16kHz PCM16 to Gemini Live)
  const micStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micProcessorRef = useRef<ScriptProcessorNode | null>(null);

  // Web Speech API ref for Push-to-Talk fallback
  const speechRecRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    onToolCallRef.current = onToolCall;
  }, [onToolCall]);

  useEffect(() => {
    contextRef.current = context;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      const frame: LiveClientFrame = {
        type: 'context',
        roomId: context.roomId,
        activePart: context.activePart,
        bpm: context.bpm,
        keySemitones: context.keySemitones,
        loopStartBar: context.loopStartBar,
        loopEndBar: context.loopEndBar,
        latestTakeId: context.latestTakeId,
        latestTakeLabel: context.latestTakeLabel,
      };
      ws.send(JSON.stringify(frame));
    }
  }, [context]);

  useEffect(() => {
    isRecordingTakeRef.current = isRecordingTake;
  }, [isRecordingTake]);

  useEffect(() => {
    coachMutedRef.current = coachMuted;
  }, [coachMuted]);

  const appendMessage = useCallback((role: CoachTranscriptEntry['role'], text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setTranscript((prev) => [
      ...prev.slice(-24),
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, role, text: trimmed, ts: Date.now() },
    ]);
  }, []);

  const handleTranscriptChunk = useCallback(
    (role: 'user' | 'coach', text: string, final?: boolean) => {
      const isStreaming = final === false;
      const incoming = text ?? '';
      const trimmed = incoming.trim();

      setTranscript((prev) => {
        // Find the most recent in-progress streaming entry for this role
        let openIdx = -1;
        for (let i = prev.length - 1; i >= 0; i--) {
          if (prev[i].role === role && prev[i].streaming) {
            openIdx = i;
            break;
          }
        }

        if (openIdx !== -1) {
          const existing = prev[openIdx];
          let nextText = existing.text;
          if (trimmed) {
            if (!isStreaming) {
              // Final frame may contain the complete buffered transcript or the final delta
              nextText =
                trimmed.startsWith(existing.text) || trimmed.length >= existing.text.length
                  ? trimmed
                  : `${existing.text}${existing.text.endsWith(' ') || incoming.startsWith(' ') ? '' : ' '}${trimmed}`;
            } else if (trimmed.startsWith(existing.text)) {
              nextText = trimmed;
            } else {
              const needsSpace =
                existing.text.length > 0 &&
                !existing.text.endsWith(' ') &&
                !incoming.startsWith(' ') &&
                !/^[.,!?;:'"’-]/.test(trimmed);
              nextText = `${existing.text}${needsSpace ? ' ' : ''}${trimmed}`;
            }
          }
          const next = [...prev];
          next[openIdx] = {
            ...existing,
            text: nextText,
            ts: Date.now(),
            streaming: isStreaming,
          };
          return next;
        }

        if (!trimmed) return prev;
        return [
          ...prev.slice(-24),
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            role,
            text: trimmed,
            ts: Date.now(),
            streaming: isStreaming,
          },
        ];
      });
    },
    [],
  );

  const finalizeStreamingEntries = useCallback(() => {
    setTranscript((prev) =>
      prev.some((m) => m.streaming)
        ? prev.map((m) => (m.streaming ? { ...m, streaming: false } : m))
        : prev,
    );
  }, []);

  /**
   * True Barge-In: immediately halts & flushes every queued 24kHz Web Audio chunk
   * and cancels any active browser speech synthesis.
   */
  const flushPlaybackQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    activeSourcesRef.current.clear();
    nextPlayTimeRef.current = 0;
    setIsCoachSpeaking(false);

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }, []);

  const enqueuePcm24kAudio = useCallback((base64Data: string) => {
    if (coachMutedRef.current) return;
    try {
      if (!playbackCtxRef.current || playbackCtxRef.current.state === 'closed') {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        playbackCtxRef.current = new AudioCtx({ sampleRate: 24000 });
      }
      const ctx = playbackCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      const samples = base64Pcm16ToFloat32(base64Data);
      if (samples.length === 0) return;

      const buffer = ctx.createBuffer(1, samples.length, 24000);
      buffer.getChannelData(0).set(samples);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);

      const now = ctx.currentTime;
      const startTime = Math.max(now + 0.01, nextPlayTimeRef.current);
      nextPlayTimeRef.current = startTime + buffer.duration;

      activeSourcesRef.current.add(source);
      setIsCoachSpeaking(true);

      source.onended = () => {
        activeSourcesRef.current.delete(source);
        if (activeSourcesRef.current.size === 0) {
          setIsCoachSpeaking(false);
        }
      };

      source.start(startTime);
    } catch (err) {
      console.warn('Failed to play 24kHz coach audio chunk:', err);
    }
  }, []);

  const speakFallbackText = useCallback((text: string) => {
    if (coachMutedRef.current || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.05;
      utter.pitch = 1.0;
      utter.onstart = () => setIsCoachSpeaking(true);
      utter.onend = () => setIsCoachSpeaking(false);
      utter.onerror = () => setIsCoachSpeaking(false);
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore speech synthesis restrictions
    }
  }, []);

  const stopMicStream = useCallback(() => {
    if (micProcessorRef.current) {
      try {
        micProcessorRef.current.disconnect();
      } catch {
        // ignore
      }
      micProcessorRef.current = null;
    }
    if (micCtxRef.current) {
      try {
        void micCtxRef.current.close();
      } catch {
        // ignore
      }
      micCtxRef.current = null;
    }
    if (micStreamRef.current) {
      for (const track of micStreamRef.current.getTracks()) {
        track.stop();
      }
      micStreamRef.current = null;
    }
    setIsMicStreaming(false);
  }, []);

  const disconnectLive = useCallback(() => {
    stopMicStream();
    flushPlaybackQueue();
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    setWsState('disconnected');
  }, [stopMicStream, flushPlaybackQueue]);

  const connectLive = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }

    setWsState('connecting');
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws/live?roomId=${encodeURIComponent(contextRef.current.roomId)}`;

    try {
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        const ctx = contextRef.current;
        const initFrame: LiveClientFrame = {
          type: 'context',
          roomId: ctx.roomId,
          activePart: ctx.activePart,
          bpm: ctx.bpm,
          keySemitones: ctx.keySemitones,
          loopStartBar: ctx.loopStartBar,
          loopEndBar: ctx.loopEndBar,
          latestTakeId: ctx.latestTakeId,
          latestTakeLabel: ctx.latestTakeLabel,
        };
        ws.send(JSON.stringify(initFrame));
      };

      ws.onmessage = async (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as LiveServerFrame;
          if (msg.type === 'connected') {
            setModelName(msg.model || 'gemini-4-live');
            setWsState(msg.mode === 'live' ? 'live' : 'fallback');
          } else if (msg.type === 'audio' && msg.data) {
            enqueuePcm24kAudio(msg.data);
          } else if (msg.type === 'interrupted') {
            // TRUE BARGE-IN: immediately flush all queued coach audio!
            flushPlaybackQueue();
            finalizeStreamingEntries();
            appendMessage('system', 'Barge-in: coach audio flushed');
          } else if (msg.type === 'transcript') {
            handleTranscriptChunk(msg.role, msg.text, msg.final);
          } else if (msg.type === 'tool_call') {
            appendMessage('system', `Tool: ${msg.name}(${JSON.stringify(msg.args ?? {})})`);
            const result = await onToolCallRef.current(msg.name, msg.args ?? {});
            const replyFrame: LiveClientFrame = {
              type: 'tool_result',
              id: msg.id,
              name: msg.name,
              result,
            };
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify(replyFrame));
            }
          } else if (msg.type === 'error') {
            appendMessage('system', `Live Coach: ${msg.message}`);
            setWsState('fallback');
          }
        } catch (err) {
          console.warn('Error handling live frame:', err);
        }
      };

      ws.onclose = () => {
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        stopMicStream();
        setWsState('fallback');
      };

      ws.onerror = () => {
        setWsState('fallback');
      };
    } catch {
      setWsState('fallback');
    }
  }, [appendMessage, enqueuePcm24kAudio, finalizeStreamingEntries, flushPlaybackQueue, handleTranscriptChunk, stopMicStream]);

  useEffect(() => {
    if (!forceFallback) {
      connectLive();
    } else {
      disconnectLive();
      setWsState('fallback');
    }
    return () => {
      disconnectLive();
    };
  }, [forceFallback, connectLive, disconnectLive]);

  const startLiveMic = useCallback(async () => {
    if (wsState !== 'live' || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      appendMessage('system', 'Live WS unavailable — using Push-to-Talk fallback');
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);

      processor.onaudioprocess = (ev) => {
        if (isRecordingTakeRef.current) return;
        const ws = wsRef.current;
        if (!ws || ws.readyState !== WebSocket.OPEN) return;
        const inputData = ev.inputBuffer.getChannelData(0);
        const pcm16 = downsampleTo16kPcm16(inputData, ctx.sampleRate);
        const frame: LiveClientFrame = {
          type: 'audio',
          data: int16ToBase64(pcm16),
        };
        ws.send(JSON.stringify(frame));
      };

      // Keep graph alive silently without routing mic back to speakers
      const muteGain = ctx.createGain();
      muteGain.gain.value = 0;
      source.connect(processor);
      processor.connect(muteGain);
      muteGain.connect(ctx.destination);

      micStreamRef.current = stream;
      micCtxRef.current = ctx;
      micProcessorRef.current = processor;
      setIsMicStreaming(true);
      return true;
    } catch (err) {
      appendMessage('system', `Mic error: ${err instanceof Error ? err.message : 'Permission denied'}`);
      return false;
    }
  }, [wsState, appendMessage]);

  const toggleLiveMic = useCallback(async () => {
    if (isMicStreaming) {
      stopMicStream();
    } else {
      await startLiveMic();
    }
  }, [isMicStreaming, stopMicStream, startLiveMic]);

  const sendCommandText = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;

      // Barge-in if coach is currently speaking
      flushPlaybackQueue();
      appendMessage('user', trimmed);

      const useLiveWs =
        !forceFallback &&
        wsState === 'live' &&
        wsRef.current &&
        wsRef.current.readyState === WebSocket.OPEN;

      if (useLiveWs && wsRef.current) {
        const frame: LiveClientFrame = { type: 'text', text: trimmed };
        wsRef.current.send(JSON.stringify(frame));
        return;
      }

      // Fallback command endpoint: runs identical tool calls + speaks coach reply
      setIsBusy(true);
      try {
        const ctx = contextRef.current;
        const resp = await sendFallbackCommand(trimmed, {
          activePart: ctx.activePart,
          bpm: ctx.bpm,
          keySemitones: ctx.keySemitones,
          loopStartBar: ctx.loopStartBar,
          loopEndBar: ctx.loopEndBar,
          latestTakeId: ctx.latestTakeId,
          latestTakeLabel: ctx.latestTakeLabel,
        });

        const calls = resp.toolCalls ?? [];
        for (const call of calls) {
          appendMessage('system', `Tool: ${call.name}(${JSON.stringify(call.args ?? {})})`);
          await onToolCallRef.current(call.name, call.args ?? {});
        }

        const reply = resp.reply || resp.coachReply || resp.text;
        if (reply) {
          appendMessage('coach', reply);
          speakFallbackText(reply);
        }
      } catch (err) {
        appendMessage(
          'system',
          `Coach error: ${err instanceof Error ? err.message : 'Could not run command'}`,
        );
      } finally {
        setIsBusy(false);
      }
    },
    [forceFallback, wsState, flushPlaybackQueue, appendMessage, sendFallbackCommand, speakFallbackText],
  );

  const togglePushToTalk = useCallback(() => {
    if (isPttListening && speechRecRef.current) {
      speechRecRef.current.stop();
      setIsPttListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRecCtor) {
      appendMessage('system', 'Web Speech API not supported in this browser — type or tap a quick command chip below.');
      return;
    }

    flushPlaybackQueue();
    const rec = new SpeechRecCtor();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const spoken = ev.results?.[0]?.[0]?.transcript;
      if (spoken) {
        void sendCommandText(spoken);
      }
    };
    rec.onerror = (ev) => {
      appendMessage('system', `Voice input: ${ev.error}`);
      setIsPttListening(false);
    };
    rec.onend = () => {
      setIsPttListening(false);
    };
    speechRecRef.current = rec;
    setIsPttListening(true);
    rec.start();
  }, [isPttListening, appendMessage, flushPlaybackQueue, sendCommandText]);

  return {
    wsState,
    modelName,
    forceFallback,
    setForceFallback,
    isMicStreaming,
    isCoachSpeaking,
    isPttListening,
    isBusy,
    coachMuted,
    setCoachMuted,
    transcript,
    toggleLiveMic,
    togglePushToTalk,
    sendCommandText,
    interruptPlayback: flushPlaybackQueue,
    appendMessage,
    reconnectLive: connectLive,
  };
}
