import { DEMO_PREFIX, baselineRepair, bookingReplyText, findBookingIntent, findErrandIntent } from '@ghostline/medium';
import type { Provider, ProviderItem, ProviderRequest } from './types.ts';

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const id = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(id), reject(signal.reason)), { once: true });
  });

/** First line of the org profile, as a name. */
const orgName = (p?: string) => (p?.split('\n')[0] ?? '').trim().toUpperCase().slice(0, 40) || 'THE OFFICE';

/**
 * Deterministic offline provider (LB-10.4). No network, no model: it repairs with
 * the baseline repairer and answers from templates, clearly marked as a demo.
 * Streams in small pieces with a configurable first-token delay so pacing and
 * latency code paths are exercised.
 */
export class MockProvider implements Provider {
  readonly name = 'mock';
  /** LB-11.6: errands are found by rules (TELL, SEND, MESSAGE or TEXT and a saved name). */
  readonly errands = 'rules' as const;
  /** LB-12.8: bookings are found by rules (BOOK, APPOINTMENT, SEE THE DOCTOR, a time) against the open slots sent. */
  readonly booking = 'rules' as const;
  private readonly ttftMs: number;
  private readonly tokenMs: number;

  constructor(opts: { ttftMs?: number; tokenMs?: number } = {}) {
    this.ttftMs = opts.ttftMs ?? 300;
    this.tokenMs = opts.tokenMs ?? 25;
  }

  async *stream({ request, signal }: ProviderRequest): AsyncIterable<ProviderItem> {
    const repaired = baselineRepair(request.turn.raw).replace(/\s+/g, ' ').trim();
    // Errands: the REPAIRED line, then an action instead of a reply. An unknown name is passed on
    // as is, so the bridge's proposal check answers it (the same path a model's action takes).
    const contacts = request.mode === 'assistant' && request.task === 'reply' ? (request.contacts ?? []) : [];
    const intent = contacts.length ? findErrandIntent(request.turn.raw, repaired, contacts) : null;
    if (intent) {
      await sleep(this.ttftMs, signal);
      yield `REPAIRED: ${repaired}\n`;
      yield { action: { to: intent.kind === 'message' ? intent.to : intent.name, text: intent.text } };
      return;
    }
    // Booking (LB-12): Auto-attendant with a calendar. A full request becomes a booking item; an
    // offer of open times or a question for the missing name or reason is a templated reply.
    const booking = request.mode === 'attendant' && request.task === 'reply' && request.calendar
      ? findBookingIntent(request.turn.raw, repaired, request.history, request.calendar)
      : null;
    if (booking?.kind === 'propose') {
      await sleep(this.ttftMs, signal);
      yield `REPAIRED: ${repaired}\n`;
      yield { booking: { slot: booking.slot, name: booking.name, reason: booking.reason } };
      return;
    }
    let reply: string;
    if (booking) reply = DEMO_PREFIX + bookingReplyText(booking);
    else if (request.task === 'repair') reply = 'GA';
    else if (request.task === 'rewrite') reply = `${(request.draft ?? '').toUpperCase()} GA`;
    else if (request.mode === 'attendant') {
      reply = `(DEMO, NO AI MODEL) THANKS. I CAN TAKE A MESSAGE FOR ${orgName(request.orgProfile)}. WHAT IS YOUR NAME GA`;
    } else {
      const gist = repaired.replace(/\b(GA|SK)\b/g, '').trim().slice(0, 50);
      reply = `(DEMO, NO AI MODEL) I READ: ${gist}. HOW CAN I HELP GA`;
    }
    const text = `REPAIRED: ${repaired}\nREPLY: ${reply}`;
    await sleep(this.ttftMs, signal);
    for (let i = 0; i < text.length; i += 4) {
      yield text.slice(i, i + 4);
      if (this.tokenMs) await sleep(this.tokenMs, signal);
    }
  }
}
