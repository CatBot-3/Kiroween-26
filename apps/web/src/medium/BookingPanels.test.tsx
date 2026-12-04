// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { initialBookingState, makeCalendar, openSlots, type BookingState } from '@ghostline/medium';
import { BookingStatus, CalendarPanel } from './BookingPanels.tsx';
import type { BookingApi } from './useBooking.ts';

// LB-12.1 and LB-12.3: the calendar panel and the status line say everything in words.
afterEach(cleanup);
const calendar = makeCalendar(new Date(2026, 11, 4));
function api(state: Partial<BookingState> = {}, over: Partial<BookingApi> = {}): BookingApi {
  const s = { ...initialBookingState(), ...state };
  return {
    calendar,
    state: s,
    bookedAt: {},
    last: null,
    open: openSlots(calendar, s.bookings).map((x) => x.label),
    port: vi.fn(),
    hangup: vi.fn(),
    resetCalendar: vi.fn(),
    ...over,
  };
}

describe('CalendarPanel', () => {
  it('shows every slot as open, taken or booked, with the simulated note and the LB-7.6 sentence', () => {
    const reset = vi.fn();
    render(<CalendarPanel booking={api({ bookings: [{ id: 1, slot: 'MON 9AM', name: 'SAM LEE', reason: 'COUGH' }] }, { resetCalendar: reset })} available />);
    expect(screen.getByRole('heading', { name: 'Clinic calendar (simulated)' })).toBeTruthy();
    expect(screen.getByText(/not connected to a real calendar or booking system/)).toBeTruthy();
    expect(screen.getByText(/would connect its own system behind the same tool/)).toBeTruthy();
    const table = screen.getByRole('table');
    expect(table.querySelectorAll('td')).toHaveLength(42);
    expect(table.querySelector('[data-slot="MON 9AM"]')?.textContent).toBe('✓ Booked for SAM LEE: COUGH');
    expect(table.querySelector('[data-slot="MON 9:30AM"]')?.textContent).toBe('— Taken');
    expect(table.querySelector('[data-slot="MON 10AM"]')?.textContent).toBe('Open');
    expect(screen.getByRole('columnheader', { name: 'MON' })).toBeTruthy();
    expect(screen.getByTestId('booking-list').textContent).toMatch(/MON 9AM: SAM LEE, COUGH/);
    fireEvent.click(screen.getByRole('button', { name: 'Reset calendar' }));
    expect(reset).toHaveBeenCalledTimes(1);
  });
  it('marks a held slot as not booked, and says when the provider cannot book', () => {
    render(<CalendarPanel booking={api({ pending: { id: 1, slot: 'MON 10AM', name: 'SAM', reason: 'COUGH', deadline: null } })} available={false} />);
    expect(screen.getByRole('table').querySelector('[data-slot="MON 10AM"]')?.textContent).toBe('… Waiting for Y (SAM), not booked');
    expect(screen.getByText(/Booking is not available with this AI provider/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Reset calendar' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('BookingStatus', () => {
  it('says nothing is booked while waiting, and NOT BOOKED after a hang-up', () => {
    const { rerender } = render(<BookingStatus booking={api({ pending: { id: 1, slot: 'MON 10AM', name: 'SAM', reason: 'COUGH', deadline: 5 } })} />);
    const status = screen.getByRole('status');
    expect(status.textContent).toMatch(/Waiting for the caller to type Y to book MON 10AM for SAM. Nothing has been booked/);
    rerender(<BookingStatus booking={api({}, { last: { id: 1, slot: 'MON 10AM', name: 'SAM', result: 'hangup', at: new Date() } })} />);
    expect(screen.getByRole('status').textContent).toBe('✕ NOT BOOKED: the call ended (MON 10AM for SAM).');
    rerender(<BookingStatus booking={api({}, { last: { id: 1, slot: 'MON 10AM', name: 'SAM', result: 'booked', at: new Date() } })} />);
    expect(screen.getByRole('status').textContent).toBe('📅 Booked MON 10AM for SAM (simulated calendar).');
  });
});
