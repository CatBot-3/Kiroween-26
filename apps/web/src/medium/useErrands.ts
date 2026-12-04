import { useCallback, useEffect, useRef, useState } from 'react';
import {
  contactsProblem,
  errandStep,
  incomingReply,
  initialErrandState,
  normalizeContactName,
  type CancelReason,
  type Contact,
  type ErrandInput,
  type ErrandState,
  type ErrandStepResult,
} from '@ghostline/medium';
import type { ErrandPort } from './processTurn.ts';

/** The contact the demo uses (decision 21). */
export const DEFAULT_CONTACTS: Contact[] = [{ name: 'ANNA', label: 'DAUGHTER' }];

export interface Delivered {
  id: number;
  to: string;
  text: string;
  at: Date;
}

export type ErrandOutcome = { id: number; to: string; text: string; result: 'sent' | CancelReason };

export interface ErrandsApi {
  contacts: Contact[];
  /** Adds a contact; returns what is wrong, or null when it was added. */
  addContact(name: string, label: string): string | null;
  removeContact(name: string): void;
  state: ErrandState;
  last: ErrandOutcome | null;
  inbox: Delivered[];
  /** Queue a reply from the simulated recipient; it is sent when the line is free (LB-11.5). */
  replyAs(name: string, text: string): void;
  queuedReplies: number;
  /** Recipient replies already handed to the line, as sent. */
  repliesSent: Array<{ text: string; at: Date }>;
  /** The port processTurn uses, or undefined when errands are off. */
  port(): ErrandPort;
  hangup(): void;
}

export interface ErrandsDeps {
  /** Transmit on the line, in order with the other replies, and add to the history. */
  transmit(text: string): Promise<unknown>;
  /** A caller turn is open (characters are buffered). */
  receiving(): boolean;
  /** AudioContext time, or null while there is no line yet. */
  now(): number | null;
}

/**
 * Errands for /medium (LB-11, design "Browser"). Everything lives in this tab's memory: contacts,
 * the pending message, the simulated recipient's inbox. Only errandStep decides what is delivered.
 */
export function useErrands(deps: ErrandsDeps): ErrandsApi {
  const depsRef = useRef(deps);
  depsRef.current = deps;
  const [contacts, setContacts] = useState<Contact[]>(DEFAULT_CONTACTS);
  const contactsRef = useRef(contacts);
  contactsRef.current = contacts;
  const stateRef = useRef<ErrandState>(initialErrandState());
  const [state, setState] = useState<ErrandState>(stateRef.current);
  const [last, setLast] = useState<ErrandOutcome | null>(null);
  const [inbox, setInbox] = useState<Delivered[]>([]);
  const queue = useRef<string[]>([]);
  const [queuedReplies, setQueued] = useState(0);
  const [repliesSent, setRepliesSent] = useState<Array<{ text: string; at: Date }>>([]);

  const step = useCallback((input: ErrandInput): ErrandStepResult => {
    const r = errandStep(stateRef.current, input, contactsRef.current);
    stateRef.current = r.state;
    setState(r.state);
    for (const e of r.effects) {
      if (e.type === 'deliver') {
        setInbox((xs) => [...xs, { id: e.id, to: e.to, text: e.text, at: new Date() }]);
        setLast({ id: e.id, to: e.to, text: e.text, result: 'sent' });
      } else if (e.type === 'cancelled') setLast({ id: e.id, to: e.to, text: e.text, result: e.reason });
    }
    if (input.type === 'proposal' && r.state.pending) setLast(null);
    return r;
  }, []);

  // Once a second: the 60 s timeout (LB-11.2) and queued recipient replies.
  useEffect(() => {
    const id = setInterval(() => {
      const d = depsRef.current;
      if (stateRef.current.pending?.deadline != null) {
        const now = d.now();
        if (now !== null) {
          const r = step({ type: 'tick', now, receiving: d.receiving() });
          for (const e of r.effects) if (e.type === 'transmit') void d.transmit(e.text);
        }
      }
      if (queue.current.length && !stateRef.current.pending && !d.receiving()) {
        const texts = queue.current.splice(0);
        setQueued(0);
        for (const t of texts) void d.transmit(t);
        setRepliesSent((xs) => [...xs, ...texts.map((text) => ({ text, at: new Date() }))]);
      }
    }, 1000);
    return () => clearInterval(id);
  }, [step]);

  const hangup = useCallback(() => {
    step({ type: 'hangup' });
    queue.current = [];
    setQueued(0);
  }, [step]);
  const addContact = useCallback((name: string, label: string) => {
    const c: Contact = { name: normalizeContactName(name) };
    const l = normalizeContactName(label);
    if (l) c.label = l;
    const next = [...contactsRef.current, c];
    const problem = contactsProblem(next);
    if (problem) return problem;
    contactsRef.current = next;
    setContacts(next);
    return null;
  }, []);
  const removeContact = useCallback((name: string) => {
    const next = contactsRef.current.filter((c) => c.name !== name);
    contactsRef.current = next;
    setContacts(next);
  }, []);
  const replyAs = useCallback((name: string, text: string) => {
    if (!text.trim()) return;
    queue.current.push(incomingReply(name, text));
    setQueued(queue.current.length);
  }, []);
  const port = useCallback((): ErrandPort => ({ contacts: contactsRef.current, step }), [step]);

  return { contacts, addContact, removeContact, state, last, inbox, replyAs, queuedReplies, repliesSent, port, hangup };
}
