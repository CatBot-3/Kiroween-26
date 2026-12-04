import { Link } from './router.tsx';

export function HomePage() {
  return (
    <>
      <h1>Answer a TTY call by voice</h1>
      <p>
        TTY is the text telephone used by Deaf, hard-of-hearing and DeafBlind people. Each typed letter travels as a
        short burst of tones. When a TTY user calls someone without a TTY, that person hears only chirps. GhostLine
        lets anyone with a computer answer: it reads the caller's text aloud and sends what you say back as TTY tones.
        No hardware, no install.
      </p>
      <div className="panel">
        <h2>Try it now</h2>
        <ul>
          <li>
            <Link href="/live">Answer a TTY call</Link>: listen and talk, or read and type. Press{' '}
            <strong>Practice call</strong> to try it with a scripted caller.
          </li>
          <li>
            <Link href="/tty">Virtual TTY</Link>: press <strong>Simulate incoming call</strong> to see and hear a TTY
            call. No microphone needed.
          </li>
          <li>
            <Link href="/decode">Decode a recording</Link>: drop in a voicemail full of chirps, or try a sample.
          </li>
          <li>
            <Link href="/lab">Lab</Link>: how well the decoder copes with noise and phone lines, measured.
          </li>
        </ul>
      </div>
    </>
  );
}
