import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BandPart,
  BrowserPitchReport,
  CoachToolCall,
  MemberStatus,
  RecordedTakeLocal,
  RoomState,
  TakeMetadata,
  TakeReviewResult,
} from '../../shared/types.js';

export interface CoachCommandResponse {
  reply?: string;
  coachReply?: string;
  text?: string;
  toolCalls?: CoachToolCall[];
  modelUsed?: string;
}

function getInitialRoomId(): string {
  if (typeof window === 'undefined') return 'xmas-party';
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('room')?.trim();
  if (!raw) return 'xmas-party';
  return raw.replace(/[^a-zA-Z0-9_-]/g, '') || 'xmas-party';
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function useRoom() {
  const [roomId] = useState<string>(getInitialRoomId);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [activePart, setActivePartState] = useState<BandPart>('alto');
  const [memberName, setMemberNameState] = useState<string>('You');
  const patchQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const pendingPatchCountRef = useRef<number>(0);

  const fetchRoom = useCallback(async (): Promise<RoomState | null> => {
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}`);
      if (!res.ok) {
        throw new Error(`Failed to load room (${res.status})`);
      }
      const data = await res.json();
      const loaded: RoomState = data.room ?? data;
      setRoom(loaded);
      const you = loaded.members.find((m) => m.id === 'member-you');
      if (you) {
        setActivePartState(you.part);
        if (you.name) {
          setMemberNameState(you.name);
        }
      }
      setError(null);
      return loaded;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach studio server';
      setError(msg);
      return null;
    } finally {
      setLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    void fetchRoom();
    // Ensure URL reflects current room cleanly for sharing
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (!url.searchParams.get('room')) {
        url.searchParams.set('room', roomId);
        window.history.replaceState({}, '', url.toString());
      }
    }
  }, [fetchRoom, roomId]);

  const patchRoom = useCallback(
    async (patch: {
      bpm?: number;
      keySemitones?: number;
      loopStartBar?: number | null;
      loopEndBar?: number | null;
      memberName?: string;
      memberPart?: BandPart;
      memberStatus?: MemberStatus;
      part?: BandPart;
      status?: MemberStatus;
    }): Promise<RoomState | null> => {
      // Optimistically update local room state for snappy mobile UX
      setRoom((prev) => {
        if (!prev) return prev;
        const nextMembers = prev.members.map((m) => {
          if (m.id === 'member-you' || (!m.isSample && (m.name === memberName || m.name === 'You'))) {
            return {
              ...m,
              name: patch.memberName ?? m.name,
              part: patch.memberPart ?? patch.part ?? m.part,
              status: patch.memberStatus ?? patch.status ?? m.status,
            };
          }
          return m;
        });
        return {
          ...prev,
          bpm: patch.bpm ?? prev.bpm,
          keySemitones: patch.keySemitones ?? prev.keySemitones,
          loopStartBar: patch.loopStartBar !== undefined ? patch.loopStartBar : prev.loopStartBar,
          loopEndBar: patch.loopEndBar !== undefined ? patch.loopEndBar : prev.loopEndBar,
          members: nextMembers,
          updatedAt: new Date().toISOString(),
        };
      });

      pendingPatchCountRef.current += 1;

      const runPatch = async (): Promise<RoomState | null> => {
        try {
          const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch),
          });
          if (!res.ok) {
            throw new Error(`Room update failed (${res.status})`);
          }
          const data = await res.json();
          const updated: RoomState = data.room ?? data;
          if (pendingPatchCountRef.current <= 1) {
            setRoom(updated);
          }
          return updated;
        } catch (err) {
          console.warn('patchRoom failed:', err);
          return null;
        } finally {
          pendingPatchCountRef.current = Math.max(0, pendingPatchCountRef.current - 1);
        }
      };

      const queued = patchQueueRef.current.then(runPatch, runPatch);
      patchQueueRef.current = queued;
      return queued;
    },
    [roomId, memberName],
  );

  const setActivePart = useCallback(
    (part: BandPart) => {
      setActivePartState(part);
      void patchRoom({ memberPart: part, part, memberName });
    },
    [patchRoom, memberName],
  );

  const setMemberName = useCallback(
    (name: string) => {
      setMemberNameState(name);
      void patchRoom({ memberName: name, memberPart: activePart });
    },
    [patchRoom, activePart],
  );

  const uploadTake = useCallback(
    async (
      localTake: RecordedTakeLocal,
      part: BandPart,
      browserPitch: BrowserPitchReport,
    ): Promise<TakeMetadata> => {
      const audioBase64 = await blobToBase64(localTake.blob);
      const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/takes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          part,
          memberName: memberName.trim() || 'You',
          bpm: localTake.bpm,
          keySemitones: localTake.keySemitones,
          startBar: localTake.startBar,
          endBar: localTake.endBar,
          durationSec: localTake.durationSec,
          mimeType: localTake.mimeType || 'audio/wav',
          audioBase64,
          browserPitch,
        }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Upload take failed (${res.status}): ${errText}`);
      }
      const data = await res.json();
      const take: TakeMetadata = data.take ?? data;
      if (data.room) {
        setRoom(data.room);
      } else {
        await fetchRoom();
      }
      return take;
    },
    [roomId, memberName, fetchRoom],
  );

  const reviewTake = useCallback(
    async (takeId: string, browserPitch?: BrowserPitchReport): Promise<TakeReviewResult> => {
      const res = await fetch(
        `/api/rooms/${encodeURIComponent(roomId)}/takes/${encodeURIComponent(takeId)}/review`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ browserPitch }),
        },
      );
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Review take failed (${res.status}): ${errText}`);
      }
      const data = await res.json();
      const review: TakeReviewResult = data.review ?? data;
      if (data.room) {
        setRoom(data.room);
      } else {
        setRoom((prev) =>
          prev
            ? {
                ...prev,
                takes: prev.takes.map((t) => (t.id === takeId ? { ...t, review } : t)),
              }
            : prev,
        );
      }
      return review;
    },
    [roomId],
  );

  const approveTake = useCallback(
    async (takeId: string): Promise<TakeMetadata> => {
      const res = await fetch(
        `/api/rooms/${encodeURIComponent(roomId)}/takes/${encodeURIComponent(takeId)}/approve`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userConfirmed: true }),
        },
      );
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Approve take failed (${res.status}): ${errText}`);
      }
      const data = await res.json();
      const take: TakeMetadata = data.take ?? data;
      if (data.room) {
        setRoom(data.room);
      } else {
        await fetchRoom();
      }
      return take;
    },
    [roomId, fetchRoom],
  );

  const sendCoachCommand = useCallback(
    async (
      text: string,
      context: {
        activePart: BandPart;
        bpm: number;
        keySemitones: number;
        loopStartBar: number | null;
        loopEndBar: number | null;
        latestTakeId?: string;
        latestTakeLabel?: string;
      },
    ): Promise<CoachCommandResponse> => {
      const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/coach-command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          command: text,
          context,
        }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Coach command failed (${res.status}): ${errText}`);
      }
      return (await res.json()) as CoachCommandResponse;
    },
    [roomId],
  );

  return {
    roomId,
    room,
    loading,
    error,
    activePart,
    memberName,
    setActivePart,
    setMemberName,
    fetchRoom,
    patchRoom,
    uploadTake,
    reviewTake,
    approveTake,
    sendCoachCommand,
  };
}
