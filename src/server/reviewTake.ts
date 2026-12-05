import { GoogleGenAI } from '@google/genai';
import {
  JINGLE_BELLS_SONG,
  formatKeyName,
  mergeBrowserAndGeminiReview,
  summarizeReferenceForPrompt,
} from '../shared/songData.js';
import type {
  BarPitchMetric,
  BarReviewAgreement,
  BrowserPitchReport,
  PitchStatus,
  TakeMetadata,
  TakeReviewResult,
} from '../shared/types.js';

interface GeminiBarFeedback {
  bar: number;
  status: 'on-pitch' | 'flat' | 'sharp';
  timingNote?: string;
}

interface GeminiReviewPayload {
  timingFeedback?: string;
  bars?: Array<{
    bar?: unknown;
    status?: unknown;
    timingNote?: unknown;
  }>;
  rawCoachNote?: string;
}

export function getGeminiApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'your_gemini_api_key_here') return null;
  return key;
}

function cleanMimeType(raw?: string): string {
  const base = (raw || 'audio/wav').split(';')[0].trim().toLowerCase();
  if (!base) return 'audio/wav';
  return base;
}

function normalizeGeminiPitchStatus(val: unknown): 'on-pitch' | 'flat' | 'sharp' {
  if (val === 'flat' || val === 'sharp' || val === 'on-pitch') {
    return val;
  }
  return 'on-pitch';
}

function buildFallbackBarsFromRange(take: TakeMetadata, browserPitch?: BrowserPitchReport): BarPitchMetric[] {
  if (browserPitch?.bars && browserPitch.bars.length > 0) {
    return browserPitch.bars;
  }
  const bars: BarPitchMetric[] = [];
  for (let b = take.startBar; b <= take.endBar; b++) {
    const def = JINGLE_BELLS_SONG.bars.find((x) => x.bar === b);
    bars.push({
      bar: b,
      lyric: def?.lyrics ?? `Bar ${b}`,
      centsOffset: 0,
      timingOffsetMs: 0,
      status: 'on-pitch',
    });
  }
  return bars;
}

function extractLyricWord(bar: BarReviewAgreement): string {
  const cleaned = bar.lyric.replace(/[!?,."'-]/g, ' ').trim();
  if (!cleaned) return `Bar ${bar.bar}`;
  const words = cleaned.split(/\s+/).filter(Boolean);
  // For single-word hooks like "way!" or short phrases, highlight cleanly
  if (words.length <= 3) return words.join(' ');
  return words.slice(0, 3).join(' ');
}

function sanitizeTimingClause(timingFeedback: string): string {
  // Never allow pitch words to sneak through timingFeedback when dual agreement says pitch is fine
  const lower = timingFeedback.toLowerCase();
  if (lower.includes('flat') || lower.includes('sharp') || lower.includes('pitch') || lower.includes('tune')) {
    return '';
  }
  return timingFeedback.trim();
}

function buildCoachSummary(
  agreedBars: BarReviewAgreement[],
  browserPitch: BrowserPitchReport,
  geminiTimingFeedback: string,
): { coachSummary: string; timingFeedback: string } {
  const agreedPitchIssues = agreedBars.filter(
    (b) => b.agreedStatus === 'flat' || b.agreedStatus === 'sharp',
  );
  const allNoInput = agreedBars.length > 0 && agreedBars.every((b) => b.agreedStatus === 'no-input');

  let timingFeedback = sanitizeTimingClause(geminiTimingFeedback);
  const entryMs = browserPitch.entryTimingOffsetMs ?? 0;
  const isEarly = entryMs < -120 || timingFeedback.toLowerCase().includes('early');
  const isLate = !isEarly && (entryMs > 120 || timingFeedback.toLowerCase().includes('late'));

  if (!timingFeedback) {
    if (entryMs < -120) {
      timingFeedback = `Came in slightly early on the entry (${Math.abs(Math.round(entryMs))}ms ahead of beat 1).`;
    } else if (entryMs > 120) {
      timingFeedback = `Came in slightly late on the entry (${Math.round(entryMs)}ms behind beat 1).`;
    } else {
      timingFeedback = 'Timing sat comfortably in the groove with the guide track.';
    }
  }

  if (allNoInput) {
    return {
      timingFeedback: 'Very quiet mic signal detected on this pass.',
      coachSummary:
        "I barely heard the mic on that pass — step a little closer and say 'again' whenever you're ready for another take.",
    };
  }

  if (agreedPitchIssues.length > 0) {
    const first = agreedPitchIssues[0];
    const lyricHook = extractLyricWord(first);
    const direction = first.agreedStatus === 'flat' ? 'a touch flat' : 'a touch sharp';
    const extraCount = agreedPitchIssues.length - 1;
    const extraClause =
      extraCount > 0
        ? ` (and also ${agreedPitchIssues[1].agreedStatus} on '${extractLyricWord(agreedPitchIssues[1])}')`
        : '';

    const timingLead = isEarly
      ? 'You came in a little early on the chorus, and '
      : isLate
        ? 'You came in a hair behind the beat, and '
        : '';

    const tip =
      first.agreedStatus === 'flat'
        ? 'Lift your breath right before that note and aim slightly higher'
        : 'Relax your breath and ease just a hair down into the pocket';

    const coachSummary = `${timingLead ? `${timingLead}you're` : "Nice energy! You're"} ${direction} on '${lyricHook}' (Bar ${first.bar})${extraClause}. ${tip} — say 'again' for another pass!`;

    return { coachSummary, timingFeedback };
  }

  // Zero agreed pitch issues -> praise pitch, mention any entry timing note!
  if (isEarly) {
    return {
      timingFeedback,
      coachSummary:
        "Your pitch is right on target! You came in early on the chorus — ride the count-in right into beat 1, or say 'send it to the band' if you're happy with it.",
    };
  }

  if (isLate) {
    return {
      timingFeedback,
      coachSummary:
        "Your pitch is locked in! You came in a hair late on the entry — lean into beat 1 on the next pass, or say 'send it to the band' to preview and approve it.",
    };
  }

  return {
    timingFeedback,
    coachSummary:
      "Nailed it — your pitch and timing are locked right into the pocket! Say 'send it to the band' to open the Approve card and add it to the mix.",
  };
}

function parseGeminiJson(rawText: string): GeminiReviewPayload | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // Strip optional markdown code fences if a model wraps JSON
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(unfenced) as GeminiReviewPayload;
  } catch {
    const start = unfenced.indexOf('{');
    const end = unfenced.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(unfenced.slice(start, end + 1)) as GeminiReviewPayload;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function buildReviewPrompt(take: TakeMetadata, browserPitch: BrowserPitchReport): string {
  const reference = summarizeReferenceForPrompt(
    take.part,
    take.keySemitones,
    take.startBar,
    take.endBar,
  );

  const browserBarsSummary = browserPitch.bars
    .map(
      (b) =>
        `Bar ${b.bar} ("${b.lyric}"): status=${b.status}, centsOffset=${Math.round(b.centsOffset)}, timingOffsetMs=${Math.round(b.timingOffsetMs)}, expected=${b.expectedNote ?? 'n/a'}`,
    )
    .join('\n');

  return [
    'You are Coach Noel, a warm, precise music director reviewing a single rehearsal take for a Christmas party band.',
    `Song: "Jingle Bells" (James Lord Pierpont, 1857, Public Domain).`,
    `Part: ${take.part}. Tempo: ${take.bpm} BPM. Key: ${formatKeyName(take.keySemitones)} (${take.keySemitones} semitones).`,
    `Recorded bars: Bar ${take.startBar} through Bar ${take.endBar}.`,
    '',
    'Reference target notes per bar:',
    reference,
    '',
    'Browser autocorrelation pitch detector metrics (use as a cross-check, listen carefully to the attached audio independently):',
    `Overall cents offset: ${Math.round(browserPitch.overallCentsOffset)} cents`,
    `Entry timing offset: ${Math.round(browserPitch.entryTimingOffsetMs)} ms (negative = early, positive = late)`,
    browserBarsSummary,
    '',
    'Evaluate the audio carefully for pitch accuracy per bar ("on-pitch", "flat", or "sharp") and entry/rhythmic timing.',
    'Return ONLY valid JSON matching this exact schema:',
    '{',
    '  "timingFeedback": "one concise sentence strictly about rhythm/entry timing (e.g. came in early on the chorus or locked in the groove)",',
    '  "bars": [',
    '    { "bar": 3, "status": "on-pitch" | "flat" | "sharp", "timingNote": "optional brief timing note" }',
    '  ],',
    '  "rawCoachNote": "1-2 short encouraging sentences as Coach Noel"',
    '}',
  ].join('\n');
}

function buildOfflineReview(
  take: TakeMetadata,
  browserPitch: BrowserPitchReport,
): TakeReviewResult {
  const browserBars = buildFallbackBarsFromRange(take, browserPitch);
  const normalizedBrowserPitch: BrowserPitchReport = {
    ...browserPitch,
    bars: browserBars,
  };

  // In deterministic offline fallback mode, mirror browserPitch as Gemini's status
  // so dual agreement deterministically reflects browser pitch detection for CI/local testing.
  const mirroredGeminiBars: Array<{ bar: number; status: PitchStatus; timingNote?: string }> =
    browserBars.map((b) => ({
      bar: b.bar,
      status: b.status === 'flat' || b.status === 'sharp' ? b.status : 'on-pitch',
      timingNote:
        b.timingOffsetMs < -120
          ? 'Slightly early entry'
          : b.timingOffsetMs > 120
            ? 'Slightly late entry'
            : undefined,
    }));

  const agreedBars = mergeBrowserAndGeminiReview(browserBars, mirroredGeminiBars);
  const { coachSummary, timingFeedback } = buildCoachSummary(
    agreedBars,
    normalizedBrowserPitch,
    '',
  );

  return {
    takeId: take.id,
    coachSummary,
    timingFeedback,
    bars: agreedBars,
    modelUsed: 'offline-pitch-agreement-fallback',
    createdAt: new Date().toISOString(),
  };
}

export async function reviewTakeWithGemini(
  take: TakeMetadata,
  audioBuffer: Buffer,
  browserPitch: BrowserPitchReport,
): Promise<TakeReviewResult> {
  const browserBars = buildFallbackBarsFromRange(take, browserPitch);
  const normalizedBrowserPitch: BrowserPitchReport = {
    ...browserPitch,
    bars: browserBars,
  };

  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    return buildOfflineReview(take, normalizedBrowserPitch);
  }

  const primaryModel = process.env.GEMINI_REVIEW_MODEL?.trim() || 'gemini-4-hydrogen';
  const candidateModels = Array.from(
    new Set([primaryModel, 'gemini-4-argon', 'gemini-2.5-flash']),
  );

  const ai = new GoogleGenAI({ apiKey });
  const prompt = buildReviewPrompt(take, normalizedBrowserPitch);
  const mimeType = cleanMimeType(take.mimeType);
  const base64Audio = audioBuffer.toString('base64');

  let parsed: GeminiReviewPayload | null = null;
  let modelUsed = primaryModel;
  let lastErrorMessage = '';

  for (const model of candidateModels) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: base64Audio,
                },
              },
              { text: prompt },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          thinkingConfig: {
            thinkingLevel: 'MEDIUM',
          } as never,
        },
      });

      const responseText = response.text ?? '';
      const candidate = parseGeminiJson(responseText);
      if (candidate) {
        parsed = candidate;
        modelUsed = model;
        break;
      }
      lastErrorMessage = `Model ${model} returned non-JSON review payload.`;
    } catch (err) {
      lastErrorMessage = (err as Error).message || String(err);
      console.warn(`[reviewTake] Model "${model}" failed; trying next fallback:`, lastErrorMessage);
    }
  }

  if (!parsed) {
    console.warn('[reviewTake] All Gemini models unavailable; using offline pitch-agreement fallback:', lastErrorMessage);
    return buildOfflineReview(take, normalizedBrowserPitch);
  }

  const geminiBars: GeminiBarFeedback[] = Array.isArray(parsed.bars)
    ? parsed.bars
        .map((entry): GeminiBarFeedback | null => {
          const barNum = Number(entry?.bar);
          if (!Number.isInteger(barNum)) return null;
          return {
            bar: barNum,
            status: normalizeGeminiPitchStatus(entry?.status),
            timingNote: typeof entry?.timingNote === 'string' ? entry.timingNote : undefined,
          };
        })
        .filter((item): item is GeminiBarFeedback => item !== null)
    : [];

  // STRICT DUAL-AGREEMENT MERGE:
  // Only flags a bar 'flat' or 'sharp' when BOTH browser pitch detector AND Gemini agree!
  const agreedBars = mergeBrowserAndGeminiReview(browserBars, geminiBars);
  const { coachSummary, timingFeedback } = buildCoachSummary(
    agreedBars,
    normalizedBrowserPitch,
    typeof parsed.timingFeedback === 'string' ? parsed.timingFeedback : '',
  );

  return {
    takeId: take.id,
    coachSummary,
    timingFeedback,
    bars: agreedBars,
    modelUsed,
    createdAt: new Date().toISOString(),
  };
}
