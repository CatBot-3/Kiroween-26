import { normalizeForTty } from '@ghostline/modem';
import { postProcessReply } from './reply.ts';
import { checkSafety, swapShift } from './safety.ts';
import { WORDS } from './words.ts';

/**
 * Errands in Assistant mode (LB-11, llm-bridge design "Errands"). Pure functions shared by the
 * bridge (rules for the mock, proposal checks) and the browser (read-back, confirmation, state
 * machine). The bridge only proposes; only errandStep in the browser ever produces a delivery.
 */

export interface Contact {
  /** Uppercase, A-Z, space, apostrophe, hyphen; 1 to 15 characters. */
  name: string;
  /** Optional relationship, same characters, up to 20 (for example DAUGHTER). */
  label?: string;
}

export const MAX_CONTACTS = 5;
export const CONTACT_NAME_MAX = 15;
export const CONTACT_LABEL_MAX = 20;
/** Longest message, after normalizeForTty, so every read-back fits in 140 characters. */
export const ERRAND_MAX_CHARS = 80;
/** Seconds after the read-back ends before an unanswered errand is cancelled (LB-11.2). */
export const ERRAND_TIMEOUT_S = 60;

export const NOT_SENT = 'NOT SENT GA';
export const TOO_LONG = `THAT MESSAGE IS TOO LONG. PLEASE KEEP IT TO ${ERRAND_MAX_CHARS} CHARACTERS GA`;
export const NOT_SET_UP = 'SORRY I COULD NOT SET UP THAT MESSAGE. PLEASE ASK AGAIN GA';
const INCOMING_PREFIX = 'MESSAGE FROM ';

const NAME_CHARS = /^[A-Z][A-Z' -]*$/;
const RESERVED = new Set(['GA', 'SK']);

/** Uppercase, trim and collapse spaces. */
export function normalizeContactName(s: string): string {
  return s.toUpperCase().trim().replace(/\s+/g, ' ');
}

function nameProblem(v: string, max: number, what: string): string | null {
  if (!v) return `${what} is empty.`;
  if (v.length > max) return `${what} can have at most ${max} characters.`;
  if (!NAME_CHARS.test(v)) return `${what} can use only letters, spaces, apostrophes and hyphens, starting with a letter.`;
  if (v.split(' ').some((w) => RESERVED.has(w))) return `${what} cannot contain the words GA or SK, which end a TTY turn.`;
  return null;
}

/** What is wrong with one contact, in words, or null. Expects normalized values. */
export function contactProblem(c: Contact): string | null {
  const n = nameProblem(c.name, CONTACT_NAME_MAX, 'The name');
  if (n) return n;
  if (c.label !== undefined && c.label !== '') return nameProblem(c.label, CONTACT_LABEL_MAX, 'The relationship');
  return null;
}

/** What is wrong with a contact list, or null. */
export function contactsProblem(list: readonly Contact[]): string | null {
  if (list.length > MAX_CONTACTS) return `At most ${MAX_CONTACTS} contacts can be saved.`;
  const seen = new Set<string>();
  for (const c of list) {
    const p = contactProblem(c);
    if (p) return p;
    if (seen.has(c.name)) return `${c.name} is already saved.`;
    seen.add(c.name);
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Fixed texts (design table "Fixed texts"). Every one is a valid LB-1 turn.

export function readBack(to: string, text: string): string {
  return `MESSAGE TO ${to}: ${text}${/[.?!]$/.test(text) ? '' : '.'} TYPE Y TO SEND OR N GA`;
}

export const sentReply = (to: string) => `SENT TO ${to} GA`;

export function unknownContactReply(contacts: readonly Contact[]): string {
  if (!contacts.length) return 'I HAVE NO SAVED CONTACTS TO SEND TO GA';
  return `I CAN ONLY SEND TO SAVED CONTACTS: ${contacts.map((c) => c.name).join(', ')} GA`;
}

/** Longest reply the simulated recipient may type so that the whole turn fits in 140 characters. */
export const maxIncomingChars = (name: string) => 140 - INCOMING_PREFIX.length - name.length - ': '.length - ' GA'.length;

/** A reply from the simulated recipient, as sent to the caller (LB-11.5). */
export function incomingReply(name: string, text: string): string {
  return postProcessReply(`${INCOMING_PREFIX}${name}: ${text}`);
}

// ---------------------------------------------------------------------------------------------
// Text helpers

const END_TOKENS = new Set(['GA', 'SK']);

/** TTY text, control characters as spaces, single spaces, trimmed. Also used by booking.ts. */
export function ttyWords(text: string): string[] {
  return normalizeForTty(text)
    .text.replace(/[\x00-\x1f]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/** Drop trailing GA, SK and GA OR SK (as words; punctuation after them is ignored). Also used by booking.ts. */
export function stripEnd(words: string[]): string[] {
  const w = [...words];
  for (;;) {
    const last = w[w.length - 1]?.replace(/[.,!?;:]+$/, '');
    if (last === undefined || !END_TOKENS.has(last)) return w;
    w.pop();
    if (last === 'SK' && w[w.length - 1] === 'OR' && w[w.length - 2] === 'GA') w.pop();
  }
}

/**
 * The caller answered Y or YES (LB-11.2): uppercase, end token and trailing . or ! removed.
 * Strict on purpose: `6` (Y after a lost LTRS) and `YES PLEASE` are not confirmations.
 */
export function isConfirmation(text: string): boolean {
  const w = stripEnd(ttyWords(text));
  if (w.length !== 1) return false;
  const word = w[0].replace(/[.!]+$/, '');
  return word === 'Y' || word === 'YES';
}

/** Message text as it will be read back and delivered. */
function cleanMessage(text: string): string {
  let t = stripEnd(ttyWords(text)).join(' ');
  // One outer pair of quotes, as models often add.
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"') && !t.slice(1, -1).includes('"')) t = t.slice(1, -1).trim();
  return t;
}

// ---------------------------------------------------------------------------------------------
// Proposal check (bridge and browser)

export type ProposalCheck =
  | { ok: true; to: string; text: string }
  | { ok: false; reason: 'unknown' | 'too-long' | 'empty'; reply: string };

/** Check a proposed errand against the saved contacts and the length limit (LB-11.3). */
export function checkProposal(to: unknown, text: unknown, contacts: readonly Contact[]): ProposalCheck {
  const name = typeof to === 'string' ? normalizeContactName(to) : '';
  const c = contacts.find((x) => x.name === name);
  if (!c) return { ok: false, reason: 'unknown', reply: unknownContactReply(contacts) };
  const t = typeof text === 'string' ? cleanMessage(text) : '';
  if (!t) return { ok: false, reason: 'empty', reply: NOT_SET_UP };
  if (t.length > ERRAND_MAX_CHARS) return { ok: false, reason: 'too-long', reply: TOO_LONG };
  return { ok: true, to: c.name, text: t };
}

// ---------------------------------------------------------------------------------------------
// Rules for the mock provider (LB-11.6)

const LEAD_INS = new Set(['HI', 'HELLO', 'OK', 'OKAY', 'PLEASE', 'CAN', 'COULD', 'WOULD', 'WILL', 'YOU', 'I', 'ID', 'WANT', 'LIKE', 'TO']);
const VERBS = new Set(['TELL', 'SEND', 'MESSAGE', 'TEXT']);
const BEFORE_NAME = [['A', 'MESSAGE', 'TO'], ['A', 'TEXT', 'TO'], ['A', 'NOTE', 'TO'], ['TO']];
const AFTER_NAME = [['TO', 'SAY'], ['THAT'], ['SAYING'], ['TO']];

export type ErrandIntent = { kind: 'message'; to: string; text: string } | { kind: 'unknown'; name: string; text: string } | null;

const bare = (t: string | undefined) => (t ?? '').replace(/^[^A-Z0-9]+|[^A-Z0-9]+$/g, '').replace(/'/g, '');

/**
 * Find "TELL / SEND / MESSAGE / TEXT <saved name> <message>" at the start of a turn
 * (design "Rules parser"). `repaired` is the baseline repair of `raw`; names are matched on
 * either reading, because the repairer can change a name (BEN -> BEEN).
 */
export function findErrandIntent(raw: string, repaired: string, contacts: readonly Contact[]): ErrandIntent {
  const rep = repaired.toUpperCase().split(/\s+/).filter(Boolean);
  const rawT = raw.toUpperCase().split(/\s+/).filter(Boolean);
  const aligned = rep.length === rawT.length;
  const nameWords = new Set(contacts.flatMap((c) => c.name.split(' ').map(bare)));
  const at = (i: number) => bare(rep[i]);
  const alt = (i: number) => (aligned ? bare(rawT[i]) : at(i));
  const is = (i: number, w: string) => {
    const b = bare(w);
    return at(i) === b || alt(i) === b;
  };
  const seq = (i: number, words: string[]) => words.every((w, k) => is(i + k, w));
  // Message words: the repaired reading, except raw tokens that are saved name words.
  const show = (i: number) => (aligned && nameWords.has(bare(rawT[i])) ? rawT[i] : rep[i]);

  let i = 0;
  while (i < rep.length && LEAD_INS.has(at(i))) i++;
  if (!VERBS.has(at(i))) return null;
  i++;
  const before = BEFORE_NAME.find((f) => seq(i, f));
  if (before) i += before.length;

  const byLength = [...contacts].sort((a, b) => b.name.split(' ').length - a.name.split(' ').length);
  const hit = byLength.find((c) => seq(i, c.name.split(' ')));
  const rest = (from: number) => {
    const words: string[] = [];
    for (let k = from; k < rep.length; k++) words.push(show(k));
    return stripEnd(words).join(' ').replace(/^[:,\s]+/, '').trim();
  };
  if (hit) {
    i += hit.name.split(' ').length;
    const after = AFTER_NAME.find((f) => seq(i, f));
    if (after) i += after.length;
    const text = rest(i);
    return text ? { kind: 'message', to: hit.name, text } : null;
  }
  const w = at(i);
  if (!w || !/^[A-Z]+$/.test(w) || WORDS.has(w) || END_TOKENS.has(w)) return null;
  return { kind: 'unknown', name: w, text: rest(i + 1) };
}

/**
 * True when a saved name or label appears as words in any of the texts. The bridge holds a
 * model's reply text for such turns, because the model may write text before its tool call.
 */
export function mentionsContact(contacts: readonly Contact[], ...texts: string[]): boolean {
  const toks = texts.map((t) => t.toUpperCase().split(/\s+/).map(bare).filter(Boolean));
  const phrases = contacts.flatMap((c) => [c.name, ...(c.label ? [c.label] : [])]).map((x) => x.split(' ').map(bare));
  return toks.some((ws) => phrases.some((ph) => ws.some((_, i) => ph.every((w, k) => ws[i + k] === w))));
}

// ---------------------------------------------------------------------------------------------
// Confirmation state machine (browser, LB-11.1 to LB-11.4, LB-11.7)

export interface PendingErrand {
  id: number;
  to: string;
  text: string;
  /** AudioContext time after which the errand is cancelled; null until the read-back has ended. */
  deadline: number | null;
}

export interface ErrandState {
  pending: PendingErrand | null;
  /** Id of the latest caller turn seen. */
  turn: number;
  /** Last turn id that produced a proposal (accepted or answered with a fixed text). */
  proposedTurn: number;
  nextId: number;
}

export type ErrandInput =
  | { type: 'turn'; turn: number; raw: string; repaired: string }
  | { type: 'proposal'; turn: number; to: string; text: string }
  | { type: 'readBackEnded'; id: number; at: number }
  | { type: 'tick'; now: number; receiving: boolean }
  | { type: 'hangup' };

export type CancelReason = 'declined' | 'timeout' | 'hangup' | 'guardrail';

export type ErrandEffect =
  | { type: 'transmit'; text: string }
  | { type: 'deliver'; id: number; to: string; text: string }
  | { type: 'cancelled'; id: number; to: string; text: string; reason: CancelReason };

export interface ErrandStepResult {
  state: ErrandState;
  effects: ErrandEffect[];
  /** For a turn: true when the turn answered a pending errand and must not go to the bridge. */
  handled: boolean;
}

export const initialErrandState = (): ErrandState => ({ pending: null, turn: 0, proposedTurn: 0, nextId: 1 });

const cancel = (p: PendingErrand, reason: CancelReason): ErrandEffect => ({ type: 'cancelled', id: p.id, to: p.to, text: p.text, reason });

/**
 * One step of the errand confirmation flow (design "State machine"). A delivery is produced in
 * exactly one place: a pending errand answered by a confirmation turn with no guardrail hit.
 */
export function errandStep(s: ErrandState, input: ErrandInput, contacts: readonly Contact[]): ErrandStepResult {
  const none = (state: ErrandState = s): ErrandStepResult => ({ state, effects: [], handled: false });
  switch (input.type) {
    case 'turn': {
      const state = { ...s, turn: Math.max(s.turn, input.turn) };
      const p = s.pending;
      // LB-11.4: guardrails first. The normal guardrail path then transmits its message.
      if (checkSafety(input.raw, swapShift(input.raw), input.repaired).kind) {
        return { state: { ...state, pending: null }, effects: p ? [cancel(p, 'guardrail')] : [], handled: false };
      }
      if (!p) return none(state);
      if (isConfirmation(input.repaired)) {
        return {
          state: { ...state, pending: null },
          effects: [{ type: 'deliver', id: p.id, to: p.to, text: p.text }, { type: 'transmit', text: sentReply(p.to) }],
          handled: true,
        };
      }
      return { state: { ...state, pending: null }, effects: [cancel(p, 'declined'), { type: 'transmit', text: NOT_SENT }], handled: true };
    }
    case 'proposal': {
      // Duplicates, retried streams and proposals for an older turn are ignored (LB-11.7).
      if (s.pending || input.turn !== s.turn || s.proposedTurn === input.turn) return none();
      const c = checkProposal(input.to, input.text, contacts);
      if (!c.ok) return { state: { ...s, proposedTurn: input.turn }, effects: [{ type: 'transmit', text: c.reply }], handled: false };
      const pending: PendingErrand = { id: s.nextId, to: c.to, text: c.text, deadline: null };
      return { state: { ...s, pending, proposedTurn: input.turn, nextId: s.nextId + 1 }, effects: [{ type: 'transmit', text: readBack(c.to, c.text) }], handled: false };
    }
    case 'readBackEnded': {
      const p = s.pending;
      if (!p || p.id !== input.id || p.deadline !== null) return none();
      return none({ ...s, pending: { ...p, deadline: input.at + ERRAND_TIMEOUT_S } });
    }
    case 'tick': {
      const p = s.pending;
      if (!p || p.deadline === null || input.receiving || input.now < p.deadline) return none();
      return { state: { ...s, pending: null }, effects: [cancel(p, 'timeout'), { type: 'transmit', text: NOT_SENT }], handled: false };
    }
    case 'hangup': {
      const p = s.pending;
      if (!p) return none();
      return { state: { ...s, pending: null }, effects: [cancel(p, 'hangup')], handled: false };
    }
  }
}
