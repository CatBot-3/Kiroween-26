import { useState, type FormEvent } from 'react';
import { CONTACT_LABEL_MAX, CONTACT_NAME_MAX, ERRAND_TIMEOUT_S, MAX_CONTACTS, incomingReply, maxIncomingChars, type Contact } from '@ghostline/medium';
import type { ErrandOutcome, ErrandsApi } from './useErrands.ts';

const contactLabel = (c: Contact) => (c.label ? `${c.name} (${c.label})` : c.name);

/** Saved contacts for errands (LB-11.3). Kept in this tab only. */
export function ContactsPanel({ errands, available }: { errands: ErrandsApi; available: boolean }) {
  const [name, setName] = useState('');
  const [label, setLabel] = useState('');
  const [problem, setProblem] = useState('');
  const add = (e: FormEvent) => {
    e.preventDefault();
    const p = errands.addContact(name, label);
    setProblem(p ?? '');
    if (!p) {
      setName('');
      setLabel('');
    }
  };
  return (
    <section className="panel" aria-labelledby="contacts-heading">
      <h2 id="contacts-heading">Contacts for errands</h2>
      {!available ? (
        <p className="muted">Errands are not available with this AI provider. The contacts below are not sent.</p>
      ) : (
        <p className="muted">
          In Assistant mode the caller can ask the AI to message a saved contact, for example "TELL ANNA I WILL BE LATE FOR DINNER GA". The AI reads the message
          back and sends it only if the caller types Y. Contacts stay in this tab; their names are sent with each turn and the server keeps nothing.
        </p>
      )}
      {errands.contacts.length === 0 ? (
        <p className="muted">No contacts saved.</p>
      ) : (
        <ul aria-label="Saved contacts">
          {errands.contacts.map((c) => (
            <li key={c.name}>
              <span className="mono">{contactLabel(c)}</span>{' '}
              <button type="button" onClick={() => errands.removeContact(c.name)} aria-label={`Remove ${contactLabel(c)}`}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {errands.contacts.length < MAX_CONTACTS && (
        <form onSubmit={add} aria-label="Add a contact">
          <label htmlFor="contact-name">Name</label>
          <input
            id="contact-name"
            type="text"
            value={name}
            maxLength={CONTACT_NAME_MAX}
            autoComplete="off"
            onChange={(e) => setName(e.target.value)}
            aria-describedby={problem ? 'contact-problem' : undefined}
          />
          <label htmlFor="contact-label">Relationship (optional)</label>
          <input id="contact-label" type="text" value={label} maxLength={CONTACT_LABEL_MAX} autoComplete="off" onChange={(e) => setLabel(e.target.value)} />
          <button type="submit" disabled={!name.trim()} style={{ marginTop: '0.5rem' }}>
            Add contact
          </button>
        </form>
      )}
      {problem && (
        <p id="contact-problem" className="warn" role="alert">
          ⚠ Not added: {problem}
        </p>
      )}
    </section>
  );
}

const OUTCOME: Record<ErrandOutcome['result'], string> = {
  sent: 'Sent',
  declined: 'Not sent: the caller did not type Y',
  timeout: `Not sent: no answer within ${ERRAND_TIMEOUT_S} s`,
  hangup: 'NOT SENT: the call ended',
  guardrail: 'Not sent: a safety message was sent instead',
};

/** One line saying where the errand stands (polite live region). */
export function ErrandStatus({ errands }: { errands: ErrandsApi }) {
  const p = errands.state.pending;
  const l = errands.last;
  const text = p
    ? `✉ Waiting for the caller to type Y to send the message to ${p.to}. Nothing has been sent. It is cancelled ${ERRAND_TIMEOUT_S} s after the read-back.`
    : l
      ? `${l.result === 'sent' ? '✉' : '✕'} ${OUTCOME[l.result]}${l.result === 'sent' ? ` to ${l.to} (simulated recipient)` : ` (message to ${l.to})`}.`
      : '';
  return (
    <p role="status" aria-live="polite" className={p ? 'notice' : 'muted'} data-testid="errand-status">
      {text}
    </p>
  );
}

function ReplyBox({ name, onSend }: { name: string; onSend(text: string): void }) {
  const [text, setText] = useState('');
  const max = maxIncomingChars(name);
  const id = `reply-${name.replace(/[^A-Z]/g, '-')}`;
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    onSend(text);
    setText('');
  };
  return (
    <form onSubmit={send}>
      <label htmlFor={id}>Reply as {name}</label>
      <textarea id={id} rows={2} value={text} maxLength={max} onChange={(e) => setText(e.target.value)} />
      <div className="muted">Will be sent to the caller as:</div>
      <div className="preview mono">{text.trim() ? incomingReply(name, text) : <span className="muted">(nothing)</span>}</div>
      <button type="submit" disabled={!text.trim()}>
        Send reply to caller
      </button>
    </form>
  );
}

/** Where delivered messages land (LB-11.5). Nothing leaves this page. */
export function RecipientPanel({ errands }: { errands: ErrandsApi }) {
  const names = [...new Set(errands.inbox.map((m) => m.to))];
  return (
    <section className="panel" aria-labelledby="recipient-heading">
      <h2 id="recipient-heading">Simulated recipient</h2>
      <p className="muted">Simulated: GhostLine sends no email or SMS. Messages stay on this page.</p>
      {errands.inbox.length === 0 ? (
        <p className="muted">No messages yet.</p>
      ) : (
        <ul aria-label="Messages received" data-testid="recipient-inbox">
          {errands.inbox.map((m) => (
            <li key={m.id}>
              <strong>To {m.to}</strong> <span className="muted">at {m.at.toLocaleTimeString()}</span>: <span className="mono">{m.text}</span>
            </li>
          ))}
        </ul>
      )}
      {errands.queuedReplies > 0 && <p className="muted">Reply waiting until the line is free…</p>}
      {errands.repliesSent.length > 0 && (
        <>
          <h3>Sent to the caller</h3>
          <ul aria-label="Replies sent to the caller" data-testid="replies-sent">
            {errands.repliesSent.map((r, i) => (
              <li key={i}>
                <span className="muted">{r.at.toLocaleTimeString()}</span> <span className="mono">{r.text}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {names.map((n) => (
        <ReplyBox key={n} name={n} onSend={(t) => errands.replyAs(n, t)} />
      ))}
    </section>
  );
}
