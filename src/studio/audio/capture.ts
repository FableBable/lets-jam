// Mic capture: raw mono PCM with exact AudioContext timestamps, plus live peaks for the waveform.

/** Peaks per second in `MicCapture.peaks`. */
export const PEAK_RATE = 100;

export interface CaptureOpenOptions {
  /** The one AudioContext the whole app shares (Tone's raw context). */
  ctx: AudioContext;
  /** true: raw mic, no echo cancellation (singer wears headphones). false: browser echo cancellation on, for speakers. */
  headphones: boolean;
  /** Demo and test mode: capture this buffer instead of the mic, and play it out loud so it can be heard. */
  demo?: AudioBuffer;
  /** Demo mode only: ctx time (seconds) at which the demo buffer's first sample should play. */
  demoAt?: number;
}

export interface CapturedTake {
  /** Everything captured between start() and stop(), mono. */
  pcm: Float32Array;
  /** ctx time (seconds) of pcm[0]. */
  startTime: number;
  sampleRate: number;
}

const WORKLET_NAME = 'lets-jam-capture';
const WORKLET_CODE = `
class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(2048);
    this.n = 0;
    this.frame = 0;
  }
  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const ch0 = input[0];
    if (!ch0) return true;
    const chans = input.length;
    for (let i = 0; i < ch0.length; i++) {
      if (this.n === 0) this.frame = currentFrame + i;
      let s = ch0[i];
      if (chans > 1) {
        for (let c = 1; c < chans; c++) s += input[c][i];
        s /= chans;
      }
      this.buf[this.n++] = s;
      if (this.n === 2048) {
        const out = this.buf;
        this.port.postMessage({ samples: out, frame: this.frame }, [out.buffer]);
        this.buf = new Float32Array(2048);
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('${WORKLET_NAME}', CaptureProcessor);
`;

const loaded = new WeakMap<AudioContext, Promise<void>>();

function ensureWorklet(ctx: AudioContext): Promise<void> {
  let p = loaded.get(ctx);
  if (!p) {
    const url = URL.createObjectURL(new Blob([WORKLET_CODE], { type: 'application/javascript' }));
    p = ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
    p.catch(() => loaded.delete(ctx));
    loaded.set(ctx, p);
  }
  return p;
}

export class MicCapture {
  /** Asks for the mic (unless `demo` is set) and builds the capture graph. Rejects with the getUserMedia error (name NotAllowedError, NotFoundError...). Captures nothing until start(). */
  static async open(opts: CaptureOpenOptions): Promise<MicCapture> {
    const { ctx } = opts;
    let stream: MediaStream | null = null;
    let latency = 0;
    if (!opts.demo) {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        const e = new Error('Microphone capture is not supported in this browser');
        e.name = 'NotSupportedError';
        throw e;
      }
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: !opts.headphones, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
      });
      const lat = (stream.getAudioTracks()[0]?.getSettings() as MediaTrackSettings & { latency?: number } | undefined)?.latency;
      latency = typeof lat === 'number' && Number.isFinite(lat) ? Math.min(0.2, Math.max(0, lat)) : 0;
    }
    try {
      await ensureWorklet(ctx);
    } catch (err) {
      stream?.getTracks().forEach((t) => t.stop());
      throw err;
    }
    return new MicCapture(opts, stream, latency);
  }

  private readonly ctx: AudioContext;
  private readonly demoBuffer: AudioBuffer | undefined;
  private readonly demoAt: number | undefined;
  private readonly stream: MediaStream | null;
  private readonly latency: number;
  private readonly nodes: AudioNode[] = [];
  private readonly node: AudioWorkletNode;
  private demoSource: AudioBufferSourceNode | null = null;
  private readonly peakList: number[] = [];
  private chunks: Float32Array[] = [];
  private total = 0;
  private first: number | null = null;
  private capturing = false;
  private done = false;
  private closed = false;
  private readonly win: number;
  private winCount = 0;
  private winMax = 0;

  private constructor(opts: CaptureOpenOptions, stream: MediaStream | null, latency: number) {
    const ctx = opts.ctx;
    this.ctx = ctx;
    this.stream = stream;
    this.latency = latency;
    this.demoBuffer = opts.demo;
    this.demoAt = opts.demoAt;
    this.win = Math.max(1, Math.round(ctx.sampleRate / PEAK_RATE));

    const node = new AudioWorkletNode(ctx, WORKLET_NAME, { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
    const sink = ctx.createGain();
    sink.gain.value = 0;
    node.connect(sink);
    sink.connect(ctx.destination);
    this.node = node;
    this.nodes.push(node, sink);

    if (stream) {
      const src = ctx.createMediaStreamSource(stream);
      src.connect(node);
      this.nodes.push(src);
    } else if (opts.demo) {
      const src = ctx.createBufferSource();
      src.buffer = opts.demo;
      const out = ctx.createGain();
      out.gain.value = 0.9;
      src.connect(node);
      src.connect(out);
      out.connect(ctx.destination);
      this.demoSource = src;
      this.nodes.push(src, out);
    }

    node.port.onmessage = (ev: MessageEvent) => {
      const d = ev.data as { samples: Float32Array; frame: number };
      this.onBlock(d.samples, d.frame);
    };
  }

  private onBlock(samples: Float32Array, frame: number): void {
    if (!this.capturing || this.done) return;
    if (this.first === null) this.first = frame / this.ctx.sampleRate;
    this.chunks.push(samples);
    this.total += samples.length;
    for (let i = 0; i < samples.length; i++) {
      const a = Math.abs(samples[i]);
      if (a > this.winMax) this.winMax = a;
      if (++this.winCount >= this.win) {
        this.peakList.push(Math.min(1, this.winMax));
        this.winCount = 0;
        this.winMax = 0;
      }
    }
  }

  get sampleRate(): number { return this.ctx.sampleRate; }
  /** Best estimate of mic input latency in seconds (0 when unknown, 0 in demo mode). */
  get inputLatency(): number { return this.latency; }
  /** One peak (max abs sample, 0..1) per 1/PEAK_RATE seconds since start(). Grows while capturing. Same array instance for the life of the take. */
  get peaks(): number[] { return this.peakList; }
  /** ctx time (seconds) of the first captured sample, or null before the first block arrives. */
  get startTime(): number | null { return this.first; }
  /** Begin capturing now (and, in demo mode, schedule the demo buffer to play at `demoAt`). */
  start(): void {
    if (this.capturing || this.done) return;
    this.capturing = true;
    if (this.demoSource && this.demoBuffer) {
      const now = this.ctx.currentTime;
      const at = this.demoAt ?? now;
      this.demoSource.start(at > now ? at : now);
    }
  }
  private build(): CapturedTake {
    const pcm = new Float32Array(this.total);
    let o = 0;
    for (const c of this.chunks) { pcm.set(c, o); o += c.length; }
    return { pcm, startTime: this.first ?? this.ctx.currentTime, sampleRate: this.ctx.sampleRate };
  }
  /** A copy of everything captured so far, without stopping. */
  snapshot(): CapturedTake { return this.build(); }
  /** Stop capturing and return the take. Safe to call once. */
  stop(): CapturedTake {
    if (!this.done) {
      this.done = true;
      this.capturing = false;
      if (this.demoSource) {
        try { this.demoSource.stop(); } catch { /* not started or already stopped */ }
      }
    }
    return this.build();
  }
  /** Release the mic and disconnect everything. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.done = true;
    this.capturing = false;
    if (this.demoSource) {
      try { this.demoSource.stop(); } catch { /* ignore */ }
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    for (const n of this.nodes) {
      try { n.disconnect(); } catch { /* ignore */ }
    }
    this.node.port.onmessage = null;
    this.node.port.close();
  }
}
