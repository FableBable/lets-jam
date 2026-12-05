import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import multer from 'multer';
import { WebSocketServer } from 'ws';
import type { BandPart, BrowserPitchReport, MemberStatus } from '../shared/types.js';
import { ApprovalRequiredError, roomStore } from './store.js';
import { getGeminiApiKey, reviewTakeWithGemini } from './reviewTake.js';
import { attachLiveCoachSocket, handleFallbackCoachCommand } from './liveCoach.js';
import { attachLyriaProxySocket } from './lyriaProxy.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveProjectRoot(): string {
  // Works both from `src/server/index.ts` (tsx dev) and `dist/server/server/index.js` (prod build)
  const candidates = [
    path.resolve(__dirname, '../..'),
    path.resolve(__dirname, '../../..'),
    process.cwd(),
  ];
  for (const dir of candidates) {
    if (existsSync(path.join(dir, 'package.json'))) {
      return dir;
    }
  }
  return process.cwd();
}

function parseOptionalNumber(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? n : undefined;
}

function parseOptionalJson<T>(val: unknown): T | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'object') return val as T;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function createAppServer(): {
  app: express.Express;
  server: http.Server;
  wss: WebSocketServer;
} {
  const app = express();
  const projectRoot = resolveProjectRoot();

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: 25 * 1024 * 1024, // 25 MB max audio take
    },
  });

  app.use(cors());
  app.use(express.json({ limit: '25mb' }));
  app.use(express.urlencoded({ extended: true, limit: '25mb' }));

  // Serve public-domain MIDI asset directly at /midi/*
  const publicMidiDir = path.join(projectRoot, 'public', 'midi');
  if (existsSync(publicMidiDir)) {
    app.use('/midi', express.static(publicMidiDir));
  }

  // Health check (never exposes API keys)
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'lets-jam',
      geminiConfigured: Boolean(getGeminiApiKey()),
      models: {
        live: process.env.GEMINI_LIVE_MODEL || 'gemini-4-live',
        review: process.env.GEMINI_REVIEW_MODEL || 'gemini-4-hydrogen',
        lyria: process.env.LYRIA_MODEL || 'models/lyria-realtime-exp',
      },
      timestamp: new Date().toISOString(),
    });
  });

  // Fetch or auto-initialize a rehearsal room (pre-seeds xmas-party or any shared room link)
  app.get('/api/rooms/:roomId', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const room = await roomStore.getOrCreateRoom(req.params.roomId);
      res.json(room);
    } catch (err) {
      next(err);
    }
  });

  // Update room settings (BPM, key, loop bars, member name/part/status)
  app.patch('/api/rooms/:roomId', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const updated = await roomStore.updateRoom(req.params.roomId, {
        name: typeof body.name === 'string' ? body.name : undefined,
        bpm: parseOptionalNumber(body.bpm),
        keySemitones: parseOptionalNumber(body.keySemitones),
        loopStartBar:
          body.loopStartBar === null ? null : parseOptionalNumber(body.loopStartBar),
        loopEndBar:
          body.loopEndBar === null ? null : parseOptionalNumber(body.loopEndBar),
        activePart: (body.activePart ?? body.memberPart ?? body.part) as BandPart | undefined,
        memberName: typeof body.memberName === 'string' ? body.memberName : undefined,
        memberStatus: (body.memberStatus ?? body.status) as MemberStatus | undefined,
      });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  // Upload a newly recorded take (supports BOTH multipart/form-data and JSON audioBase64)
  // CRITICAL INVARIANT: Takes are NEVER approved upon upload (`approved: false`).
  app.post(
    '/api/rooms/:roomId/takes',
    upload.any(),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const files = Array.isArray(req.files) ? req.files : [];
        const uploadedFile = files[0];

        let audioBuffer: Buffer | null = null;
        let mimeType = typeof body.mimeType === 'string' ? body.mimeType : 'audio/wav';

        if (uploadedFile && uploadedFile.buffer?.length) {
          audioBuffer = uploadedFile.buffer;
          if (uploadedFile.mimetype) {
            mimeType = uploadedFile.mimetype;
          }
        } else if (typeof body.audioBase64 === 'string' && body.audioBase64.trim()) {
          // Strip optional data URL prefix (e.g. data:audio/wav;base64,...)
          const rawB64 = body.audioBase64.replace(/^data:[^;]+;base64,/, '').trim();
          audioBuffer = Buffer.from(rawB64, 'base64');
        }

        if (!audioBuffer || audioBuffer.length === 0) {
          res.status(400).json({ error: 'Audio payload is required (multipart file or audioBase64).' });
          return;
        }

        const room = await roomStore.getOrCreateRoom(req.params.roomId);
        const browserPitch = parseOptionalJson<BrowserPitchReport>(body.browserPitch);

        const { take, room: updatedRoom } = await roomStore.createTake(
          req.params.roomId,
          {
            part: (String(body.part || 'alto').toLowerCase() as BandPart),
            memberName: typeof body.memberName === 'string' ? body.memberName : undefined,
            bpm: parseOptionalNumber(body.bpm) ?? room.bpm,
            keySemitones: parseOptionalNumber(body.keySemitones) ?? room.keySemitones,
            startBar: parseOptionalNumber(body.startBar) ?? room.loopStartBar ?? 1,
            endBar: parseOptionalNumber(body.endBar) ?? room.loopEndBar ?? 8,
            durationSec: parseOptionalNumber(body.durationSec),
            mimeType,
            browserPitch,
          },
          audioBuffer,
        );

        res.status(201).json({ take, room: updatedRoom });
      } catch (err) {
        next(err);
      }
    },
  );

  // Stream take audio (dynamically synthesizes WAV for sample stems at requested BPM & key)
  app.get(
    '/api/rooms/:roomId/takes/:takeId/audio',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const bpmOverride = parseOptionalNumber(req.query.bpm);
        const keyOverride = parseOptionalNumber(req.query.keySemitones ?? req.query.key);
        const audio = await roomStore.getTakeAudio(
          req.params.roomId,
          req.params.takeId,
          bpmOverride,
          keyOverride,
        );

        if (!audio) {
          res.status(404).json({ error: 'Take audio not found.' });
          return;
        }

        res.setHeader('Content-Type', audio.mimeType);
        res.setHeader('Content-Length', String(audio.buffer.length));
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Cache-Control', 'no-store');
        res.send(audio.buffer);
      } catch (err) {
        next(err);
      }
    },
  );

  // Review a recorded take using Gemini 4 (MEDIUM thinking) + strict browser/Gemini dual agreement
  app.post(
    '/api/rooms/:roomId/takes/:takeId/review',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { take } = await roomStore.getTake(req.params.roomId, req.params.takeId);
        if (!take) {
          res.status(404).json({ error: 'Take not found.' });
          return;
        }

        const audio = await roomStore.getTakeAudio(req.params.roomId, req.params.takeId);
        if (!audio) {
          res.status(404).json({ error: 'Take audio not found.' });
          return;
        }

        const body = (req.body ?? {}) as Record<string, unknown>;
        const incomingPitch = parseOptionalJson<BrowserPitchReport>(body.browserPitch);
        const browserPitch: BrowserPitchReport = incomingPitch ??
          take.browserPitch ?? {
            part: take.part,
            bpm: take.bpm,
            keySemitones: take.keySemitones,
            startBar: take.startBar,
            endBar: take.endBar,
            overallCentsOffset: 0,
            entryTimingOffsetMs: 0,
            bars: [],
          };

        const review = await reviewTakeWithGemini(take, audio.buffer, browserPitch);
        const saved = await roomStore.saveTakeReview(
          req.params.roomId,
          req.params.takeId,
          review,
          browserPitch,
        );

        res.json({ review, take: saved.take, room: saved.room });
      } catch (err) {
        next(err);
      }
    },
  );

  // CRITICAL HUMAN-IN-THE-LOOP SAFETY GATE:
  // Only explicit user tap (`userConfirmed === true`) may approve a take into the band mix.
  app.post(
    '/api/rooms/:roomId/takes/:takeId/approve',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        if (body.userConfirmed !== true) {
          res.status(403).json({
            error:
              'Take approval requires explicit user confirmation (userConfirmed: true). Voice commands only open the Approve card.',
          });
          return;
        }

        const { take, room } = await roomStore.approveTake(
          req.params.roomId,
          req.params.takeId,
          body.userConfirmed,
        );
        res.json({ take, room });
      } catch (err) {
        if (err instanceof ApprovalRequiredError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        next(err);
      }
    },
  );

  // Fallback Push-to-Talk / Quick Command Coach endpoint (Gemini 4 MEDIUM thinking + deterministic fallback)
  app.post(
    '/api/rooms/:roomId/coach-command',
    upload.any(),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const files = Array.isArray(req.files) ? req.files : [];
        const uploadedAudio = files[0];

        let audioBase64: string | undefined;
        let mimeType = typeof body.mimeType === 'string' ? body.mimeType : undefined;

        if (uploadedAudio && uploadedAudio.buffer?.length) {
          audioBase64 = uploadedAudio.buffer.toString('base64');
          mimeType = uploadedAudio.mimetype || mimeType;
        } else if (typeof body.audioBase64 === 'string' && body.audioBase64.trim()) {
          audioBase64 = body.audioBase64.replace(/^data:[^;]+;base64,/, '').trim();
        }

        const text =
          typeof body.text === 'string'
            ? body.text
            : typeof body.command === 'string'
              ? body.command
              : '';

        const context = parseOptionalJson<Record<string, unknown>>(body.context);

        const result = await handleFallbackCoachCommand({
          roomId: req.params.roomId,
          text,
          audioBase64,
          mimeType,
          context: context as Parameters<typeof handleFallbackCoachCommand>[0]['context'],
        });

        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // Production static frontend + SPA fallback
  const clientDistDir = path.join(projectRoot, 'dist', 'client');
  if (existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/ws/')) {
        next();
        return;
      }
      const indexPath = path.join(clientDistDir, 'index.html');
      if (existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        next();
      }
    });
  }

  // Global Express error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status =
      typeof (err as { statusCode?: unknown })?.statusCode === 'number'
        ? (err as { statusCode: number }).statusCode
        : 500;
    const message = err instanceof Error ? err.message : 'Internal server error';
    if (status >= 500) {
      console.error('[server] Error:', message);
    }
    res.status(status).json({ error: message });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    try {
      const host = request.headers.host || 'localhost';
      const url = new URL(request.url || '/', `http://${host}`);

      if (url.pathname === '/ws/live') {
        const roomId = url.searchParams.get('roomId') || 'xmas-party';
        wss.handleUpgrade(request, socket, head, (ws) => {
          void attachLiveCoachSocket(ws, roomId);
        });
        return;
      }

      if (url.pathname === '/ws/lyria') {
        const bpmParam = parseOptionalNumber(url.searchParams.get('bpm'));
        const promptParam = url.searchParams.get('prompt') || undefined;
        wss.handleUpgrade(request, socket, head, (ws) => {
          void attachLyriaProxySocket(ws, bpmParam, promptParam);
        });
        return;
      }

      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
    } catch {
      socket.destroy();
    }
  });

  return { app, server, wss };
}

function isDirectExecution(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(path.resolve(entry)).href;
  } catch {
    return false;
  }
}

if (isDirectExecution()) {
  const port = Number(process.env.PORT) || 8080;
  const { server } = createAppServer();
  server.listen(port, () => {
    console.log(`[lets-jam] Server listening on http://localhost:${port}`);
  });
}
