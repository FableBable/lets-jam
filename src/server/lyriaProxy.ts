import { GoogleGenAI } from '@google/genai';
import type { WebSocket } from 'ws';
import { getGeminiApiKey } from './reviewTake.js';

export const DEFAULT_LYRIA_PROMPT =
  'Warm Christmas ambient pad, soft celesta, gentle sleigh bells shimmer, cozy major chord bed, no vocals';

interface LyriaClientMessage {
  type?: 'config' | 'start' | 'update' | 'stop';
  bpm?: number;
  prompt?: string;
}

interface LyriaServerMessage {
  type: 'audio' | 'status' | 'error' | 'unavailable';
  data?: string;
  sampleRate?: number;
  channels?: number;
  message?: string;
}

interface LyriaAudioChunk {
  data?: string;
  mimeType?: string;
}

interface LyriaMusicMessage {
  serverContent?: {
    audioChunks?: LyriaAudioChunk[];
  };
}

interface LyriaMusicSession {
  setWeightedPrompts(params: {
    weightedPrompts: Array<{ text: string; weight: number }>;
  }): Promise<void> | void;
  setMusicGenerationConfig(params: {
    musicGenerationConfig: Record<string, unknown>;
  }): Promise<void> | void;
  play(): Promise<void> | void;
  stop?(): Promise<void> | void;
  close?(): void;
}

interface LyriaMusicApi {
  connect(params: {
    model: string;
    callbacks: {
      onmessage: (msg: LyriaMusicMessage) => void;
      onerror?: (err: unknown) => void;
      onclose?: () => void;
    };
  }): Promise<LyriaMusicSession>;
}

function sendLyriaFrame(ws: WebSocket, frame: LyriaServerMessage): void {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(frame));
  }
}

function buildSafeTextPrompt(rawPrompt?: string): string {
  const trimmed = rawPrompt?.trim();
  if (!trimmed) return DEFAULT_LYRIA_PROMPT;
  const lower = trimmed.toLowerCase();
  if (lower.includes('no vocals') || lower.includes('instrumental')) {
    return trimmed.slice(0, 240);
  }
  return `${trimmed.slice(0, 210)}, instrumental only, no vocals`;
}

function clampLyriaBpm(rawBpm?: number): number {
  if (typeof rawBpm !== 'number' || !Number.isFinite(rawBpm)) return 100;
  return Math.max(60, Math.min(180, Math.round(rawBpm)));
}

/**
 * Bridges `/ws/lyria` to Gemini Lyria RealTime (`models/lyria-realtime-exp`) using `v1beta`.
 * Strictly uses text-only weighted prompts (no artist imitation, no vocals) and streams
 * 48kHz stereo PCM16 chunks back to the browser. Cleanly closes session on WS disconnect.
 */
export async function attachLyriaProxySocket(
  ws: WebSocket,
  initialBpm?: number,
  initialPrompt?: string,
): Promise<void> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    sendLyriaFrame(ws, {
      type: 'unavailable',
      message: 'GEMINI_API_KEY is not configured for Lyria RealTime Christmas pad.',
    });
    ws.close(1000, 'Lyria unavailable');
    return;
  }

  let closed = false;
  let session: LyriaMusicSession | null = null;
  let currentBpm = clampLyriaBpm(initialBpm);
  let currentPrompt = buildSafeTextPrompt(initialPrompt);
  let started = false;

  const closeSession = () => {
    closed = true;
    if (session) {
      const s = session;
      session = null;
      try {
        void s.stop?.();
      } catch {
        // ignore stop error
      }
      try {
        s.close?.();
      } catch {
        // ignore close error
      }
    }
  };

  ws.on('close', closeSession);
  ws.on('error', closeSession);

  const applyConfigAndPlay = async (bpm: number, prompt: string) => {
    if (!session || closed) return;
    currentBpm = clampLyriaBpm(bpm);
    currentPrompt = buildSafeTextPrompt(prompt);

    await session.setWeightedPrompts({
      weightedPrompts: [{ text: currentPrompt, weight: 1.0 }],
    });

    await session.setMusicGenerationConfig({
      musicGenerationConfig: {
        bpm: currentBpm,
        guidance: 4.0,
        density: 0.45,
        brightness: 0.55,
        sampleRateHz: 48000,
        audioFormat: 'pcm16',
      },
    });

    if (!started) {
      started = true;
      await session.play();
      sendLyriaFrame(ws, {
        type: 'status',
        message: `Lyria Christmas pad streaming at ${currentBpm} BPM (48kHz stereo PCM16)`,
      });
    }
  };

  const model = process.env.LYRIA_MODEL?.trim() || 'models/lyria-realtime-exp';

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { apiVersion: 'v1beta' },
    });

    const liveWithMusic = ai.live as unknown as { music?: LyriaMusicApi };
    if (!liveWithMusic?.music || typeof liveWithMusic.music.connect !== 'function') {
      sendLyriaFrame(ws, {
        type: 'unavailable',
        message: 'Lyria RealTime API is not exposed by the installed @google/genai version.',
      });
      ws.close(1000, 'Lyria unavailable');
      return;
    }

    sendLyriaFrame(ws, {
      type: 'status',
      message: 'Connecting to Lyria RealTime Christmas pad...',
    });

    session = await liveWithMusic.music.connect({
      model,
      callbacks: {
        onmessage: (msg: LyriaMusicMessage) => {
          if (closed) return;
          const chunks = msg.serverContent?.audioChunks;
          if (!Array.isArray(chunks)) return;
          for (const chunk of chunks) {
            if (chunk?.data) {
              sendLyriaFrame(ws, {
                type: 'audio',
                data: chunk.data,
                sampleRate: 48000,
                channels: 2,
              });
            }
          }
        },
        onerror: (err: unknown) => {
          const message = err instanceof Error ? err.message : 'Lyria stream error';
          console.warn('[lyriaProxy] Lyria session error:', message);
          if (!closed) {
            sendLyriaFrame(ws, { type: 'unavailable', message });
          }
        },
        onclose: () => {
          session = null;
          if (!closed && ws.readyState === ws.OPEN) {
            ws.close(1000, 'Lyria session closed');
          }
        },
      },
    });

    if (closed) {
      closeSession();
      return;
    }

    await applyConfigAndPlay(currentBpm, currentPrompt);
  } catch (err) {
    const message = (err as Error).message || 'Failed to connect to Lyria RealTime';
    console.warn('[lyriaProxy] Connection unavailable:', message);
    sendLyriaFrame(ws, {
      type: 'unavailable',
      message: `Lyria pad unavailable: ${message}`,
    });
    if (ws.readyState === ws.OPEN) {
      ws.close(1000, 'Lyria unavailable');
    }
    closeSession();
    return;
  }

  ws.on('message', async (raw) => {
    if (closed || !session) return;
    let msg: LyriaClientMessage;
    try {
      msg = JSON.parse(String(raw)) as LyriaClientMessage;
    } catch {
      return;
    }

    if (msg.type === 'stop') {
      closeSession();
      if (ws.readyState === ws.OPEN) ws.close(1000, 'Stopped by client');
      return;
    }

    if (msg.type === 'config' || msg.type === 'start' || msg.type === 'update') {
      const nextBpm = msg.bpm !== undefined ? clampLyriaBpm(msg.bpm) : currentBpm;
      const nextPrompt = msg.prompt ? buildSafeTextPrompt(msg.prompt) : currentPrompt;
      if (nextBpm === currentBpm && nextPrompt === currentPrompt && started) {
        return;
      }
      try {
        await applyConfigAndPlay(nextBpm, nextPrompt);
      } catch (err) {
        console.warn('[lyriaProxy] Failed updating Lyria config:', (err as Error).message);
      }
    }
  });
}
