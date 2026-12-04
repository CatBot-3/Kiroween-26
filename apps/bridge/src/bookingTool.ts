import { BOOKING_NAME_MAX, BOOKING_REASON_MAX } from '@ghostline/medium';
import type { ToolSpec } from './errandTool.ts';

export const BOOK_APPOINTMENT_TOOL = 'book_appointment';

/**
 * The booking tool (LB-12.8, design "Real model"). Offered only in Auto-attendant mode with a
 * calendar that has open slots. The limits are stated in words and enforced by checkBooking,
 * because providers differ in which schema keywords they accept.
 */
export function bookAppointmentTool(open: readonly string[]): ToolSpec {
  return {
    name: BOOK_APPOINTMENT_TOOL,
    description:
      'Book an appointment for the caller in the clinic calendar. GhostLine reads the booking back and books it only after the caller types Y. ' +
      `Use only an open slot from the list. name: the caller's name as they typed it, at most ${BOOKING_NAME_MAX} characters. ` +
      `reason: a few plain words, at most ${BOOKING_REASON_MAX} characters.`,
    parameters: {
      type: 'object',
      properties: {
        slot: { type: 'string', enum: [...open], description: 'An open slot, exactly as listed, for example TUE 10AM.' },
        name: { type: 'string', description: "The caller's name as they typed it, uppercase." },
        reason: { type: 'string', description: 'The reason for the visit in a few plain uppercase words, without GA.' },
      },
      required: ['slot', 'name', 'reason'],
    },
  };
}
