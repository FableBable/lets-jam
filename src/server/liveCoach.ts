import crypto from 'node:crypto';
import { GoogleGenAI, Modality, Type, type FunctionDeclaration, type Part } from '@google/genai';
import type { WebSocket } from 'ws';
import { JINGLE_BELLS_SONG, resolveSectionByPhrase } from '../shared/songData.js';
import type {
  BandPart,
  CoachToolCall,
  CoachToolName,
  LiveClientFrame,
  LiveServerFrame,
} from '../shared/types.js';
import { getGeminiApiKey } from './reviewTake.js';
import { roomStore } from './store.js';

export interface CoachContext {
  roomId: string;
  activePart: BandPart;
  bpm: number;
  keySemitones: number;
  loopStartBar: number | null;
  loopEndBar: number | null;
  latestTakeId?: string;
  latestTakeLabel?: string;
}

export interface FallbackCoachInput {
  roomId: string;
  text?: string;
  audioBase64?: string;
  mimeType?: string;
  context?: Partial<CoachContext>;
}

export interface FallbackCoachResult {
  reply: string;
  toolCalls: CoachToolCall[];
  modelUsed: string;
}

const VALID_PARTS: readonly BandPart[] = ['soprano', 'alto', 'keys', 'guitar', 'drums'];
const VALID_TOOLS: readonly CoachToolName[] = [
  'set_part',
  'set_tempo',
  'set_key',
  'loop_section',
  'play',
  'stop',
  'record_take',
  'review_take',
  'submit_take',
];

export const COACH_SYSTEM_INSTRUCTION = [
  'You are Coach Noel, a warm, upbeat, concise Christmas party band music director inside the "Let\'s Jam" rehearsal room.',
  'Never imitate real singers or celebrity artists. Keep every spoken reply to 1–2 short, natural sentences.',
  '',
  'Song: "Jingle Bells" (James Lord Pierpont, 1857, Public Domain), C Major (transposable -6..+6 semitones), 4/4, 8 bars:',
  '- Bars 1–2: "Jin-gle bells, jin-gle bells," (Opening)',
  '- Bars 3–4: "jin-gle all the way!" (Chorus hook / "jingle all the way" bit — Bar 4 is "way!")',
  '- Bars 5–8: "Oh what fun it is to ride in a one-horse o-pen sleigh, hey!" (Second half / ending)',
  '',
  'How to use tools:',
  '- When the singer tells you their part, tempo, key, or section (for example: "I\'m alto, slow it to 60 and loop the \'jingle all the way\' bit"), call set_part({ part: "alto" }), set_tempo({ bpm: 60 }), loop_section({ start_bar: 3, end_bar: 4 }), and play({}) in the same turn!',
  '- When the singer says "again", "one more", or "record my take", call record_take({ part: <current active part> }).',
  '- When the singer asks how they did or asks for feedback, call review_take({ take_id: <latest take id> }).',
  '- When the singer says "send it to the band" or "submit", call submit_take({ take_id: <latest take id> }).',
  '- CRITICAL SAFETY RULE: submit_take NEVER directly submits to the band mix — it ONLY opens the on-screen Approve card. NEVER claim the take is already submitted; warmly tell them to tap the Approve card on screen to send it to the band mix!',
].join('\n');

export const COACH_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'set_part',
    description: 'Select the band part the user is rehearsing.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        part: {
          type: Type.STRING,
          enum: ['soprano', 'alto', 'keys', 'guitar', 'drums'],
          description: 'The band part to practice.',
        },
      },
      required: ['part'],
    },
  },
  {
    name: 'set_tempo',
    description: 'Set the rehearsal guide track tempo in BPM (40 to 160).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        bpm: {
          type: Type.NUMBER,
          description: 'Tempo in beats per minute (40..160).',
        },
      },
      required: ['bpm'],
    },
  },
  {
    name: 'set_key',
    description: 'Transpose the song key by semitones (-6 to +6 relative to C Major).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        semitones: {
          type: Type.NUMBER,
          description: 'Semitone shift between -6 and +6.',
        },
      },
      required: ['semitones'],
    },
  },
  {
    name: 'loop_section',
    description:
      'Set the active bar loop range (1-indexed, 1..8). For "jingle all the way" use start_bar=3, end_bar=4.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        start_bar: {
          type: Type.INTEGER,
          description: 'Start bar number (1..8).',
        },
        end_bar: {
          type: Type.INTEGER,
          description: 'End bar number (1..8).',
        },
      },
      required: ['start_bar', 'end_bar'],
    },
  },
  {
    name: 'play',
    description: 'Start playing the guide track for the active section/loop.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'stop',
    description: 'Stop guide track playback.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'record_take',
    description: 'Start count-in and record a new take for the specified band part.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        part: {
          type: Type.STRING,
          enum: ['soprano', 'alto', 'keys', 'guitar', 'drums'],
          description: 'Band part being recorded.',
        },
      },
      required: ['part'],
    },
  },
  {
    name: 'review_take',
    description: 'Review the specified take for pitch and timing.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        take_id: {
          type: Type.STRING,
          description: 'The ID of the take to review.',
        },
      },
      required: ['take_id'],
    },
  },
  {
    name: 'submit_take',
    description:
      'Open the on-screen Approve card so the user can manually confirm and send their take to the band mix. NEVER submits directly.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        take_id: {
          type: Type.STRING,
          description: 'The ID of the take to open in the Approve card.',
        },
      },
      required: ['take_id'],
    },
  },
];

function isValidToolName(name: string): name is CoachToolName {
  return (VALID_TOOLS as readonly string[]).includes(name);
}

function normalizeToolCall(
  rawName: string,
  rawArgs: Record<string, unknown> | undefined,
  ctx: CoachContext,
  rawId?: string,
): CoachToolCall | null {
  if (!isValidToolName(rawName)) return null;
  const id = rawId || `call_${crypto.randomBytes(4).toString('hex')}`;
  const args: Record<string, unknown> = { ...(rawArgs ?? {}) };

  if (rawName === 'set_part' || rawName === 'record_take') {
    const p = String(args.part ?? ctx.activePart).toLowerCase() as BandPart;
    args.part = VALID_PARTS.includes(p) ? p : ctx.activePart;
  } else if (rawName === 'set_tempo') {
    const bpm = Number(args.bpm);
    args.bpm = Number.isFinite(bpm) ? Math.max(40, Math.min(160, Math.round(bpm))) : ctx.bpm;
  } else if (rawName === 'set_key') {
    const semitones = Number(args.semitones);
    args.semitones = Number.isFinite(semitones)
      ? Math.max(-6, Math.min(6, Math.round(semitones)))
      : ctx.keySemitones;
  } else if (rawName === 'loop_section') {
    const rawStart = args.start_bar ?? args.startBar;
    const rawEnd = args.end_bar ?? args.endBar;
    const s = Math.max(1, Math.min(JINGLE_BELLS_SONG.totalBars, Math.round(Number(rawStart) || 1)));
    const e = Math.max(
      s,
      Math.min(JINGLE_BELLS_SONG.totalBars, Math.round(Number(rawEnd) || JINGLE_BELLS_SONG.totalBars)),
    );
    delete args.startBar;
    delete args.endBar;
    args.start_bar = s;
    args.end_bar = e;
  } else if (rawName === 'review_take' || rawName === 'submit_take') {
    const rawTakeId = args.take_id ?? args.takeId ?? ctx.latestTakeId ?? '';
    const takeId = String(rawTakeId).trim();
    delete args.takeId;
    args.take_id = takeId || ctx.latestTakeId || '';
  }

  return { id, name: rawName, args };
}

function sendFrame(ws: WebSocket, frame: LiveServerFrame): void {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(frame));
  }
}

async function resolveContext(roomId: string, override?: Partial<CoachContext>): Promise<CoachContext> {
  const room = await roomStore.getOrCreateRoom(roomId);
  const you = room.members.find((m) => m.id === 'member-you');
  const userTakes = room.takes.filter((t) => !t.isSample);
  const latestTake = userTakes.length > 0 ? userTakes[userTakes.length - 1] : undefined;

  return {
    roomId: room.id,
    activePart: override?.activePart ?? you?.part ?? 'alto',
    bpm: override?.bpm ?? room.bpm,
    keySemitones: override?.keySemitones ?? room.keySemitones,
    loopStartBar: override?.loopStartBar !== undefined ? override.loopStartBar : room.loopStartBar,
    loopEndBar: override?.loopEndBar !== undefined ? override.loopEndBar : room.loopEndBar,
    latestTakeId: override?.latestTakeId ?? latestTake?.id,
    latestTakeLabel: override?.latestTakeLabel ?? latestTake?.label,
  };
}

function buildReplyForToolCalls(toolCalls: CoachToolCall[], ctx: CoachContext): string {
  if (toolCalls.length === 0) {
    return "Got it! Tell me your part, tempo, or which bars of Jingle Bells you'd like to loop, or say 'record my take'.";
  }

  const names = new Set(toolCalls.map((t) => t.name));

  if (names.has('submit_take')) {
    const label = ctx.latestTakeLabel ? ` "${ctx.latestTakeLabel}"` : '';
    return `Opening the Approve card for${label || ' your take'} — give it a quick listen and tap Approve & Send to Band Mix when you're ready!`;
  }
  if (names.has('record_take')) {
    const rec = toolCalls.find((t) => t.name === 'record_take');
    const part = String(rec?.args.part ?? ctx.activePart);
    return `Alright, counting you in for ${part} — take a breath and sing right on beat one!`;
  }
  if (names.has('review_take')) {
    return "Let's check your latest take together — pulling up the pitch and timing review now.";
  }
  if (names.has('stop') && toolCalls.length === 1) {
    return 'Paused the guide track. Ready whenever you want to jump back in!';
  }

  const bits: string[] = [];
  const partCall = toolCalls.find((t) => t.name === 'set_part');
  if (partCall) bits.push(`switched to ${String(partCall.args.part)}`);
  const tempoCall = toolCalls.find((t) => t.name === 'set_tempo');
  if (tempoCall) bits.push(`set tempo to ${String(tempoCall.args.bpm)} BPM`);
  const keyCall = toolCalls.find((t) => t.name === 'set_key');
  if (keyCall) {
    const st = Number(keyCall.args.semitones);
    bits.push(`shifted key ${st === 0 ? 'back to C Major' : `${st > 0 ? '+' : ''}${st} semitones`}`);
  }
  const loopCall = toolCalls.find((t) => t.name === 'loop_section');
  if (loopCall) bits.push(`looping bars ${String(loopCall.args.start_bar)}–${String(loopCall.args.end_bar)}`);

  if (bits.length > 0) {
    const tail = names.has('play') ? ' — rolling the guide track now!' : '!';
    return `You got it — ${bits.join(', ')}${tail}`;
  }
  if (names.has('play')) {
    return 'Rolling the Jingle Bells guide track now!';
  }
  return 'Done! Ready when you are.';
}

/**
 * Deterministic regex intent parser so E2E tests and offline demos work 100% reliably
 * even without a GEMINI_API_KEY configured.
 */
export function parseDeterministicCoachIntent(text: string, ctx: CoachContext): FallbackCoachResult {
  const lower = text.trim().toLowerCase();
  const toolCalls: CoachToolCall[] = [];
  const nextCtx: CoachContext = { ...ctx };

  const pushTool = (name: CoachToolName, args: Record<string, unknown>) => {
    const normalized = normalizeToolCall(name, args, nextCtx);
    if (normalized) toolCalls.push(normalized);
  };

  // 1. Submit / send to band (ALWAYS opens Approve card, NEVER submits directly!)
  if (
    /\b(send\s+(it\s+)?to\s+(the\s+)?band|submit|add\s+(it\s+)?to\s+(the\s+)?mix|approve\s+(my\s+)?take)\b/.test(
      lower,
    )
  ) {
    pushTool('submit_take', { take_id: nextCtx.latestTakeId ?? '' });
    return {
      reply: buildReplyForToolCalls(toolCalls, nextCtx),
      toolCalls,
      modelUsed: 'deterministic-coach-fallback',
    };
  }

  // 2. Stop / pause
  if (/^\s*(stop|pause|quiet|hold on|mute)\b/.test(lower)) {
    pushTool('stop', {});
    return {
      reply: buildReplyForToolCalls(toolCalls, nextCtx),
      toolCalls,
      modelUsed: 'deterministic-coach-fallback',
    };
  }

  // 3. Part selection
  const partPatterns: Array<[RegExp, BandPart]> = [
    [/\balto\b/, 'alto'],
    [/\bsoprano\b/, 'soprano'],
    [/\b(keys|piano|keyboard)\b/, 'keys'],
    [/\bguitar\b/, 'guitar'],
    [/\bdrums?\b/, 'drums'],
  ];
  for (const [regex, part] of partPatterns) {
    if (regex.test(lower)) {
      nextCtx.activePart = part;
      pushTool('set_part', { part });
      break;
    }
  }

  // 4. Tempo
  const explicitBpmMatch =
    lower.match(/\b(?:slow\s*(?:it\s*)?(?:down\s*)?to|speed\s*(?:it\s*)?(?:up\s*)?to|tempo(?:\s*to)?|at)\s*(\d{2,3})\b/) ??
    lower.match(/\b(\d{2,3})\s*bpm\b/);
  if (explicitBpmMatch) {
    const bpm = Math.max(40, Math.min(160, Number(explicitBpmMatch[1])));
    nextCtx.bpm = bpm;
    pushTool('set_tempo', { bpm });
  } else if (/\b(slower|slow\s+down)\b/.test(lower)) {
    const bpm = Math.max(40, nextCtx.bpm - 15);
    nextCtx.bpm = bpm;
    pushTool('set_tempo', { bpm });
  } else if (/\b(faster|speed\s+up|full\s+speed|normal\s+speed)\b/.test(lower)) {
    const bpm = lower.includes('normal') || lower.includes('full') ? 100 : Math.min(160, nextCtx.bpm + 15);
    nextCtx.bpm = bpm;
    pushTool('set_tempo', { bpm });
  }

  // 5. Key transposition
  const keyExplicit = lower.match(/\b(?:key|transpose|shift)\s*(?:to\s*)?([+-]?\d+)\b/);
  const keyDir = lower.match(/\b(up|down)\s*(\d+)\s*(?:semitones?|half\s*steps?|steps?)?\b/);
  if (keyExplicit) {
    const semitones = Math.max(-6, Math.min(6, Number(keyExplicit[1])));
    nextCtx.keySemitones = semitones;
    pushTool('set_key', { semitones });
  } else if (keyDir) {
    const delta = Number(keyDir[2]) * (keyDir[1] === 'down' ? -1 : 1);
    const semitones = Math.max(-6, Math.min(6, nextCtx.keySemitones + delta));
    nextCtx.keySemitones = semitones;
    pushTool('set_key', { semitones });
  } else if (/\b(lower\s+(the\s+)?key|key\s+down)\b/.test(lower)) {
    const semitones = Math.max(-6, nextCtx.keySemitones - 2);
    nextCtx.keySemitones = semitones;
    pushTool('set_key', { semitones });
  } else if (/\b(raise\s+(the\s+)?key|higher\s+key|key\s+up)\b/.test(lower)) {
    const semitones = Math.min(6, nextCtx.keySemitones + 2);
    nextCtx.keySemitones = semitones;
    pushTool('set_key', { semitones });
  } else if (/\b(original\s+key|reset\s+key)\b/.test(lower)) {
    nextCtx.keySemitones = 0;
    pushTool('set_key', { semitones: 0 });
  }

  // 6. Loop section
  const explicitBars = lower.match(/\bbars?\s*(\d)\s*(?:to|-|–|through)\s*(\d)\b/);
  if (explicitBars) {
    const startBar = Math.max(1, Math.min(8, Number(explicitBars[1])));
    const endBar = Math.max(startBar, Math.min(8, Number(explicitBars[2])));
    nextCtx.loopStartBar = startBar;
    nextCtx.loopEndBar = endBar;
    pushTool('loop_section', { start_bar: startBar, end_bar: endBar });
  } else if (
    /\b(loop|section|bit|part|chorus|jingle all the way|all the way|one[- ]horse|open sleigh|oh what fun|opening|first half|second half|full chorus|whole song)\b/.test(
      lower,
    ) &&
    !(/\bmy\s+part\b/.test(lower) && !lower.includes('loop'))
  ) {
    const hasSectionKeyword = JINGLE_BELLS_SONG.sections.some((sec) =>
      sec.keywords.some((kw) => lower.includes(kw)),
    );
    if (hasSectionKeyword || lower.includes('loop')) {
      const resolved = resolveSectionByPhrase(lower);
      nextCtx.loopStartBar = resolved.startBar;
      nextCtx.loopEndBar = resolved.endBar;
      pushTool('loop_section', { start_bar: resolved.startBar, end_bar: resolved.endBar });
    }
  }

  // 7. Record / again
  if (
    /\b(again|record|one\s+more|another\s+take|try\s+again|re-?record|let\s*me\s*sing)\b/.test(lower)
  ) {
    pushTool('record_take', { part: nextCtx.activePart });
    return {
      reply: buildReplyForToolCalls(toolCalls, nextCtx),
      toolCalls,
      modelUsed: 'deterministic-coach-fallback',
    };
  }

  // 8. Review take
  if (/\b(review|how\s+was\s+that|how\s+did\s+i\s+do|check\s+my\s+take|feedback)\b/.test(lower)) {
    pushTool('review_take', { take_id: nextCtx.latestTakeId ?? '' });
    return {
      reply: buildReplyForToolCalls(toolCalls, nextCtx),
      toolCalls,
      modelUsed: 'deterministic-coach-fallback',
    };
  }

  // 9. Play — either explicitly asked, or automatically roll guide track after rehearsal setup
  const wantsPlay =
    /\b(play|start|roll|hear\s+it|guide\s+track)\b/.test(lower) ||
    toolCalls.some((t) => t.name === 'loop_section' || t.name === 'set_tempo' || t.name === 'set_part');
  if (wantsPlay) {
    pushTool('play', {});
  }

  return {
    reply: buildReplyForToolCalls(toolCalls, nextCtx),
    toolCalls,
    modelUsed: 'deterministic-coach-fallback',
  };
}

/**
 * Fallback HTTP Coach Command handler (`POST /api/rooms/:roomId/coach-command`).
 * Uses Gemini 4 `generateContent` with MEDIUM thinking & function declarations when
 * GEMINI_API_KEY is available, with deterministic intent parsing fallback for offline/CI runs.
 */
export async function handleFallbackCoachCommand(
  input: FallbackCoachInput,
): Promise<FallbackCoachResult> {
  const ctx = await resolveContext(input.roomId, input.context);
  const text = input.text?.trim() ?? '';
  const apiKey = getGeminiApiKey();

  if (!apiKey) {
    return parseDeterministicCoachIntent(text, ctx);
  }

  const primaryModel = process.env.GEMINI_REVIEW_MODEL?.trim() || 'gemini-4-hydrogen';
  const candidateModels = Array.from(
    new Set([primaryModel, 'gemini-4-argon', 'gemini-2.5-flash']),
  );

  const ai = new GoogleGenAI({ apiKey });
  const contextLine = `Current rehearsal state: part=${ctx.activePart}, bpm=${ctx.bpm}, keySemitones=${ctx.keySemitones}, loop=${
    ctx.loopStartBar && ctx.loopEndBar ? `Bars ${ctx.loopStartBar}-${ctx.loopEndBar}` : 'Full Chorus (Bars 1-8)'
  }, latestTakeId=${ctx.latestTakeId ?? 'none'} (${ctx.latestTakeLabel ?? 'none'}).`;

  const parts: Part[] = [];
  if (input.audioBase64) {
    parts.push({
      inlineData: {
        mimeType: (input.mimeType || 'audio/webm').split(';')[0].trim(),
        data: input.audioBase64,
      },
    });
  }
  parts.push({
    text: text
      ? `${contextLine}\n\nBand member says: "${text}"`
      : `${contextLine}\n\nListen to the band member's voice command and call the right rehearsal tools.`,
  });

  for (const model of candidateModels) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: [{ role: 'user', parts }],
        config: {
          systemInstruction: COACH_SYSTEM_INSTRUCTION,
          tools: [{ functionDeclarations: COACH_TOOL_DECLARATIONS }],
          thinkingConfig: {
            thinkingLevel: 'MEDIUM',
          } as never,
        },
      });

      const rawCalls = response.functionCalls ?? [];
      const toolCalls: CoachToolCall[] = rawCalls
        .map((fc) =>
          normalizeToolCall(
            fc.name ?? '',
            (fc.args as Record<string, unknown> | undefined) ?? {},
            ctx,
            fc.id,
          ),
        )
        .filter((tc): tc is CoachToolCall => tc !== null);

      let reply = (response.text ?? '').trim();

      // Safety check: if submit_take was called, NEVER let model claim it was already submitted
      if (toolCalls.some((t) => t.name === 'submit_take')) {
        if (!reply || /\b(submitted|sent\s+to\s+the\s+band|added\s+to\s+the\s+mix)\b/i.test(reply)) {
          reply = buildReplyForToolCalls(toolCalls, ctx);
        }
      }

      if (!reply) {
        reply = buildReplyForToolCalls(toolCalls, ctx);
      }

      return { reply, toolCalls, modelUsed: model };
    } catch (err) {
      console.warn(
        `[liveCoach] Fallback command model "${model}" failed:`,
        (err as Error).message,
      );
    }
  }

  return parseDeterministicCoachIntent(text, ctx);
}

interface LiveSessionLike {
  sendRealtimeInput(params: Record<string, unknown>): void;
  sendClientContent(params: Record<string, unknown>): void;
  sendToolResponse(params: Record<string, unknown>): void;
  close(): void;
}

function mergeTranscriptChunk(existing: string, incoming: string): string {
  if (!incoming) return existing;
  if (!existing) return incoming;
  // Some Live models emit cumulative prefixes, others emit incremental delta chunks
  if (incoming.startsWith(existing)) return incoming;
  return `${existing}${incoming}`;
}

/**
 * Bridges a browser WebSocket (`/ws/live?roomId=...`) to Gemini 4 Live (`gemini-4-live`)
 * with native audio streaming, true barge-in interruption handling, transcripts,
 * and tool-call execution. Automatically enters safe fallback mode if API key is missing
 * or Live session cannot connect.
 */
export async function attachLiveCoachSocket(ws: WebSocket, roomId: string): Promise<void> {
  let ctx: CoachContext = {
    roomId,
    activePart: 'alto',
    bpm: JINGLE_BELLS_SONG.defaultBpm,
    keySemitones: 0,
    loopStartBar: null,
    loopEndBar: null,
  };
  const earlyContext: Partial<CoachContext> = {};
  let hasEarlyContext = false;
  let session: LiveSessionLike | null = null;
  let closed = false;
  let ready = false;
  const queuedFrames: LiveClientFrame[] = [];
  const answeredToolCallIds = new Set<string>();
  const pendingTimeouts = new Map<string, NodeJS.Timeout>();

  // Per-turn transcript buffers so streaming chunks always flush cleanly as final:true
  let pendingUserTranscript = '';
  let pendingCoachTranscript = '';

  const flushTranscript = (role: 'user' | 'coach') => {
    if (role === 'user') {
      const text = pendingUserTranscript.trim();
      pendingUserTranscript = '';
      if (text && !closed) {
        sendFrame(ws, { type: 'transcript', role: 'user', text, final: true });
      }
    } else {
      const text = pendingCoachTranscript.trim();
      pendingCoachTranscript = '';
      if (text && !closed) {
        sendFrame(ws, { type: 'transcript', role: 'coach', text, final: true });
      }
    }
  };

  const applyContextFrame = (frame: Extract<LiveClientFrame, { type: 'context' }>) => {
    const patch: Partial<CoachContext> = {
      roomId: frame.roomId || ctx.roomId,
      activePart: frame.activePart || ctx.activePart,
      bpm: frame.bpm || ctx.bpm,
      keySemitones: Number.isFinite(frame.keySemitones) ? frame.keySemitones : ctx.keySemitones,
      loopStartBar: frame.loopStartBar,
      loopEndBar: frame.loopEndBar,
      latestTakeId: frame.latestTakeId ?? ctx.latestTakeId,
      latestTakeLabel: frame.latestTakeLabel ?? ctx.latestTakeLabel,
    };
    ctx = { ...ctx, ...patch };
    if (!ready) {
      Object.assign(earlyContext, patch);
      hasEarlyContext = true;
    }
  };

  const cleanup = () => {
    closed = true;
    queuedFrames.length = 0;
    for (const timer of pendingTimeouts.values()) {
      clearTimeout(timer);
    }
    pendingTimeouts.clear();
    if (session) {
      try {
        session.close();
      } catch {
        // ignore close error
      }
      session = null;
    }
  };

  const sendToolResponseOnce = (id: string, name: string, response: Record<string, unknown>) => {
    if (!session || answeredToolCallIds.has(id)) return;
    answeredToolCallIds.add(id);
    const timer = pendingTimeouts.get(id);
    if (timer) {
      clearTimeout(timer);
      pendingTimeouts.delete(id);
    }
    try {
      session.sendToolResponse({
        functionResponses: [{ id, name, response }],
      });
    } catch (err) {
      console.warn('[liveCoach] sendToolResponse error:', (err as Error).message);
    }
  };

  const handleClientFrame = async (frame: LiveClientFrame): Promise<void> => {
    if (closed) return;

    if (frame.type === 'context') {
      applyContextFrame(frame);
      return;
    }

    if (frame.type === 'audio') {
      if (session && frame.data) {
        try {
          session.sendRealtimeInput({
            audio: {
              data: frame.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } catch (err) {
          console.warn('[liveCoach] audio forward error:', (err as Error).message);
        }
      }
      return;
    }

    if (frame.type === 'tool_result') {
      sendToolResponseOnce(frame.id, frame.name, frame.result ?? { status: 'ok' });
      return;
    }

    if (frame.type === 'text' && frame.text.trim()) {
      if (session) {
        try {
          session.sendClientContent({
            turns: [
              {
                role: 'user',
                parts: [{ text: frame.text.trim() }],
              },
            ],
            turnComplete: true,
          });
          return;
        } catch (err) {
          console.warn('[liveCoach] sendClientContent failed, falling back:', (err as Error).message);
        }
      }

      // Fallback path for text commands over WS when Live session isn't active
      sendFrame(ws, { type: 'transcript', role: 'user', text: frame.text.trim(), final: true });
      const fallback = await handleFallbackCoachCommand({
        roomId: ctx.roomId,
        text: frame.text.trim(),
        context: ctx,
      });
      for (const tc of fallback.toolCalls) {
        sendFrame(ws, { type: 'tool_call', id: tc.id, name: tc.name, args: tc.args });
      }
      sendFrame(ws, { type: 'transcript', role: 'coach', text: fallback.reply, final: true });
    }
  };

  // Register WS listeners SYNCHRONOUSLY before any await so immediate `onopen` frames
  // (especially `{ type: 'context' }`) are never dropped.
  ws.on('close', cleanup);
  ws.on('error', cleanup);
  ws.on('message', (raw) => {
    if (closed) return;
    let frame: LiveClientFrame;
    try {
      frame = JSON.parse(String(raw)) as LiveClientFrame;
    } catch {
      return;
    }

    if (!ready) {
      if (frame.type === 'context') {
        applyContextFrame(frame);
        return;
      }
      if (queuedFrames.length < 64) {
        queuedFrames.push(frame);
      }
      return;
    }

    void handleClientFrame(frame);
  });

  ctx = await resolveContext(roomId, hasEarlyContext ? earlyContext : undefined);
  if (hasEarlyContext) {
    ctx = { ...ctx, ...earlyContext };
  }
  if (closed) return;

  const apiKey = getGeminiApiKey();
  const primaryLiveModel = process.env.GEMINI_LIVE_MODEL?.trim() || 'gemini-4-live';
  const liveCandidates = Array.from(
    new Set([primaryLiveModel, 'gemini-2.5-flash-native-audio-preview-12-2025']),
  );

  if (apiKey) {
    const ai = new GoogleGenAI({ apiKey });

    for (const liveModel of liveCandidates) {
      if (closed) return;
      try {
        const liveConfig = {
          responseModalities: [Modality.AUDIO],
          thinkingConfig: {
            thinkingLevel: 'MINIMAL',
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: {
            parts: [
              {
                text: `${COACH_SYSTEM_INSTRUCTION}\n\nInitial room context: part=${ctx.activePart}, bpm=${ctx.bpm}, keySemitones=${ctx.keySemitones}.`,
              },
            ],
          },
          tools: [{ functionDeclarations: COACH_TOOL_DECLARATIONS }],
        };

        const connectedSession = (await ai.live.connect({
          model: liveModel,
          config: liveConfig as unknown as NonNullable<
            Parameters<typeof ai.live.connect>[0]['config']
          >,
          callbacks: {
            onopen: () => {
              if (!closed) {
                sendFrame(ws, { type: 'connected', mode: 'live', model: liveModel });
              }
            },
            onmessage: (rawMessage: unknown) => {
              if (closed) return;
              const message = (rawMessage ?? {}) as Record<string, unknown>;

              const serverContent = message.serverContent as
                | {
                    interrupted?: boolean;
                    turnComplete?: boolean;
                    generationComplete?: boolean;
                    modelTurn?: {
                      parts?: Array<{
                        inlineData?: { mimeType?: string; data?: string };
                        text?: string;
                      }>;
                    };
                    inputTranscription?: { text?: string; finished?: boolean };
                    outputTranscription?: { text?: string; finished?: boolean };
                  }
                | undefined;

              // True barge-in: flush browser audio queue immediately, then finalize partial transcripts
              if (serverContent?.interrupted) {
                sendFrame(ws, { type: 'interrupted' });
                flushTranscript('user');
                flushTranscript('coach');
              }

              // Stream 24kHz PCM16 audio output chunks
              if (serverContent?.modelTurn?.parts) {
                for (const part of serverContent.modelTurn.parts) {
                  if (part.inlineData?.data && part.inlineData.mimeType?.startsWith('audio/')) {
                    sendFrame(ws, { type: 'audio', data: part.inlineData.data });
                  }
                }
              }

              // Buffer per-turn input transcription and emit streaming + final flushes cleanly
              if (serverContent?.inputTranscription) {
                const { text, finished } = serverContent.inputTranscription;
                if (text) {
                  pendingUserTranscript = mergeTranscriptChunk(pendingUserTranscript, text);
                  if (finished) {
                    flushTranscript('user');
                  } else if (pendingUserTranscript.trim()) {
                    sendFrame(ws, {
                      type: 'transcript',
                      role: 'user',
                      text: pendingUserTranscript.trim(),
                      final: false,
                    });
                  }
                } else if (finished) {
                  flushTranscript('user');
                }
              }

              // Buffer per-turn output transcription and emit streaming + final flushes cleanly
              if (serverContent?.outputTranscription) {
                flushTranscript('user');
                const { text, finished } = serverContent.outputTranscription;
                if (text) {
                  pendingCoachTranscript = mergeTranscriptChunk(pendingCoachTranscript, text);
                  if (finished) {
                    flushTranscript('coach');
                  } else if (pendingCoachTranscript.trim()) {
                    sendFrame(ws, {
                      type: 'transcript',
                      role: 'coach',
                      text: pendingCoachTranscript.trim(),
                      final: false,
                    });
                  }
                } else if (finished) {
                  flushTranscript('coach');
                }
              }

              if (serverContent?.turnComplete || serverContent?.generationComplete) {
                flushTranscript('user');
                flushTranscript('coach');
              }

              // Handle tool calls from Gemini Live
              const toolCall = message.toolCall as
                | {
                    functionCalls?: Array<{
                      id?: string;
                      name?: string;
                      args?: Record<string, unknown>;
                    }>;
                  }
                | undefined;

              if (toolCall?.functionCalls) {
                flushTranscript('user');
                for (const fc of toolCall.functionCalls) {
                  const normalized = normalizeToolCall(fc.name ?? '', fc.args, ctx, fc.id);
                  if (!normalized) continue;

                  // Forward tool_call to browser UI & audio engine
                  sendFrame(ws, {
                    type: 'tool_call',
                    id: normalized.id,
                    name: normalized.name,
                    args: normalized.args,
                  });

                  // CRITICAL SAFETY INTERCEPT for submit_take:
                  // NEVER approves in store! Opens Approve Card on client and tells Gemini
                  // it is awaiting explicit user tap.
                  if (normalized.name === 'submit_take') {
                    sendToolResponseOnce(normalized.id, normalized.name, {
                      status: 'awaiting_user_tap',
                      note: 'Approve card opened on screen. Only user tap submits.',
                    });
                  } else {
                    // Safety timeout so Gemini Live never stalls if browser skips a tool_result
                    const timer = setTimeout(() => {
                      sendToolResponseOnce(normalized.id, normalized.name, {
                        status: 'ok',
                      });
                    }, 8000);
                    pendingTimeouts.set(normalized.id, timer);
                  }
                }
              }
            },
            onerror: (err: unknown) => {
              const msg = err instanceof Error ? err.message : 'Live session error';
              console.warn('[liveCoach] Gemini Live error:', msg);
              sendFrame(ws, { type: 'error', message: msg });
            },
            onclose: () => {
              flushTranscript('user');
              flushTranscript('coach');
              session = null;
              if (!closed) {
                sendFrame(ws, { type: 'connected', mode: 'fallback', model: 'fallback-coach' });
              }
            },
          },
        })) as unknown as LiveSessionLike;

        session = connectedSession;
        break;
      } catch (err) {
        console.warn(
          `[liveCoach] Could not connect to "${liveModel}":`,
          (err as Error).message,
        );
      }
    }
  }

  if (!session && !closed) {
    sendFrame(ws, {
      type: 'connected',
      mode: 'fallback',
      model: apiKey ? 'fallback-coach' : 'deterministic-coach-fallback',
    });
  }

  // Mark ready and flush any client frames queued while connecting
  ready = true;
  if (!closed && queuedFrames.length > 0) {
    const toDrain = queuedFrames.splice(0, queuedFrames.length);
    for (const queued of toDrain) {
      await handleClientFrame(queued);
    }
  }
}
