import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { PROVIDER_LABELS, isProviderId, type MediumMode } from '@ghostline/medium';
import { LiveAnnouncer, MicPanel, SendPreview, SignalIndicator } from '../audio/components.tsx';
import { detectSupport, supportProblems } from '../audio/support.ts';
import { BookingStatus, CalendarPanel } from './BookingPanels.tsx';
import { runBookingCall } from './bookingCall.ts';
import type { MediumClient } from './client.ts';
import { ContactsPanel, ErrandStatus, RecipientPanel } from './ErrandPanels.tsx';
import { ERRAND_CALL, runErrandCall } from './errandCall.ts';
import { SIM_CALLERS } from './garbled.ts';
import { useMedium, type MediumRow } from './useMedium.ts';

const MODES: Array<{ id: MediumMode; label: string; help: string }> = [
  { id: 'assistant', label: 'Assistant', help: 'A TTY user talks with an AI assistant, which can also send a message to a saved contact after the caller types Y.' },
  {
    id: 'attendant',
    label: 'Auto-attendant',
    help: "The AI answers an organization's TTY line from a short profile, takes messages, and can book an appointment in a simulated calendar after the caller types Y.",
  },
  { id: 'helper', label: 'Helper (hearing side)', help: 'You are on the call. The AI repairs garbled text and suggests TTY-style wording for your replies. It never sends anything itself.' },
];

// Decision 20 and LB-12 reading (a): the fictional clinic front desk.
const DEFAULT_PROFILE = `Riverside Community Clinic
(A fictional clinic for this demo.)
Open Monday to Friday 9 AM to 4 PM, closed weekends.
Appointments are 30 minutes.`;

const STATUS: Record<MediumRow['status'], string> = {
  thinking: 'AI is reading…',
  replying: 'Sending reply…',
  done: 'Done',
  repaired: 'Repaired',
  error: 'Problem',
  emergency: '⚠ Emergency message sent, conversation stopped',
  'self-harm': '⚠ Crisis resources sent',
  'errand-pending': '✉ Read back. Waiting for Y; nothing sent yet',
  'errand-sent': '✉ Sent (simulated recipient)',
  'errand-cancelled': '✕ Not sent',
  'booking-pending': '📅 Read back. Waiting for Y; nothing booked yet',
  'booking-booked': '📅 Booked (simulated calendar)',
  'booking-cancelled': '✕ Not booked',
};

function RawText({ row }: { row: MediumRow }) {
  // Low-confidence characters are underlined and labelled (not colour alone).
  return (
    <span className="mono">
      {row.chars
        .filter((c) => c.ch !== '\u0000' && c.ch !== '\u0007')
        .map((c, i) =>
          c.confidence < 0.5 ? (
            <mark key={i} className="low">
              {c.ch}
              <span className="sr-only"> (uncertain)</span>
            </mark>
          ) : (
            <span key={i}>{c.ch}</span>
          ),
        )}
    </span>
  );
}

function HelperReply({ suggest, onSend, disabled }: { suggest(d: string): Promise<string>; onSend(t: string): void; disabled: boolean }) {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const send = () => {
    if (!draft.trim()) return;
    onSend(draft);
    setDraft('');
    setNote('');
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };
  return (
    <section className="panel" aria-labelledby="helper-heading">
      <h2 id="helper-heading">Your reply</h2>
      <label htmlFor="helper-draft">Write what you want to say, in your own words. Enter sends it as it is.</label>
      <textarea id="helper-draft" rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} />
      <SendPreview text={draft} />
      <div className="row">
        <button
          type="button"
          disabled={busy || !draft.trim()}
          onClick={async () => {
            setBusy(true);
            try {
              setDraft(await suggest(draft));
              setNote('The AI suggestion is in the box. Check it, edit it if needed, then send.');
            } catch (err) {
              setNote(`No suggestion: ${err instanceof Error ? err.message : String(err)}`);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? 'Suggesting…' : 'Suggest TTY wording'}
        </button>
        <button type="button" className="primary" onClick={send} disabled={disabled || !draft.trim()}>
          Send
        </button>
      </div>
      <p role="status" aria-live="polite" className="muted">
        {note}
      </p>
    </section>
  );
}

export default function MediumPage({ client }: { client?: MediumClient }) {
  const support = useMemo(detectSupport, []);
  const problems = supportProblems(support);
  const simProblems = supportProblems(support, false);
  // `?mode=attendant` (the home page's use case 2) opens with that mode selected; the default is unchanged (site-flow, decision 27).
  const [mode, setMode] = useState<MediumMode>(() => {
    const asked = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('mode') : null;
    return MODES.find((x) => x.id === asked)?.id ?? 'assistant';
  });
  const [orgProfile, setOrgProfile] = useState(DEFAULT_PROFILE);
  const m = useMedium({ mode, orgProfile, client });
  const [simNote, setSimNote] = useState('');
  const [errandRunning, setErrandRunning] = useState(false);
  const errandAbort = useRef<AbortController | null>(null);
  const [bookingRunning, setBookingRunning] = useState(false);
  const bookingAbort = useRef<AbortController | null>(null);
  const mRef = useRef(m);
  mRef.current = m;
  useEffect(
    () => () => {
      errandAbort.current?.abort();
      bookingAbort.current?.abort();
    },
    [],
  );
  const unavailable = m.availability.state === 'unavailable';
  const pid = m.availability.state === 'available' ? m.availability.provider : null;
  const standardProvider = isProviderId(pid) && pid !== 'mock' ? PROVIDER_LABELS[pid] : '';
  const providerName = m.availability.state === 'available' && m.availability.customEndpoint ? 'custom model endpoint' : standardProvider;
  const errandsOn = m.availability.state === 'available' && m.availability.errands === true;
  const sendsContacts = mode === 'assistant' && errandsOn && m.errands.contacts.length > 0;
  const bookingOn = m.availability.state === 'available' && m.availability.booking === true;
  const sendsCalendar = mode === 'attendant' && bookingOn;
  const bookingBlock = simProblems.length
    ? simProblems[0]
    : unavailable || !bookingOn
      ? 'Booking needs the Medium server and a provider that supports it.'
      : '';
  const errandBlock = simProblems.length
    ? simProblems[0]
    : unavailable || !errandsOn
      ? 'Errands need the Medium server and a provider that supports them.'
      : !m.errands.contacts.some((c) => c.name === ERRAND_CALL.contact)
        ? `Add ${ERRAND_CALL.contact} to the contacts to run the errand demo.`
        : '';
  const simulateErrand = async () => {
    errandAbort.current?.abort();
    const ac = new AbortController();
    errandAbort.current = ac;
    setErrandRunning(true);
    try {
      await runErrandCall({
        start: async () => {
          mRef.current.reset();
          setMode('assistant');
          await mRef.current.answer();
        },
        playAfterUs: (samples, sampleRate) => {
          const l = mRef.current.line.line();
          return mRef.current.line.playIncoming(samples, sampleRate, { at: l.txBusyUntil + l.outputLatency + 0.4 });
        },
        errandState: () => mRef.current.errands.state,
        delivered: () => mRef.current.errands.inbox.length,
        note: setSimNote,
        signal: ac.signal,
      });
    } finally {
      if (errandAbort.current === ac) {
        errandAbort.current = null;
        setErrandRunning(false);
      }
    }
  };
  const simulateBooking = async () => {
    errandAbort.current?.abort();
    bookingAbort.current?.abort();
    const ac = new AbortController();
    bookingAbort.current = ac;
    setBookingRunning(true);
    try {
      await runBookingCall({
        start: async () => {
          mRef.current.reset();
          setMode('attendant');
          await mRef.current.answer();
        },
        playAfterUs: (samples, sampleRate) => {
          const l = mRef.current.line.line();
          return mRef.current.line.playIncoming(samples, sampleRate, { at: l.txBusyUntil + l.outputLatency + 0.4 });
        },
        firstReply: () => {
          const r = mRef.current.rows[0];
          return r && r.status === 'done' && r.firstToneSeconds !== undefined ? r.reply : null;
        },
        bookingState: () => mRef.current.booking.state,
        open: () => mRef.current.booking.open,
        days: () => mRef.current.booking.calendar.days,
        note: setSimNote,
        signal: ac.signal,
      });
    } finally {
      if (bookingAbort.current === ac) {
        bookingAbort.current = null;
        setBookingRunning(false);
      }
    }
  };
  const resetCall = () => {
    errandAbort.current?.abort();
    bookingAbort.current?.abort();
    m.reset();
  };

  const simulate = async (id: string) => {
    const c = SIM_CALLERS.find((x) => x.id === id)!;
    setSimNote(`Caller meant: "${c.intended}". ${c.damage}`);
    const { samples, sampleRate } = c.render();
    // Start after our own transmission and its receive-mute tail, like a caller waiting for GA.
    const l = m.line.line();
    await m.line.playIncoming(samples, sampleRate, { at: l.txBusyUntil + l.outputLatency + 0.4 });
  };

  return (
    <>
      <h1>Medium: AI on the line</h1>
      <div className="notice" role="note">
        <strong>Privacy:</strong> in Medium mode, the decoded <em>text</em> of the call{sendsContacts ? ' and the names of your saved contacts are' : sendsCalendar ? ' and the open appointment times are' : ' is'} sent to an AI provider{providerName ? ` (${providerName}, through the GhostLine server)` : ' through the GhostLine server'}. Audio never leaves this device. Not for emergencies: the AI tells callers to
        hang up and call 911 on their TTY.
      </div>

      {m.availability.state === 'checking' && <p role="status">Checking whether Medium mode is available…</p>}
      {unavailable && (
        <div className="notice bad" role="alert">
          <h2>Medium mode is unavailable right now</h2>
          <p>
            {m.availability.state === 'unavailable' && m.availability.reason} Nothing you receive here is sent anywhere. You can still
            use <a href="/live">Live</a> to answer a call yourself.
          </p>
        </div>
      )}
      {m.availability.state === 'available' && m.availability.provider === 'mock' && (
        <p className="notice">
          Demo server: the AI provider is the offline <strong>mock</strong>. Repairs use GhostLine's built-in rules and replies are
          templates, not a language model.
        </p>
      )}

      <fieldset>
        <legend>Mode</legend>
        {MODES.map((x) => (
          <label key={x.id} style={{ display: 'block' }}>
            <input type="radio" name="medium-mode" checked={mode === x.id} onChange={() => setMode(x.id)} disabled={m.answered} /> <strong>{x.label}</strong>
            <span className="muted"> — {x.help}</span>
          </label>
        ))}
      </fieldset>
      {mode === 'attendant' && (
        <div>
          <label htmlFor="org-profile">Organization profile (the AI uses only these facts)</label>
          <textarea id="org-profile" rows={5} value={orgProfile} maxLength={1500} onChange={(e) => setOrgProfile(e.target.value)} />
        </div>
      )}

      <MicPanel api={m.line} problems={problems} safari={support.safari} />

      <section className="panel" aria-labelledby="call-heading">
        <h2 id="call-heading">Call</h2>
        <div className="row">
          <SignalIndicator state={m.line.rxState} />
          {mode !== 'helper' && (
            <button type="button" className="primary" onClick={() => void m.answer()} disabled={m.answered || unavailable || m.stopped}>
              {m.answered ? 'AI is answering' : 'Answer as AI'}
            </button>
          )}
          {SIM_CALLERS.map((c) => (
            <button key={c.id} type="button" onClick={() => void simulate(c.id)} disabled={simProblems.length > 0 || m.stopped}>
              {c.label}
            </button>
          ))}
          <button type="button" onClick={() => void simulateErrand()} disabled={!!errandBlock || errandRunning} aria-describedby={errandBlock ? 'errand-block' : undefined}>
            {errandRunning ? 'Errand call running…' : 'Simulate an errand call'}
          </button>
          <button
            type="button"
            onClick={() => void simulateBooking()}
            disabled={!!bookingBlock || bookingRunning}
            aria-describedby={bookingBlock ? 'booking-block' : undefined}
          >
            {bookingRunning ? 'Booking call running…' : 'Simulate a booking call'}
          </button>
          <button type="button" onClick={resetCall}>
            Reset
          </button>
        </div>
        {errandBlock && (
          <p id="errand-block" className="muted">
            {errandBlock}
          </p>
        )}
        {bookingBlock && (
          <p id="booking-block" className="muted">
            {bookingBlock}
          </p>
        )}
        {simNote && <p className="muted">{simNote}</p>}
        {mode === 'assistant' && <ErrandStatus errands={m.errands} />}
        {mode === 'attendant' && <BookingStatus booking={m.booking} />}
        {m.stopped && (
          <p className="notice bad" role="alert">
            Conversation stopped: the emergency message was sent. Press Reset to start a new call.
          </p>
        )}
      </section>

      <section aria-labelledby="turns-heading">
        <h2 id="turns-heading">Turns</h2>
        {m.rows.length === 0 ? (
          <p className="muted">No turns yet. Start listening, or press a Simulate button.</p>
        ) : (
          <div className="medium-table" role="table" aria-label="Caller turns: raw, repaired and reply">
            <div className="medium-row head" role="row">
              <span role="columnheader">Raw (as decoded)</span>
              <span role="columnheader">Repaired (AI reading)</span>
              <span role="columnheader">{mode === 'helper' ? 'Note' : 'AI reply (sent as tones)'}</span>
            </div>
            {m.rows.map((r) => (
              <div className="medium-row" role="row" key={r.id}>
                <span role="cell">
                  <RawText row={r} />
                </span>
                <span role="cell" className="mono">
                  {r.repaired || '…'}
                </span>
                <span role="cell">
                  <span className="mono">{r.reply}</span>
                  <span className="muted" style={{ display: 'block' }}>
                    {STATUS[r.status]}
                    {r.firstToneSeconds !== undefined && ` · first tone ${r.firstToneSeconds.toFixed(2)} s after the turn ended`}
                  </span>
                  {r.error && <span className="warn" style={{ display: 'block' }}>{r.error}</span>}
                </span>
              </div>
            ))}
          </div>
        )}
        <LiveAnnouncer text={m.line.announcement} />
      </section>

      {mode === 'assistant' && (
        <>
          <RecipientPanel errands={m.errands} />
          <ContactsPanel errands={m.errands} available={errandsOn} />
        </>
      )}
      {mode === 'attendant' && <CalendarPanel booking={m.booking} available={bookingOn} />}
      {mode === 'helper' && <HelperReply suggest={m.suggestRewrite} onSend={(t) => void m.line.send(t)} disabled={false} />}
    </>
  );
}
