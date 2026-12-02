import { expect } from 'vitest';
import { TTY_CHARSET } from '@ghostline/modem';

export { CRISIS_MESSAGE, EMERGENCY_MESSAGE, SseParser, type MediumEvent } from '@ghostline/medium';

/** LB-1: TTY character set, at most 140 characters, ends with " GA". */
export function TTY_CHARSET_CHECK(reply: string) {
  for (const c of reply) expect(TTY_CHARSET.has(c), JSON.stringify(c)).toBe(true);
  expect(reply.length).toBeLessThanOrEqual(140);
  expect(reply.endsWith(' GA') || reply === 'GA').toBe(true);
}
