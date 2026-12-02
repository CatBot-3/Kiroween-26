import { describe, expect, it } from 'vitest';
import { encodeText, eventsToText } from '@ghostline/modem';
import { RxCore, type RxEvent } from './rxCore.ts';

const FS = 48000;

/** Run RxCore over a signal in 128-sample quanta starting at ctx time t0. */
function run(core: RxCore, x: Float32Array, t0: number): RxEvent[] {
  const out: RxEvent[] = [];
  const block = new Float32Array(128);
  for (let i = 0; i < x.length; i += 128) {
    block.fill(0);
    block.set(x.subarray(i, i + 128));
    out.push(...core.process(block, t0 + i / FS).events);
  }
  return out;
}

const concat = (...xs: Float32Array[]) => {
  const y = new Float32Array(xs.reduce((n, x) => n + x.length, 0));
  let o = 0;
  for (const x of xs) {
    y.set(x, o);
    o += x.length;
  }
  return y;
};
const silence = (s: number) => new Float32Array(Math.round(s * FS));

describe('RxCore (LA-3)', () => {
  it('our own burst inside a mute window is never decoded', () => {
    const core = new RxCore(FS);
    const ours = encodeText('THIS IS OUR REPLY GA', { sampleRate: FS });
    const start = 1.0;
    const end = start + ours.length / FS;
    core.mute(start, end + 0.2);
    const x = concat(silence(1.0), ours, silence(0.5));
    const ev = run(core, x, 0);
    expect(ev.filter((e) => e.kind === 'char')).toEqual([]);
  });

  it('the remote side decodes after the 200 ms tail, and before the mute', () => {
    const core = new RxCore(FS);
    const theirs1 = encodeText('HELLO GA', { sampleRate: FS });
    const ours = encodeText('HI THERE GA', { sampleRate: FS });
    const theirs2 = encodeText('OK BYE SK', { sampleRate: FS });
    const tOurs = theirs1.length / FS + 0.3;
    const endOurs = tOurs + ours.length / FS;
    core.mute(tOurs, endOurs + 0.2);
    const x = concat(theirs1, silence(0.3), ours, silence(0.25), theirs2, silence(0.3));
    const text = eventsToText(run(core, x, 0));
    expect(text).toBe('HELLO GAOK BYE SK');
  });

  it('keeps the shift state across a mute (LA-3.2)', () => {
    const core = new RxCore(FS);
    // Remote sends FIGS 1 2, we transmit, remote continues with "3" with no new FIGS.
    const a = encodeText('12', { sampleRate: FS, unshiftOnSpace: false });
    const ours = encodeText('ABC', { sampleRate: FS });
    const tOurs = a.length / FS + 0.1;
    core.mute(tOurs, tOurs + ours.length / FS + 0.2);
    // A bare "3" frame: code 1 without a mode code (encodeCodes would add none).
    const three = encodeText('E', { sampleRate: FS }).subarray(Math.round(0.005 * FS) + Math.round(0.022 * 8 * FS));
    const x = concat(a, silence(0.1), ours, silence(0.3), three, silence(0.3));
    const chars = run(core, x, 0).filter((e) => e.kind === 'char').map((e) => (e.kind === 'char' ? e.char : ''));
    expect(chars.join('')).toBe('123');
  });

  it('reports times in AudioContext seconds', () => {
    const core = new RxCore(FS);
    const x = concat(silence(0.2), encodeText('E', { sampleRate: FS }));
    const ev = run(core, x, 10).filter((e) => e.kind === 'char');
    expect(ev).toHaveLength(1);
    const e = ev[0];
    if (e.kind !== 'char') throw new Error();
    // Mode code frame starts at 10.205 s (5 ms lead-in); 'E' frame follows 176 ms later.
    expect(Math.abs(e.t0 - (10.205 + 0.176))).toBeLessThan(0.004);
  });
});
