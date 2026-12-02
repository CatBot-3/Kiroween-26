import { useMemo } from 'react';
import { ConversationView, LevelMeters, LiveAnnouncer, MicPanel, SignalIndicator, TransmitBox } from '../audio/components.tsx';
import { detectSupport, supportProblems } from '../audio/support.ts';
import { useTtyLine } from '../audio/useTtyLine.ts';

export default function LivePage() {
  const support = useMemo(detectSupport, []);
  const problems = supportProblems(support);
  const api = useTtyLine();

  return (
    <>
      <h1>Answer a live call</h1>
      <p>
        Put the phone on speaker next to this computer and press <strong>Start listening</strong>. Text appears as the
        caller types. When they type GA (go ahead), write your reply and press Enter: it plays as TTY tones through
        the speakers.
      </p>
      <MicPanel api={api} problems={problems} safari={support.safari} />

      <section className="panel" aria-labelledby="line-heading">
        <h2 id="line-heading">Line</h2>
        <div className="row">
          <SignalIndicator state={api.listening || api.sending ? api.rxState : 'off'} />
          <button type="button" onClick={api.hangUp}>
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

      <TransmitBox onSend={(t) => void api.send(t)} disabled={problems.length > 0 && !support.audioWorklet} sending={api.sending} />
    </>
  );
}
