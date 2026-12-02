import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { decodeWav, normalizeForTty } from '@ghostline/modem';
import { ConversationView, LiveAnnouncer } from '../audio/components.tsx';
import { detectSupport, supportProblems } from '../audio/support.ts';
import { useTtyLine, type TtyLineApi } from '../audio/useTtyLine.ts';
import { SCRIPTED_CALL } from '../app/samples.ts';
import { abortableSleep, runSimulatedCall, SimAborted } from './simulatedCall.ts';

const LETTER_ROWS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
const FIGURE_ROWS = ['1234567890', `-$',!:(")`, '#?&./;'];

/** One-line scrolling display: the tail of the whole call, both directions (VT-4.2). */
export function TtyDisplay({ api }: { api: TtyLineApi }) {
  const tail = useMemo(() => {
    let s = '';
    for (const t of api.turns) s += (s ? ' ' : '') + (t.who === 'us' ? '>' : '') + t.text.replace(/\n/g, ' ');
    return s.slice(-120);
  }, [api.turns]);
  return (
    <div className="tty-display" aria-hidden="true">
      <span>{tail}</span>
      <span className="cursor">▌</span>
    </div>
  );
}

function Light({ on, label, kind }: { on: boolean; label: string; kind: string }) {
  return (
    <span className={`light ${kind}${on ? ' on' : ''}`}>
      <span className="lamp" aria-hidden="true" />
      {label}
      <span className="sr-only">{on ? ' on' : ' off'}</span>
    </span>
  );
}

function Keyboard({ onKey, disabled }: { onKey(ch: string): void; disabled: boolean }) {
  const [figs, setFigs] = useState(false);
  const rows = figs ? FIGURE_ROWS : LETTER_ROWS;
  return (
    <div className="tty-keys" role="group" aria-label="TTY keyboard">
      {rows.map((r) => (
        <div className="key-row" key={r}>
          {[...r].map((c) => (
            <button key={c} type="button" className="key" disabled={disabled} onClick={() => onKey(c)} aria-label={c === ' ' ? 'Space' : c}>
              {c}
            </button>
          ))}
        </div>
      ))}
      <div className="key-row">
        <button type="button" className="key wide" aria-pressed={figs} onClick={() => setFigs(!figs)}>
          {figs ? 'ABC' : '123'}
        </button>
        <button type="button" className="key space" disabled={disabled} onClick={() => onKey(' ')}>
          Space
        </button>
        <button type="button" className="key wide" disabled={disabled} onClick={() => onKey('\n')} aria-label="New line">
          ↵
        </button>
      </div>
      <div className="key-row">
        <button type="button" className="key wide primary" disabled={disabled} onClick={() => onKey(' GA')} aria-label="GA, go ahead">
          GA
        </button>
        <button type="button" className="key wide" disabled={disabled} onClick={() => onKey(' SK')} aria-label="SK, end the call">
          SK
        </button>
      </div>
    </div>
  );
}

export default function TtyPage() {
  const support = useMemo(detectSupport, []);
  const problems = supportProblems(support);
  const simProblems = supportProblems(support, false);
  const api = useTtyLine();
  const [simRunning, setSimRunning] = useState(false);
  const [manual, setManual] = useState(false);
  const [simStatus, setSimStatus] = useState('');
  const [notice, setNotice] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const turnsRef = useRef(api.turns);
  turnsRef.current = api.turns;

  const powered = api.listening || simRunning;

  const typeText = (text: string) => {
    for (const ch of text) {
      const norm = normalizeForTty(ch).text;
      if (!norm) {
        setNotice(`"${ch}" cannot be sent on a TTY.`);
        continue;
      }
      setNotice('');
      void api.sendKey(norm);
    }
  };

  const onDeviceKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!powered || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.target as HTMLElement).tagName === 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) return; // activate the button
    if (e.key === 'Enter') {
      e.preventDefault();
      typeText('\n');
    } else if (e.key.length === 1) {
      e.preventDefault();
      typeText(e.key);
    }
  };

  const stopSim = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    api.hangUp();
    setSimRunning(false);
    setSimStatus('Simulated call stopped.');
  };

  useEffect(() => () => abortRef.current?.abort(), []);

  const startSim = async () => {
    if (simRunning) return;
    api.hangUp();
    const ac = new AbortController();
    abortRef.current = ac;
    setSimRunning(true);
    setSimStatus('Incoming call…');
    const line = api.line();
    const secondsUntil = (end: number) => Math.max(0, end - line.ctx.currentTime);
    try {
      await runSimulatedCall(
        {
          playCaller: async (i) => {
            const bytes = new Uint8Array(await (await fetch(SCRIPTED_CALL[i].url)).arrayBuffer());
            const { samples, sampleRate } = decodeWav(bytes);
            const r = await api.playIncoming(samples, sampleRate);
            return r ? secondsUntil(r.end) : 0;
          },
          sendReply: async (text) => {
            const b = await api.send(text);
            return b ? secondsUntil(b.end) + 0.3 : 0;
          },
          waitForUserTurn: async (signal) => {
            const count = () => turnsRef.current.filter((t) => t.who === 'us' && /(GA|SK)$/.test(t.text.trim())).length;
            const before = count();
            while (count() <= before) await abortableSleep(200, signal);
          },
          sleep: abortableSleep,
        },
        {
          signal: ac.signal,
          manual,
          onStep: (_i, step) =>
            setSimStatus(step.side === 'caller' ? 'Caller is typing…' : manual ? 'Your turn: type a reply and end it with GA.' : 'Replying…'),
        },
      );
      setSimStatus('Call ended (SK).');
    } catch (err) {
      if (!(err instanceof SimAborted)) setSimStatus(`The simulated call failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
      setSimRunning(false);
    }
  };

  const rx = api.rxState;
  return (
    <>
      <h1>Virtual TTY</h1>
      <p>
        A TTY in your browser. Press <strong>Simulate incoming call</strong> to watch a TTY call with no microphone, or
        turn the TTY on and hold this device near another one running GhostLine <em>Live</em>.
      </p>

      <div className="row">
        {simRunning ? (
          <button type="button" className="danger" onClick={stopSim}>
            Stop simulated call
          </button>
        ) : (
          <button type="button" className="primary" onClick={() => void startSim()} disabled={simProblems.length > 0}>
            Simulate incoming call
          </button>
        )}
        <label>
          <input type="checkbox" checked={manual} onChange={(e) => setManual(e.target.checked)} disabled={simRunning} /> I'll type
          the replies
        </label>
      </div>
      <p role="status" aria-live="polite" className="muted">
        {simStatus}
      </p>
      {simProblems.map((p) => (
        <p key={p} className="notice bad">
          {p}
        </p>
      ))}

      <div className="tty-device" role="group" aria-label="TTY device" tabIndex={0} onKeyDown={onDeviceKey}>
        <div className="tty-top">
          <button
            type="button"
            className="power"
            aria-pressed={api.listening}
            onClick={() => (api.listening ? api.stopListening() : void api.startListening())}
            disabled={problems.length > 0 && !api.listening}
          >
            ⏻ {api.listening ? 'TTY on' : 'TTY off'}
          </button>
          <div className="lights" aria-label="Status lights" role="group">
            <Light on={powered} label="Power" kind="power" />
            <Light on={rx === 'tone'} label="Tones" kind="tone" />
            <Light on={rx === 'voice'} label="Voice" kind="voice" />
            <Light on={rx === 'sending'} label="Sending" kind="tx" />
            <Light on={rx === 'muted' || rx === 'sending'} label="Muted" kind="mute" />
          </div>
        </div>
        <TtyDisplay api={api} />
        <Keyboard onKey={typeText} disabled={!powered} />
        {!powered && <p className="muted">Turn the TTY on (or start a simulated call) to type. Each key is sent at once.</p>}
        {notice && <p className="warn">{notice}</p>}
      </div>

      {api.error && (
        <p className="notice bad" role="alert">
          {api.error}
        </p>
      )}
      {problems.length > 0 && <p className="muted">Live use needs: {problems.join(' ')}</p>}
      {support.safari && <p className="notice">Safari support is best-effort.</p>}

      <section aria-labelledby="paper-heading">
        <h2 id="paper-heading">Paper (the whole call)</h2>
        <ConversationView turns={api.turns} label="Call so far" />
        <LiveAnnouncer text={api.announcement} />
      </section>
    </>
  );
}
