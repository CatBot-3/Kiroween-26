import { useState } from 'react';
import { formatTime, transcriptText, type Transcript } from './transcript.ts';

export function TranscriptView({ transcript, fileName }: { transcript: Transcript; fileName: string }) {
  const [view, setView] = useState<'clean' | 'raw'>('clean');
  const [copyStatus, setCopyStatus] = useState('');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(transcriptText(transcript, view));
      setCopyStatus('Transcript copied to the clipboard.');
    } catch {
      setCopyStatus('Could not copy. Select the transcript text and copy it with the keyboard instead.');
    }
  };

  const download = () => {
    const blob = new Blob([transcriptText(transcript, view) + '\n'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName.replace(/\.[^.]+$/, '') || 'transcript'}-${view}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const { charCount, lowCount, errorCount } = transcript;
  return (
    <section aria-labelledby="transcript-heading" className="panel">
      <h2 id="transcript-heading">Transcript</h2>
      <p className="muted">
        {charCount} characters, {lowCount} uncertain, {errorCount} framing {errorCount === 1 ? 'error' : 'errors'}.
        {lowCount > 0 && ' Uncertain characters have a wavy underline.'}
      </p>
      <div className="row">
        <fieldset className="row">
          <legend>View</legend>
          <label>
            <input type="radio" name="view" checked={view === 'clean'} onChange={() => setView('clean')} /> Clean text
          </label>
          <label>
            <input type="radio" name="view" checked={view === 'raw'} onChange={() => setView('raw')} /> Raw (shift codes
            and errors)
          </label>
        </fieldset>
        <button type="button" onClick={copy}>
          Copy
        </button>
        <button type="button" onClick={download}>
          Download .txt
        </button>
      </div>
      <p role="status" aria-live="polite" className="muted">
        {copyStatus}
      </p>
      <ol className="transcript" aria-label="Transcript lines">
        {transcript.lines.map((line, i) => {
          const visible = view === 'raw' || line.items.some((it) => it.kind === 'char');
          if (!visible) return null;
          return (
            <li key={i}>
              <time dateTime={`PT${Math.floor(line.t0)}S`}>{formatTime(line.t0)}</time>
              <span>
                {line.items.map((it, j) => {
                  if (it.kind === 'char') {
                    if (!it.c.low) return <span key={j}>{it.c.ch}</span>;
                    return (
                      <mark key={j} className="low" title={`Uncertain. Other shift reads "${it.c.alt}"`}>
                        {it.c.ch}
                        <span className="sr-only"> (uncertain)</span>
                      </mark>
                    );
                  }
                  if (view !== 'raw') return null;
                  if (it.kind === 'shift')
                    return (
                      <span key={j} className="shift-tag">
                        {it.shift}
                      </span>
                    );
                  return (
                    <span key={j} className="err-tag" title="Framing error: a character was lost here">
                      ?<span className="sr-only"> framing error</span>
                    </span>
                  );
                })}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
