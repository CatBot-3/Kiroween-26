import { useEffect, useRef, useState } from 'react';

const MAX_HZ = 3500;

/**
 * Scrolling spectrogram of an AnalyserNode with the mark (1400 Hz) and space
 * (1800 Hz) frequencies marked (LP-5). Also reports the strongest frequency in words.
 */
export function Spectrogram({ analyser }: { analyser: AnalyserNode | null }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [peak, setPeak] = useState('No audio yet.');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !analyser) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const bins = new Uint8Array(analyser.frequencyBinCount);
    const hzPerBin = analyser.context.sampleRate / analyser.fftSize;
    const top = Math.min(bins.length, Math.ceil(MAX_HZ / hzPerBin));
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const fg = getComputedStyle(canvas).color || '#9dffb0';
    let raf = 0;
    let last = 0;
    let lastPeak = 0;
    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      if (reduce && t - last < 100) return;
      last = t;
      analyser.getByteFrequencyData(bins);
      const w = canvas.width, h = canvas.height;
      // Scroll left by one column: 'copy' replaces pixels instead of blending over the old frame.
      ctx.globalCompositeOperation = 'copy';
      ctx.drawImage(canvas, -1, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#050b07';
      ctx.fillRect(w - 1, 0, 1, h);
      let best = 0, bestI = 0;
      for (let y = 0; y < h; y++) {
        const i = Math.floor(((h - 1 - y) / h) * top);
        const v = bins[i];
        if (v > best) {
          best = v;
          bestI = i;
        }
        if (v < 8) continue;
        ctx.fillStyle = `rgba(157,255,176,${(v / 255) ** 2})`;
        ctx.fillRect(w - 1, y, 1, 1);
      }
      // Guide lines for the two tones.
      for (const [hz] of [[1400], [1800]] as const) {
        const y = h - 1 - Math.round((hz / MAX_HZ) * h);
        ctx.fillStyle = fg;
        ctx.fillRect(w - 1, y, 1, 1);
      }
      if (t - lastPeak > 1000) {
        lastPeak = t;
        const hz = Math.round((bestI * hzPerBin) / 10) * 10;
        const near = (f: number) => Math.abs(hz - f) < 60;
        setPeak(best < 60 ? 'Quiet: no strong frequency.' : `Strongest: ${hz} Hz${near(1400) ? ' (mark tone)' : near(1800) ? ' (space tone)' : ''}.`);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [analyser]);

  return (
    <div className="spectrogram">
      <div className="spec-wrap">
        <canvas
          ref={canvasRef}
          width={600}
          height={175}
          role="img"
          aria-label="Spectrogram from 0 to 3500 hertz, newest audio on the right. Lines mark 1400 hertz (mark) and 1800 hertz (space)."
        />
        <span className="spec-label" style={{ bottom: `${(1400 / MAX_HZ) * 100}%` }} aria-hidden="true">
          1400 mark
        </span>
        <span className="spec-label" style={{ bottom: `${(1800 / MAX_HZ) * 100}%` }} aria-hidden="true">
          1800 space
        </span>
      </div>
      <p role="status" aria-live="off" className="muted">
        {peak}
      </p>
    </div>
  );
}
