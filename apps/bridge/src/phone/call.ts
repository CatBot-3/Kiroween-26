import { TtyEncoder } from '@ghostline/modem';
import { muLawDecode, muLawEncode } from '@ghostline/channel';
import {
  DISCLOSURE,
  ReplyShaper,
  RxCore,
  TurnTracker,
  buildRepairInput,
  type MediumEvent,
  type MediumMode,
  type MediumRequest,
  type RxChar,
} from '@ghostline/medium';

const RATE = 8000;
const FRAME = 160; // 20 ms of mu-law
/** Receive stays muted this long after Twilio reports our audio finished (PB-3.1). */
export const MUTE_TAIL = 0.2;
/** Extra margin on the estimated play window before the mark arrives (network and jitter buffer). */
const PLAY_SLACK = 0.5;

/** Outbound Twilio messages. */
export type TwilioOut =
  | { event: 'media'; streamSid: string; media: { payload: string } }
  | { event: 'mark'; streamSid: string; mark: { name: string } };

export interface PhoneCallDeps {
  streamSid: string;
  mode: MediumMode;
  orgProfile?: string;
  send(msg: TwilioOut): void;
  /** One Medium turn (runMediumTurn bound to the provider). */
  runTurn(req: MediumRequest, emit: (e: MediumEvent) => void, signal: AbortSignal): Promise<void>;
  /** Close the stream (Twilio then runs <Hangup/>). */
  hangUp(): void;
}

/**
 * One phone call (phone-bridge design). Driven only by inbound Twilio messages,
 * so it is deterministic under test.
 */
export class PhoneCall {
  private readonly d: PhoneCallDeps;
  private readonly rx = new RxCore(RATE, FRAME);
  private readonly tracker = new TurnTracker({ silenceSeconds: 4, settleSeconds: 0.5 });
  private readonly enc = new TtyEncoder({ sampleRate: RATE });
  private chars: RxChar[] = [];
  private history: MediumRequest['history'] = [];
  private samples = 0; // inbound clock
  private txEnd = 0;
  private lastTx = -Infinity;
  private markN = 0;
  private marks = new Map<string, { hangUp: boolean }>();
  private queue: RxChar[][] = [];
  private busy = false;
  private ended = false;
  private readonly ac = new AbortController();
  /** Number of turns answered, for the content-free log. */
  turns = 0;
  /** Text of every transmission, in order (tests and debugging only; never logged). */
  readonly transcript: string[] = [];
  /** Decoded caller turns, in order (tests only; never logged). */
  readonly callerTurns: string[] = [];

  constructor(d: PhoneCallDeps) {
    this.d = d;
  }

  get now(): number {
    return this.samples / RATE;
  }

  start(): void {
    this.say(DISCLOSURE);
  }

  /** Inbound mu-law audio from Twilio. */
  onMedia(payload: Buffer): void {
    const pcm = muLawDecode(new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength));
    for (let i = 0; i < pcm.length; i += FRAME) {
      const block = pcm.subarray(i, i + FRAME);
      const { events } = this.rx.process(block, this.now);
      this.samples += block.length;
      for (const e of events) {
        if (e.kind !== 'char') continue;
        if (e.char !== '\r') this.chars.push({ ch: e.char, code: e.code, shift: e.shift, confidence: e.confidence });
        const ch = e.char === '\r' ? '\n' : e.char;
        if (ch === '\u0000' || ch === '\u0007') continue;
        const closed = this.tracker.addIncoming(ch, e.t1);
        if (closed) this.turnClosed();
      }
    }
    if (this.tracker.tick(this.now)) this.turnClosed();
  }

  /** Twilio echoes our mark when the audio before it has played. */
  onMark(name: string): void {
    const m = this.marks.get(name);
    if (!m) return;
    this.marks.delete(name);
    if (this.marks.size === 0) {
      // Everything we sent has played: replace the estimate with the real end + 200 ms.
      this.rx.endMuteAt(this.now + MUTE_TAIL);
      this.rx.mute(this.now, this.now + MUTE_TAIL);
      this.txEnd = this.now;
    }
    if (m.hangUp) this.d.hangUp();
  }

  stop(): void {
    this.ended = true;
    this.ac.abort();
  }

  /** Encode and send text as tones, then a mark. Receive is muted for the estimated play window. */
  private say(text: string, opts: { hangUp?: boolean } = {}): void {
    if (!text) return;
    if (this.now - this.lastTx > 1) this.enc.reset();
    const pcm = this.enc.encode(text);
    if (!pcm.length) return;
    this.transcript.push(text);
    const bytes = muLawEncode(pcm);
    for (let i = 0; i < bytes.length; i += FRAME) {
      this.d.send({ event: 'media', streamSid: this.d.streamSid, media: { payload: Buffer.from(bytes.subarray(i, i + FRAME)).toString('base64') } });
    }
    const start = Math.max(this.now, this.txEnd);
    this.txEnd = start + pcm.length / RATE;
    this.lastTx = this.txEnd;
    this.rx.mute(this.now, this.txEnd + PLAY_SLACK + MUTE_TAIL);
    const name = `tx-${++this.markN}`;
    this.marks.set(name, { hangUp: !!opts.hangUp });
    this.d.send({ event: 'mark', streamSid: this.d.streamSid, mark: { name } });
  }

  private turnClosed(): void {
    const chars = this.chars;
    this.chars = [];
    if (!chars.some((c) => c.ch.trim())) return;
    this.queue.push(chars);
    void this.drain();
  }

  private async drain(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.queue.length && !this.ended) await this.answer(this.queue.shift()!);
    } finally {
      this.busy = false;
    }
  }

  private async answer(chars: RxChar[]): Promise<void> {
    const turn = buildRepairInput(chars);
    const raw = turn.raw.replace(/[\u0000\u0007]/g, '');
    this.callerTurns.push(raw);
    this.history = [...this.history, { who: 'tty' as const, text: raw.slice(0, 500) }].slice(-20);
    const shaper = new ReplyShaper();
    let guardrail = false;
    this.turns++;
    await this.d.runTurn(
      { mode: this.d.mode, task: 'reply', history: this.history.slice(0, -1), turn, orgProfile: this.d.orgProfile },
      (e) => {
        if (this.ended) return;
        if (e.event === 'token' && !guardrail) this.say(shaper.push(e.data.text));
        else if (e.event === 'guardrail') {
          guardrail = true;
          const emergency = e.data.kind === 'emergency';
          this.say(e.data.text, { hangUp: emergency });
          if (emergency) this.ended = true; // stop the conversation (PB-2)
        } else if (e.event === 'done' && !guardrail) {
          if (shaper.sent) this.say(shaper.finish());
          else this.say(e.data.reply); // provider failed before streaming: the bridge's shaped fallback
          this.history = [...this.history, { who: 'ai' as const, text: (shaper.sent || e.data.reply).slice(0, 500) }].slice(-20);
        }
      },
      this.ac.signal,
    );
  }
}
