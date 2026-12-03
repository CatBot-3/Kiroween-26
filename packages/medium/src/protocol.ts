/** Contract between apps/web and apps/bridge (llm-bridge design, "SSE contract"). */

export type MediumMode = 'assistant' | 'attendant' | 'helper';
export type MediumTask = 'reply' | 'repair' | 'rewrite';

export interface MediumRequest {
  mode: MediumMode;
  task: MediumTask;
  history: Array<{ who: 'tty' | 'ai' | 'person'; text: string }>;
  turn: { raw: string; confidence: number[]; candidates: Array<{ start: number; end: number; alt: string }> };
  draft?: string;
  orgProfile?: string;
}

export type MediumEvent =
  | { event: 'repaired'; data: { text: string; source?: 'provider' | 'baseline' } }
  | { event: 'guardrail'; data: { kind: 'emergency' | 'self-harm'; text: string } }
  | { event: 'token'; data: { text: string } }
  | { event: 'done'; data: { reply: string; stop: boolean; promptVersion?: string } }
  | { event: 'error'; data: { message: string } };

export const LIMITS = {
  bodyBytes: 16 * 1024,
  historyItems: 20,
  historyChars: 500,
  rawChars: 600,
  draftChars: 600,
  orgProfileChars: 1500,
  candidates: 100,
} as const;

const MODES = new Set(['assistant', 'attendant', 'helper']);
const TASKS = new Set(['reply', 'repair', 'rewrite']);
const WHO = new Set(['tty', 'ai', 'person']);

const isStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;

/** Validate an untrusted request body (LB-10.1). Returns the typed request or an error message. */
export function validateRequest(body: unknown): { ok: true; value: MediumRequest } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('body must be a JSON object');
  const b = body as Record<string, unknown>;
  if (!MODES.has(b.mode as string)) return fail('mode must be assistant, attendant or helper');
  if (!TASKS.has(b.task as string)) return fail('task must be reply, repair or rewrite');
  if (!Array.isArray(b.history) || b.history.length > LIMITS.historyItems) return fail(`history must be an array of at most ${LIMITS.historyItems} items`);
  for (const h of b.history) {
    if (!h || typeof h !== 'object' || !WHO.has((h as { who?: string }).who ?? '') || !isStr((h as { text?: unknown }).text, LIMITS.historyChars)) {
      return fail(`history items need who (tty, ai, person) and text of at most ${LIMITS.historyChars} characters`);
    }
  }
  const t = b.turn as Record<string, unknown> | undefined;
  if (!t || typeof t !== 'object') return fail('turn is required');
  if (!isStr(t.raw, LIMITS.rawChars)) return fail(`turn.raw must be a string of at most ${LIMITS.rawChars} characters`);
  if (!Array.isArray(t.confidence) || t.confidence.length !== t.raw.length || !t.confidence.every((c) => typeof c === 'number' && c >= 0 && c <= 1)) {
    return fail('turn.confidence must have one number in [0, 1] per character of turn.raw');
  }
  if (!Array.isArray(t.candidates) || t.candidates.length > LIMITS.candidates) return fail('turn.candidates must be an array');
  for (const c of t.candidates) {
    const cc = c as Record<string, unknown>;
    if (!cc || !Number.isInteger(cc.start) || !Number.isInteger(cc.end) || !isStr(cc.alt, LIMITS.rawChars)) return fail('bad candidate');
    if ((cc.start as number) < 0 || (cc.end as number) > t.raw.length || (cc.start as number) > (cc.end as number)) return fail('candidate out of range');
  }
  if (b.draft !== undefined && !isStr(b.draft, LIMITS.draftChars)) return fail(`draft must be at most ${LIMITS.draftChars} characters`);
  if (b.orgProfile !== undefined && !isStr(b.orgProfile, LIMITS.orgProfileChars)) return fail(`orgProfile must be at most ${LIMITS.orgProfileChars} characters`);
  if (b.task === 'rewrite' && !b.draft) return fail('rewrite needs a draft');
  return {
    ok: true,
    value: {
      mode: b.mode as MediumMode,
      task: b.task as MediumTask,
      history: (b.history as MediumRequest['history']).map((h) => ({ who: h.who, text: h.text })),
      turn: { raw: t.raw, confidence: t.confidence as number[], candidates: (t.candidates as MediumRequest['turn']['candidates']).map((c) => ({ start: c.start, end: c.end, alt: c.alt })) },
      draft: b.draft as string | undefined,
      orgProfile: b.orgProfile as string | undefined,
    },
  };
}

/** One Server-Sent Event. JSON data never contains raw newlines. */
export function formatSse(e: MediumEvent): string {
  return `event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`;
}

/** Incremental SSE parser: feed text chunks, get complete events. */
export class SseParser {
  private buf = '';
  push(chunk: string): MediumEvent[] {
    this.buf += chunk.replace(/\r\n/g, '\n');
    const out: MediumEvent[] = [];
    let idx: number;
    while ((idx = this.buf.indexOf('\n\n')) >= 0) {
      const block = this.buf.slice(0, idx);
      this.buf = this.buf.slice(idx + 2);
      let event = 'message';
      const data: string[] = [];
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
      }
      if (!data.length) continue;
      try {
        out.push({ event, data: JSON.parse(data.join('\n')) } as MediumEvent);
      } catch {
        /* ignore malformed event */
      }
    }
    return out;
  }
}
