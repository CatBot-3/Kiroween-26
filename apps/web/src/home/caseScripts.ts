// The three use cases of section 2 (site-flow SF-5) and the lines their windows show. Every line
// comes from the app itself: the scripted caller, the voice-mode text functions, the AI disclosure,
// the offline demo provider's attendant reply and the errand read-back, so the windows show what
// the pages really do.
import { DISCLOSURE, readBack, sentReply } from '@ghostline/medium';
import { normalizeForTty } from '@ghostline/modem';
import { SCRIPTED_CALL } from '../app/samples.ts';
import { ERRAND_CALL } from '../medium/errandCall.ts';
import { ttyToSpeech } from '../voice/speech.ts';
import { parseSpoken } from '../voice/spoken.ts';

export interface UseCase {
  n: 1 | 2 | 3;
  title: string;
  purpose: string;
  href: string;
  /** Said after "Try it" to screen readers, so every link has its own name. */
  tryName: string;
}

export const USE_CASES: UseCase[] = [
  {
    n: 1,
    title: 'A TTY user calls you: answer by voice',
    purpose:
      "Put your phone on speaker next to the computer. GhostLine shows the caller's words and reads them aloud; you answer by talking, and your words go back as TTY tones. It all runs in your browser.",
    href: '/live',
    tryName: 'answer a TTY call by voice',
  },
  {
    n: 2,
    title: 'No one can answer: an AI front desk answers',
    purpose:
      "When an organization's TTY line rings and nobody who knows TTY is there, an AI can answer as its front desk. It first says it is an AI, not a person or a relay, then answers from a short profile and takes a message.",
    href: '/medium?mode=attendant',
    tryName: 'an AI front desk',
  },
  {
    n: 3,
    title: "The TTY user's own assistant runs an errand",
    purpose:
      'A TTY user asks their AI assistant to send a message to a saved contact. The assistant reads the message back in full and sends it only after the caller types Y. In the demo the recipient is simulated: no real email or text message is sent.',
    href: '/medium?mode=assistant',
    tryName: 'an errand with the AI assistant',
  },
];

export type Who = 'caller' | 'you' | 'ai' | 'note' | 'recipient';

export interface CaseLine {
  who: Who;
  label: string;
  text: string;
  /** Typed out like TTY text (upper case, monospace). */
  tty?: boolean;
}

export interface CaseScript {
  route: string;
  page: string;
  /** Text alternative for the window (it is an image to assistive technology). */
  alt: string;
  lines: CaseLine[];
}

const caller = SCRIPTED_CALL[0].text.trim();
const said = 'hi sam this is the clinic what can I do for you go ahead';
const spoken = parseSpoken(said);
const sentBack = normalizeForTty(`${spoken.text} ${spoken.end ?? ''}`.trim()).text;
// The offline demo provider's attendant reply for the default profile (apps/bridge mock).
const DEMO_ATTENDANT = '(DEMO, NO AI MODEL) THANKS. I CAN TAKE A MESSAGE FOR RIVERSIDE COMMUNITY CLINIC. WHAT IS YOUR NAME GA';
const errandText = ERRAND_CALL.request.replace(/^TELL ANNA /, '').replace(/ GA$/, '');

export const CASE_SCRIPTS: CaseScript[] = [
  {
    route: '/live',
    page: 'Answer a TTY call',
    alt: "Example from the Live page: the caller's typed words appear and are read aloud; you answer by talking, and your reply is sent back as TTY tones ending in GA.",
    lines: [
      { who: 'caller', label: 'Caller types', text: caller, tty: true },
      { who: 'note', label: 'Read aloud', text: `“${ttyToSpeech(caller)}”` },
      { who: 'you', label: 'You say', text: `“${said}”` },
      { who: 'you', label: 'Sent as tones', text: sentBack, tty: true },
    ],
  },
  {
    route: '/medium?mode=attendant',
    page: 'Medium: Auto-attendant',
    alt: 'Example from the Medium page in Auto-attendant mode: the AI first says it is an AI, not a person or a relay; the caller asks the clinic for a call back from the nurse; the demo answers that it can take a message.',
    lines: [
      { who: 'ai', label: 'AI answers', text: DISCLOSURE, tty: true },
      // No booking word, day or time (booking.ts readWhen), so the mock gives its take-a-message reply.
      { who: 'caller', label: 'Caller types', text: 'HI CAN THE NURSE CALL ME BACK GA', tty: true },
      { who: 'ai', label: 'AI (offline demo)', text: DEMO_ATTENDANT, tty: true },
    ],
  },
  {
    route: '/medium?mode=assistant',
    page: 'Medium: Assistant, errands',
    alt: 'Example from the Medium page in Assistant mode: the caller asks to tell Anna they will be late; the AI reads the message back and asks for Y; after Y it is sent to the simulated recipient.',
    lines: [
      { who: 'caller', label: 'Caller types', text: ERRAND_CALL.request, tty: true },
      { who: 'ai', label: 'AI reads it back', text: readBack(ERRAND_CALL.contact, errandText), tty: true },
      { who: 'caller', label: 'Caller types', text: ERRAND_CALL.confirm, tty: true },
      { who: 'ai', label: 'AI', text: sentReply(ERRAND_CALL.contact), tty: true },
      { who: 'recipient', label: 'Simulated recipient ANNA (DAUGHTER) gets', text: errandText },
    ],
  },
];
