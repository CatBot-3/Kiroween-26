import { useCallback, useEffect, useRef, useState } from 'react';
import {
  bookingStep,
  calendarRequest,
  initialBookingState,
  makeCalendar,
  openSlots,
  type BookingCancelReason,
  type BookingInput,
  type BookingState,
  type BookingStepResult,
  type Calendar,
} from '@ghostline/medium';
import type { BookingPort } from './processTurn.ts';

export type BookingOutcome = { id: number; slot: string; name: string; result: 'booked' | BookingCancelReason; at: Date };

export interface BookingApi {
  /** The simulated clinic calendar, built once from today's local date (LB-12.1). */
  calendar: Calendar;
  state: BookingState;
  /** When each booking was made, by booking id. */
  bookedAt: Record<number, Date>;
  last: BookingOutcome | null;
  /** Open slot labels now (seeded calendar minus this tab's bookings). */
  open: string[];
  /** The port processTurn uses in Auto-attendant mode. */
  port(): BookingPort;
  hangup(): void;
  /** Clears this tab's bookings; a pending booking stays pending (reading (h)). */
  resetCalendar(): void;
}

export interface BookingDeps {
  /** Transmit on the line, in order with the other replies, and add to the history. */
  transmit(text: string): Promise<unknown>;
  /** A caller turn is open (characters are buffered). */
  receiving(): boolean;
  /** AudioContext time, or null while there is no line yet. */
  now(): number | null;
}

/**
 * Booking for /medium (LB-12, design "Browser"). Everything lives in this tab's memory: the
 * calendar, the pending booking and the bookings. Only bookingStep decides what is booked.
 */
export function useBooking(deps: BookingDeps): BookingApi {
  const depsRef = useRef(deps);
  depsRef.current = deps;
  const [calendar] = useState(() => makeCalendar(new Date()));
  const stateRef = useRef<BookingState>(initialBookingState());
  const [state, setState] = useState<BookingState>(stateRef.current);
  const [last, setLast] = useState<BookingOutcome | null>(null);
  const [bookedAt, setBookedAt] = useState<Record<number, Date>>({});

  const step = useCallback(
    (input: BookingInput): BookingStepResult => {
      const r = bookingStep(stateRef.current, input, calendar);
      stateRef.current = r.state;
      setState(r.state);
      for (const e of r.effects) {
        if (e.type === 'book') {
          const at = new Date();
          setBookedAt((m) => ({ ...m, [e.booking.id]: at }));
          setLast({ id: e.booking.id, slot: e.booking.slot, name: e.booking.name, result: 'booked', at });
        } else if (e.type === 'cancelled') setLast({ id: e.id, slot: e.slot, name: e.name, result: e.reason, at: new Date() });
      }
      if (input.type === 'proposal' && r.state.pending) setLast(null);
      return r;
    },
    [calendar],
  );

  // Once a second while a booking waits: the 60 s timeout (LB-12.3).
  useEffect(() => {
    const id = setInterval(() => {
      const d = depsRef.current;
      if (stateRef.current.pending?.deadline == null) return;
      const now = d.now();
      if (now === null) return;
      const r = step({ type: 'tick', now, receiving: d.receiving() });
      for (const e of r.effects) if (e.type === 'transmit') void d.transmit(e.text);
    }, 1000);
    return () => clearInterval(id);
  }, [step]);

  const hangup = useCallback(() => void step({ type: 'hangup' }), [step]);
  const resetCalendar = useCallback(() => void step({ type: 'resetCalendar' }), [step]);
  const port = useCallback((): BookingPort => ({ calendar: () => calendarRequest(calendar, stateRef.current.bookings), step }), [calendar, step]);
  const open = openSlots(calendar, state.bookings).map((s) => s.label);

  return { calendar, state, bookedAt, last, open, port, hangup, resetCalendar };
}
