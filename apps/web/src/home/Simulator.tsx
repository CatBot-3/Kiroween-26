// Section 3: the 3D TTY becomes the interface (site-flow SF-6). Composed like /device from the
// same parts (useTtyLine, useSimulatedCall, paper and display helpers, steady lights); the page's
// one canvas draws the TTY inside this element's box, and this element takes the input.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { normalizeForTty } from '@ghostline/modem';
import { LiveAnnouncer } from '../audio/components.tsx';
import { detectSupport, supportProblems } from '../audio/support.ts';
import { useTtyLine } from '../audio/useTtyLine.ts';
import type { Turn } from '../audio/turns.ts';
import { useSimulatedCall } from '../tty/useSimulatedCall.ts';
import { abortableSleep, SimAborted } from '../tty/simulatedCall.ts';
import { Link } from '../app/router.tsx';
import type { Pick, TtyScene } from '../device/scene.ts';
import type { DeviceSounds } from '../device/sfx.ts';
import { displayTail, paperState } from '../device/paper.ts';
import { KEY_BY_ID, KEY_DOWN } from '../device/layout.ts';
import { useSteady } from '../device/steady.ts';
import { homeSound } from './sound.tsx';
import type { VisualMux } from './visual.ts';

type Phase = 'idle' | 'ringing' | 'call';

const MOD_NOTES: Record<string, string> = {
  ESC: 'Esc and Ctrl run the memory and dialing functions printed above the number keys. They send nothing on a call.',
  CTRL: 'Esc and Ctrl run the memory and dialing functions printed above the number keys. They send nothing on a call.',
  BKSP: 'Baudot has no backspace: a sent letter cannot be taken back. TTY users type XX to mark a mistake.',
};

function Paper({ turns }: { turns: readonly Turn[] }) {
  if (!turns.length) return <p className="muted sim-paper-empty">Nothing printed yet.</p>;
  return (
    <ol className="conversation mono sim-paper" aria-label="Paper">
      {turns.map((t) => (
        <li key={t.id} className={t.who}>
          <span className="who">{t.who === 'them' ? 'Caller (printed in capitals)' : 'You (printed in lowercase)'}</span>
          {t.who === 'them' ? t.text.toUpperCase() : t.text.toLowerCase()}
        </li>
      ))}
    </ol>
  );
}

function StatusLights({ items }: { items: [boolean, string, string][] }) {
  return (
    <div className="lights" role="group" aria-label="Status lights">
      {items.map(([on, label, kind]) => (
        <span key={label} className={`light ${kind}${on ? ' on' : ''}`}>
          <span className="lamp" aria-hidden="true" />
          {label}
          <span className="sr-only">{on ? ' on' : ' off'}</span>
        </span>
      ))}
    </div>
  );
}

/**
 * The value as it was KEY_DOWN ago: the 3D display shows a character when its key reaches the
 * bottom (site-polish SP-3.6). Every change is delayed by the same time, none is dropped.
 */
function useAtKeyBottom<T>(value: T): T {
  const [shown, setShown] = useState(value);
  const timers = useRef(new Set<number>());
  useEffect(() => {
    const id = window.setTimeout(() => {
      timers.current.delete(id);
      setShown(value);
    }, KEY_DOWN * 1000);
    timers.current.add(id);
  }, [value]);
  useEffect(() => {
    const all = timers.current;
    return () => {
      for (const id of all) window.clearTimeout(id);
    };
  }, []);
  return shown;
}

export interface SimulatorProps {
  scene: TtyScene | null;
  sounds: DeviceSounds;
  /** WebGL is available; without it the slot shows a still and the call runs by itself (T3-4.1). */
  gl: boolean;
  /** Shares the 3D TTY's display and lights with the diagram's playback. */
  mux: VisualMux;
}

export function Simulator({ scene, sounds, gl, mux }: SimulatorProps) {
  const support = useMemo(detectSupport, []);
  const simProblems = supportProblems(support, false);
  const api = useTtyLine();
  const [manual, setManual] = useState(false);
  const sim = useSimulatedCall(api, { manual: manual && gl, yourTurn: 'Your turn: type a reply on the TTY and end it with GA.' });
  const [powered, setPowered] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [status, setStatus] = useState('');
  const [notice, setNotice] = useState('');
  const [shift, setShift] = useState(false);
  const callAbort = useRef<AbortController | null>(null);
  const areaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    sounds.micLive = api.listening;
  }, [sounds, api.listening]);

  // ---------- what the device shows ----------
  const sending = api.sending;
  const unsent = sending && sending.text.length > 3 ? Math.max(0, sending.text.length - Math.floor(sending.progress * sending.text.length)) : 0;
  const display = useAtKeyBottom(useMemo(() => displayTail(api.turns, unsent), [api.turns, unsent]));
  const paper = useMemo(() => paperState(api.turns, unsent).lines, [api.turns, unsent]);
  const rx = api.rxState;
  const on = powered || sim.running;
  const tonesIn = useSteady(rx === 'tone');
  const tonesOut = useSteady(rx === 'sending');
  const muted = useSteady(rx === 'muted' || rx === 'sending');

  const used = on || api.turns.length > 0;
  useEffect(() => {
    mux.setSim({ powered: on, display, paper, ring: phase === 'ringing', signal: tonesIn, tx: tonesOut, rx: tonesIn }, used);
  }, [mux, on, used, display, paper, phase, tonesIn, tonesOut]);

  // A reply sent as one burst (the simulated call) types itself on the keys, in step with the tones.
  const ghost = useRef<{ text: string; done: number } | null>(null);
  useEffect(() => {
    if (!sending || sending.text.length <= 3) {
      ghost.current = null;
      return;
    }
    if (!ghost.current || ghost.current.text !== sending.text) ghost.current = { text: sending.text, done: 0 };
    const g = ghost.current;
    const upTo = Math.min(g.text.length, Math.floor(sending.progress * g.text.length) + 1);
    for (; g.done < upTo; g.done++) scene?.pressChar(g.text[g.done], { hold: 0.06 });
  }, [sending, scene]);

  useEffect(() => {
    scene?.setShiftLatched(shift);
  }, [scene, shift]);

  // ---------- actions ----------
  const powerOn = useCallback(() => {
    if (on) return;
    sounds.play('switchOn');
    setPowered(true);
  }, [on, sounds]);

  const typeText = useCallback(
    (text: string) => {
      homeSound.request();
      powerOn();
      for (const ch of text) {
        const norm = normalizeForTty(ch).text;
        if (!norm) {
          setNotice(`"${ch}" cannot be sent on a TTY.`);
          continue;
        }
        setNotice('');
        void api.sendKey(norm);
      }
    },
    [api, powerOn],
  );

  const typeFromKeyboard = useCallback(
    (ch: string) => {
      scene?.pressChar(ch);
      typeText(ch);
    },
    [scene, typeText],
  );

  const switchPower = useCallback(
    (next: boolean) => {
      if (next === on) return;
      homeSound.request();
      sounds.play(next ? 'switchOn' : 'switchOff');
      if (!next) {
        callAbort.current?.abort();
        callAbort.current = null;
        if (sim.running) sim.stop();
        setPhase('idle');
        setStatus('The TTY is off.');
      }
      setPowered(next);
    },
    [on, sounds, sim],
  );

  const startCall = useCallback(async () => {
    if (callAbort.current || sim.running) return;
    const ac = new AbortController();
    callAbort.current = ac;
    homeSound.request();
    setNotice('');
    try {
      powerOn();
      setPhase('ringing');
      setStatus('The phone is ringing. The ring flasher lights up.');
      sounds.play('ring');
      await abortableSleep(2300, ac.signal);
      setPhase('call');
      await sim.start();
    } catch (err) {
      if (!(err instanceof SimAborted)) setStatus(`The simulated call failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (callAbort.current === ac) callAbort.current = null;
      setPhase('idle');
    }
  }, [powerOn, sounds, sim]);

  const stopCall = useCallback(() => {
    callAbort.current?.abort();
    callAbort.current = null;
    sim.stop();
    setPhase('idle');
    setStatus('Simulated call stopped.');
  }, [sim]);

  const onPick = useCallback(
    (p: Pick) => {
      if (p.kind === 'rocker') return switchPower(!on);
      if (p.kind !== 'key') return;
      const def = KEY_BY_ID.get(p.id);
      if (!def) return;
      if (def.id === 'LSHIFT' || def.id === 'RSHIFT') {
        scene?.pressKey(def.id, { hold: 0.05 });
        setShift((s) => !s);
        return;
      }
      scene?.pressKey(def.id);
      if (MOD_NOTES[def.id]) {
        homeSound.request();
        setNotice(MOD_NOTES[def.id]);
        return;
      }
      const ch = shift && def.shift ? def.shift : def.base;
      setShift(false);
      if (ch) typeText(ch);
    },
    [on, scene, shift, switchPower, typeText],
  );
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;

  // Taps and clicks on this element pick the 3D keys (SF-6.1, SF-6.7).
  useEffect(() => {
    const el = areaRef.current;
    if (!scene || !el || !gl) return;
    return scene.attachPointer(el, (p) => onPickRef.current(p));
  }, [scene, gl]);

  // Typing reaches the simulator only while it has focus (SF-6.2).
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!gl || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      typeFromKeyboard('\n');
    } else if (e.key.length === 1) {
      e.preventDefault();
      typeFromKeyboard(e.key);
    }
  };

  const callActive = phase !== 'idle' || sim.running;
  const statusText = phase === 'call' || (sim.running && phase === 'idle') ? sim.status : status;

  return (
    <div className="simulator">
      <div
        ref={areaRef}
        className="slot sim-area"
        data-slot="try"
        role="group"
        aria-label={`TTY simulator. ${on ? 'The TTY is on.' : 'The TTY is off; the first key turns it on.'} Click or tap its keys, or type while it has focus: each letter is sent as TTY tones.`}
        aria-describedby="sim-help"
        tabIndex={gl ? 0 : -1}
        onKeyDown={onKeyDown}
      >
        {!gl && <img className="slot-still" src="/home/try.webp" alt="" loading="lazy" decoding="async" />}
      </div>
      <p id="sim-help" className="muted sim-help">
        {gl ? (
          <>
            Click a key on the TTY, or select the TTY and type: letters, numbers, Enter. Shift on the TTY stays down for one key. Tab moves on.
            The paper below prints the whole call.
          </>
        ) : (
          <>
            The 3D TTY needs WebGL, which this browser does not provide. The simulated call still prints below, and the script replies for you. To
            type yourself, use the <Link href="/tty">virtual TTY</Link>.
          </>
        )}
      </p>
      <div className="row sim-controls">
        {callActive ? (
          <button type="button" className="danger" onClick={stopCall}>
            Stop simulated call
          </button>
        ) : (
          <button type="button" onClick={() => void startCall()} disabled={simProblems.length > 0}>
            Simulate incoming call
          </button>
        )}
        {gl && (
          <label>
            <input type="checkbox" checked={manual} onChange={(e) => setManual(e.target.checked)} disabled={callActive} /> I&apos;ll type the replies
          </label>
        )}
      </div>
      <p role="status" aria-live="polite" className="muted sim-status">
        {statusText}
      </p>
      {simProblems.map((p) => (
        <p key={p} className="notice bad">
          {p}
        </p>
      ))}
      <StatusLights
        items={[
          [on, 'Power', 'power'],
          [phase === 'ringing', 'Ringing', 'voice'],
          [tonesIn, 'Tones in', 'tone'],
          [tonesOut, 'Sending', 'tx'],
          [muted, 'Receive muted', 'mute'],
        ]}
      />
      {notice && <p className="warn">{notice}</p>}
      {api.error && (
        <p className="notice bad" role="alert">
          {api.error}
        </p>
      )}
      <Paper turns={api.turns} />
      <LiveAnnouncer text={api.announcement} />
    </div>
  );
}
