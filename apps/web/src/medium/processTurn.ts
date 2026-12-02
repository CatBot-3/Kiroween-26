import {
  CRISIS_MESSAGE,
  EMERGENCY_MESSAGE,
  ReplyShaper,
  baselineRepair,
  buildRepairInput,
  checkSafety,
  postProcessReply,
  swapShift,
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
  status: 'thinking' | 'replying' | 'done' | 'emergency' | 'self-harm' | 'error' | 'repaired';
  error?: string;
  /** Seconds from the end of the caller's last stop bit to our first tone (LB-2). */
  firstToneSeconds?: number;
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
  send(text: string): Promise<{ start: number } | null>;
  update(patch: Partial<MediumRow>): void;
  pushHistory(who: 'tty' | 'ai' | 'person', text: string): void;
  onEmergencyStop(): void;
}

/**
 * One closed caller turn through Medium mode (llm-bridge design, "Turn pipeline").
 * Guardrails run before any text leaves the browser (LB-4.3); replies stream into
 * a ReplyShaper and each complete chunk is transmitted at once (LB-2.2).
 */
export async function processTurn(chars: Array<RxChar & { t1: number }>, d: TurnDeps): Promise<void> {
  const input = buildRepairInput(chars);
  const display = input.raw.replace(/[\u0000\u0007]/g, '');
  const turnEnd = chars[chars.length - 1]?.t1 ?? 0;
  const baseline = baselineRepair(input.raw).replace(/\u0007/g, 'S');
  d.pushHistory('tty', display);
  const aiSpeaks = d.mode !== 'helper' && d.answered;

  const safety = checkSafety(input.raw, swapShift(input.raw), baseline);
  if (safety.kind) {
    const msg = safety.kind === 'emergency' ? EMERGENCY_MESSAGE : CRISIS_MESSAGE;
    if (d.mode === 'helper') {
      // A person is on the line: warn them; never transmit for them.
      d.update({ status: safety.kind, repaired: baseline, reply: `Suggested reply: ${msg}` });
      return;
    }
    const b = await d.send(msg);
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
  };
  const shaper = new ReplyShaper();
  let firstTone: number | undefined;
  let guardrail = false;
  const pending: Promise<unknown>[] = [];
  const transmit = (chunk: string) => {
    if (!chunk) return;
    pending.push(
      d.send(chunk).then((b) => {
        if (b && firstTone === undefined) {
          firstTone = b.start - turnEnd;
          d.update({ firstToneSeconds: firstTone, status: 'replying' });
        }
      }),
    );
  };

  try {
    await d.client.stream(req, (e) => {
      if (e.event === 'repaired') d.update({ repaired: e.data.text });
      else if (e.event === 'token' && aiSpeaks && !guardrail) {
        transmit(shaper.push(e.data.text));
        d.update({ reply: shaper.sent });
      } else if (e.event === 'guardrail') {
        guardrail = true;
        if (aiSpeaks) transmit(e.data.text);
        d.update({ status: e.data.kind, reply: e.data.text });
        if (e.data.kind === 'emergency') d.onEmergencyStop();
      } else if (e.event === 'error') d.update({ error: e.data.message });
      else if (e.event === 'done') {
        if (guardrail) return;
        if (!aiSpeaks) {
          d.update({ status: 'repaired' });
          return;
        }
        let reply: string;
        if (shaper.sent) {
          transmit(shaper.finish());
          reply = shaper.sent;
        } else {
          // Nothing streamed (provider error): send the bridge's final reply, shaped again here.
          reply = postProcessReply(e.data.reply);
          transmit(reply);
        }
        d.update({ reply, status: 'done' });
        d.pushHistory('ai', reply);
      }
    });
    await Promise.all(pending);
  } catch (err) {
    d.update({ status: 'error', repaired: baseline, error: err instanceof Error ? err.message : String(err) });
  }
}
