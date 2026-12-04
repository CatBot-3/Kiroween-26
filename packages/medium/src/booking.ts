import { isConfirmation, stripEnd, ttyWords } from './errands.ts';
import { checkSafety, swapShift } from './safety.ts';
import { WORDS } from './words.ts';

/**
 * Booking in Auto-attendant mode (LB-12, llm-bridge design "Booking"). Pure functions shared by
 * the bridge (rules for the mock, proposal checks) and the browser (calendar, read-back,
 * confirmation). The bridge only proposes; only bookingStep in the browser ever books.
 * No DOM or Node imports, so the phone bridge could use it later.
 */

export const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const CALENDAR_SEED = 2026;
export const CALENDAR_DAYS = 3;
const FIRST_SLOT = 9 * 60;
const LAST_SLOT = 15 * 60 + 30;
const SLOT_STEP = 30;
export const SLOTS_PER_DAY = (LAST_SLOT - FIRST_SLOT) / SLOT_STEP + 1;
export const MAX_SLOTS = CALENDAR_DAYS * SLOTS_PER_DAY;
/** Share of slots the seed marks as taken. */
const TAKEN_SHARE = 0.4;
export const BOOKING_NAME_MAX = 30;
export const BOOKING_REASON_MAX = 40;
/** Seconds after the read-back ends before an unanswered booking is cancelled (LB-12.3). */
export const BOOKING_TIMEOUT_S = 60;
/** Every slot label: weekday, 12-hour time, :30 on half hours only, AM or PM. */
export const SLOT_LABEL = /^(MON|TUE|WED|THU|FRI) (1[0-2]|[1-9])(:30)?(AM|PM)$/;
/** The mock provider's marker on its own replies (it is not a language model). */
export const DEMO_PREFIX = '(DEMO, NO AI MODEL) ';

export interface Slot {
  label: string;
  day: Weekday;
  /** 0, 1 or 2: position in the calendar. */
  dayIndex: number;
  /** Minutes after midnight. */
  minutes: number;
  /** Taken by the seed (not by a booking in this tab). */
  taken: boolean;
}

export interface Calendar {
  today: Weekday;
  days: Weekday[];
  slots: Slot[];
}

export interface Booking {
  id: number;
  slot: string;
  name: string;
  reason: string;
}

export function timeLabel(minutes: number): string {
  const h24 = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h24 % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}${h24 < 12 ? 'AM' : 'PM'}`;
}
export const slotLabel = (day: Weekday, minutes: number) => `${day} ${timeLabel(minutes)}`;

/** The next three weekdays after `today` (no same-day slots). */
export function calendarDays(today: Weekday): Weekday[] {
  const wd = WEEKDAYS.indexOf(today);
  const out: Weekday[] = [];
  for (let k = 1; out.length < CALENDAR_DAYS; k++) {
    const d = (wd + k) % 7;
    if (d !== 0 && d !== 6) out.push(WEEKDAYS[d]);
  }
  return out;
}

/** A weekend lies between today and the first calendar day (Friday and Saturday). */
export const weekendFirst = (today: Weekday) => today === 'FRI' || today === 'SAT';

function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The simulated clinic calendar (LB-12.1): slots every 30 minutes from 9 AM to 3:30 PM on the
 * next three weekdays. The taken pattern depends only on the seed and the slot's position, so
 * one seed gives one pattern whatever the date. `today` uses the date's local weekday.
 */
export function makeCalendar(today: Date, seed = CALENDAR_SEED): Calendar {
  const wd = WEEKDAYS[today.getDay()];
  const days = calendarDays(wd);
  const rnd = mulberry32(seed);
  const slots: Slot[] = [];
  days.forEach((day, dayIndex) => {
    for (let m = FIRST_SLOT; m <= LAST_SLOT; m += SLOT_STEP) slots.push({ label: slotLabel(day, m), day, dayIndex, minutes: m, taken: rnd() < TAKEN_SHARE });
  });
  return { today: wd, days, slots };
}

/** Slots not taken by the seed and not booked in this tab, in time order. */
export function openSlots(cal: Calendar, bookings: readonly { slot: string }[] = []): Slot[] {
  const booked = new Set(bookings.map((b) => b.slot));
  return cal.slots.filter((s) => !s.taken && !booked.has(s.label));
}

/** Day and minutes of a slot label, or null. */
export function parseSlotLabel(label: string): { day: Weekday; minutes: number } | null {
  const m = SLOT_LABEL.exec(label);
  if (!m) return null;
  const h = Number(m[2]) % 12;
  return { day: m[1] as Weekday, minutes: (h + (m[4] === 'PM' ? 12 : 0)) * 60 + (m[3] ? 30 : 0) };
}

export type DayPart = 'morning' | 'afternoon';

/** Open slot labels on that day and in that part of the day, at most `max` (LB-12.7). */
export function findSlots(open: readonly string[], q: { day?: Weekday; part?: DayPart }, max = 3): string[] {
  return open
    .filter((l) => {
      const p = parseSlotLabel(l);
      if (!p) return false;
      if (q.day && p.day !== q.day) return false;
      if (q.part === 'morning' && p.minutes >= 12 * 60) return false;
      if (q.part === 'afternoon' && p.minutes < 12 * 60) return false;
      return true;
    })
    .slice(0, max);
}

/** What the page sends with each Auto-attendant turn (design "Bridge"). */
export const calendarRequest = (cal: Calendar, bookings: readonly { slot: string }[]) => ({ today: cal.today, open: openSlots(cal, bookings).map((s) => s.label) });

// ---------------------------------------------------------------------------------------------
// Fixed texts (design table "Fixed texts"). Every one is a valid LB-1 turn.

export const NOT_BOOKED = 'NOT BOOKED GA';
export const NAME_PROBLEM = `PLEASE TYPE YOUR NAME IN LETTERS, UP TO ${BOOKING_NAME_MAX} CHARACTERS GA`;
export const REASON_TOO_LONG = `PLEASE GIVE THE REASON IN A FEW WORDS, UP TO ${BOOKING_REASON_MAX} CHARACTERS GA`;
export const BOOKING_NOT_SET_UP = 'SORRY I COULD NOT SET UP THAT BOOKING. PLEASE ASK AGAIN GA';
export const NO_OPEN_TIMES = 'SORRY THERE ARE NO OPEN TIMES ON THE NEXT 3 WEEKDAYS GA';

export function bookingReadBack(slot: string, name: string, reason: string): string {
  return `BOOK ${slot} FOR ${name}: ${reason}${/[.?!]$/.test(reason) ? '' : '.'} TYPE Y TO BOOK OR N GA`;
}
export const bookedReply = (slot: string, name: string) => `BOOKED ${slot} FOR ${name} GA`;
export const noLongerOpenReply = (slot: string) => `SORRY ${slot} IS NO LONGER OPEN. NOT BOOKED GA`;

/** `A`, `A OR B`, `A, B OR C`. */
export function listSlots(labels: readonly string[]): string {
  if (labels.length <= 1) return labels.join('');
  return `${labels.slice(0, -1).join(', ')} OR ${labels[labels.length - 1]}`;
}

/** The proposed slot is not open: up to three open ones, the same day first (LB-12.4). */
export function slotNotOpenReply(open: readonly string[], slot = ''): string {
  if (!open.length) return NO_OPEN_TIMES;
  const day = parseSlotLabel(slot)?.day;
  const same = day ? findSlots(open, { day }) : [];
  const pick = (same.length ? same : open.slice(0, 3)).slice(0, 3);
  return `THAT TIME IS NOT OPEN. OPEN TIMES: ${listSlots(pick)} GA`;
}

// ---------------------------------------------------------------------------------------------
// Proposal check (bridge and browser)

const NAME_CHARS = /^[A-Z][A-Z' .-]*$/;
const END_WORDS = new Set(['GA', 'SK']);

/** Uppercase, spaces collapsed, `10 AM` -> `10AM`, `10:00` -> `10`. */
export function normalizeSlot(s: string): string {
  return s
    .toUpperCase()
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/(\d)\s*([AP])\.?M\.?\b/g, '$1$2M')
    .replace(/:00(?=[AP]M)/g, '');
}

function unwrapQuotes(t: string): string {
  return t.length >= 2 && t.startsWith('"') && t.endsWith('"') && !t.slice(1, -1).includes('"') ? t.slice(1, -1).trim() : t;
}
function cleanName(name: string): string {
  return unwrapQuotes(stripEnd(ttyWords(name)).join(' ')).replace(/[,;:!?]+$/, '').replace(/^[,;:\s]+/, '').trim();
}
function cleanReason(reason: string): string {
  return unwrapQuotes(stripEnd(ttyWords(reason)).join(' ')).replace(/[,;:]+$/, '').replace(/^[,;:\s]+/, '').trim();
}

export type BookingCheck =
  | { ok: true; slot: string; name: string; reason: string }
  | { ok: false; problem: 'not-open' | 'name' | 'too-long' | 'empty'; reply: string };

/** Check a proposed booking against the open slots and the limits (LB-12.4). */
export function checkBooking(slot: unknown, name: unknown, reason: unknown, open: readonly string[]): BookingCheck {
  const s = typeof slot === 'string' ? normalizeSlot(slot) : '';
  if (!open.includes(s)) return { ok: false, problem: 'not-open', reply: slotNotOpenReply(open, s) };
  const n = typeof name === 'string' ? cleanName(name) : '';
  if (!n || n.length > BOOKING_NAME_MAX || !NAME_CHARS.test(n) || n.split(/[ .-]+/).some((w) => END_WORDS.has(w))) {
    return { ok: false, problem: 'name', reply: NAME_PROBLEM };
  }
  const r = typeof reason === 'string' ? cleanReason(reason) : '';
  if (!r) return { ok: false, problem: 'empty', reply: BOOKING_NOT_SET_UP };
  if (r.length > BOOKING_REASON_MAX) return { ok: false, problem: 'too-long', reply: REASON_TOO_LONG };
  return { ok: true, slot: s, name: n, reason: r };
}

// ---------------------------------------------------------------------------------------------
// Rules for the mock provider (LB-12.8, design "Rules parser")

interface Tok {
  /** Uppercase, outer punctuation and apostrophes removed. */
  w: string;
  /** As typed, outer punctuation removed. */
  raw: string;
  /** A clause ends after this token (trailing . , ; ! ?). */
  stop: boolean;
}

function tokens(text: string): Tok[] {
  return text
    .toUpperCase()
    .replace(/[\x00-\x1f]/g, ' ')
    .split(/\s+/)
    .map((t) => {
      const raw = t.replace(/^[^A-Z0-9]+|[^A-Z0-9]+$/g, '');
      return { w: raw.replace(/'/g, ''), raw, stop: /[.,;!?]$/.test(t) };
    })
    .filter((t) => t.w);
}

const DAY_WORDS: Record<string, Weekday> = {
  MON: 'MON', MONDAY: 'MON', TUE: 'TUE', TUES: 'TUE', TUESDAY: 'TUE', WED: 'WED', WEDNESDAY: 'WED',
  THU: 'THU', THUR: 'THU', THURS: 'THU', THURSDAY: 'THU', FRI: 'FRI', FRIDAY: 'FRI',
  SAT: 'SAT', SATURDAY: 'SAT', SUN: 'SUN', SUNDAY: 'SUN',
};
const INTENT_WORDS = new Set(['BOOK', 'BOOKING', 'APPOINTMENT', 'FREE', 'AVAILABLE']);
const TIME = /^(\d{1,2})(?::(\d{2}))?(AM|PM)?$/;
const WHEN_WORDS = new Set(['TOMORROW', 'MORNING', 'AFTERNOON', 'NOON']);

/** A time at token i: `10AM`, `10 AM`, `10:30`, `NOON`, or a bare hour after AT. */
function timeAt(toks: Tok[], i: number): { minutes: number; len: number } | null {
  const t = toks[i]?.w.replace(/\./g, '') ?? '';
  if (t === 'NOON') return { minutes: 12 * 60, len: 1 };
  const m = TIME.exec(t);
  if (!m) return null;
  const h = Number(m[1]);
  const mm = m[2] ? Number(m[2]) : 0;
  if (h < 1 || h > 12 || (mm !== 0 && mm !== 30)) return null;
  let mer = m[3];
  let len = 1;
  const next = toks[i + 1]?.w.replace(/\./g, '');
  if (!mer && (next === 'AM' || next === 'PM')) {
    mer = next;
    len = 2;
  }
  if (!mer && !m[2] && toks[i - 1]?.w !== 'AT') return null;
  // Without AM or PM: the clinic's hours decide (9 to 11 morning, 12 to 3 afternoon).
  if (!mer) mer = h >= 9 && h <= 11 ? 'AM' : 'PM';
  return { minutes: ((h % 12) + (mer === 'PM' ? 12 : 0)) * 60 + mm, len };
}

interface When {
  intent: boolean;
  day?: Weekday;
  tomorrow: boolean;
  weekend: boolean;
  minutes?: number;
  part?: DayPart;
}

const seqAt = (toks: Tok[], i: number, words: string[]) => words.every((w, k) => toks[i + k]?.w === w);

function readWhen(text: string): When {
  const toks = tokens(text);
  const out: When = { intent: false, tomorrow: false, weekend: false };
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i].w;
    if (INTENT_WORDS.has(w) || seqAt(toks, i, ['SEE', 'THE', 'DOCTOR']) || seqAt(toks, i, ['SEE', 'A', 'DOCTOR'])) out.intent = true;
    const d = DAY_WORDS[w];
    if (d && !out.day && !out.weekend) {
      if (d === 'SAT' || d === 'SUN') out.weekend = true;
      else out.day = d;
    }
    if (w === 'TOMORROW') out.tomorrow = true;
    if (w === 'MORNING') out.part ??= 'morning';
    if (w === 'AFTERNOON') out.part ??= 'afternoon';
    if (out.minutes === undefined) {
      const t = timeAt(toks, i);
      if (t) out.minutes = t.minutes;
    }
  }
  return out;
}

const hasWhen = (a: When) => a.day !== undefined || a.tomorrow || a.weekend || a.minutes !== undefined || a.part !== undefined;

export type BookingIntent =
  | { kind: 'propose'; slot: string; name: string; reason: string }
  | { kind: 'ask'; slot: string; missing: Array<'name' | 'reason'> }
  | { kind: 'offer'; slots: string[]; weekend: boolean; none: boolean }
  | null;

type Resolved = { kind: 'slot'; slot: string } | { kind: 'offer'; slots: string[]; weekend: boolean; none: boolean };

function resolve(a: When, open: readonly string[], today: Weekday): Resolved {
  const days = calendarDays(today);
  const day = a.tomorrow ? days[0] : a.day;
  const weekend = a.weekend || (a.tomorrow && weekendFirst(today));
  if (a.minutes !== undefined) {
    if (day) return { kind: 'slot', slot: slotLabel(day, a.minutes) };
    const cands = days.map((d) => slotLabel(d, a.minutes!));
    const openC = cands.filter((l) => open.includes(l));
    if (openC.length === 1) return { kind: 'slot', slot: openC[0] };
    if (!openC.length) return { kind: 'slot', slot: cands[0] };
    return { kind: 'offer', slots: openC.slice(0, 3), weekend, none: false };
  }
  const match = findSlots(open, { day, part: a.part });
  if (match.length) return { kind: 'offer', slots: match, weekend, none: false };
  return { kind: 'offer', slots: open.slice(0, 3), weekend, none: hasWhen(a) };
}

const NAME_INTROS = [['MY', 'NAME', 'IS'], ['NAME', 'IS'], ['THIS', 'IS'], ['I', 'AM'], ['IM']];
const NAME_STOPS = new Set([
  'AND', 'FOR', 'IT', 'ITS', 'PLEASE', 'GA', 'SK', 'AT', 'ON', 'I', 'MY', 'THE', 'A', 'AN', 'TO', 'CALLING',
  'HERE', 'ABOUT', 'NEED', 'WANT', 'WOULD', 'LIKE', 'CAN', 'BOOK', 'IN', 'OK', 'THANKS', 'THANK', 'YOU', 'REASON',
]);
const isWhenTok = (toks: Tok[], i: number) => !!DAY_WORDS[toks[i].w] || WHEN_WORDS.has(toks[i].w) || !!timeAt(toks, i);

/** The caller's name as typed, after MY NAME IS, NAME IS, THIS IS, I AM or IM (up to three words). */
export function findName(text: string): string | null {
  const toks = tokens(text);
  for (let i = 0; i < toks.length; i++) {
    for (const intro of NAME_INTROS) {
      if (!seqAt(toks, i, intro)) continue;
      const words: string[] = [];
      for (let j = i + intro.length; j < toks.length && words.length < 3; j++) {
        const t = toks[j];
        if (NAME_STOPS.has(t.w) || isWhenTok(toks, j) || !/^[A-Z][A-Z'.-]*$/.test(t.raw)) break;
        words.push(t.raw);
        if (t.stop) break;
      }
      // "THIS IS URGENT", "I AM SICK": a common word is not a name after these intros.
      if (words.length && intro[0] !== 'MY' && intro[0] !== 'NAME' && WORDS.has(words[0].replace(/'/g, ''))) continue;
      if (words.length) return words.join(' ');
    }
  }
  return null;
}

const REASON_INTROS: Array<{ intro: string[]; keep: number }> = [
  { intro: ['FOR', 'A'], keep: 0 },
  { intro: ['FOR', 'AN'], keep: 0 },
  { intro: ['FOR', 'MY'], keep: 1 },
  { intro: ['ABOUT'], keep: 0 },
  { intro: ['REASON', 'IS'], keep: 0 },
];

/** The reason for the visit, after FOR A, FOR AN, FOR MY, ABOUT or REASON IS (up to six words). */
export function findReason(text: string): string | null {
  const toks = tokens(text);
  for (let i = 0; i < toks.length; i++) {
    for (const { intro, keep } of REASON_INTROS) {
      if (!seqAt(toks, i, intro)) continue;
      const words: string[] = [];
      for (let j = i + intro.length - keep; j < toks.length && words.length < 6; j++) {
        const t = toks[j];
        if (END_WORDS.has(t.w) || t.w === 'PLEASE' || isWhenTok(toks, j)) break;
        if (NAME_INTROS.some((n) => seqAt(toks, j, n)) || (t.w === 'AND' && NAME_INTROS.some((n) => seqAt(toks, j + 1, n)))) break;
        words.push(t.raw);
        if (t.stop) break;
      }
      if (words.length > keep) return words.join(' ');
    }
  }
  return null;
}

/** The AI's last turn was a booking offer, ask or fixed booking reply, so the call is booking. */
const BOOKING_PROMPT = /OPEN TIMES:|\bTO BOOK |IS NOT OPEN|NO LONGER OPEN|TYPE YOUR NAME IN LETTERS|REASON IN A FEW WORDS/;

/**
 * Find a booking request (design "Rules parser"). `raw` is read first, because the repairer can
 * change days, times and names; `history` holds the earlier turns of the call.
 */
export function findBookingIntent(
  raw: string,
  repaired: string,
  history: ReadonlyArray<{ who: string; text: string }>,
  cal: { today: Weekday; open: readonly string[] },
): BookingIntent {
  const lastAi = [...history].reverse().find((h) => h.who === 'ai')?.text ?? '';
  const readings = [readWhen(raw), readWhen(repaired)];
  const intent = BOOKING_PROMPT.test(lastAi.toUpperCase()) || readings.some((a) => a.intent || a.minutes !== undefined);
  if (!intent) return null;
  const earlier = history.filter((h) => h.who === 'tty').map((h) => h.text).reverse();
  const now = readings.find((a) => a.minutes !== undefined) ?? readings.find(hasWhen) ?? readings[0];
  let res = resolve(now, cal.open, cal.today);
  if (!hasWhen(now)) {
    // "MY NAME IS SAM LEE, FOR A COUGH": the time was given in an earlier turn.
    const before = earlier.map(readWhen).find((a) => a.minutes !== undefined);
    if (before) res = resolve(before, cal.open, cal.today);
  }
  if (res.kind === 'offer') return res;
  const pick = (f: (t: string) => string | null) => f(raw) ?? f(repaired) ?? earlier.map(f).find((x) => x !== null) ?? null;
  const name = pick(findName);
  const reason = pick(findReason);
  // A slot that is not open goes to the proposal check, which lists open ones (LB-12.4).
  if (!cal.open.includes(res.slot) || (name && reason)) return { kind: 'propose', slot: res.slot, name: name ?? '', reason: reason ?? '' };
  return { kind: 'ask', slot: res.slot, missing: [...(name ? [] : ['name' as const]), ...(reason ? [] : ['reason' as const])] };
}

/** The mock's reply to an offer or ask, without the demo prefix (LB-12.7). */
export function bookingReplyText(i: Exclude<BookingIntent, null | { kind: 'propose' }>): string {
  if (i.kind === 'ask') {
    const need = i.missing.length === 2 ? 'YOUR NAME AND THE REASON FOR THE VISIT' : i.missing[0] === 'name' ? 'YOUR NAME' : 'THE REASON FOR THE VISIT';
    return `TO BOOK ${i.slot} I NEED ${need} GA`;
  }
  if (!i.slots.length) return NO_OPEN_TIMES;
  const lead = i.none ? 'NONE OPEN THEN. ' : i.weekend ? 'CLOSED WEEKENDS. ' : '';
  return `${lead}OPEN TIMES: ${listSlots(i.slots)}. TYPE A TIME, YOUR NAME AND THE REASON GA`;
}

/**
 * True when a turn or an earlier caller turn talks about booking (task 18.5 hold-back gate):
 * a booking word, a weekday, TOMORROW, MORNING, AFTERNOON or a time.
 */
export function mentionsBooking(...texts: string[]): boolean {
  return texts.some((t) => {
    const a = readWhen(t);
    return a.intent || hasWhen(a);
  });
}

// ---------------------------------------------------------------------------------------------
// Confirmation state machine (browser, LB-12.2 to LB-12.6)

export interface PendingBooking {
  id: number;
  slot: string;
  name: string;
  reason: string;
  /** AudioContext time after which the booking is cancelled; null until the read-back has ended. */
  deadline: number | null;
}

export interface BookingState {
  pending: PendingBooking | null;
  /** Bookings made in this tab, in order. */
  bookings: Booking[];
  turn: number;
  proposedTurn: number;
  nextId: number;
}

export type BookingInput =
  | { type: 'turn'; turn: number; raw: string; repaired: string }
  | { type: 'proposal'; turn: number; slot: unknown; name: unknown; reason: unknown }
  | { type: 'readBackEnded'; id: number; at: number }
  | { type: 'tick'; now: number; receiving: boolean }
  | { type: 'hangup' }
  | { type: 'resetCalendar' };

export type BookingCancelReason = 'declined' | 'timeout' | 'hangup' | 'guardrail' | 'not-open';

export type BookingEffect =
  | { type: 'transmit'; text: string }
  | { type: 'book'; booking: Booking }
  | { type: 'cancelled'; id: number; slot: string; name: string; reason: BookingCancelReason };

export interface BookingStepResult {
  state: BookingState;
  effects: BookingEffect[];
  /** For a turn: true when the turn answered a pending booking and must not go to the bridge. */
  handled: boolean;
}

export const initialBookingState = (): BookingState => ({ pending: null, bookings: [], turn: 0, proposedTurn: 0, nextId: 1 });

const cancelB = (p: PendingBooking, reason: BookingCancelReason): BookingEffect => ({ type: 'cancelled', id: p.id, slot: p.slot, name: p.name, reason });
const openLabels = (cal: Calendar, s: BookingState) => openSlots(cal, s.bookings).map((x) => x.label);

/**
 * One step of the booking confirmation flow (design "Confirmation and state machine"). A booking
 * is made in exactly one place: a pending booking answered by a confirmation turn with no
 * guardrail hit, while its slot is still open. It is added to `bookings` in the same step.
 */
export function bookingStep(s: BookingState, input: BookingInput, cal: Calendar): BookingStepResult {
  const none = (state: BookingState = s): BookingStepResult => ({ state, effects: [], handled: false });
  switch (input.type) {
    case 'turn': {
      const state = { ...s, turn: Math.max(s.turn, input.turn) };
      const p = s.pending;
      // LB-12.5: guardrails first. The normal guardrail path then transmits its message.
      if (checkSafety(input.raw, swapShift(input.raw), input.repaired).kind) {
        return { state: { ...state, pending: null }, effects: p ? [cancelB(p, 'guardrail')] : [], handled: false };
      }
      if (!p) return none(state);
      if (isConfirmation(input.repaired)) {
        if (!openLabels(cal, s).includes(p.slot)) {
          return { state: { ...state, pending: null }, effects: [cancelB(p, 'not-open'), { type: 'transmit', text: noLongerOpenReply(p.slot) }], handled: true };
        }
        const booking: Booking = { id: p.id, slot: p.slot, name: p.name, reason: p.reason };
        return {
          state: { ...state, pending: null, bookings: [...s.bookings, booking] },
          effects: [{ type: 'book', booking }, { type: 'transmit', text: bookedReply(p.slot, p.name) }],
          handled: true,
        };
      }
      return { state: { ...state, pending: null }, effects: [cancelB(p, 'declined'), { type: 'transmit', text: NOT_BOOKED }], handled: true };
    }
    case 'proposal': {
      // Duplicates, retried streams and proposals for an older turn are ignored (LB-12.6).
      if (s.pending || input.turn !== s.turn || s.proposedTurn === input.turn) return none();
      const c = checkBooking(input.slot, input.name, input.reason, openLabels(cal, s));
      if (!c.ok) return { state: { ...s, proposedTurn: input.turn }, effects: [{ type: 'transmit', text: c.reply }], handled: false };
      const pending: PendingBooking = { id: s.nextId, slot: c.slot, name: c.name, reason: c.reason, deadline: null };
      return {
        state: { ...s, pending, proposedTurn: input.turn, nextId: s.nextId + 1 },
        effects: [{ type: 'transmit', text: bookingReadBack(c.slot, c.name, c.reason) }],
        handled: false,
      };
    }
    case 'readBackEnded': {
      const p = s.pending;
      if (!p || p.id !== input.id || p.deadline !== null) return none();
      return none({ ...s, pending: { ...p, deadline: input.at + BOOKING_TIMEOUT_S } });
    }
    case 'tick': {
      const p = s.pending;
      if (!p || p.deadline === null || input.receiving || input.now < p.deadline) return none();
      return { state: { ...s, pending: null }, effects: [cancelB(p, 'timeout'), { type: 'transmit', text: NOT_BOOKED }], handled: false };
    }
    case 'hangup': {
      const p = s.pending;
      if (!p) return none();
      return { state: { ...s, pending: null }, effects: [cancelB(p, 'hangup')], handled: false };
    }
    case 'resetCalendar':
      // Reading (h): a pending booking stays pending; its slot is checked again at confirmation.
      return none({ ...s, bookings: [] });
  }
}
