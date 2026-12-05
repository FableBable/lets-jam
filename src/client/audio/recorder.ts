import { JINGLE_BELLS_SONG } from '../../shared/songData.js';
import type { RecordTakeOptions, RecordedTakeLocal } from '../../shared/types.js';
import { guideTrack } from './guideTrack.js';
import { encodeWavMono } from './wavUtils.js';

interface ActiveRecordingSession {
  finishEarly: () => void;
}

export class TakeRecorder {
  private recording = false;
  private activeSession: ActiveRecordingSession | null = null;

  isRecording(): boolean {
    return this.recording;
  }

  stopRecording(): void {
    if (this.activeSession) {
      this.activeSession.finishEarly();
    }
  }

  async recordTake(options: RecordTakeOptions): Promise<RecordedTakeLocal> {
    if (this.recording) {
      this.stopRecording();
    }

    const bpm = Math.max(40, Math.min(180, options.bpm || JINGLE_BELLS_SONG.defaultBpm));
    const keySemitones = Math.max(-6, Math.min(6, Math.round(options.keySemitones || 0)));
    const startBar = Math.max(1, Math.min(JINGLE_BELLS_SONG.totalBars, Math.floor(options.startBar || 1)));
    const endBar = Math.max(
      startBar,
      Math.min(JINGLE_BELLS_SONG.totalBars, Math.floor(options.endBar || JINGLE_BELLS_SONG.totalBars)),
    );
    const countInBeats = options.countInBeats ?? 4;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Microphone access is unavailable in this browser.');
    }

    this.recording = true;
    guideTrack.stop();

    let stream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    let sourceNode: MediaStreamAudioSourceNode | null = null;
    let processorNode: ScriptProcessorNode | null = null;
    let silentGain: GainNode | null = null;
    let autoStopTimer: ReturnType<typeof setTimeout> | null = null;
    let countInAborted = false;
    let cancelSleep: (() => void) | null = null;

    const cleanup = () => {
      if (autoStopTimer !== null) {
        clearTimeout(autoStopTimer);
        autoStopTimer = null;
      }
      guideTrack.stop();
      if (processorNode) {
        processorNode.onaudioprocess = null;
        try {
          processorNode.disconnect();
        } catch {
          // ignore
        }
        processorNode = null;
      }
      if (sourceNode) {
        try {
          sourceNode.disconnect();
        } catch {
          // ignore
        }
        sourceNode = null;
      }
      if (silentGain) {
        try {
          silentGain.disconnect();
        } catch {
          // ignore
        }
        silentGain = null;
      }
      if (stream) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        stream = null;
      }
      if (audioCtx) {
        void audioCtx.close().catch(() => {});
        audioCtx = null;
      }
      this.activeSession = null;
      this.recording = false;
    };

    try {
      // Request mic with echo cancellation + noise suppression + AGC
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });

      // Prepare guide track
      await guideTrack.init();
      guideTrack.setTempo(bpm);
      guideTrack.setKey(keySemitones);
      guideTrack.setActivePart(options.part);

      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtx = new AudioCtxCtor();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }
      const sampleRate = audioCtx.sampleRate;

      // Allow stopRecording() to cancel during count-in
      this.activeSession = {
        finishEarly: () => {
          countInAborted = true;
          cancelSleep?.();
        },
      };

      // Optional count-in
      const beatMs = (60 / bpm) * 1000;
      for (let beat = countInBeats; beat >= 1; beat--) {
        if (countInAborted) break;
        options.onCountIn?.(beat);
        guideTrack.playClick(beat === countInBeats);
        await new Promise<void>((resolve) => {
          const timer = setTimeout(() => {
            cancelSleep = null;
            resolve();
          }, beatMs);
          cancelSleep = () => {
            clearTimeout(timer);
            cancelSleep = null;
            resolve();
          };
        });
      }
      options.onCountIn?.(0);

      if (countInAborted) {
        const emptyPcm = new Float32Array(0);
        const blob = encodeWavMono(emptyPcm, sampleRate);
        cleanup();
        return {
          blob,
          mimeType: 'audio/wav',
          pcmFloat32: emptyPcm,
          sampleRate,
          durationSec: 0,
          startBar,
          endBar,
          bpm,
          keySemitones,
        };
      }

      // Begin sample-accurate mono PCM capture
      const chunks: Float32Array[] = [];
      let totalSamplesCaptured = 0;

      sourceNode = audioCtx.createMediaStreamSource(stream);
      processorNode = audioCtx.createScriptProcessor(4096, 1, 1);
      silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;

      let capturing = true;
      processorNode.onaudioprocess = (event) => {
        if (!capturing) return;
        const input = event.inputBuffer.getChannelData(0);
        const copy = new Float32Array(input.length);
        copy.set(input);
        chunks.push(copy);
        totalSamplesCaptured += copy.length;
      };

      sourceNode.connect(processorNode);
      processorNode.connect(silentGain);
      silentGain.connect(audioCtx.destination);

      const totalBars = endBar - startBar + 1;
      const expectedDurationSec = totalBars * 4 * (60 / bpm);
      const maxExpectedSamples = Math.ceil((expectedDurationSec + 0.15) * sampleRate);

      return await new Promise<RecordedTakeLocal>((resolve) => {
        let settled = false;

        const finalize = (stoppedEarly: boolean) => {
          if (settled) return;
          settled = true;
          capturing = false;

          const targetLen = stoppedEarly
            ? totalSamplesCaptured
            : Math.min(totalSamplesCaptured, maxExpectedSamples);
          const merged = new Float32Array(targetLen);
          let writeOffset = 0;
          for (const chunk of chunks) {
            if (writeOffset >= targetLen) break;
            const toCopy = Math.min(chunk.length, targetLen - writeOffset);
            merged.set(chunk.subarray(0, toCopy), writeOffset);
            writeOffset += toCopy;
          }

          const durationSec = sampleRate > 0 ? merged.length / sampleRate : 0;
          const blob = encodeWavMono(merged, sampleRate);

          cleanup();
          resolve({
            blob,
            mimeType: 'audio/wav',
            pcmFloat32: merged,
            sampleRate,
            durationSec,
            startBar,
            endBar,
            bpm,
            keySemitones,
          });
        };

        this.activeSession = {
          finishEarly: () => finalize(true),
        };

        // Start guide track aligned cleanly at startBar for one pass of startBar..endBar
        void guideTrack.playOnceRange(startBar, endBar);

        // Auto-stop right after endBar finishes
        autoStopTimer = setTimeout(() => {
          finalize(false);
        }, Math.round(expectedDurationSec * 1000) + 90);
      });
    } catch (err) {
      cleanup();
      throw err;
    }
  }
}

export const takeRecorder = new TakeRecorder();
