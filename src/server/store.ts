import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { JINGLE_BELLS_SONG } from '../shared/songData.js';
import type {
  BandMember,
  BandPart,
  BrowserPitchReport,
  MemberStatus,
  RoomState,
  TakeMetadata,
  TakeReviewResult,
} from '../shared/types.js';
import {
  buildSeededSampleTakes,
  generateSampleTakeWav,
  isSampleTakeId,
} from './sampleWav.js';

const DATA_ROOT = process.env.LETS_JAM_DATA_DIR || '/tmp/lets-jam-data';
const ROOMS_DIR = path.join(DATA_ROOT, 'rooms');
const AUDIO_DIR = path.join(DATA_ROOT, 'audio');
const FIRESTORE_COLLECTION = 'lets_jam_rooms';

const VALID_PARTS: readonly BandPart[] = ['soprano', 'alto', 'keys', 'guitar', 'drums'];
const VALID_STATUSES: readonly MemberStatus[] = ['idle', 'rehearsing', 'recording', 'approved'];

export interface RoomPatch {
  name?: string;
  bpm?: number;
  keySemitones?: number;
  loopStartBar?: number | null;
  loopEndBar?: number | null;
  activePart?: BandPart;
  memberName?: string;
  memberStatus?: MemberStatus;
}

export interface CreateTakeInput {
  part: BandPart;
  memberName?: string;
  bpm: number;
  keySemitones: number;
  startBar: number;
  endBar: number;
  durationSec?: number;
  mimeType?: string;
  browserPitch?: BrowserPitchReport;
}

export class ApprovalRequiredError extends Error {
  statusCode = 403;
  constructor(message = 'Explicit user confirmation (userConfirmed: true) is required to approve a take.') {
    super(message);
    this.name = 'ApprovalRequiredError';
  }
}

interface FirestoreLike {
  collection(name: string): {
    doc(id: string): {
      get(): Promise<{ exists: boolean; data(): unknown }>;
      set(data: Record<string, unknown>, opts?: { merge?: boolean }): Promise<unknown>;
    };
  };
}

interface GcsBucketLike {
  file(name: string): {
    save(data: Buffer, opts?: { contentType?: string; resumable?: boolean }): Promise<unknown>;
    exists(): Promise<[boolean]>;
    download(): Promise<[Buffer]>;
  };
}

interface GcpClients {
  firestore: FirestoreLike | null;
  bucket: GcsBucketLike | null;
}

function sanitizeId(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64);
  return cleaned || 'xmas-party';
}

function capitalizePart(part: BandPart): string {
  return part.charAt(0).toUpperCase() + part.slice(1);
}

function extensionFromMime(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('wav')) return 'wav';
  if (lower.includes('webm')) return 'webm';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
  return 'bin';
}

function createSeededRoom(roomId: string): RoomState {
  const now = new Date().toISOString();
  const displayName =
    roomId === 'xmas-party'
      ? 'Christmas Party Band'
      : roomId
          .split(/[-_]+/)
          .filter(Boolean)
          .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
          .join(' ');

  const members: BandMember[] = [
    {
      id: 'member-maya',
      name: 'Maya',
      part: 'soprano',
      status: 'approved',
      isSample: true,
      latestApprovedTakeId: 'sample-soprano-1',
    },
    {
      id: 'member-alex',
      name: 'Alex',
      part: 'keys',
      status: 'approved',
      isSample: true,
      latestApprovedTakeId: 'sample-keys-1',
    },
    {
      id: 'member-sam',
      name: 'Sam',
      part: 'guitar',
      status: 'approved',
      isSample: true,
      latestApprovedTakeId: 'sample-guitar-1',
    },
    {
      id: 'member-jordan',
      name: 'Jordan',
      part: 'drums',
      status: 'rehearsing',
      isSample: false,
    },
    {
      id: 'member-you',
      name: 'You',
      part: 'alto',
      status: 'idle',
      isSample: false,
    },
  ];

  const takes = buildSeededSampleTakes(roomId, JINGLE_BELLS_SONG.defaultBpm, 0, now);

  return {
    id: roomId,
    name: displayName,
    songId: JINGLE_BELLS_SONG.id,
    songTitle: 'Jingle Bells (1857, Public Domain)',
    bpm: JINGLE_BELLS_SONG.defaultBpm,
    keySemitones: 0,
    loopStartBar: null,
    loopEndBar: null,
    members,
    takes,
    updatedAt: now,
  };
}

class RoomStore {
  private readonly rooms = new Map<string, RoomState>();
  private readonly audioCache = new Map<string, { buffer: Buffer; mimeType: string }>();
  private gcpInitPromise: Promise<GcpClients> | null = null;
  private diskReady = false;

  private async ensureDiskDirs(): Promise<void> {
    if (this.diskReady) return;
    await fs.mkdir(ROOMS_DIR, { recursive: true });
    await fs.mkdir(AUDIO_DIR, { recursive: true });
    this.diskReady = true;
  }

  private isGcpEnabled(): boolean {
    return Boolean(process.env.GOOGLE_CLOUD_PROJECT && process.env.GCS_BUCKET);
  }

  private async getGcpClients(): Promise<GcpClients> {
    if (!this.isGcpEnabled()) {
      return { firestore: null, bucket: null };
    }
    if (!this.gcpInitPromise) {
      this.gcpInitPromise = (async () => {
        let firestore: FirestoreLike | null = null;
        let bucket: GcsBucketLike | null = null;
        try {
          const { Firestore } = await import('@google-cloud/firestore');
          firestore = new Firestore({
            projectId: process.env.GOOGLE_CLOUD_PROJECT,
          }) as unknown as FirestoreLike;
        } catch (err) {
          console.warn('[store] Firestore init failed; using local disk fallback:', (err as Error).message);
        }
        try {
          const { Storage } = await import('@google-cloud/storage');
          const storage = new Storage({
            projectId: process.env.GOOGLE_CLOUD_PROJECT,
          });
          bucket = storage.bucket(process.env.GCS_BUCKET!) as unknown as GcsBucketLike;
        } catch (err) {
          console.warn('[store] GCS init failed; using local disk fallback:', (err as Error).message);
        }
        return { firestore, bucket };
      })();
    }
    return this.gcpInitPromise;
  }

  private roomJsonPath(roomId: string): string {
    return path.join(ROOMS_DIR, `${roomId}.json`);
  }

  private audioFilePath(roomId: string, takeId: string, mimeType: string): string {
    const ext = extensionFromMime(mimeType);
    return path.join(AUDIO_DIR, roomId, `${takeId}.${ext}`);
  }

  private async persistRoom(room: RoomState): Promise<void> {
    this.rooms.set(room.id, room);

    try {
      await this.ensureDiskDirs();
      await fs.writeFile(this.roomJsonPath(room.id), JSON.stringify(room, null, 2), 'utf8');
    } catch (err) {
      console.warn('[store] Local room persistence warning:', (err as Error).message);
    }

    if (this.isGcpEnabled()) {
      try {
        const { firestore } = await this.getGcpClients();
        if (firestore) {
          await firestore
            .collection(FIRESTORE_COLLECTION)
            .doc(room.id)
            .set(JSON.parse(JSON.stringify(room)) as Record<string, unknown>, { merge: true });
        }
      } catch (err) {
        console.warn('[store] Firestore sync skipped (fallback active):', (err as Error).message);
      }
    }
  }

  private async loadRoomFromDisk(roomId: string): Promise<RoomState | null> {
    try {
      const raw = await fs.readFile(this.roomJsonPath(roomId), 'utf8');
      return JSON.parse(raw) as RoomState;
    } catch {
      return null;
    }
  }

  private async loadRoomFromFirestore(roomId: string): Promise<RoomState | null> {
    if (!this.isGcpEnabled()) return null;
    try {
      const { firestore } = await this.getGcpClients();
      if (!firestore) return null;
      const snap = await firestore.collection(FIRESTORE_COLLECTION).doc(roomId).get();
      if (!snap.exists) return null;
      return snap.data() as RoomState;
    } catch (err) {
      console.warn('[store] Firestore read failed (fallback active):', (err as Error).message);
      return null;
    }
  }

  async getOrCreateRoom(rawRoomId: string): Promise<RoomState> {
    const roomId = sanitizeId(rawRoomId);
    const cached = this.rooms.get(roomId);
    if (cached) return cached;

    const fromDisk = await this.loadRoomFromDisk(roomId);
    if (fromDisk) {
      this.rooms.set(roomId, fromDisk);
      return fromDisk;
    }

    const fromCloud = await this.loadRoomFromFirestore(roomId);
    if (fromCloud) {
      this.rooms.set(roomId, fromCloud);
      return fromCloud;
    }

    const seeded = createSeededRoom(roomId);
    await this.persistRoom(seeded);
    return seeded;
  }

  async updateRoom(rawRoomId: string, patch: RoomPatch): Promise<RoomState> {
    const room = await this.getOrCreateRoom(rawRoomId);

    if (typeof patch.name === 'string' && patch.name.trim()) {
      room.name = patch.name.trim().slice(0, 80);
    }

    if (typeof patch.bpm === 'number' && Number.isFinite(patch.bpm)) {
      room.bpm = Math.max(40, Math.min(160, Math.round(patch.bpm)));
    }

    if (typeof patch.keySemitones === 'number' && Number.isFinite(patch.keySemitones)) {
      room.keySemitones = Math.max(-6, Math.min(6, Math.round(patch.keySemitones)));
    }

    if (patch.loopStartBar === null || patch.loopEndBar === null) {
      room.loopStartBar = null;
      room.loopEndBar = null;
    } else if (
      typeof patch.loopStartBar === 'number' &&
      typeof patch.loopEndBar === 'number' &&
      Number.isFinite(patch.loopStartBar) &&
      Number.isFinite(patch.loopEndBar)
    ) {
      const s = Math.max(1, Math.min(JINGLE_BELLS_SONG.totalBars, Math.round(patch.loopStartBar)));
      const e = Math.max(s, Math.min(JINGLE_BELLS_SONG.totalBars, Math.round(patch.loopEndBar)));
      room.loopStartBar = s;
      room.loopEndBar = e;
    }

    // Keep sample stem metadata in sync with current room tempo & key
    const sampleDurationSec = Number(((JINGLE_BELLS_SONG.totalBars * 4 * 60) / room.bpm).toFixed(2));
    for (const take of room.takes) {
      if (take.isSample) {
        take.bpm = room.bpm;
        take.keySemitones = room.keySemitones;
        take.durationSec = sampleDurationSec;
      }
    }

    // Update the active user's member row ("member-you") if requested
    const you = room.members.find((m) => m.id === 'member-you');
    if (you) {
      if (patch.activePart && VALID_PARTS.includes(patch.activePart)) {
        you.part = patch.activePart;
      }
      if (typeof patch.memberName === 'string' && patch.memberName.trim()) {
        you.name = patch.memberName.trim().slice(0, 40);
      }
      if (patch.memberStatus && VALID_STATUSES.includes(patch.memberStatus)) {
        you.status = patch.memberStatus;
      }
    }

    room.updatedAt = new Date().toISOString();
    await this.persistRoom(room);
    return room;
  }

  /**
   * Creates a new user-recorded take.
   * CRITICAL SAFETY INVARIANT: `approved` is ALWAYS `false` on creation.
   * Only `approveTake(roomId, takeId, true)` may set `approved = true`.
   */
  async createTake(
    rawRoomId: string,
    input: CreateTakeInput,
    audioBuffer: Buffer,
  ): Promise<{ take: TakeMetadata; room: RoomState }> {
    const room = await this.getOrCreateRoom(rawRoomId);
    const part: BandPart = VALID_PARTS.includes(input.part) ? input.part : 'alto';
    const bpm = Math.max(40, Math.min(160, Math.round(input.bpm || room.bpm)));
    const keySemitones = Math.max(
      -6,
      Math.min(6, Math.round(Number.isFinite(input.keySemitones) ? input.keySemitones : room.keySemitones)),
    );
    const startBar = Math.max(1, Math.min(JINGLE_BELLS_SONG.totalBars, Math.round(input.startBar || 1)));
    const endBar = Math.max(
      startBar,
      Math.min(JINGLE_BELLS_SONG.totalBars, Math.round(input.endBar || JINGLE_BELLS_SONG.totalBars)),
    );

    const existingUserPartTakes = room.takes.filter((t) => !t.isSample && t.part === part);
    const takeNumber = existingUserPartTakes.length + 1;
    const takeId = `take-${part}-${takeNumber}-${crypto.randomBytes(3).toString('hex')}`;
    const mimeType = input.mimeType || 'audio/wav';
    const expectedDuration = ((endBar - startBar + 1) * 4 * 60) / bpm;
    const durationSec =
      typeof input.durationSec === 'number' && Number.isFinite(input.durationSec) && input.durationSec > 0
        ? Number(input.durationSec.toFixed(2))
        : Number(expectedDuration.toFixed(2));

    const you = room.members.find((m) => m.id === 'member-you');
    const memberName = (input.memberName?.trim() || you?.name || 'You').slice(0, 40);

    const take: TakeMetadata = {
      id: takeId,
      roomId: room.id,
      takeNumber,
      label: `${capitalizePart(part)} - take ${takeNumber}`,
      part,
      memberName,
      isSample: false,
      approved: false, // STRICT INVARIANT: never approved on creation
      bpm,
      keySemitones,
      startBar,
      endBar,
      durationSec,
      audioUrl: `/api/rooms/${encodeURIComponent(room.id)}/takes/${encodeURIComponent(takeId)}/audio`,
      mimeType,
      browserPitch: input.browserPitch,
      createdAt: new Date().toISOString(),
    };

    // Persist audio blob to memory + local disk (+ optional GCS)
    const cacheKey = `${room.id}:${takeId}`;
    this.audioCache.set(cacheKey, { buffer: audioBuffer, mimeType });

    try {
      await this.ensureDiskDirs();
      const targetPath = this.audioFilePath(room.id, takeId, mimeType);
      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.writeFile(targetPath, audioBuffer);
    } catch (err) {
      console.warn('[store] Local audio write warning:', (err as Error).message);
    }

    if (this.isGcpEnabled()) {
      try {
        const { bucket } = await this.getGcpClients();
        if (bucket) {
          const objectName = `rooms/${room.id}/takes/${takeId}.${extensionFromMime(mimeType)}`;
          await bucket.file(objectName).save(audioBuffer, {
            contentType: mimeType,
            resumable: false,
          });
        }
      } catch (err) {
        console.warn('[store] GCS audio upload skipped (fallback active):', (err as Error).message);
      }
    }

    room.takes.push(take);
    if (you) {
      you.part = part;
      you.name = memberName;
      if (you.status === 'idle' || you.status === 'recording') {
        you.status = 'rehearsing';
      }
    }
    room.updatedAt = new Date().toISOString();
    await this.persistRoom(room);
    return { take, room };
  }

  async getTake(rawRoomId: string, takeId: string): Promise<{ room: RoomState; take?: TakeMetadata }> {
    const room = await this.getOrCreateRoom(rawRoomId);
    const take = room.takes.find((t) => t.id === takeId);
    return { room, take };
  }

  async getTakeAudio(
    rawRoomId: string,
    takeId: string,
    bpmOverride?: number,
    keyOverride?: number,
  ): Promise<{ buffer: Buffer; mimeType: string } | null> {
    const room = await this.getOrCreateRoom(rawRoomId);

    if (isSampleTakeId(takeId)) {
      const bpm = typeof bpmOverride === 'number' && Number.isFinite(bpmOverride) ? bpmOverride : room.bpm;
      const key =
        typeof keyOverride === 'number' && Number.isFinite(keyOverride) ? keyOverride : room.keySemitones;
      const wav = generateSampleTakeWav(takeId, bpm, key);
      if (!wav) return null;
      return { buffer: wav, mimeType: 'audio/wav' };
    }

    const take = room.takes.find((t) => t.id === takeId);
    if (!take) return null;

    const cacheKey = `${room.id}:${takeId}`;
    const inMem = this.audioCache.get(cacheKey);
    if (inMem) return inMem;

    try {
      const filePath = this.audioFilePath(room.id, takeId, take.mimeType);
      const buffer = await fs.readFile(filePath);
      this.audioCache.set(cacheKey, { buffer, mimeType: take.mimeType });
      return { buffer, mimeType: take.mimeType };
    } catch {
      // Fall through to GCS if configured
    }

    if (this.isGcpEnabled()) {
      try {
        const { bucket } = await this.getGcpClients();
        if (bucket) {
          const objectName = `rooms/${room.id}/takes/${takeId}.${extensionFromMime(take.mimeType)}`;
          const file = bucket.file(objectName);
          const [exists] = await file.exists();
          if (exists) {
            const [buffer] = await file.download();
            this.audioCache.set(cacheKey, { buffer, mimeType: take.mimeType });
            return { buffer, mimeType: take.mimeType };
          }
        }
      } catch (err) {
        console.warn('[store] GCS audio read skipped:', (err as Error).message);
      }
    }

    return null;
  }

  async saveTakeReview(
    rawRoomId: string,
    takeId: string,
    review: TakeReviewResult,
    browserPitch?: BrowserPitchReport,
  ): Promise<{ room: RoomState; take: TakeMetadata }> {
    const room = await this.getOrCreateRoom(rawRoomId);
    const take = room.takes.find((t) => t.id === takeId);
    if (!take) {
      throw new Error(`Take "${takeId}" not found in room "${room.id}"`);
    }
    take.review = review;
    if (browserPitch) {
      take.browserPitch = browserPitch;
    }
    room.updatedAt = new Date().toISOString();
    await this.persistRoom(room);
    return { room, take };
  }

  /**
   * CRITICAL SAFETY GATE:
   * ONLY this method may mark a user take as approved (`approved = true`),
   * and ONLY when `userConfirmed === true`.
   */
  async approveTake(
    rawRoomId: string,
    takeId: string,
    userConfirmed: unknown,
  ): Promise<{ room: RoomState; take: TakeMetadata }> {
    if (userConfirmed !== true) {
      throw new ApprovalRequiredError();
    }

    const room = await this.getOrCreateRoom(rawRoomId);
    const take = room.takes.find((t) => t.id === takeId);
    if (!take) {
      throw new Error(`Take "${takeId}" not found in room "${room.id}"`);
    }

    take.approved = true;
    const you = room.members.find((m) => m.id === 'member-you');
    if (you && !take.isSample) {
      you.part = take.part;
      you.status = 'approved';
      you.latestApprovedTakeId = take.id;
    }

    room.updatedAt = new Date().toISOString();
    await this.persistRoom(room);
    return { room, take };
  }
}

export const roomStore = new RoomStore();

// Pre-seed default room on startup (best-effort)
void roomStore.getOrCreateRoom('xmas-party');
