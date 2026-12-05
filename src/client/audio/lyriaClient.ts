export type LyriaStatus = 'idle' | 'connecting' | 'playing' | 'unavailable';

interface LyriaServerFrame {
  type: 'audio' | 'status' | 'error' | 'unavailable';
  data?: string;
  sampleRate?: number;
  channels?: number;
  message?: string;
}

export class LyriaPadClient {
  private ws: WebSocket | null = null;
  private audioCtx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();

  private volume = 0.22;
  private nextPlayTime = 0;
  private status: LyriaStatus = 'idle';
  private active = false;
  private statusListeners = new Set<(status: LyriaStatus, message?: string) => void>();

  isActive(): boolean {
    return this.active;
  }

  getStatus(): LyriaStatus {
    return this.status;
  }

  onStatus(cb: (status: LyriaStatus, message?: string) => void): () => void {
    this.statusListeners.add(cb);
    return () => {
      this.statusListeners.delete(cb);
    };
  }

  setVolume(vol: number): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(vol) ? vol : 0.22));
    this.volume = clamped;
    if (this.gainNode && this.audioCtx) {
      this.gainNode.gain.setTargetAtTime(clamped, this.audioCtx.currentTime, 0.03);
    }
  }

  async start(bpm = 100, prompt?: string): Promise<void> {
    this.stop();

    if (typeof window === 'undefined' || typeof WebSocket === 'undefined') {
      this.setStatus('unavailable', 'WebSocket unavailable');
      return;
    }

    try {
      const ctx = await this.ensureAudioContext();
      this.nextPlayTime = ctx.currentTime + 0.05;
    } catch {
      this.setStatus('unavailable', 'AudioContext unavailable');
      return;
    }

    this.active = true;
    this.setStatus('connecting', 'Connecting to Lyria Christmas pad...');

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const params = new URLSearchParams();
    if (Number.isFinite(bpm)) params.set('bpm', String(Math.round(bpm)));
    if (prompt) params.set('prompt', prompt);
    const qs = params.toString();
    const url = `${protocol}//${window.location.host}/ws/lyria${qs ? `?${qs}` : ''}`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        if (this.ws !== ws) return;
        try {
          ws.send(JSON.stringify({ type: 'config', bpm: Math.round(bpm), prompt }));
        } catch {
          // ignore
        }
      };

      ws.onmessage = (event) => {
        if (this.ws !== ws || !this.active) return;
        if (typeof event.data !== 'string') return;
        try {
          const frame = JSON.parse(event.data) as LyriaServerFrame;
          if (frame.type === 'audio' && frame.data) {
            if (this.status !== 'playing') {
              this.setStatus('playing', 'Lyria pad live');
            }
            this.schedulePcmChunk(frame.data, frame.sampleRate ?? 48000, frame.channels ?? 2);
          } else if (frame.type === 'unavailable' || frame.type === 'error') {
            this.setStatus('unavailable', frame.message ?? 'Lyria pad unavailable');
            this.stopInternal(false);
          } else if (frame.type === 'status' && frame.message) {
            this.setStatus(this.status, frame.message);
          }
        } catch {
          // Ignore malformed frames
        }
      };

      ws.onerror = () => {
        if (this.ws !== ws) return;
        this.setStatus('unavailable', 'Lyria pad connection unavailable');
        this.stopInternal(false);
      };

      ws.onclose = () => {
        if (this.ws !== ws) return;
        this.ws = null;
        if (this.active) {
          this.active = false;
          if (this.status === 'connecting') {
            this.setStatus('unavailable', 'Lyria pad unavailable');
          } else if (this.status !== 'unavailable') {
            this.setStatus('idle');
          }
        }
      };
    } catch {
      this.setStatus('unavailable', 'Failed to open Lyria WebSocket');
      this.stopInternal(false);
    }
  }

  stop(): void {
    this.stopInternal(true);
  }

  private stopInternal(resetToIdle: boolean): void {
    this.active = false;

    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      try {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close();
        }
      } catch {
        // ignore
      }
    }

    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeSources.clear();
    this.nextPlayTime = 0;

    if (resetToIdle) {
      this.setStatus('idle');
    }
  }

  private async ensureAudioContext(): Promise<AudioContext> {
    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AudioCtxCtor();
      this.gainNode = this.audioCtx.createGain();
      this.gainNode.gain.value = this.volume;
      this.gainNode.connect(this.audioCtx.destination);
    }
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  private schedulePcmChunk(base64Data: string, sampleRate: number, channels: number): void {
    if (!this.audioCtx || !this.gainNode) return;

    const bytes = decodeBase64(base64Data);
    const totalInt16 = Math.floor(bytes.byteLength / 2);
    const chCount = Math.max(1, Math.min(2, channels));
    const frameCount = Math.floor(totalInt16 / chCount);
    if (frameCount <= 0) return;

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const audioBuffer = this.audioCtx.createBuffer(chCount, frameCount, sampleRate);

    if (chCount === 2) {
      const left = audioBuffer.getChannelData(0);
      const right = audioBuffer.getChannelData(1);
      for (let i = 0; i < frameCount; i++) {
        const byteIdx = i * 4;
        left[i] = view.getInt16(byteIdx, true) / 32768;
        right[i] = view.getInt16(byteIdx + 2, true) / 32768;
      }
    } else {
      const mono = audioBuffer.getChannelData(0);
      for (let i = 0; i < frameCount; i++) {
        mono[i] = view.getInt16(i * 2, true) / 32768;
      }
    }

    const source = this.audioCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.gainNode);

    const now = this.audioCtx.currentTime;
    // Keep gapless scheduling; if buffer fell behind, gently resync 40ms ahead
    const startAt = Math.max(now + 0.04, this.nextPlayTime);
    this.nextPlayTime = startAt + audioBuffer.duration;

    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
    };
    source.start(startAt);
  }

  private setStatus(status: LyriaStatus, message?: string): void {
    this.status = status;
    for (const cb of this.statusListeners) {
      try {
        cb(status, message);
      } catch {
        // ignore
      }
    }
  }
}

function decodeBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export const lyriaPad = new LyriaPadClient();
