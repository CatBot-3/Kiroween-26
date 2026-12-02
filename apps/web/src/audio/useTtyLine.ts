import { useCallback, useEffect, useRef, useState } from 'react';
import type { RxEvent, RxSignal } from './rxCore.ts';
import type { Burst } from './txQueue.ts';
import { TtyLine } from './line.ts';
import { TurnTracker, type Turn } from './turns.ts';
import { captureErrorMessage, listInputs } from './capture.ts';

export type RxState = 'off' | 'silence' | 'tone' | 'voice' | 'muted' | 'sending';

export interface UseTtyLineOptions {
  /** Close an incoming turn after this much silence (Medium mode uses 4 s). */
  silenceSeconds?: number;
  /** Wait this long after GA/SK before closing a turn (default 1 s). */
  settleSeconds?: number;
  /** Called for every received character code after mute filtering, including NUL and BEL. */
  onChar?(e: Extract<RxEvent, { kind: 'char' }>): void;
  /** Called when an incoming turn closes. */
  onTurnClosed?(turn: Turn): void;
}

export interface TtyLineApi {
  turns: readonly Turn[];
  rxState: RxState;
  signal: RxSignal | null;
  listening: boolean;
  micLabel: string;
  warnings: string[];
  error: string;
  devices: MediaDeviceInfo[];
  deviceId: string;
  setDeviceId(id: string): void;
  startListening(): Promise<void>;
  stopListening(): void;
  send(text: string): Promise<Burst | null>;
  /** Keystroke mode: send one character and add it to the open outgoing turn. */
  sendKey(ch: string): Promise<Burst | null>;
  playIncoming(samples: Float32Array, sampleRate: number, opts?: { audible?: boolean; at?: number }): Promise<{ start: number; end: number } | null>;
  /** Text of the burst being sent now, and its progress 0..1. */
  sending: { text: string; progress: number } | null;
  medianLatencyMs: number | null;
  latencyCount: number;
  /** Text queued for the polite live region (words or lines). */
  announcement: string;
  hangUp(): void;
  line(): TtyLine;
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/** React binding for the line engine, shared by /live, /tty and /medium. */
export function useTtyLine(opts: UseTtyLineOptions = {}): TtyLineApi {
  const lineRef = useRef<TtyLine | null>(null);
  const trackerRef = useRef(new TurnTracker({ silenceSeconds: opts.silenceSeconds, settleSeconds: opts.settleSeconds }));
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const [turns, setTurns] = useState<readonly Turn[]>([]);
  const [signal, setSignal] = useState<RxSignal | null>(null);
  const [listening, setListening] = useState(false);
  const [micLabel, setMicLabel] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState('');
  const [bursts, setBursts] = useState<Burst[]>([]);
  const [now, setNow] = useState(0);
  const [latencies, setLatencies] = useState<number[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const pendingT1 = useRef<number[]>([]);
  const announceBuf = useRef('');
  const announceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushAnnounce = useCallback(() => {
    const text = announceBuf.current.trim();
    announceBuf.current = '';
    if (text) setAnnouncement(text);
  }, []);

  const line = useCallback((): TtyLine => {
    if (lineRef.current) return lineRef.current;
    const l = new TtyLine();
    lineRef.current = l;
    l.subscribe({
      onEvents: (events) => {
        const tracker = trackerRef.current;
        let changed = false;
        for (const e of events) {
          if (e.kind !== 'char') continue;
          const ch = e.char === '\r' ? '\n' : e.char;
          if (ch === '\u0000' || ch === '\u0007') {
            optsRef.current.onChar?.(e);
            continue;
          }
          // CR LF arrives as two codes; keep one newline.
          const last = tracker.turns[tracker.turns.length - 1];
          if (e.char === '\n' && last?.open && last.text.endsWith('\n')) continue;
          const closed = tracker.addIncoming(ch, e.t1);
          if (closed) optsRef.current.onTurnClosed?.(closed);
          optsRef.current.onChar?.(e);
          pendingT1.current.push(e.t1);
          changed = true;
          announceBuf.current += ch;
          if (ch === ' ' || ch === '\n') flushAnnounce();
          if (announceTimer.current) clearTimeout(announceTimer.current);
          announceTimer.current = setTimeout(flushAnnounce, 1500);
        }
        if (changed) setTurns(tracker.turns);
      },
      onSignal: (s) => setSignal(s),
      onBurst: (b, phase) => {
        if (phase === 'scheduled') setBursts((bs) => [...bs, b]);
        if (phase === 'end') setBursts((bs) => bs.filter((x) => x !== b));
      },
    });
    return l;
  }, [flushAnnounce]);

  // Latency: measured after the characters have rendered (LA-1.2).
  useEffect(() => {
    const l = lineRef.current;
    if (!l || !pendingT1.current.length) return;
    const t = l.ctx.currentTime;
    const add = pendingT1.current.map((t1) => (t - t1) * 1000).filter((x) => x >= 0 && x < 5000);
    pendingT1.current = [];
    if (add.length) setLatencies((xs) => [...xs, ...add].slice(-500));
  }, [turns]);

  // Clock for turn settling and the sending progress bar.
  useEffect(() => {
    const id = setInterval(() => {
      const l = lineRef.current;
      if (!l) return;
      const t = l.ctx.currentTime;
      setNow(t);
      const closed = trackerRef.current.tick(t);
      if (closed) {
        setTurns(trackerRef.current.turns);
        if (closed.who === 'them') optsRef.current.onTurnClosed?.(closed);
      }
    }, 100);
    return () => clearInterval(id);
  }, []);

  const refreshDevices = useCallback(async () => {
    try {
      setDevices(await listInputs());
    } catch {
      /* enumerateDevices unavailable */
    }
  }, []);

  useEffect(() => {
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (!md?.addEventListener) return;
    md.addEventListener('devicechange', refreshDevices);
    return () => md.removeEventListener('devicechange', refreshDevices);
  }, [refreshDevices]);

  useEffect(
    () => () => {
      void lineRef.current?.close();
      lineRef.current = null;
    },
    [],
  );

  const startListening = useCallback(async () => {
    setError('');
    try {
      const { warnings: w, label } = await line().startMic(deviceId || undefined);
      setWarnings(w);
      setMicLabel(label);
      setListening(true);
      await refreshDevices();
    } catch (err) {
      setListening(false);
      setError(captureErrorMessage(err));
    }
  }, [deviceId, line, refreshDevices]);

  const stopListening = useCallback(() => {
    lineRef.current?.stopMic();
    setListening(false);
  }, []);

  // Switching device while listening restarts capture on the new device.
  const changeDevice = useCallback(
    (id: string) => {
      setDeviceId(id);
      if (lineRef.current?.listening) {
        void (async () => {
          try {
            const { warnings: w, label } = await lineRef.current!.startMic(id || undefined);
            setWarnings(w);
            setMicLabel(label);
          } catch (err) {
            setListening(false);
            setError(captureErrorMessage(err));
          }
        })();
      }
    },
    [],
  );

  const send = useCallback(
    async (text: string) => {
      const b = await line().send(text);
      if (b) setTurns(trackerRef.current.addOutgoing(text, b.start) && trackerRef.current.turns);
      return b;
    },
    [line],
  );

  const sendKey = useCallback(
    async (ch: string) => {
      const b = await line().send(ch);
      if (b) {
        trackerRef.current.appendOutgoing(ch, b.start);
        setTurns(trackerRef.current.turns);
      }
      return b;
    },
    [line],
  );

  const playIncoming = useCallback(
    async (samples: Float32Array, sampleRate: number, o?: { audible?: boolean; at?: number }) => {
      try {
        return await line().playIncoming(samples, sampleRate, o);
      } catch (err) {
        setError(`Could not play audio: ${err instanceof Error ? err.message : String(err)}`);
        return null;
      }
    },
    [line],
  );

  const hangUp = useCallback(() => {
    lineRef.current?.hangUp();
    trackerRef.current.clear();
    setTurns([]);
    setBursts([]);
  }, []);

  const active = bursts.find((b) => b.start <= now && now < b.end);
  const sending = active ? { text: active.text, progress: (now - active.start) / (active.end - active.start) } : null;
  const rxState: RxState = sending
    ? 'sending'
    : signal?.muted
      ? 'muted'
      : !listening && !signal
        ? 'off'
        : (signal?.state ?? 'silence');

  return {
    turns,
    rxState,
    signal,
    listening,
    micLabel,
    warnings,
    error,
    devices,
    deviceId,
    setDeviceId: changeDevice,
    startListening,
    stopListening,
    send,
    sendKey,
    playIncoming,
    sending,
    medianLatencyMs: median(latencies),
    latencyCount: latencies.length,
    announcement,
    hangUp,
    line,
  };
}
