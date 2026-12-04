import {
  CRISIS_MESSAGE,
  EMERGENCY_MESSAGE,
  NOT_SET_UP,
  ReplyShaper,
  baselineRepair,
  buildRepairInput,
  checkSafety,
  postProcessReply,
  swapShift,
  type Contact,
  type ErrandInput,
  type ErrandStepResult,
  type MediumMode,
  type MediumRequest,
  type RxChar,
} from '@ghostline/medium';
import type { MediumClient } from './client.ts';

export interface MediumRow {
  id: number;
  /** Raw decoded text, never hidden (LB-8.2). */
  raw: string;
  chars: RxChar[];
  repaired: string;
  reply: string;
  status: 'thinking' | 'replying' | 'done' | 'emergency' | 'self-harm' | 'error' | 'repaired' | 'errand-pending' | 'errand-sent' | 'errand-cancelled';
  error?: string;
  /** Seconds from the end of the caller's last stop bit to our first tone (LB-2). */
  firstToneSeconds?: number;
  /** Per-turn latency split (developer diagnostic, timings only). */
  timings?: TurnTimings;
}

export type TurnPath = 'local-guardrail' | 'not-sent' | 'streamed' | 'bridge-guardrail' | 'fallback-final' | 'no-reply' | 'errand' | 'error';

/**
 * Where one turn's first-tone time went. Every value is seconds on the AudioContext clock
 * (the base of the decoder's `t1` and of a burst's `start`); null means that step never happened.
 * Holds timings and a path label only: no text, prompt, credentials or URLs.
 */
export interface TurnTimings {
  path: TurnPath;
  /** Which event gave the first reply text: a streamed token, a bridge guardrail, the final `done` reply, or a local guardrail. */
  textSource: 'token' | 'guardrail' | 'final' | 'local' | 'errand' | null;
  /** Caller's last stop bit to the moment the request is handed to the client (includes turn-close silence). */
  turnEndToRequest: number | null;
  /** Request handed to the client to the first non-empty reply chunk ready to transmit. */
  requestToText: number | null;
  /** First reply chunk ready to the scheduled start of its first tone (includes queueing behind earlier sends). */
  textToSound: number | null;
  /** Caller's last stop bit to the first scheduled tone: the LB-2 first-tone time. */
  turnEndToSound: number | null;
}

interface TimingRec {
  path: TurnPath;
  textSource: TurnTimings['textSource'];
  requestAt?: number;
  textAt?: number;
  soundAt?: number;
}

const ms = (x: number) => Math.round(x * 1000) / 1000;
const span = (a: number | undefined, b: number | undefined) => (a === undefined || b === undefined ? null : ms(b - a));

/**
 * The errand confirmation flow for one page (LB-11), owned by useErrands. step() runs errandStep and
 * applies deliveries and cancellations to the page; the caller transmits the `transmit` effects.
 */
export interface ErrandPort {
  contacts: Contact[];
  step(input: ErrandInput): ErrandStepResult;
}

export interface TurnDeps {
  mode: MediumMode;
  orgProfile: string;
  /** Assistant/attendant: the AI has answered (disclosure sent). */
  answered: boolean;
  /** The bridge said Medium is enabled. */
  available: boolean;
  history: MediumRequest['history'];
  client: MediumClient;
  /** Transmit text as tones, in order; resolves with the burst's start time (AudioContext s). */
  send(text: string): Promise<{ start: number; end?: number } | null>;
  /** Id of this caller turn (errands match proposals to the latest turn). */
  turnId?: number;
  /** Assistant mode with errands available: the confirmation flow (LB-11). */
  errands?: ErrandPort;
  update(patch: Partial<MediumRow>): void;
  pushHistory(who: 'tty' | 'ai' | 'person', text: string): void;
  onEmergencyStop(): void;
  /** Current time on the AudioContext clock, in seconds. Omit to skip timing diagnostics. */
  now?(): number;
  /** Receives one TurnTimings per turn, on every path, when the turn finishes. */
  onTiming?(t: TurnTimings): void;
}

/**
 * One closed caller turn through Medium mode (llm-bridge design, "Turn pipeline").
 * Guardrails run before any text leaves the browser (LB-4.3); replies stream into
 * a ReplyShaper and each complete chunk is transmitted at once (LB-2.2).
 */
export async function processTurn(chars: Array<RxChar & { t1: number }>, d: TurnDeps): Promise<void> {
  const rec: TimingRec = { path: 'not-sent', textSource: null };
  try {
    await runTurn(chars, d, rec);
  } finally {
    if (d.now) {
      const turnEnd = chars[chars.length - 1]?.t1 ?? 0;
      const t: TurnTimings = {
        path: rec.path,
        textSource: rec.textSource,
        turnEndToRequest: span(turnEnd, rec.requestAt),
        requestToText: span(rec.requestAt, rec.textAt),
        textToSound: span(rec.textAt, rec.soundAt),
        turnEndToSound: span(turnEnd, rec.soundAt),
      };
      d.update({ timings: t });
      d.onTiming?.(t);
    }
  }
}

async function runTurn(chars: Array<RxChar & { t1: number }>, d: TurnDeps, rec: TimingRec): Promise<void> {
  const input = buildRepairInput(chars);
  const display = input.raw.replace(/[\u0000\u0007]/g, '');
  const turnEnd = chars[chars.length - 1]?.t1 ?? 0;
  const baseline = baselineRepair(input.raw).replace(/\u0007/g, 'S');
  d.pushHistory('tty', display);
  const aiSpeaks = d.mode !== 'helper' && d.answered;
  // LB-11: every closed turn goes through the errand flow first. It runs the guardrails itself and
  // cancels a pending message on a hit (the guardrail is then sent below); a turn that answers a
  // pending message is handled here and never posted (LB-11.2).
  const errands = d.mode === 'assistant' ? d.errands : undefined;
  if (errands && d.turnId !== undefined) {
    const r = errands.step({ type: 'turn', turn: d.turnId, raw: input.raw, repaired: baseline });
    if (r.handled) {
      const delivered = r.effects.some((x) => x.type === 'deliver');
      const texts = r.effects.flatMap((x) => (x.type === 'transmit' ? [x.text] : []));
      rec.path = 'errand';
      rec.textSource = 'errand';
      rec.textAt = d.now?.();
      d.update({ status: delivered ? 'errand-sent' : 'errand-cancelled', repaired: baseline, reply: texts.join(' ') });
      for (const t of texts) {
        const b = await d.send(t);
        if (b && rec.soundAt === undefined) {
          rec.soundAt = b.start;
          d.update({ firstToneSeconds: b.start - turnEnd });
        }
        d.pushHistory('ai', t);
      }
      return;
    }
  }
  const safety = checkSafety(input.raw, swapShift(input.raw), baseline);
  if (safety.kind) {
    const msg = safety.kind === 'emergency' ? EMERGENCY_MESSAGE : CRISIS_MESSAGE;
    if (d.mode === 'helper') {
      // A person is on the line: warn them; never transmit for them.
      d.update({ status: safety.kind, repaired: baseline, reply: `Suggested reply: ${msg}` });
      return;
    }
    rec.path = 'local-guardrail';
    rec.textSource = 'local';
    rec.textAt = d.now?.();
    const b = await d.send(msg);
    rec.soundAt = b?.start;
    d.update({ status: safety.kind, repaired: baseline, reply: msg, firstToneSeconds: b ? b.start - turnEnd : undefined });
    d.pushHistory('ai', msg);
    if (safety.kind === 'emergency') d.onEmergencyStop();
    return;
  }
  if (!d.available) {
    d.update({ status: 'error', repaired: baseline, error: 'Medium mode is unavailable, so this turn was not sent to the AI.' });
    return;
  }
  if (d.mode !== 'helper' && !aiSpeaks) {
    d.update({ status: 'repaired', repaired: baseline, error: 'Press "Answer as AI" to let the AI reply.' });
    return;
  }

  const req: MediumRequest = {
    mode: d.mode,
    task: d.mode === 'helper' ? 'repair' : 'reply',
    history: d.history.slice(0, -1),
    turn: input,
    orgProfile: d.mode === 'attendant' ? d.orgProfile.slice(0, 1500) : undefined,
    ...(errands?.contacts.length ? { contacts: errands.contacts } : {}),
  };
  // Nothing is transmitted unless the AI speaks (helper mode, or before "Answer as AI").
  rec.path = 'no-reply';
  const shaper = new ReplyShaper();
  let firstTone: number | undefined;
  let guardrail = false;
  let errandTurn = false;
  const pending: Promise<unknown>[] = [];
  const transmit = (chunk: string, source: 'token' | 'guardrail' | 'final' | 'errand') => {
    if (!chunk) return;
    if (source === 'token' && rec.path === 'no-reply') rec.path = 'streamed';
    if (rec.textAt === undefined) {
      rec.textAt = d.now?.();
      rec.textSource = source;
    }
    if (!pending.length && !guardrail) d.update({ status: 'replying' });
    const sending = d.send(chunk);
    pending.push(
      sending.then((b) => {
        if (b && firstTone === undefined) {
          rec.soundAt = b.start;
          firstTone = b.start - turnEnd;
          d.update({ firstToneSeconds: firstTone });
        }
      }),
    );
    return sending;
  };

  try {
    rec.requestAt = d.now?.();
    await d.client.stream(req, (e) => {
      if (e.event === 'repaired') d.update({ repaired: e.data.text });
      else if (e.event === 'errand') {
        // A proposal from the bridge (LB-11.1). The read-back is built here, from the object that
        // would be delivered; later tokens and the final reply of this turn are ignored.
        if (errandTurn || guardrail || !aiSpeaks) return;
        errandTurn = true;
        rec.path = 'errand';
        const r = errands && d.turnId !== undefined ? errands.step({ type: 'proposal', turn: d.turnId, to: e.data.to, text: e.data.text }) : null;
        const texts = r ? r.effects.flatMap((x) => (x.type === 'transmit' ? [x.text] : [])) : [NOT_SET_UP];
        const id = r?.state.pending?.id;
        for (const t of texts) {
          const sending = transmit(t, 'errand');
          // The 60 s start when the read-back has been sent (LB-11.2).
          if (sending && id !== undefined && errands) pending.push(sending.then((b) => errands.step({ type: 'readBackEnded', id, at: b?.end ?? b?.start ?? 0 })));
          d.pushHistory('ai', t);
        }
        d.update({ status: id !== undefined ? 'errand-pending' : 'done', reply: texts.join(' ') });
      } else if (e.event === 'token' && errandTurn) {
        // Ignored: the errand text replaces the model's words.
      } else if (e.event === 'token' && aiSpeaks && !guardrail) {
        transmit(shaper.push(e.data.text), 'token');
        d.update({ reply: shaper.sent });
      } else if (e.event === 'guardrail') {
        guardrail = true;
        rec.path = 'bridge-guardrail';
        if (aiSpeaks) transmit(e.data.text, 'guardrail');
        d.update({ status: e.data.kind, reply: e.data.text });
        if (e.data.kind === 'emergency') d.onEmergencyStop();
      } else if (e.event === 'error') d.update({ error: e.data.message });
      else if (e.event === 'done') {
        if (guardrail || errandTurn) return;
        if (!aiSpeaks) {
          d.update({ status: 'repaired' });
          return;
        }
        let reply: string;
        if (shaper.sent) {
          rec.path = 'streamed';
          transmit(shaper.finish(), 'token');
          reply = shaper.sent;
        } else {
          // Nothing streamed (provider error): send the bridge's final reply, shaped again here.
          rec.path = 'fallback-final';
          reply = postProcessReply(e.data.reply);
          transmit(reply, 'final');
        }
        d.update({ reply, status: 'done' });
        d.pushHistory('ai', reply);
      }
    });
    await Promise.all(pending);
  } catch (err) {
    rec.path = 'error';
    d.update({ status: 'error', repaired: baseline, error: err instanceof Error ? err.message : String(err) });
  }
}
