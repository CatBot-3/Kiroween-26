import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { normalizeForTty } from '@ghostline/modem';
import { ConversationView, LevelMeters, LiveAnnouncer, MicPanel, SignalIndicator, TransmitBox } from '../audio/components.tsx';
import { detectSupport, supportProblems } from '../audio/support.ts';
import { useTtyLine } from '../audio/useTtyLine.ts';
import { useSimulatedCall } from '../tty/useSimulatedCall.ts';
import { PhraseChunker, ttyToSpeech } from '../voice/speech.ts';
import { PAUSE_LABEL, parseSpoken, pauseReason } from '../voice/spoken.ts';
import { useSpeechIn, type SpeechIn } from '../voice/useSpeechIn.ts';
import { useSpeechOut, type SpeechOut } from '../voice/useSpeechOut.ts';

const join = (a: string, b: string) => [a.trim(), b.trim()].filter(Boolean).join(' ');

function Toggle({ pressed, onClick, disabled, children }: { pressed: boolean; onClick(): void; disabled?: boolean; children: string }) {
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick} disabled={disabled} className={pressed ? 'primary' : undefined}>
      {pressed ? '● ' : '○ '}
      {children}
    </button>
  );
}

/** Where speech recognition stands, as one line of text (VM-3.3, VM-5.2). */
function talkStatus(input: SpeechIn, pause: keyof typeof PAUSE_LABEL | null): string {
  if (!input.on) return 'Talk is off.';
  if (!input.ready) return 'Talk is waiting for speech recognition to be set up.';
  if (pause) return `${PAUSE_LABEL[pause]}.`;
  return input.active ? 'Listening for your voice.' : 'Starting to listen…';
}

function VoicePanel({
  out,
  input,
  readAloud,
  setReadAloud,
  autoSend,
  setAutoSend,
  pause,
}: {
  out: SpeechOut;
  input: SpeechIn;
  readAloud: boolean;
  setReadAloud(v: boolean): void;
  autoSend: boolean;
  setAutoSend(v: boolean): void;
  pause: keyof typeof PAUSE_LABEL | null;
}) {
  const status = talkStatus(input, pause);
  return (
    <section className="panel" aria-labelledby="voice-heading">
      <h2 id="voice-heading">Voice</h2>
      <p className="muted">
        Listen and talk instead of reading and typing. The caller's text is read aloud when they pause. Your speech
        becomes text you can check; say <strong>“go ahead”</strong> at the end to send it with GA, or{' '}
        <strong>“stop keying”</strong> to end the call with SK.
      </p>
      <div className="row">
        <Toggle pressed={readAloud && out.available} onClick={() => setReadAloud(!readAloud)} disabled={!out.available}>
          Read caller aloud
        </Toggle>
        <Toggle pressed={input.on} onClick={() => input.setOn(!input.on)} disabled={!input.ready}>
          Talk
        </Toggle>
        <Toggle pressed={autoSend} onClick={() => setAutoSend(!autoSend)}>
          “Go ahead” sends
        </Toggle>
      </div>
      {out.problem && <p className="notice">{out.problem}</p>}
      {out.available && <p className="muted">Voice: {out.voiceName} (on this device).</p>}
      {out.speaking && (
        <p className="warn" aria-hidden="true">
          🔊 Reading aloud: <span className="mono">{out.phrase}</span>
        </p>
      )}
      {input.engine === 'checking' && <p className="muted">Checking speech recognition…</p>}
      {input.engine === 'local' && <p className="muted">Speech recognition runs on this device. Your voice is not uploaded.</p>}
      {input.engine === 'downloadable' && (
        <p className="notice">
          This browser can recognise speech on the device after a one-time download.{' '}
          <button type="button" onClick={() => void input.install()}>
            Download on-device speech recognition
          </button>
        </p>
      )}
      {input.engine === 'installing' && <p className="muted">Downloading the on-device speech model…</p>}
      {input.engine === 'cloud' && !input.consented && (
        <p className="notice">
          This browser can only recognise speech with its own online service, so your voice would leave this device.
          GhostLine never receives it.{' '}
          <button type="button" onClick={input.allowCloud}>
            Use the browser's speech service (sends my voice to it)
          </button>
        </p>
      )}
      {input.engine === 'cloud' && input.consented && (
        <p className="muted">Using the browser's online speech service for this visit, as you allowed.</p>
      )}
      {input.engine === 'unsupported' && (
        <p className="notice">Voice replies need Chrome or Safari. You can still type your replies below.</p>
      )}
      <p role="status" aria-live="polite" data-testid="talk-status">
        {input.on && input.active && !pause ? '🎙 ' : ''}
        {status}
      </p>
      {input.error && (
        <p className="notice bad" role="alert">
          {input.error}
        </p>
      )}
    </section>
  );
}

export default function LivePage() {
  const support = useMemo(detectSupport, []);
  const problems = supportProblems(support);
  const simProblems = supportProblems(support, false);
  const chunker = useRef(new PhraseChunker());
  const api = useTtyLine({
    onChar: (e) => {
      if (e.char === '\u0000' || e.char === '\u0007') return;
      chunker.current.push(e.char === '\r' ? '\n' : e.char, performance.now() / 1000);
    },
  });
  const out = useSpeechOut();
  const [readAloud, setReadAloud] = useState(true);
  const [autoSend, setAutoSend] = useState(true);
  const [draft, setDraft] = useState('');
  const draftRef = useRef(draft);
  draftRef.current = draft;

  // Caller text that will be read aloud once the line is quiet: Talk waits for it (VM-3.1).
  const [awaitingRead, setAwaitingRead] = useState(false);
  const rx = api.rxState;
  const sendingNow = rx === 'sending' || rx === 'muted';
  const pause = pauseReason({ sending: sendingNow, receivingTones: rx === 'tone', reading: out.speaking || awaitingRead });

  // Our tones must never play under speech (VM-1.5).
  const send = useCallback(
    (text: string) => {
      out.cancel();
      void api.send(text);
    },
    [api, out],
  );

  const autoSendRef = useRef(autoSend);
  autoSendRef.current = autoSend;
  const sendRef = useRef(send);
  sendRef.current = send;
  const onFinal = useCallback((transcript: string) => {
    const r = parseSpoken(transcript);
    const body = join(draftRef.current, r.text);
    if (r.end && autoSendRef.current) {
      const text = join(body, r.end);
      if (normalizeForTty(text).text.trim()) sendRef.current(text);
      draftRef.current = '';
      setDraft('');
    } else {
      const next = r.end ? join(body, r.end) : body;
      draftRef.current = next;
      setDraft(next);
    }
  }, []);
  const input = useSpeechIn({ onFinal, paused: pause !== null });

  // Read the caller's text aloud after a quiet gap, never during our own burst (VM-1.1, VM-1.4).
  const readRef = useRef({ on: readAloud && out.available, speak: out.speak, sending: sendingNow });
  readRef.current = { on: readAloud && out.available, speak: out.speak, sending: sendingNow };
  useEffect(() => {
    const id = setInterval(() => {
      const r = readRef.current;
      if (r.sending) return;
      const phrase = chunker.current.due(performance.now() / 1000);
      if (phrase && r.on) r.speak(ttyToSpeech(phrase));
      setAwaitingRead(r.on && chunker.current.hasPending);
    }, 200);
    return () => clearInterval(id);
  }, []);

  const reset = () => {
    out.cancel();
    chunker.current.clear();
    setAwaitingRead(false);
  };
  const sim = useSimulatedCall(api, {
    manual: true,
    yourTurn: 'Your turn: say your reply and end with “go ahead”, or type it and press GA.',
    onStop: reset,
  });

  return (
    <>
      <h1>Answer a TTY call</h1>
      <p>
        Put the phone on speaker next to this computer and press <strong>Start listening</strong>. You can listen and
        talk, or read and type. The caller's text is read aloud when they pause; what you say is sent as TTY tones
        through the speakers. TTY calls take turns: wait for GA (go ahead) before you reply.
      </p>
      <section className="panel" aria-labelledby="practice-heading">
        <h2 id="practice-heading">No TTY at hand?</h2>
        <div className="row">
          {sim.running ? (
            <button type="button" className="danger" onClick={sim.stop}>
              Stop practice call
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                reset();
                void sim.start();
              }}
              disabled={simProblems.length > 0}
            >
              Practice call
            </button>
          )}
          <span className="muted">A scripted TTY caller rings you. Answer by voice or by typing.</span>
        </div>
        <p role="status" aria-live="polite" className="muted">
          {sim.status}
        </p>
      </section>
      <MicPanel api={api} problems={problems} safari={support.safari} />
      <VoicePanel
        out={out}
        input={input}
        readAloud={readAloud}
        setReadAloud={setReadAloud}
        autoSend={autoSend}
        setAutoSend={setAutoSend}
        pause={pause}
      />
      <section className="panel" aria-labelledby="line-heading">
        <h2 id="line-heading">Line</h2>
        <div className="row">
          <SignalIndicator state={api.listening || api.sending || sim.running ? api.rxState : 'off'} />
          <button
            type="button"
            onClick={() => {
              api.hangUp();
              reset();
            }}
          >
            Clear conversation
          </button>
        </div>
        <LevelMeters signal={api.signal} />
        <p className="muted">
          Decoder latency (median of {api.latencyCount}):{' '}
          <span data-testid="latency">{api.medianLatencyMs === null ? '—' : `${Math.round(api.medianLatencyMs)} ms`}</span>
          . Measured from the end of each character's stop bit at the decoder to the screen; microphone hardware delay
          is not included.
        </p>
      </section>
      <section aria-labelledby="conv-heading">
        <h2 id="conv-heading">Conversation</h2>
        <ConversationView turns={api.turns} />
        <LiveAnnouncer text={api.announcement} />
      </section>
      <TransmitBox
        onSend={send}
        disabled={problems.length > 0 && !support.audioWorklet}
        sending={api.sending}
        draft={draft}
        onDraftChange={setDraft}
      >
        {input.interim && (
          <p className="muted" data-testid="interim">
            Hearing: <em>{input.interim}</em>
          </p>
        )}
      </TransmitBox>
    </>
  );
}
