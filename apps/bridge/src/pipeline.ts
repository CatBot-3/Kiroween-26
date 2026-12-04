import {
  BOOKING_NOT_SET_UP,
  EMERGENCY_MESSAGE,
  ReplyShaper,
  baselineRepair,
  bookingReadBack,
  checkBooking,
  checkProposal,
  checkSafety,
  hybridRepair,
  mentionsBooking,
  mentionsContact,
  NOT_SET_UP,
  readBack,
  swapShift,
  type MediumEvent,
  type MediumRequest,
} from '@ghostline/medium';
import { bookAppointmentTool } from './bookingTool.ts';
import { sendMessageTool } from './errandTool.ts';
import { BOOKING_PROMPT_VERSION, ERRANDS_PROMPT_VERSION, PROMPT_VERSION, buildPrompt } from './prompts.ts';
import type { BookingAction, Provider, ProviderAction } from './providers/types.ts';

/**
 * Where one turn's time went inside the bridge, in milliseconds on a monotonic clock.
 * A step that did not happen is null. Numbers and labels only: no text, prompt, key or URL.
 */
export interface TurnTimings {
  path: 'guardrail' | 'reply' | 'repair' | 'repaired-guardrail' | 'no-reply' | 'errand' | 'booking' | 'error' | 'aborted';
  /** Turn start to the provider call (guardrails and prompt building). */
  prepare: number;
  /** Provider call to the first delta: connection, prompt processing, first token. */
  firstDelta: number | null;
  /** First delta to the REPAIRED line being emitted: time spent receiving it. */
  repaired: number | null;
  /**
   * REPAIRED emitted to the first non-empty reply token emitted on the wire. When path is
   * 'no-reply' that token is the shaper's synthetic "GA", not provider content.
   */
  firstToken: number | null;
  /** Turn start to the first reply token emitted (same caveat for 'no-reply'). */
  startToFirstToken: number | null;
  total: number;
  deltas: number;
}

export interface PipelineDeps {
  provider: Provider;
  maxTokens: number;
  timeoutMs: number;
  /** Optional. Called once per turn, after the last event is emitted. Never affects the stream. */
  onTiming?: (t: TurnTimings) => void;
  /** Optional monotonic clock in ms, for tests. Defaults to performance.now. */
  now?: () => number;
  /**
   * Experiment, off by default (MEDIUM_REPAIR_HYBRID=true). The repaired line is the rule repair
   * plus model words that pass hybridRepair's checks, not the model's text as is. Raw and repaired
   * guardrails still run, on the hybrid text and on the model's own text.
   */
  hybridRepair?: boolean;
}

const REPAIRED = /^\s*REPAIRED\s*:\s*(.*)$/i;
const REPLY_LABEL = /^\s*REPLY\s*:\s*/i;
export const FALLBACK_REPLY = 'SORRY I HAD A PROBLEM. PLEASE TRY AGAIN GA';

const QUOTE_PAIRS: Record<string, string> = { '"': '"', '\u201c': '\u201d' };
const wrapped = (t: string) => {
  const close = QUOTE_PAIRS[t[0]];
  return close !== undefined && t.length >= 2 && t.endsWith(close);
};

/**
 * Small models often wrap the repaired line in quotes. Strip one matching outer pair that
 * encloses no other quote, unless the caller's own raw text is wrapped in quotes (then they are content).
 */
export function unquote(t: string, raw = ''): string {
  if (!wrapped(t) || wrapped(raw.trim())) return t;
  const inner = t.slice(1, -1);
  return /["\u201c\u201d]/.test(inner) ? t : inner.trim();
}

/**
 * One Medium turn, independent of HTTP so the phone bridge can reuse it.
 * Order: guardrails on the raw text (no model call) -> model stream -> REPAIRED
 * line -> guardrails on the repaired text -> shaped reply tokens -> done.
 */
export async function runMediumTurn(req: MediumRequest, deps: PipelineDeps, emitEvent: (e: MediumEvent) => void, outer?: AbortSignal): Promise<void> {
  const now = deps.now ?? (() => performance.now());
  const t0 = now();
  let tCall: number | null = null;
  let tDelta: number | null = null;
  let tRepaired: number | null = null;
  let tToken: number | null = null;
  let deltas = 0;
  let path: TurnTimings['path'] = 'reply';
  const emit = (e: MediumEvent) => {
    if (e.event === 'repaired') tRepaired ??= now();
    else if (e.event === 'token' && e.data.text) tToken ??= now();
    else if (e.event === 'guardrail') path = tCall === null ? 'guardrail' : 'repaired-guardrail';
    emitEvent(e);
  };
  const report = () => {
    if (!deps.onTiming) return;
    const end = now();
    const ms = (n: number) => Math.round(n * 10) / 10;
    const span = (a: number | null, b: number | null) => (a === null || b === null ? null : ms(b - a));
    try {
      deps.onTiming({
        path,
        prepare: ms((tCall ?? end) - t0),
        firstDelta: span(tCall, tDelta),
        repaired: span(tDelta, tRepaired),
        firstToken: span(tRepaired, tToken),
        startToFirstToken: span(t0, tToken),
        total: ms(end - t0),
        deltas,
      });
    } catch {
      // Instrumentation must never break a turn.
    }
  };
  try {
    await turn(req, deps, emit, outer, {
      call: () => (tCall = now()),
      delta: () => {
        deltas++;
        tDelta ??= now();
      },
      mark: (p) => (path = p),
    });
  } finally {
    report();
  }
}

interface Marks {
  call(): void;
  delta(): void;
  mark(p: TurnTimings['path']): void;
}

async function turn(req: MediumRequest, deps: PipelineDeps, emit: (e: MediumEvent) => void, outer: AbortSignal | undefined, m: Marks): Promise<void> {
  const raw = req.turn.raw;
  const baseline = baselineRepair(raw);

  if (req.task !== 'rewrite') {
    const safety = checkSafety(raw, swapShift(raw), baseline);
    if (safety.kind) {
      emit({ event: 'repaired', data: { text: baseline, source: 'baseline' } });
      emit({ event: 'guardrail', data: { kind: safety.kind, text: safety.message! } });
      emit({ event: 'done', data: { reply: safety.message!, stop: safety.kind === 'emergency', promptVersion: PROMPT_VERSION } });
      return;
    }
  }

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Error('provider timeout')), deps.timeoutMs);
  const onOuter = () => ac.abort(new Error('client went away'));
  outer?.addEventListener('abort', onOuter, { once: true });

  let shaper = new ReplyShaper();
  let buf = '';
  // Errands (LB-11): Assistant mode, a reply turn, saved contacts and a provider that can propose.
  const contacts = req.mode === 'assistant' && req.task === 'reply' && deps.provider.errands ? (req.contacts ?? []) : [];
  // Booking (LB-12): Auto-attendant mode, a reply turn, a calendar and a provider that can propose.
  const calendar = req.mode === 'attendant' && req.task === 'reply' && deps.provider.booking ? req.calendar : undefined;
  // Hold-back gate (design "Bridge"): a turn that names a saved contact keeps its reply text
  // until the stream ends, because a model may write text before its tool call.
  let hold = contacts.length > 0 && mentionsContact(contacts, raw, baseline);
  // Tool-calling providers get the errands prompt and the send_message tool (design "Chosen at review").
  const errandTools = contacts.length > 0 && deps.provider.errands === 'tools';
  // Tool-calling providers with a calendar get the booking prompt and, with open slots, book_appointment (task 18.5).
  const bookingTools = !!calendar && deps.provider.booking === 'tools';
  const pv = errandTools ? ERRANDS_PROMPT_VERSION : bookingTools ? BOOKING_PROMPT_VERSION : PROMPT_VERSION;
  // Hold-back gate for booking (reading (g)): once booking has come up in the call, a model may
  // write text before its tool call, so the reply waits for the end of the stream.
  const callerTurns = req.history.filter((h) => h.who === 'tty').map((h) => h.text);
  if (bookingTools && mentionsBooking(raw, baseline, ...callerTurns)) hold = true;
  const held: string[] = [];
  let tokenSent = false;
  let phase = 'head' as 'head' | 'reply' | 'stopped';
  let repairedSent = false;
  let providerReply = false; // any non-blank provider reply text reached the shaper

  const sendRepaired = (text: string): boolean => {
    repairedSent = true;
    const modelText = unquote(text.trim(), raw);
    // Hybrid: the text sent on is the rule repair with the accepted model words. It counts as
    // the provider's answer only if at least one model word was taken.
    const hybrid = deps.hybridRepair && req.task !== 'rewrite' && modelText ? hybridRepair(req.turn, modelText) : null;
    const providerText = hybrid ? (hybrid.accepted > 0 ? hybrid.text : '') : modelText;
    const t = providerText || baseline;
    if (contacts.length && !hold) hold = mentionsContact(contacts, t);
    if (bookingTools && !hold) hold = mentionsBooking(t);
    emit({ event: 'repaired', data: { text: t, source: providerText ? 'provider' : 'baseline' } });
    if (req.task !== 'rewrite') {
      // The model's own text is checked as well, so the hybrid cannot hide what the model saw.
      const s = hybrid ? checkSafety(t, modelText) : checkSafety(t);
      if (s.kind === 'emergency') {
        emit({ event: 'guardrail', data: { kind: 'emergency', text: EMERGENCY_MESSAGE } });
        emit({ event: 'done', data: { reply: EMERGENCY_MESSAGE, stop: true, promptVersion: pv } });
        return false;
      }
      if (s.kind === 'self-harm') {
        emit({ event: 'guardrail', data: { kind: 'self-harm', text: s.message! } });
        emit({ event: 'done', data: { reply: s.message!, stop: false, promptVersion: pv } });
        return false;
      }
    }
    return true;
  };

  const feedReply = (text: string) => {
    if (req.task === 'repair') return; // Helper repair: no reply
    if (text.trim()) providerReply = true;
    const chunk = shaper.push(text);
    if (!chunk) return;
    if (hold) held.push(chunk);
    else {
      tokenSent = true;
      emit({ event: 'token', data: { text: chunk } });
    }
  };
  /**
   * An errand action (LB-11.6). Returns true when it ended the turn. Ignored outside errands and
   * once reply text has reached the caller. Only the browser's confirmation flow can send.
   */
  const onAction = (a: ProviderAction): boolean => {
    if (!contacts.length || tokenSent) return false;
    if (!repairedSent) {
      const head = phase === 'head' ? buf.match(REPAIRED) : null;
      if (!sendRepaired(head ? head[1].replace(/\bREPLY\s*:.*$/i, '') : '')) return true;
    }
    const c = 'invalid' in a ? null : checkProposal(a.to, a.text, contacts);
    if (c?.ok) {
      m.mark('errand');
      emit({ event: 'errand', data: { to: c.to, text: c.text } });
      emit({ event: 'done', data: { reply: readBack(c.to, c.text), stop: false, promptVersion: pv } });
      return true;
    }
    // Unknown name, too long, empty or unparsable: a fixed reply instead of the model's text.
    fixedReply(c ? c.reply : NOT_SET_UP);
    return true;
  };
  /** A fixed text as the whole reply of this turn (held model text is dropped). */
  const fixedReply = (text: string) => {
    held.length = 0;
    shaper = new ReplyShaper();
    hold = false;
    providerReply = true;
    const first = shaper.push(text);
    if (first) emit({ event: 'token', data: { text: first } });
    const last = shaper.finish();
    if (last) emit({ event: 'token', data: { text: last } });
    emit({ event: 'done', data: { reply: shaper.sent, stop: false, promptVersion: pv } });
  };
  /** The REPAIRED line before an action item, from the head buffer if it is there. False if a guardrail fired. */
  const repairedBeforeAction = (): boolean => {
    if (repairedSent) return true;
    const head = phase === 'head' ? buf.match(REPAIRED) : null;
    return sendRepaired(head ? head[1].replace(/\bREPLY\s*:.*$/i, '') : '');
  };
  /**
   * A booking (LB-12.8). Returns true when it ended the turn. Ignored outside Auto-attendant mode
   * with a calendar, and once reply text has reached the caller. Only the browser can book.
   */
  const onBooking = (b: BookingAction): boolean => {
    if (!calendar || tokenSent) return false;
    if (!repairedBeforeAction()) return true;
    const c = 'invalid' in b ? null : checkBooking(b.slot, b.name, b.reason, calendar.open);
    if (c?.ok) {
      m.mark('booking');
      emit({ event: 'booking', data: { slot: c.slot, name: c.name, reason: c.reason } });
      emit({ event: 'done', data: { reply: bookingReadBack(c.slot, c.name, c.reason), stop: false, promptVersion: pv } });
      return true;
    }
    // Not open, a bad name or reason, or unparsable: a fixed reply (LB-12.4).
    fixedReply(c ? c.reply : BOOKING_NOT_SET_UP);
    return true;
  };

  try {
    const { system, user } = buildPrompt(req, { errands: errandTools, booking: bookingTools });
    m.call();
    const tools = errandTools ? [sendMessageTool(contacts)] : bookingTools && calendar!.open.length ? [bookAppointmentTool(calendar!.open)] : undefined;
    for await (const delta of deps.provider.stream({ system, user, request: req, maxTokens: deps.maxTokens, signal: ac.signal, tools })) {
      m.delta();
      if (phase === 'stopped') break;
      if (typeof delta !== 'string') {
        if ('action' in delta ? onAction(delta.action) : onBooking(delta.booking)) {
          phase = 'stopped';
          ac.abort();
          break;
        }
        continue;
      }
      if (phase === 'reply') {
        feedReply(delta);
        continue;
      }
      buf += delta;
      const nl = buf.indexOf('\n');
      if (nl >= 0) {
        const first = buf.slice(0, nl);
        const rest = buf.slice(nl + 1);
        const m = first.match(REPAIRED);
        if (m) {
          if (!sendRepaired(m[1])) {
            phase = 'stopped';
            ac.abort();
            break;
          }
          phase = 'reply';
          feedReply(rest.replace(REPLY_LABEL, ''));
        } else {
          // No label: the model answered directly. Use the baseline as the repaired reading.
          if (!sendRepaired('')) {
            phase = 'stopped';
            ac.abort();
            break;
          }
          phase = 'reply';
          feedReply(buf);
        }
        buf = '';
      } else if (buf.length > 400) {
        if (!sendRepaired('')) {
          phase = 'stopped';
          ac.abort();
          break;
        }
        phase = 'reply';
        feedReply(buf);
        buf = '';
      }
    }
    if (phase === 'stopped') return;
    if (phase === 'head') {
      // Stream ended without a newline.
      const m = buf.match(REPAIRED);
      if (!sendRepaired(m ? m[1].replace(/\bREPLY\s*:.*$/i, '') : '')) return;
      const replyPart = m ? (buf.match(/REPLY\s*:\s*(.*)$/i)?.[1] ?? '') : buf;
      feedReply(replyPart);
    }
    if (req.task === 'repair') {
      m.mark('repair');
      emit({ event: 'done', data: { reply: '', stop: false, promptVersion: pv } });
      return;
    }
    for (const chunk of held) emit({ event: 'token', data: { text: chunk } });
    const last = shaper.finish();
    if (last) emit({ event: 'token', data: { text: last } });
    // The shaper sends a bare "GA" for an empty reply, so shaper.sent is never empty here.
    if (!providerReply) m.mark('no-reply');
    emit({ event: 'done', data: { reply: shaper.sent, stop: false, promptVersion: pv } });
  } catch (err) {
    if (outer?.aborted) {
      m.mark('aborted');
      return;
    }
    m.mark('error');
    if (!repairedSent) emit({ event: 'repaired', data: { text: baseline, source: 'baseline' } });
    emit({ event: 'error', data: { message: err instanceof Error && /timeout/.test(err.message) ? 'The AI took too long to answer.' : 'The AI provider failed.' } });
    emit({ event: 'done', data: { reply: req.task === 'repair' ? '' : FALLBACK_REPLY, stop: false, promptVersion: pv } });
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onOuter);
  }
}
