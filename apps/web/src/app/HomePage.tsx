import { Link } from './router.tsx';

export function HomePage() {
  return (
    <>
      <h1>A TTY in your browser</h1>
      <p>
        TTY is the text telephone used by Deaf, hard-of-hearing and DeafBlind people. Each typed letter travels as a
        short burst of tones. GhostLine decodes and sends those tones with no hardware and no install, and can let an
        AI take one side of the call.
      </p>
      <div className="panel">
        <h2>Try it now</h2>
        <ul>
          <li>
            <Link href="/tty">Virtual TTY</Link>: press <strong>Simulate incoming call</strong> to see and hear a TTY
            call. No microphone needed.
          </li>
          <li>
            <Link href="/decode">Decode a recording</Link>: drop in a voicemail full of chirps, or try a sample.
          </li>
          <li>
            <Link href="/live">Answer a live call</Link>: put the phone on speaker next to this computer.
          </li>
          <li>
            <Link href="/medium">Medium</Link>: an AI reads garbled TTY text and replies in TTY-sized turns.
          </li>
          <li>
            <Link href="/lab">Lab</Link>: how well the decoder copes with noise and phone lines, measured.
          </li>
        </ul>
      </div>
    </>
  );
}
