import { useState } from 'react';
import { cer, decodeSamples, encodeText, eventsToText, normalizeForTty } from '@ghostline/modem';
import { simulateChannel, type ChannelConfig } from '@ghostline/channel';

const RATE = 8000;
const SEED = 42;

export interface SimResult {
  samples: Float32Array;
  sent: string;
  decoded: string;
  cer: number;
  errors: number;
}

export interface SimOptions {
  text: string;
  snrDb: number | null;
  phone: boolean;
  offset: boolean;
  dropouts: boolean;
  speech: boolean;
  reverb: boolean;
}

/** Pure: encode, degrade with a fixed seed, decode, score (LP-4). */
export function runSim(o: SimOptions): SimResult {
  const enc = o.offset ? { markHz: 1414, spaceHz: 1818, bitMs: 22.4 } : {};
  const clean = encodeText(o.text, { sampleRate: RATE, ...enc });
  const cfg: ChannelConfig = {
    band: o.phone,
    muLaw: o.phone,
    snrDb: o.snrDb ?? undefined,
    dropout: o.dropouts ? 0.01 : undefined,
    speechDb: o.speech ? -10 : undefined,
    reverbRt60: o.reverb ? 0.3 : undefined,
  };
  const pad = new Float32Array(clean.length + RATE / 2);
  pad.set(clean, RATE / 4);
  const samples = simulateChannel(pad, RATE, cfg, SEED);
  const sent = normalizeForTty(o.text).text;
  const decoded = eventsToText(decodeSamples(samples, { sampleRate: RATE }));
  const r = cer(sent, decoded);
  return { samples, sent, decoded, cer: r.cer, errors: r.errors };
}

export function SimPanel({ onPlay }: { onPlay(samples: Float32Array, sampleRate: number): void }) {
  const [o, setO] = useState<SimOptions>({
    text: 'HELLO THIS IS A TTY CALL. MY NUMBER IS 555-0142 GA',
    snrDb: 9,
    phone: true,
    offset: false,
    dropouts: false,
    speech: false,
    reverb: false,
  });
  const [res, setRes] = useState<SimResult | null>(null);
  const set = (p: Partial<SimOptions>) => setO((x) => ({ ...x, ...p }));
  const run = () => {
    const r = runSim(o);
    setRes(r);
    return r;
  };
  const box = (k: keyof SimOptions, label: string) => (
    <label>
      <input type="checkbox" checked={o[k] as boolean} onChange={(e) => set({ [k]: e.target.checked } as Partial<SimOptions>)} /> {label}
    </label>
  );

  return (
    <section className="panel" aria-labelledby="sim-heading">
      <h2 id="sim-heading">Channel simulator</h2>
      <label htmlFor="sim-text">Text to send</label>
      <input id="sim-text" type="text" value={o.text} maxLength={200} onChange={(e) => set({ text: e.target.value })} />
      <div className="row" style={{ marginTop: '0.5rem' }}>
        <label htmlFor="sim-snr">
          Noise: {o.snrDb === null ? 'none' : `${o.snrDb} dB SNR`}
        </label>
        <input
          id="sim-snr"
          type="range"
          min={-6}
          max={31}
          step={3}
          value={o.snrDb ?? 31}
          onChange={(e) => set({ snrDb: Number(e.target.value) > 30 ? null : Number(e.target.value) })}
          aria-valuetext={o.snrDb === null ? 'no noise' : `${o.snrDb} decibels`}
        />
      </div>
      <fieldset className="row">
        <legend>Conditions</legend>
        {box('phone', 'Phone line (300-3400 Hz, G.711)')}
        {box('offset', '+1% tones, 22.4 ms bits')}
        {box('dropouts', '1% lost 20 ms frames')}
        {box('speech', 'Speech-like overlay')}
        {box('reverb', 'Room reverb')}
      </fieldset>
      <div className="row" style={{ marginTop: '0.5rem' }}>
        <button type="button" className="primary" onClick={run}>
          Run and decode
        </button>
        <button type="button" onClick={() => onPlay((res ?? run()).samples, RATE)}>
          ▶ Play degraded audio
        </button>
      </div>
      {res && (
        <div role="status" aria-live="polite">
          <p>
            Decoder read: <span className="mono">{res.decoded || '(nothing)'}</span>
          </p>
          <p>
            Character error rate: <strong>{(res.cer * 100).toFixed(1)}%</strong> ({res.errors} of {res.sent.length} characters). Seed {SEED}.
          </p>
        </div>
      )}
    </section>
  );
}
