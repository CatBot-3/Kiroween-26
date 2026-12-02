/// <reference lib="es2022" />
// AudioWorklet processor: runs the TTY decoder on the audio thread (live-audio design).
// Message protocol is documented in .kiro/specs/live-audio/design.md.
import { RxCore, type RxEvent, type RxSignal } from './rxCore.ts';

export type ToWorklet = { type: 'mute'; from: number; until: number } | { type: 'reset' };
export type FromWorklet =
  | { type: 'ready'; sampleRate: number }
  | { type: 'events'; events: RxEvent[]; ctxTime: number }
  | ({ type: 'signal' } & RxSignal);

// Globals of AudioWorkletGlobalScope (not in the DOM lib).
declare const sampleRate: number;
declare const currentTime: number;
declare function registerProcessor(name: string, ctor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

class TtyRxProcessor extends AudioWorkletProcessor {
  private core = new RxCore(sampleRate);

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<ToWorklet>) => {
      const m = e.data;
      if (m.type === 'mute') this.core.mute(m.from, m.until);
      else if (m.type === 'reset') this.core.reset();
    };
    this.port.postMessage({ type: 'ready', sampleRate } satisfies FromWorklet);
  }

  process(inputs: Float32Array[][]): boolean {
    const input = inputs[0]?.[0];
    const { events, signal } = this.core.process(input, currentTime);
    if (events.length) this.port.postMessage({ type: 'events', events, ctxTime: currentTime } satisfies FromWorklet);
    if (signal) this.port.postMessage({ type: 'signal', ...signal } satisfies FromWorklet);
    return true; // outputs stay silent
  }
}

registerProcessor('tty-rx', TtyRxProcessor);
