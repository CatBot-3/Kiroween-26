import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { normalizeForTty } from '@ghostline/modem';
import type { RxSignal } from './rxCore.ts';
import type { RxState, TtyLineApi } from './useTtyLine.ts';
import type { Turn } from './turns.ts';

export const RX_LABEL: Record<RxState, string> = {
  off: 'Not listening',
  silence: 'Listening (quiet)',
  tone: 'TTY tones',
  voice: 'Voice or noise',
  muted: 'Receive muted',
  sending: 'Sending',
};
const RX_ICON: Record<RxState, string> = { off: '○', silence: '◌', tone: '≋', voice: '∿', muted: '⊘', sending: '➤' };

/** Receive state as icon + words (LA-5.1); announced at most every 2 s (LA-5.3). */
export function SignalIndicator({ state }: { state: RxState }) {
  const [spoken, setSpoken] = useState(RX_LABEL[state]);
  const last = useRef(0);
  useEffect(() => {
    const now = Date.now();
    const wait = Math.max(0, 2000 - (now - last.current));
    const id = setTimeout(() => {
      last.current = Date.now();
      setSpoken(RX_LABEL[state]);
    }, wait);
    return () => clearTimeout(id);
  }, [state]);
  return (
    <div className="signal" data-state={state === 'sending' ? 'tx' : state}>
      <span className="dot" aria-hidden="true" />
      <span aria-hidden="true">{RX_ICON[state]}</span>
      <span aria-hidden="true">{RX_LABEL[state]}</span>
      <span className="sr-only" role="status" aria-live="polite">
        Line: {spoken}
      </span>
      {(state === 'muted' || state === 'sending') && (
        <span className="muted" aria-hidden="true">
          (receive is muted while sending and for 200 ms after)
        </span>
      )}
    </div>
  );
}

const toDb = (a: number) => (a > 0 ? 20 * Math.log10(a) : -Infinity);

/** Mark and space levels as labelled meters (LA-5.4). */
export function LevelMeters({ signal }: { signal: RxSignal | null }) {
  const rows = [
    ['Mark 1400 Hz', signal?.mark ?? 0],
    ['Space 1800 Hz', signal?.space ?? 0],
  ] as const;
  return (
    <div className="meter" role="group" aria-label="Tone levels">
      {rows.map(([label, amp]) => {
        const db = toDb(amp);
        const pct = Number.isFinite(db) ? Math.max(0, Math.min(100, ((db + 60) / 60) * 100)) : 0;
        const text = Number.isFinite(db) ? `${Math.round(db)} dB` : '—';
        return (
          <div key={label} style={{ display: 'contents' }}>
            <span>{label.split(' ')[0]}</span>
            <div
              className="bar"
              role="meter"
              aria-label={label}
              aria-valuemin={-60}
              aria-valuemax={0}
              aria-valuenow={Number.isFinite(db) ? Math.round(db) : -60}
              aria-valuetext={text}
            >
              <div className="fill" style={{ width: `${pct}%` }} />
            </div>
            <span className="mono">{text}</span>
          </div>
        );
      })}
    </div>
  );
}

export function ConversationView({ turns, label = 'Conversation', themLabel = 'Caller', usLabel = 'You' }: { turns: readonly Turn[]; label?: string; themLabel?: string; usLabel?: string }) {
  const endRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [turns]);
  if (!turns.length) return <p className="muted">No conversation yet.</p>;
  return (
    <ol className="conversation mono" aria-label={label}>
      {turns.map((t, i) => (
        <li key={t.id} className={t.who} ref={i === turns.length - 1 ? endRef : undefined}>
          <span className="who">{t.who === 'them' ? themLabel : usLabel}{t.open ? ' (typing)' : ''}</span>
          {t.text}
          {t.open && (
            <span className="cursor" aria-hidden="true">
              ▌
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

/** Polite live region fed by the hook with words or lines (LA-5.2). */
export function LiveAnnouncer({ text, prefix = 'Caller' }: { text: string; prefix?: string }) {
  return (
    <div className="sr-only" aria-live="polite" aria-atomic="true">
      {text ? `${prefix}: ${text}` : ''}
    </div>
  );
}

/** Preview of what will actually be sent, with dropped characters flagged (LA-7.2). */
export function SendPreview({ text }: { text: string }) {
  const { text: norm, dropped } = useMemo(() => normalizeForTty(text), [text]);
  return (
    <div>
      <div className="muted" id="preview-label">
        Will be sent as:
      </div>
      <div className="preview" aria-labelledby="preview-label">
        {norm || <span className="muted">(nothing)</span>}
      </div>
      {dropped.length > 0 && (
        <p className="dropped">
          ⚠ Will not be sent (TTYs cannot show them): {Array.from(new Set(dropped)).join(' ')}
        </p>
      )}
    </div>
  );
}

/** Message box: Enter sends, Shift+Enter is a newline, one-press GA and SK (LA-7). */
export function TransmitBox({
  onSend,
  disabled,
  sending,
  draft: controlled,
  onDraftChange,
  children,
}: {
  onSend(text: string): void;
  disabled?: boolean;
  sending: TtyLineApi['sending'];
  /** Optional controlled draft (voice-mode fills it from speech); otherwise the box keeps its own. */
  draft?: string;
  onDraftChange?(text: string): void;
  /** Extra content shown under the message box (voice-mode interim text). */
  children?: ReactNode;
}) {
  const [own, setOwn] = useState('');
  const draft = controlled ?? own;
  const setDraft = onDraftChange ?? setOwn;
  const send = (suffix = '') => {
    const body = draft.trim();
    const text = body ? body + suffix : suffix.trim();
    if (!normalizeForTty(text).text.trim()) return;
    onSend(text);
    setDraft('');
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };
  return (
    <section className="panel" aria-labelledby="tx-heading">
      <h2 id="tx-heading">Reply</h2>
      <label htmlFor="tx-input">Message (Enter sends, Shift+Enter for a new line)</label>
      <textarea id="tx-input" rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} disabled={disabled} />
      {children}
      <SendPreview text={draft} />
      <div className="row">
        <button type="button" className="primary" onClick={() => send()} disabled={disabled}>
          Send
        </button>
        <button type="button" onClick={() => send(' GA')} disabled={disabled} aria-label="Send with GA (go ahead)">
          GA
        </button>
        <button type="button" onClick={() => send(' SK')} disabled={disabled} aria-label="Send with SK (end call)">
          SK
        </button>
      </div>
      {sending && (
        <p role="status" className="warn">
          ➤ Sending: <span className="mono">{sending.text.slice(0, Math.ceil(sending.text.length * sending.progress))}</span>
        </p>
      )}
    </section>
  );
}

export function DevicePicker({ api }: { api: TtyLineApi }) {
  if (!api.devices.length) return null;
  return (
    <label>
      Input device{' '}
      <select value={api.deviceId} onChange={(e) => api.setDeviceId(e.target.value)}>
        <option value="">Default</option>
        {api.devices.map((d, i) => (
          <option key={d.deviceId || i} value={d.deviceId}>
            {d.label || `Microphone ${i + 1}`}
          </option>
        ))}
      </select>
    </label>
  );
}

export function MicPanel({ api, problems, safari }: { api: TtyLineApi; problems: string[]; safari: boolean }) {
  return (
    <section className="panel" aria-labelledby="mic-heading">
      <h2 id="mic-heading">Microphone</h2>
      {safari && (
        <p className="notice">Safari support is best-effort. If text does not appear, use Chrome or Firefox on a computer.</p>
      )}
      {problems.map((p) => (
        <p key={p} className="notice bad">
          {p}
        </p>
      ))}
      <div className="row">
        {api.listening ? (
          <button type="button" onClick={api.stopListening}>
            Stop listening
          </button>
        ) : (
          <button type="button" className="primary" onClick={() => void api.startListening()} disabled={problems.length > 0}>
            Start listening
          </button>
        )}
        <DevicePicker api={api} />
      </div>
      {api.listening && api.micLabel && <p className="muted">Using: {api.micLabel}</p>}
      {api.error && (
        <p className="notice bad" role="alert">
          {api.error}
        </p>
      )}
      {api.warnings.map((w) => (
        <p key={w} className="notice">
          ⚠ {w}
        </p>
      ))}
    </section>
  );
}
