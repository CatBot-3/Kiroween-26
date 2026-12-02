import { useRef, useState, type DragEvent } from 'react';
import { DECODE_SAMPLES } from '../app/samples.ts';
import { AudioFormatError, decodeAudioBytes, type MonoAudio } from './audioFile.ts';
import { decodeInWorker, type Decoder } from './runDecode.ts';
import { buildTranscript, type Transcript } from './transcript.ts';
import { TranscriptView } from './Transcript.tsx';

type State =
  | { kind: 'idle' }
  | { kind: 'reading'; name: string }
  | { kind: 'decoding'; name: string; fraction: number }
  | { kind: 'done'; name: string; transcript: Transcript; seconds: number; ms: number }
  | { kind: 'empty'; name: string; seconds: number }
  | { kind: 'error'; name: string; message: string };

export interface DecodePageProps {
  /** Injected for tests; defaults to the browser's OfflineAudioContext path. */
  loadAudio?: (bytes: ArrayBuffer) => Promise<MonoAudio>;
  decode?: Decoder;
}

const FORMATS = 'WAV, MP3, M4A (AAC) or WebM';

export function DecodePage({ loadAudio = decodeAudioBytes, decode = decodeInWorker }: DecodePageProps) {
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [over, setOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const busy = state.kind === 'reading' || state.kind === 'decoding';

  async function run(name: string, getBytes: () => Promise<ArrayBuffer>) {
    setState({ kind: 'reading', name });
    let audio: MonoAudio;
    try {
      audio = await loadAudio(await getBytes());
    } catch (err) {
      const message =
        err instanceof AudioFormatError
          ? `${err.message} Supported formats: ${FORMATS}. Try converting the file, or record again.`
          : `The file could not be opened (${err instanceof Error ? err.message : String(err)}). Try another file.`;
      setState({ kind: 'error', name, message });
      return;
    }
    const seconds = audio.samples.length / audio.sampleRate;
    setState({ kind: 'decoding', name, fraction: 0 });
    const start = performance.now();
    try {
      const events = await decode(audio.samples, audio.sampleRate, (fraction) =>
        setState((s) => (s.kind === 'decoding' ? { ...s, fraction } : s)),
      );
      const transcript = buildTranscript(events);
      const ms = performance.now() - start;
      if (transcript.charCount === 0) setState({ kind: 'empty', name, seconds });
      else setState({ kind: 'done', name, transcript, seconds, ms });
    } catch (err) {
      setState({ kind: 'error', name, message: `Decoding failed: ${err instanceof Error ? err.message : String(err)}. Try again.` });
    }
  }

  const onFile = (file: File | undefined) => {
    if (file) void run(file.name, () => file.arrayBuffer());
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (!busy) onFile(e.dataTransfer.files[0]);
  };

  const status = (() => {
    switch (state.kind) {
      case 'idle':
        return 'Choose a recording to decode.';
      case 'reading':
        return `Reading ${state.name}…`;
      case 'decoding':
        return `Decoding ${state.name}: ${Math.round(state.fraction * 100)}%`;
      case 'done':
        return `Decoded ${state.name}: ${state.transcript.charCount} characters from ${state.seconds.toFixed(1)} s of audio.`;
      case 'empty':
        return `No TTY tones found in ${state.name}.`;
      case 'error':
        return state.message;
    }
  })();

  return (
    <>
      <h1>Decode a recording</h1>
      <p>Open a recording of a TTY call or a TTY voicemail to read it as text.</p>

      <label
        className={`dropzone${over ? ' over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <strong>Choose a file</strong> or drop it here
        <br />
        <span className="muted">{FORMATS}</span>
        <input
          ref={inputRef}
          className="sr-only"
          type="file"
          accept=".wav,.mp3,.m4a,.webm,.ogg,audio/*"
          disabled={busy}
          onChange={(e) => {
            onFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </label>
      <p className="muted">Your file is decoded on this device. It is never uploaded.</p>

      <h2>Try a sample</h2>
      <div className="row" role="group" aria-label="Sample recordings">
        {DECODE_SAMPLES.map((s) => (
          <button
            key={s.id}
            type="button"
            disabled={busy}
            title={s.description}
            onClick={() => void run(s.label, () => fetch(s.url).then((r) => r.arrayBuffer()))}
          >
            {s.label}
          </button>
        ))}
      </div>

      <p role="status" aria-live="polite" className={state.kind === 'error' ? 'bad' : undefined}>
        {status}
      </p>
      {state.kind === 'decoding' && (
        <progress aria-label="Decoding progress" max={1} value={state.fraction}>
          {Math.round(state.fraction * 100)}%
        </progress>
      )}

      {state.kind === 'empty' && (
        <div className="notice">
          <h2>No TTY tones found in this file.</h2>
          <p>
            Check that it is a recording of a TTY call. TTY tones sound like fast, even chirps. A voice-only recording has
            no TTY text. If the recording is very quiet or very noisy, try a clearer copy.
          </p>
        </div>
      )}
      {state.kind === 'error' && (
        <div className="notice bad">
          <p>{state.message}</p>
        </div>
      )}
      {state.kind === 'done' && (
        <>
          <p className="muted">Decoded in {(state.ms / 1000).toFixed(2)} s.</p>
          <TranscriptView transcript={state.transcript} fileName={state.name} />
        </>
      )}
    </>
  );
}
