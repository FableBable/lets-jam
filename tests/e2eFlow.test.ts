import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { createAppServer } from '../src/server/index.js';
import { createDemoPitchReport } from '../src/client/audio/pitchDetector.js';
import { encodeWavBuffer } from '../src/client/audio/wavUtils.js';
import type { RoomState, TakeMetadata, TakeReviewResult } from '../src/shared/types.js';

describe('End-to-End Rehearsal Flow ("Let\'s Jam" Core Hackathon Scenario)', () => {
  let baseUrl = '';
  let closeServer: () => Promise<void>;

  beforeAll(async () => {
    const { server } = createAppServer();
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
  });

  afterAll(async () => {
    if (closeServer) await closeServer();
  });

  it('completes the full 5-step Alto rehearsal, pitch review, approval gate, and band mix flow', async () => {
    const roomId = `e2e-xmas-${Date.now()}`;

    // Step 0: Open room link -> check pre-seeded SAMPLE stems (Keys, Guitar, Soprano)
    const roomRes = await fetch(`${baseUrl}/api/rooms/${roomId}`);
    expect(roomRes.status).toBe(200);
    const initialRoom = (await roomRes.json()) as RoomState;
    expect(initialRoom.songId).toBe('jingle-bells-1857');
    expect(initialRoom.takes.filter((t) => t.isSample && t.approved)).toHaveLength(3);

    // Verify synthesized SAMPLE WAV audio streams cleanly with RIFF header
    const sampleKeys = initialRoom.takes.find((t) => t.part === 'keys' && t.isSample)!;
    const wavRes = await fetch(`${baseUrl}/api/rooms/${roomId}${sampleKeys.audioUrl.replace(`/api/rooms/${roomId}`, '')}?bpm=60&keySemitones=0`);
    expect(wavRes.status).toBe(200);
    const wavBytes = new Uint8Array(await wavRes.arrayBuffer());
    expect(String.fromCharCode(wavBytes[0], wavBytes[1], wavBytes[2], wavBytes[3])).toBe('RIFF');

    // Step 1: Singer says: "I'm alto, slow it to 60 and loop the 'jingle all the way' bit."
    const cmd1Res = await fetch(`${baseUrl}/api/rooms/${roomId}/coach-command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: "I'm alto, slow it to 60 and loop the 'jingle all the way' bit.",
        context: {
          activePart: 'soprano',
          bpm: 100,
          keySemitones: 0,
          loopStartBar: null,
          loopEndBar: null,
        },
      }),
    });
    expect(cmd1Res.status).toBe(200);
    const cmd1 = (await cmd1Res.json()) as {
      reply: string;
      toolCalls: Array<{ name: string; args: Record<string, unknown> }>;
    };
    const toolNames1 = cmd1.toolCalls.map((t) => t.name);
    expect(toolNames1).toContain('set_part');
    expect(toolNames1).toContain('set_tempo');
    expect(toolNames1).toContain('loop_section');
    expect(toolNames1).toContain('play');

    const loopCall = cmd1.toolCalls.find((t) => t.name === 'loop_section')!;
    expect(loopCall.args).toMatchObject({ start_bar: 3, end_bar: 4 });
    const tempoCall = cmd1.toolCalls.find((t) => t.name === 'set_tempo')!;
    expect(tempoCall.args).toMatchObject({ bpm: 60 });

    // Patch room to reflect executed tool calls
    await fetch(`${baseUrl}/api/rooms/${roomId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        activePart: 'alto',
        bpm: 60,
        loopStartBar: 3,
        loopEndBar: 4,
      }),
    });

    // Step 2 & 3: Record Take 1 (flat on "way!" in bar 4 + early entry) and run review_take
    const dummySamples = new Float32Array(24000).fill(0.05);
    const wavBuf = Buffer.from(encodeWavBuffer(dummySamples, 24000));
    const flatPitchReport = createDemoPitchReport('flat-on-way', 'alto', 60, 0, 3, 4);

    const take1Res = await fetch(`${baseUrl}/api/rooms/${roomId}/takes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        part: 'alto',
        memberName: 'You',
        bpm: 60,
        keySemitones: 0,
        startBar: 3,
        endBar: 4,
        durationSec: 8,
        mimeType: 'audio/wav',
        audioBase64: wavBuf.toString('base64'),
        browserPitch: flatPitchReport,
      }),
    });
    expect(take1Res.status).toBe(201);
    const { take: take1 } = (await take1Res.json()) as { take: TakeMetadata };
    expect(take1.approved).toBe(false);
    expect(take1.label.toLowerCase()).toContain('alto');

    const rev1Res = await fetch(`${baseUrl}/api/rooms/${roomId}/takes/${take1.id}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ browserPitch: flatPitchReport }),
    });
    expect(rev1Res.status).toBe(200);
    const { review: review1 } = (await rev1Res.json()) as { review: TakeReviewResult };
    const bar4Review = review1.bars.find((b) => b.bar === 4);
    expect(bar4Review?.agreedStatus).toBe('flat');

    // Step 4: Singer says "again" -> records cleaner Take 2 -> says "send it to the band"
    const cmdAgainRes = await fetch(`${baseUrl}/api/rooms/${roomId}/coach-command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'again',
        context: { activePart: 'alto', bpm: 60, keySemitones: 0, loopStartBar: 3, loopEndBar: 4 },
      }),
    });
    const cmdAgain = (await cmdAgainRes.json()) as { toolCalls: Array<{ name: string }> };
    expect(cmdAgain.toolCalls.map((t) => t.name)).toContain('record_take');

    const cleanPitchReport = createDemoPitchReport('clean', 'alto', 60, 0, 3, 4);
    const take2Res = await fetch(`${baseUrl}/api/rooms/${roomId}/takes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        part: 'alto',
        memberName: 'You',
        bpm: 60,
        keySemitones: 0,
        startBar: 3,
        endBar: 4,
        durationSec: 8,
        mimeType: 'audio/wav',
        audioBase64: wavBuf.toString('base64'),
        browserPitch: cleanPitchReport,
      }),
    });
    expect(take2Res.status).toBe(201);
    const { take: take2 } = (await take2Res.json()) as { take: TakeMetadata };
    expect(take2.approved).toBe(false);

    // Voice command "send it to the band" triggers submit_take tool call ONLY — NEVER approves!
    const cmdSubmitRes = await fetch(`${baseUrl}/api/rooms/${roomId}/coach-command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'send it to the band',
        context: {
          activePart: 'alto',
          bpm: 60,
          keySemitones: 0,
          loopStartBar: 3,
          loopEndBar: 4,
          latestTakeId: take2.id,
          latestTakeLabel: take2.label,
        },
      }),
    });
    const cmdSubmit = (await cmdSubmitRes.json()) as { toolCalls: Array<{ name: string }> };
    expect(cmdSubmit.toolCalls.map((t) => t.name)).toContain('submit_take');

    // Verify take2 is STILL NOT approved in the room before user tap!
    const roomBeforeTap = (await (await fetch(`${baseUrl}/api/rooms/${roomId}`)).json()) as RoomState;
    expect(roomBeforeTap.takes.find((t) => t.id === take2.id)?.approved).toBe(false);

    // Attempting to hit /approve without userConfirmed: true MUST be rejected (403)
    const unconfirmedApprove = await fetch(
      `${baseUrl}/api/rooms/${roomId}/takes/${take2.id}/approve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userConfirmed: false }),
      },
    );
    expect(unconfirmedApprove.status).toBe(403);

    // Step 5: User taps Approve card -> userConfirmed: true -> Take 2 joins SAMPLE tracks in Mix!
    const confirmedApprove = await fetch(
      `${baseUrl}/api/rooms/${roomId}/takes/${take2.id}/approve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userConfirmed: true }),
      },
    );
    expect(confirmedApprove.status).toBe(200);
    const { room: finalRoom } = (await confirmedApprove.json()) as { room: RoomState };

    const approvedParts = finalRoom.takes.filter((t) => t.approved).map((t) => t.part);
    expect(approvedParts).toEqual(expect.arrayContaining(['keys', 'guitar', 'soprano', 'alto']));
  });
});
