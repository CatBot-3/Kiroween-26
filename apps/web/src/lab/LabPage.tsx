import { useRef, useState } from 'react';
import cerData from '../../../../lab/cer.json';
import repairData from '../../../../lab/repair.json';
import { CAPTURE_CONSTRAINTS } from '../audio/capture.ts';
import { CerChart } from './CerChart.tsx';
import type { EvalResult } from './chartData.ts';
import { SimPanel } from './SimPanel.tsx';
import { Spectrogram } from './Spectrogram.tsx';

interface RepairJson {
  generatedAt: string;
  target: number;
  note: string;
  results: Array<{ name: string; cases: number; exact: number; exactRate: number; cerBefore: number; cerAfter: number }>;
}

export default function LabPage() {
  const ctxRef = useRef<AudioContext | null>(null);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [micOn, setMicOn] = useState(false);
  const [micError, setMicError] = useState('');
  const micRef = useRef<MediaStream | null>(null);

  const audio = () => {
    if (!ctxRef.current) {
      const ctx = new AudioContext();
      const a = ctx.createAnalyser();
      a.fftSize = 2048;
      a.smoothingTimeConstant = 0;
      ctxRef.current = ctx;
      setAnalyser(a);
      return { ctx, a };
    }
    return { ctx: ctxRef.current, a: analyser! };
  };

  const play = async (samples: Float32Array, rate: number) => {
    const { ctx, a } = audio();
    await ctx.resume();
    const buf = ctx.createBuffer(1, samples.length, rate);
    buf.getChannelData(0).set(samples);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.connect(a);
    src.start();
  };

  const toggleMic = async () => {
    setMicError('');
    if (micRef.current) {
      for (const t of micRef.current.getTracks()) t.stop();
      micRef.current = null;
      setMicOn(false);
      return;
    }
    try {
      const { ctx, a } = audio();
      await ctx.resume();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: CAPTURE_CONSTRAINTS });
      micRef.current = stream;
      ctx.createMediaStreamSource(stream).connect(a);
      setMicOn(true);
    } catch (err) {
      setMicError(`The microphone could not start (${err instanceof Error ? err.message : String(err)}). The simulator playback still feeds the spectrogram.`);
    }
  };

  const repair = repairData as RepairJson;
  return (
    <>
      <h1>Lab: measured, not just demoed</h1>
      <p>
        How well does the decoder cope with real phone lines? These numbers come from <code>pnpm eval:cer</code>: a fixed{' '}
        {(cerData as { reference: string }).reference.length}-character TTY conversation is sent through a simulated phone channel at each noise level and decoded again.
      </p>

      <section aria-labelledby="cer-heading">
        <h2 id="cer-heading">Character error rate vs noise</h2>
        <CerChart data={cerData as EvalResult} />
      </section>

      <SimPanel onPlay={(s, r) => void play(s, r)} />

      <section className="panel" aria-labelledby="spec-heading">
        <h2 id="spec-heading">Spectrogram</h2>
        <p>Press Play in the simulator to see the tones, or listen to the room. TTY tones show as bars that hop between the two lines.</p>
        <button type="button" onClick={() => void toggleMic()} aria-pressed={micOn}>
          {micOn ? 'Stop microphone' : 'Use microphone'}
        </button>
        {micError && <p className="notice bad">{micError}</p>}
        <Spectrogram analyser={analyser} />
      </section>

      <section aria-labelledby="repair-heading">
        <h2 id="repair-heading">Repairing garbled text</h2>
        <p>
          From <code>pnpm eval:repair</code> ({new Date(repair.generatedAt).toLocaleDateString()}): Baudot damage (a lost shift code, a dropped
          character or a flipped bit) applied to typical TTY sentences. Target for the AI repair: {(repair.target * 100).toFixed(0)}% exact.
        </p>
        <table className="data">
          <thead>
            <tr>
              <th scope="col">Repairer</th>
              <th scope="col">Exact</th>
              <th scope="col">CER before → after</th>
            </tr>
          </thead>
          <tbody>
            {repair.results.map((r) => (
              <tr key={r.name}>
                <th scope="row">{r.name}</th>
                <td>
                  {r.exact}/{r.cases} ({(r.exactRate * 100).toFixed(0)}%)
                </td>
                <td>
                  {(r.cerBefore * 100).toFixed(1)}% → {(r.cerAfter * 100).toFixed(1)}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted">{repair.note}</p>
      </section>

      <section aria-labelledby="how-heading">
        <h2 id="how-heading">How it works</h2>
        <h3>How a tone is detected</h3>
        <p>
          A TTY sends 1400 Hz for a 1 (mark) and 1800 Hz for a 0 (space), each bit 22 ms long. For every sample, the decoder
          multiplies the last 5 ms of audio by a sine and a cosine at each frequency and adds them up. Using both makes the
          result independent of the tone's phase. A 5 ms window is blind to anything exactly 400 Hz away, so the mark
          detector does not hear the space tone. The two powers give a soft value from -1 (space) to +1 (mark).
        </p>
        <h3>How a frame is found</h3>
        <p>
          Between characters the line is silent or mark. A character starts with a space bit: after 3 ms of space the
          decoder assumes a start bit and reads the next bits at their middles, averaging the soft value over the middle
          half of each 22 ms bit. Five data bits follow, lowest first, then a stop bit that must be mark. The decoder
          re-synchronizes on every start bit, so small timing errors (up to 0.4 ms per bit) never add up.
        </p>
        <h3>Why speech is rejected</h3>
        <p>
          Speech spreads its energy over many harmonics, while a TTY puts almost all of it into two exact tones. The decoder
          measures purity, the share of energy inside the two tone bins, and only accepts a frame when the start bit and the
          whole frame are at least 60% pure. In 60-second tests, silence, white noise and a speech-like signal produce no
          letters.
        </p>
      </section>
    </>
  );
}
