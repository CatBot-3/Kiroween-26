// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RxState, TtyLineApi, UseTtyLineOptions } from '../audio/useTtyLine.ts';

// The line engine needs Web Audio, which jsdom lacks; voice mode only uses its public API.
const line = vi.hoisted(() => ({ opts: null as UseTtyLineOptions | null, rxState: 'silence' as RxState, send: vi.fn() }));
vi.mock('../audio/useTtyLine.ts', () => ({
  useTtyLine: (opts: UseTtyLineOptions = {}) => {
    line.opts = opts;
    return {
      turns: [],
      rxState: line.rxState,
      signal: null,
      listening: false,
      micLabel: '',
      warnings: [],
      error: '',
      devices: [],
      deviceId: '',
      setDeviceId: () => {},
      startListening: async () => {},
      stopListening: () => {},
      send: line.send,
      sendKey: async () => null,
      playIncoming: async () => null,
      sending: null,
      medianLatencyMs: null,
      latencyCount: 0,
      announcement: '',
      hangUp: () => {},
      line: () => {
        throw new Error('no audio in jsdom');
      },
    } satisfies TtyLineApi;
  },
}));

const { default: LivePage } = await import('./LivePage.tsx');

class FakeRecognition {
  static instances: FakeRecognition[] = [];
  static availability: string | null = 'available';
  lang = '';
  continuous = false;
  interimResults = false;
  processLocally?: boolean;
  started = 0;
  aborted = 0;
  onresult: ((e: unknown) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  constructor() {
    FakeRecognition.instances.push(this);
  }
  start() {
    this.started++;
  }
  abort() {
    this.aborted++;
    this.onend?.();
  }
  final(text: string) {
    const res = Object.assign([{ transcript: text }], { isFinal: true });
    this.onresult?.({ resultIndex: 0, results: [res] });
  }
}
/** Chrome-style constructor with on-device checks; plain FakeRecognition has none (cloud only). */
class withAvailable extends FakeRecognition {
  static available = async () => FakeRecognition.availability;
  static install = async () => true;
}

const spoken: string[] = [];
function installSynth(local: boolean) {
  const voice = { name: 'Samantha', lang: 'en-US', localService: local, default: true } as SpeechSynthesisVoice;
  (window as unknown as { speechSynthesis: unknown }).speechSynthesis = {
    getVoices: () => [voice],
    speak: (u: { text: string }) => spoken.push(u.text),
    cancel: vi.fn(),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  (globalThis as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = class {
    text: string;
    constructor(t: string) {
      this.text = t;
    }
  };
}

const flush = async (ms = 0) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
  FakeRecognition.instances = [];
  FakeRecognition.availability = 'available';
  line.rxState = 'silence';
  line.send.mockReset();
  spoken.length = 0;
  installSynth(true);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  const w = window as unknown as Record<string, unknown>;
  delete w.SpeechRecognition;
  delete w.webkitSpeechRecognition;
});

const talk = () => screen.getByRole('button', { name: /Talk/ });

describe('voice-mode on /live', () => {
  it('VM-2.1/2.2/4.1: on-device recognition fills the draft and "go ahead" sends with GA', async () => {
    (window as unknown as Record<string, unknown>).SpeechRecognition = withAvailable;
    render(<LivePage />);
    await flush();
    expect(screen.getByText(/runs on this device/)).toBeTruthy();
    fireEvent.click(talk());
    await flush(450);
    const rec = FakeRecognition.instances[0];
    expect(rec.started).toBe(1);
    expect(rec.processLocally).toBe(true);
    expect(screen.getByTestId('talk-status').textContent).toMatch(/Listening for your voice/);
    act(() => rec.final('Yes, 3 PM Friday works.'));
    expect((screen.getByLabelText(/Message/) as HTMLTextAreaElement).value).toBe('Yes, 3 PM Friday works.');
    expect(line.send).not.toHaveBeenCalled();
    act(() => rec.final('go ahead'));
    expect(line.send).toHaveBeenCalledWith('Yes, 3 PM Friday works. GA');
    expect((screen.getByLabelText(/Message/) as HTMLTextAreaElement).value).toBe('');
  });

  it('VM-2.5: with auto-send off, "go ahead" only adds GA to the draft', async () => {
    (window as unknown as Record<string, unknown>).SpeechRecognition = withAvailable;
    render(<LivePage />);
    await flush();
    fireEvent.click(screen.getByRole('button', { name: /Go ahead” sends/ }));
    fireEvent.click(talk());
    await flush(450);
    act(() => FakeRecognition.instances[0].final('see you then go ahead'));
    expect(line.send).not.toHaveBeenCalled();
    expect((screen.getByLabelText(/Message/) as HTMLTextAreaElement).value).toBe('see you then GA');
  });

  it('VM-4.2: the browser service needs consent before Talk can start', async () => {
    (window as unknown as Record<string, unknown>).webkitSpeechRecognition = FakeRecognition; // no available(): cloud only
    render(<LivePage />);
    await flush();
    expect((talk() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /sends my voice/ }));
    expect((talk() as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(talk());
    await flush(450);
    expect(FakeRecognition.instances[0].started).toBe(1);
    expect(FakeRecognition.instances[0].processLocally).toBe(false);
  });

  it('VM-4.1: offers the on-device download when the language pack is downloadable', async () => {
    FakeRecognition.availability = 'downloadable';
    (window as unknown as Record<string, unknown>).SpeechRecognition = withAvailable;
    render(<LivePage />);
    await flush();
    fireEvent.click(screen.getByRole('button', { name: /Download on-device speech recognition/ }));
    await flush();
    expect(screen.getByText(/runs on this device/)).toBeTruthy();
  });

  it('VM-4.3: no recognition engine leaves typing available', async () => {
    render(<LivePage />);
    await flush();
    expect(screen.getByText(/Voice replies need Chrome or Safari/)).toBeTruthy();
    expect(screen.getByLabelText(/Message/)).toBeTruthy();
    expect((talk() as HTMLButtonElement).disabled).toBe(true);
  });

  it('VM-3.1/3.3: recognition is paused while the caller types', async () => {
    (window as unknown as Record<string, unknown>).SpeechRecognition = withAvailable;
    line.rxState = 'tone';
    render(<LivePage />);
    await flush();
    fireEvent.click(talk());
    await flush(1000);
    expect(FakeRecognition.instances.length).toBe(0);
    expect(screen.getByTestId('talk-status').textContent).toMatch(/Paused: caller is typing/);
  });

  it('VM-1.1/1.2: reads the caller text aloud after a 1 s pause, with abbreviations spoken', async () => {
    render(<LivePage />);
    await flush();
    for (const ch of 'CAN I MOVE IT TO 3 PM? GA') {
      act(() => line.opts?.onChar?.({ kind: 'char', char: ch, code: 0, t0: 0, t1: 0 } as never));
      await flush(150);
    }
    expect(spoken).toEqual([]);
    await flush(1200);
    expect(spoken).toEqual(['can i move it to 3 pm? go ahead']);
  });

  it('VM-1.3: a network-only voice turns read-aloud off and says why', async () => {
    installSynth(false);
    render(<LivePage />);
    await flush(1600);
    expect(screen.getByText(/No on-device English voice/)).toBeTruthy();
    expect((screen.getByRole('button', { name: /Read caller aloud/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});
