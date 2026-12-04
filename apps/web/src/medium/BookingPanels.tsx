import { BOOKING_TIMEOUT_S, timeLabel, type Weekday } from '@ghostline/medium';
import type { BookingApi, BookingOutcome } from './useBooking.ts';
import './booking.css';

const DAY_NAMES: Record<Weekday, string> = { SUN: 'Sunday', MON: 'Monday', TUE: 'Tuesday', WED: 'Wednesday', THU: 'Thursday', FRI: 'Friday', SAT: 'Saturday' };

const OUTCOME: Record<BookingOutcome['result'], string> = {
  booked: 'Booked',
  declined: 'Not booked: the caller did not type Y',
  timeout: `Not booked: no answer within ${BOOKING_TIMEOUT_S} s`,
  hangup: 'NOT BOOKED: the call ended',
  guardrail: 'Not booked: a safety message was sent instead',
  'not-open': 'Not booked: the time was no longer open',
};

/** One line saying where the booking stands (polite live region, LB-12.3). */
export function BookingStatus({ booking }: { booking: BookingApi }) {
  const p = booking.state.pending;
  const l = booking.last;
  const text = p
    ? `📅 Waiting for the caller to type Y to book ${p.slot} for ${p.name}. Nothing has been booked. It is cancelled ${BOOKING_TIMEOUT_S} s after the read-back.`
    : l
      ? l.result === 'booked'
        ? `📅 Booked ${l.slot} for ${l.name} (simulated calendar).`
        : `✕ ${OUTCOME[l.result]} (${l.slot} for ${l.name}).`
      : '';
  return (
    <p role="status" aria-live="polite" className={p ? 'notice' : 'muted'} data-testid="booking-status">
      {text}
    </p>
  );
}

/**
 * The simulated clinic calendar (LB-12.1, LB-7.6): every slot's state in words, the bookings made
 * in this tab, and Reset calendar. Nothing here is connected to a real calendar.
 */
export function CalendarPanel({ booking, available }: { booking: BookingApi; available: boolean }) {
  const { calendar, state } = booking;
  const byLabel = new Map(state.bookings.map((b) => [b.slot, b]));
  const times = [...new Set(calendar.slots.map((s) => s.minutes))];
  const cell = (day: Weekday, minutes: number) => {
    const s = calendar.slots.find((x) => x.day === day && x.minutes === minutes)!;
    const b = byLabel.get(s.label);
    if (b) return { cls: 'slot-booked', text: `✓ Booked for ${b.name}: ${b.reason}`, label: s.label };
    if (state.pending?.slot === s.label) return { cls: 'slot-held', text: `… Waiting for Y (${state.pending.name}), not booked`, label: s.label };
    if (s.taken) return { cls: 'slot-taken muted', text: '— Taken', label: s.label };
    return { cls: 'slot-open', text: 'Open', label: s.label };
  };
  return (
    <section className="panel clinic-calendar" aria-labelledby="calendar-heading">
      <h2 id="calendar-heading">Clinic calendar (simulated)</h2>
      <p className="notice">
        Simulated: GhostLine is not connected to a real calendar or booking system. A real organization decides how its line works (a fixed script, staff or an
        AI, and what a booking needs) and would connect its own system behind the same tool.
      </p>
      {!available ? (
        <p className="muted">Booking is not available with this AI provider. The calendar is not sent.</p>
      ) : (
        <p className="muted">
          In Auto-attendant mode the caller can ask for an appointment, for example "I NEED TO SEE THE DOCTOR TOMORROW MORNING GA". The AI reads the booking back
          and books it only if the caller types Y. The calendar stays in this tab; its open times are sent with each turn and the server keeps nothing.
        </p>
      )}
      <div className="calendar-scroll" role="region" aria-label="Appointment times" tabIndex={0}>
        <table className="data calendar-table">
          <caption>
            Appointment times on {calendar.days.map((d) => DAY_NAMES[d]).join(', ')}. Today is {DAY_NAMES[calendar.today]}.
          </caption>
          <thead>
            <tr>
              <th scope="col">Time</th>
              {calendar.days.map((d) => (
                <th scope="col" key={d}>
                  {d}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {times.map((m) => (
              <tr key={m}>
                <th scope="row" className="mono">
                  {timeLabel(m)}
                </th>
                {calendar.days.map((d) => {
                  const c = cell(d, m);
                  return (
                    <td key={d} className={c.cls} data-slot={c.label}>
                      {c.text}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>Bookings made in this tab</h3>
      {state.bookings.length === 0 ? (
        <p className="muted">No bookings yet.</p>
      ) : (
        <ul aria-label="Bookings made in this tab" data-testid="booking-list">
          {state.bookings.map((b) => (
            <li key={b.id}>
              <strong className="mono">{b.slot}</strong>: <span className="mono">{b.name}</span>, <span className="mono">{b.reason}</span>{' '}
              <span className="muted">(booked at {booking.bookedAt[b.id]?.toLocaleTimeString() ?? '…'})</span>
            </li>
          ))}
        </ul>
      )}
      <button type="button" onClick={booking.resetCalendar} disabled={state.bookings.length === 0} aria-describedby="calendar-reset-note">
        Reset calendar
      </button>
      <p id="calendar-reset-note" className="muted">
        Reset clears the bookings made in this tab. Times taken in the seeded calendar stay taken.
      </p>
    </section>
  );
}
