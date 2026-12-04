import { useCallback, useEffect, useRef, useState } from 'react';
import { DISCLOSURE, ReplyShaper, buildRepairInput, postProcessReply, type MediumMode, type MediumRequest, type RxChar } from '@ghostline/medium';
import { useTtyLine, type TtyLineApi } from '../audio/useTtyLine.ts';
import { httpClient, type Health, type MediumClient } from './client.ts';
import { processTurn, type MediumRow } from './processTurn.ts';
import { useBooking, type BookingApi } from './useBooking.ts';
import { useErrands, type ErrandsApi } from './useErrands.ts';

export type { MediumRow } from './processTurn.ts';

export type Availability =
  | { state: 'checking' }
  | { state: 'available'; provider: string | null; customEndpoint?: boolean; errands?: boolean; booking?: boolean }
  | { state: 'unavailable'; reason: string };

export interface MediumApi {
  line: TtyLineApi;
  rows: MediumRow[];
  availability: Availability;
  answered: boolean;
  stopped: boolean;
  /** Errands in Assistant mode (LB-11). */
  errands: ErrandsApi;
  /** Booking in Auto-attendant mode (LB-12). */
  booking: BookingApi;
  answer(): Promise<void>;
  reset(): void;
  suggestRewrite(draft: string): Promise<string>;
}

/** React state around processTurn() and the line engine. */
export function useMedium(opts: { mode: MediumMode; orgProfile: string; client?: MediumClient }): MediumApi {
  const client = useRef(opts.client ?? httpClient()).current;
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const charsRef = useRef<Array<RxChar & { t1: number }>>([]);
  const historyRef = useRef<MediumRequest['history']>([]);
  const [rows, setRows] = useState<MediumRow[]>([]);
  const [availability, setAvailability] = useState<Availability>({ state: 'checking' });
  const [answered, setAnswered] = useState(false);
  const [stopped, setStopped] = useState(false);
  const st = useRef({ answered: false, stopped: false, available: false, errands: false, booking: false });
  const nextId = useRef(1);
  const lineRef = useRef<TtyLineApi | null>(null);
  // Sends run strictly in order, so streamed chunks queue in arrival order.
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const send = useCallback((text: string) => {
    const p = chain.current.then(() => lineRef.current!.send(text));
    chain.current = p.catch(() => undefined);
    return p;
  }, []);
  const pushHistory = useCallback((who: 'tty' | 'ai' | 'person', text: string) => {
    historyRef.current = [...historyRef.current, { who, text: text.slice(0, 500) }].slice(-20);
  }, []);

  const errands = useErrands({
    transmit: async (text) => {
      pushHistory('ai', text);
      return send(text);
    },
    receiving: () => charsRef.current.length > 0,
    now: () => (lineRef.current ? lineRef.current.line().ctx.currentTime : null),
  });
  const errandsRef = useRef(errands);
  errandsRef.current = errands;
  const booking = useBooking({
    transmit: async (text) => {
      pushHistory('ai', text);
      return send(text);
    },
    receiving: () => charsRef.current.length > 0,
    now: () => (lineRef.current ? lineRef.current.line().ctx.currentTime : null),
  });
  const bookingRef = useRef(booking);
  bookingRef.current = booking;
  const line = useTtyLine({
    silenceSeconds: 4,
    settleSeconds: 0.5,
    onChar: (e) => {
      if (e.char === '\r') return; // CR LF: keep the LF as the line break
      charsRef.current.push({ ch: e.char, code: e.code, shift: e.shift, confidence: e.confidence, t1: e.t1 });
    },
    onTurnClosed: () => {
      const chars = charsRef.current;
      charsRef.current = [];
      if (!chars.length || st.current.stopped) return;
      const id = nextId.current++;
      setRows((rs) => [...rs, { id, raw: chars.map((c) => c.ch).join('').replace(/[\u0000\u0007]/g, ''), chars, repaired: '', reply: '', status: 'thinking' }]);
      void processTurn(chars, {
        mode: optsRef.current.mode,
        orgProfile: optsRef.current.orgProfile,
        answered: st.current.answered,
        available: st.current.available,
        history: historyRef.current,
        client,
        send,
        turnId: id,
        errands: optsRef.current.mode === 'assistant' && st.current.errands ? errandsRef.current.port() : undefined,
        booking: optsRef.current.mode === 'attendant' && st.current.booking ? bookingRef.current.port() : undefined,
        update: (patch) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r))),
        pushHistory,
        now: () => lineRef.current!.line().ctx.currentTime,
        // Developer diagnostic: timings and a path label only.
        onTiming: (t) => console.debug('ghostline:medium-timing', JSON.stringify(t)),
        onEmergencyStop: () => {
          st.current.stopped = true;
          setStopped(true);
        },
      }).finally(() => setRows((rs) => rs.map((r) => (r.id === id && r.status === 'thinking' ? { ...r, status: 'done' } : r))));
    },
  });
  lineRef.current = line;

  // LB-5: ask the bridge first; never post text when it is off or unreachable.
  useEffect(() => {
    let live = true;
    client
      .health()
      .then((h: Health) => {
        if (!live) return;
        st.current.available = h.enabled;
        st.current.errands = h.enabled && h.errands === true;
        st.current.booking = h.enabled && h.booking === true;
        setAvailability(
          h.enabled
            ? { state: 'available', provider: h.provider, customEndpoint: h.customEndpoint, errands: h.errands === true, booking: h.booking === true }
            : { state: 'unavailable', reason: 'Medium mode is turned off on the server.' },
        );
      })
      .catch(() => {
        if (!live) return;
        st.current.available = false;
        setAvailability({ state: 'unavailable', reason: 'The Medium server could not be reached.' });
      });
    return () => {
      live = false;
    };
  }, [client]);

  const answer = useCallback(async () => {
    st.current.answered = true;
    setAnswered(true);
    // LB-7.3: the AI's first transmission is the disclosure.
    await send(DISCLOSURE);
    pushHistory('ai', DISCLOSURE);
  }, [send, pushHistory]);

  const reset = useCallback(() => {
    // LB-11.2: hanging up cancels a pending errand; the page shows NOT SENT.
    errandsRef.current.hangup();
    // LB-12.3: and a pending booking; the page shows NOT BOOKED.
    bookingRef.current.hangup();
    lineRef.current?.hangUp();
    charsRef.current = [];
    historyRef.current = [];
    st.current.answered = false;
    st.current.stopped = false;
    setAnswered(false);
    setStopped(false);
    setRows([]);
  }, []);

  /** Helper mode: TTY-style rewrite of the person's draft; the person edits and sends it (LB-7.4). */
  const suggestRewrite = useCallback(
    async (draft: string) => {
      if (!st.current.available) return postProcessReply(draft);
      const last = rows[rows.length - 1];
      const input = last ? buildRepairInput(last.chars) : { raw: '', confidence: [], candidates: [] };
      const shaper = new ReplyShaper();
      let out = '';
      await client.stream({ mode: 'helper', task: 'rewrite', history: historyRef.current, turn: input, draft: draft.slice(0, 600) }, (e) => {
        if (e.event === 'token') out += shaper.push(e.data.text);
        if (e.event === 'done') out += shaper.finish();
      });
      return out || postProcessReply(draft);
    },
    [client, rows],
  );

  return { line, rows, availability, answered, stopped, errands, booking, answer, reset, suggestRewrite };
}
