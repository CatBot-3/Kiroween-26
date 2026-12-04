import { findSlots, type BookingState, type Weekday } from '@ghostline/medium';
import { renderCaller } from './errandCall.ts';

/** The scripted booking call (LB-12.10): a request, then an offered slot with a name and reason, then Y. */
export const BOOKING_CALL = {
  request: 'I NEED TO SEE THE DOCTOR TOMORROW MORNING GA',
  details: (slot: string) => `${slot} PLEASE. MY NAME IS SAM LEE AND IT IS FOR A COUGH GA`,
  confirm: 'Y GA',
  name: 'SAM LEE',
  reason: 'COUGH',
} as const;

export interface BookingCallPorts {
  /** Hang up any call, switch to Auto-attendant mode, answer as AI; resolves when the disclosure is queued. */
  start(): Promise<void>;
  /** Play caller audio after our own transmission and its receive-mute tail. */
  playAfterUs(samples: Float32Array, sampleRate: number): Promise<unknown>;
  /** The AI's reply to the first caller turn of this call, once it is fully queued; null before. */
  firstReply(): string | null;
  bookingState(): BookingState;
  /** Open slot labels and the calendar's days. */
  open(): string[];
  days(): Weekday[];
  note(text: string): void;
  signal: AbortSignal;
}

async function waitFor(ok: () => boolean, ms: number, signal: AbortSignal): Promise<boolean> {
  const until = Date.now() + ms;
  while (!signal.aborted && Date.now() < until) {
    if (ok()) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return !signal.aborted && ok();
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The first open slot label the reply names, or null. */
export function firstOfferedSlot(reply: string, open: readonly string[]): string | null {
  let best: { at: number; label: string } | null = null;
  for (const label of open) {
    const m = new RegExp(`(?:^|[^0-9A-Z:])(${escape(label)})(?![0-9A-Z:])`).exec(reply.toUpperCase());
    if (m && (!best || m.index < best.at)) best = { at: m.index, label };
  }
  return best?.label ?? null;
}

/** "Simulate a booking call" (design "Browser"). Returns true when the slot was booked. */
export async function runBookingCall(p: BookingCallPorts): Promise<boolean> {
  p.note('Simulated booking call: answering as AI (Auto-attendant mode)…');
  await p.start();
  if (p.signal.aborted) return false;
  p.note(`Simulated caller types: ${BOOKING_CALL.request}`);
  const req = renderCaller(BOOKING_CALL.request, 31);
  await p.playAfterUs(req.samples, req.sampleRate);
  const replied = await waitFor(() => p.firstReply() !== null, 45_000, p.signal);
  if (!replied) {
    if (!p.signal.aborted) p.note('The booking demo stopped: the AI did not answer the request.');
    return false;
  }
  // Let the last reply chunk reach the line, so the next turn is scheduled after it.
  await new Promise((r) => setTimeout(r, 400));
  const open = p.open();
  const slot = firstOfferedSlot(p.firstReply()!, open) ?? findSlots(open, { day: p.days()[0], part: 'morning' })[0] ?? open[0];
  if (!slot) {
    p.note('The booking demo stopped: the calendar has no open times. Press Reset calendar.');
    return false;
  }
  const details = BOOKING_CALL.details(slot);
  p.note(`The AI offered times. Simulated caller types: ${details}`);
  const det = renderCaller(details, 32);
  await p.playAfterUs(det.samples, det.sampleRate);
  // The read-back is queued once the pending booking has its deadline (set when the burst is scheduled).
  const readBack = await waitFor(() => p.bookingState().pending?.deadline != null, 45_000, p.signal);
  if (!readBack) {
    if (!p.signal.aborted) p.note('The booking demo stopped: the AI did not read a booking back.');
    return false;
  }
  p.note(`The AI read the booking back. Simulated caller types: ${BOOKING_CALL.confirm}`);
  const before = p.bookingState().bookings.length;
  const yes = renderCaller(BOOKING_CALL.confirm, 33);
  await p.playAfterUs(yes.samples, yes.sampleRate);
  const booked = await waitFor(() => p.bookingState().bookings.length > before, 30_000, p.signal);
  if (!p.signal.aborted) {
    p.note(booked ? `Done: ${slot} is booked for ${BOOKING_CALL.name} in the clinic calendar below.` : 'The booking demo stopped: the booking was not confirmed.');
  }
  return booked;
}
