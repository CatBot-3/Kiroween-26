// Route /device: a 3D desk TTY you can turn around and use (tty-3d). `?tour` plays the
// simulated call as a captioned camera tour for the demo video (T3-7).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { normalizeForTty } from '@ghostline/modem';
import { LiveAnnouncer } from '../audio/components.tsx';
import { detectSupport, supportProblems } from '../audio/support.ts';
import { useTtyLine } from '../audio/useTtyLine.ts';
import type { Turn } from '../audio/turns.ts';
import { useSimulatedCall } from '../tty/useSimulatedCall.ts';
import { abortableSleep, SimAborted } from '../tty/simulatedCall.ts';
import { Link } from '../app/router.tsx';
import { Device3D } from './Device3D.tsx';
import { PART_SHOTS, VIEWS, webglAvailable, type Pick, type Shot, type TtyScene, type ViewName } from './scene.ts';
import { DeviceSounds } from './sfx.ts';
import { displayTail, paperState } from './paper.ts';
import { PARTS, TOUR_CAPTIONS, type TourStep } from './parts.ts';
import { KEY_BY_ID } from './layout.ts';
import { useSteady } from './steady.ts';
import type { PartId } from './model.ts';
import './device.css';

type Phase = 'idle' | 'ringing' | 'answering' | 'call' | 'ending';

const VIEW_BUTTONS: [ViewName, string][] = [
  ['hero', 'Three-quarter'],
  ['front', 'Front'],
  ['back', 'Back'],
  ['left', 'Left'],
  ['right', 'Right'],
  ['top', 'Top'],
  ['underside', 'Underside'],
];

const MOD_NOTES: Record<string, string> = {
  ESC: 'Esc and Ctrl run the memory and dialing functions printed above the number keys. They send nothing on a call.',
  CTRL: 'Esc and Ctrl run the memory and dialing functions printed above the number keys. They send nothing on a call.',
  BKSP: 'Baudot has no backspace: a sent letter cannot be taken back. TTY users type XX to mark a mistake.',
};

function usePrefersReducedMotion(): boolean {
  const q = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const [on, setOn] = useState(() => q?.matches ?? false);
  useEffect(() => {
    if (!q) return;
    const f = () => setOn(q.matches);
    q.addEventListener?.('change', f);
    return () => q.removeEventListener?.('change', f);
  }, [q]);
  return on;
}

function Transcript({ turns }: { turns: readonly Turn[] }) {
  if (!turns.length) return <p className="muted">Nothing printed yet.</p>;
  return (
    <ol className="conversation mono" aria-label="Paper">
      {turns.map((t) => (
        <li key={t.id} className={t.who}>
          <span className="who">{t.who === 'them' ? 'Caller (printed in capitals)' : 'You (printed in lowercase)'}</span>
          {t.who === 'them' ? t.text.toUpperCase() : t.text.toLowerCase()}
        </li>
      ))}
    </ol>
  );
}

function StatusLights({ powered, ringing, tonesIn, sending, muted }: { powered: boolean; ringing: boolean; tonesIn: boolean; sending: boolean; muted: boolean }) {
  const items: [boolean, string, string][] = [
    [powered, 'Power', 'power'],
    [ringing, 'Ringing', 'voice'],
    [tonesIn, 'Tones in', 'tone'],
    [sending, 'Sending', 'tx'],
    [muted, 'Receive muted', 'mute'],
  ];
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

export default function DevicePage() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const tour = params.has('tour');
  const debug = params.has('debug');
  const [gl] = useState(() => webglAvailable());
  const reducedMotion = usePrefersReducedMotion();
  const support = useMemo(detectSupport, []);
  const micProblems = supportProblems(support);
  const simProblems = supportProblems(support, false);

  const api = useTtyLine();
  const [manual, setManual] = useState(false);
  // Without WebGL there is no keyboard to type on, so the script always answers for you (T3-4.1).
  const sim = useSimulatedCall(api, { manual: manual && gl, yourTurn: 'Your turn: type a reply on the TTY and end it with GA.' });
  const sounds = useMemo(() => new DeviceSounds(), []);
  const [soundsOn, setSoundsOn] = useState(true);
  // Nine labels crowd a phone-sized view, so they start hidden on narrow screens.
  const [labels, setLabels] = useState(() => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(min-width: 640px)').matches : true));
  const [handsetAt, setHandsetAt] = useState<'phone' | 'cups'>('phone');
  const [focus, setFocus] = useState<PartId | null>(null);
  const [powered, setPowered] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [status, setStatus] = useState('');
  const [notice, setNotice] = useState('');
  const [shift, setShift] = useState(false);
  const [scene, setScene] = useState<TtyScene | null>(null);
  const [caption, setCaption] = useState('');
  const callAbort = useRef<AbortController | null>(null);

  useEffect(() => () => sounds.close(), [sounds]);
  useEffect(() => {
    sounds.enabled = soundsOn;
  }, [sounds, soundsOn]);
  useEffect(() => {
    sounds.micLive = api.listening;
  }, [sounds, api.listening]);

  // Tour mode: the page becomes a full-window stage.
  useEffect(() => {
    if (!tour) return;
    const html = document.documentElement;
    html.dataset.kiosk = 'true';
    return () => {
      delete html.dataset.kiosk;
    };
  }, [tour]);

  // ---------- what the device shows ----------
  const sending = api.sending;
  const unsent = sending && sending.text.length > 3 ? Math.max(0, sending.text.length - Math.floor(sending.progress * sending.text.length)) : 0;
  const display = useMemo(() => displayTail(api.turns, unsent), [api.turns, unsent]);
  const paper = useMemo(() => paperState(api.turns, unsent).lines, [api.turns, unsent]);
  const rx = api.rxState;
  const on = powered || api.listening || sim.running;
  // Line-state lights are held so they never flash more than 3 times a second (T3-2.3).
  const tonesIn = useSteady(rx === 'tone');
  const tonesOut = useSteady(rx === 'sending');
  const muted = useSteady(rx === 'muted' || rx === 'sending');

  useEffect(() => {
    scene?.setVisual({
      powered: on,
      display,
      paper,
      ring: phase === 'ringing',
      signal: tonesIn,
      tx: tonesOut,
      rx: tonesIn,
    });
  }, [scene, on, display, paper, phase, tonesIn, tonesOut]);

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

  useEffect(() => {
    if (!scene || !debug) return;
    Object.assign(window, { __tty3d: scene, __ttySounds: sounds });
  }, [scene, debug, sounds]);

  // ---------- actions ----------
  const typeText = useCallback(
    (text: string) => {
      if (!on) {
        setNotice('The TTY is off. Flip its ON/OFF switch, or press Turn on, before typing.');
        return;
      }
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
    [on, api],
  );

  // Keys move (and click) whether or not the TTY is on, as on the real keyboard; only sending needs power.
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
      sounds.play(next ? 'switchOn' : 'switchOff');
      if (!next) {
        callAbort.current?.abort();
        callAbort.current = null;
        if (sim.running) sim.stop();
        if (api.listening) api.stopListening();
        setPhase('idle');
        setStatus('The TTY is off.');
      }
      setPowered(next);
    },
    [on, sounds, sim, api],
  );

  const moveHandset = useCallback(
    async (to: 'phone' | 'cups', seconds?: number) => {
      if (!scene) return;
      setHandsetAt(to);
      await scene.moveHandset(to, seconds);
    },
    [scene],
  );

  const startCall = useCallback(async () => {
    if (callAbort.current || sim.running) return;
    const ac = new AbortController();
    callAbort.current = ac;
    setNotice('');
    try {
      if (!on) {
        sounds.play('switchOn');
        setPowered(true);
      }
      if (scene && scene.handsetAt !== 'phone') await moveHandset('phone', 0);
      setPhase('ringing');
      setStatus('The phone is ringing. The ring flasher lights up.');
      sounds.play('ring');
      await abortableSleep(2300, ac.signal);
      setPhase('answering');
      setStatus('Answering: the handset goes into the acoustic cups.');
      await abortableSleep(300, ac.signal);
      await moveHandset('cups');
      if (ac.signal.aborted) return;
      setPhase('call');
      await sim.start();
      if (ac.signal.aborted) return;
      setPhase('ending');
      await abortableSleep(1500, ac.signal);
      await moveHandset('phone');
      setStatus('Call ended (SK). The handset is back on the phone.');
    } catch (err) {
      if (!(err instanceof SimAborted)) setStatus(`The simulated call failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (callAbort.current === ac) callAbort.current = null;
      setPhase('idle');
    }
  }, [on, scene, sounds, sim, moveHandset]);

  const stopCall = useCallback(() => {
    callAbort.current?.abort();
    callAbort.current = null;
    sim.stop();
    setPhase('idle');
    setStatus('Simulated call stopped.');
    void moveHandset('phone');
  }, [sim, moveHandset]);

  const onPick = useCallback(
    (p: Pick) => {
      if (p.kind === 'rocker') return switchPower(!on);
      if (p.kind === 'handset') {
        if (phase !== 'idle' || !scene || scene.handsetAt === 'moving') return;
        void moveHandset(scene.handsetAt === 'cups' ? 'phone' : 'cups');
        return;
      }
      if (p.kind === 'part') {
        setFocus(p.id);
        return;
      }
      const def = KEY_BY_ID.get(p.id);
      if (!def) return;
      if (def.id === 'LSHIFT' || def.id === 'RSHIFT') {
        scene?.pressKey(def.id, { hold: 0.05 });
        setShift((s) => !s);
        return;
      }
      scene?.pressKey(def.id);
      if (MOD_NOTES[def.id]) {
        setNotice(MOD_NOTES[def.id]);
        return;
      }
      const ch = shift && def.shift ? def.shift : def.base;
      setShift(false);
      if (ch) typeText(ch);
    },
    [on, phase, scene, shift, switchPower, moveHandset, typeText],
  );

  const goView = (v: ViewName) => {
    setFocus(null);
    void scene?.view(v);
  };
  const goPart = (id: PartId) => {
    setFocus(id);
    void scene?.focusPart(id);
  };

  // ---------- tour (T3-7) ----------
  const tourStep: TourStep = useMemo(() => {
    if (phase === 'ringing') return 'ring';
    if (phase === 'answering') return 'cups';
    if (phase === 'ending') return 'end';
    if (phase === 'idle') return api.turns.length ? 'outro' : 'intro';
    const n = api.turns.length;
    if (n <= 1) return n === 0 ? 'cups' : 'display';
    if (n === 2) return 'keyboard';
    if (n === 3) return 'printer';
    if (n === 4) return 'cupsWave';
    if (n === 5) return 'orbit';
    return 'end';
  }, [phase, api.turns.length]);

  useEffect(() => {
    if (!tour || !scene) return;
    const shots: Record<TourStep, { shot: Shot; seconds: number }> = {
      intro: { shot: VIEWS.hero, seconds: 6 },
      ring: { shot: { pos: [-150, 170, 330], target: [-120, 42, 0] }, seconds: 2 },
      cups: { shot: { pos: [-240, 300, 200], target: [-60, 60, -50] }, seconds: 2.2 },
      display: { shot: { pos: [40, 150, 250], target: [5, 50, -5] }, seconds: 2.4 },
      keyboard: { shot: { pos: [60, 260, 300], target: [0, 34, 60] }, seconds: 2.4 },
      printer: { shot: PART_SHOTS.printer, seconds: 2.4 },
      cupsWave: { shot: PART_SHOTS.cups, seconds: 2.4 },
      orbit: { shot: { pos: [-520, 260, -380], target: [-80, 40, 0] }, seconds: 7 },
      end: { shot: VIEWS.hero, seconds: 3 },
      outro: { shot: { pos: [-40, 330, 470], target: [-130, 30, 0] }, seconds: 4 },
    };
    const s = shots[tourStep];
    setCaption(TOUR_CAPTIONS[tourStep]);
    // With reduced motion the scene cuts to each shot instead of moving (T3-2.3).
    void scene.flyTo(s.shot, s.seconds);
  }, [tour, scene, tourStep]);

  useEffect(() => {
    if (!tour || !scene) return;
    // Start from a wider shot, drift in during the intro, then let the call drive the shots.
    void scene.flyTo({ pos: [300, 620, 900], target: [-150, 30, 0] }, 0);
    void scene.flyTo(VIEWS.hero, 6);
    const ac = new AbortController();
    void abortableSleep(Number(params.get('tour')) > 0 ? Number(params.get('tour')) * 1000 : 6500, ac.signal)
      .then(() => startCall())
      .catch(() => {});
    return () => ac.abort();
    // Run once when the scene is ready.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tour, scene]);

  // ---------- render ----------
  const callActive = phase !== 'idle' || sim.running;
  const statusText = phase === 'call' || (sim.running && phase === 'idle') ? sim.status : status;
  const deviceLabel = `3D model of a desk TTY. ${on ? 'The TTY is on: type to send tones.' : 'The TTY is off.'} Arrow keys turn the view, Page Up and Page Down zoom, Home resets.`;

  if (tour) {
    return (
      <div className="device-tour">
        {gl ? (
          <Device3D
            sounds={sounds}
            reducedMotion={reducedMotion}
            labels={false}
            focus={null}
            label="3D model of a desk TTY receiving a call"
            preserveDrawingBuffer={debug}
            onReady={setScene}
            onPick={() => {}}
            onType={() => {}}
          />
        ) : (
          <p className="notice bad">This tour needs WebGL.</p>
        )}
        <p className="device-caption" aria-live="polite">
          {caption}
        </p>
        <LiveAnnouncer text={api.announcement} />
      </div>
    );
  }

  return (
    <>
      <h1>What a TTY looks like</h1>
      <p>
        A TTY (text telephone, also called a TDD) lets Deaf and hard-of-hearing people type a phone call. This is a 3D
        model of a typical 1990s desk TTY with a printer, next to an ordinary telephone. Drag to turn it, scroll or pinch
        to zoom, and use the buttons to look at every side. It works: turn it on and type, or let a call come in.
      </p>
      <div className="row">
        {callActive ? (
          <button type="button" className="danger" onClick={stopCall}>
            Stop simulated call
          </button>
        ) : (
          <button type="button" className="primary" onClick={() => void startCall()} disabled={simProblems.length > 0}>
            Simulate incoming call
          </button>
        )}
        <button type="button" aria-pressed={on} onClick={() => switchPower(!on)}>
          {on ? 'Turn off' : 'Turn on'}
        </button>
        <button type="button" aria-pressed={soundsOn} onClick={() => setSoundsOn(!soundsOn)}>
          Device sounds
        </button>
        {gl && (
          <label>
            <input type="checkbox" checked={manual} onChange={(e) => setManual(e.target.checked)} disabled={callActive} /> I&apos;ll type the
            replies
          </label>
        )}
      </div>
      <p role="status" aria-live="polite" className="muted">
        {statusText}
      </p>
      {simProblems.map((p) => (
        <p key={p} className="notice bad">
          {p}
        </p>
      ))}
      <StatusLights powered={on} ringing={phase === 'ringing'} tonesIn={tonesIn} sending={tonesOut} muted={muted} />
      {gl ? (
        <div className="device-stage">
          <Device3D
            sounds={sounds}
            reducedMotion={reducedMotion}
            labels={labels}
            focus={focus}
            label={deviceLabel}
            describedBy="device-help"
            preserveDrawingBuffer={debug}
            onReady={setScene}
            onPick={onPick}
            onType={typeFromKeyboard}
          />
          <div className="device-toolbar">
            <div role="group" aria-label="Views" className="row">
              {VIEW_BUTTONS.map(([v, label]) => (
                <button key={v} type="button" onClick={() => goView(v)}>
                  {label}
                </button>
              ))}
              <button type="button" aria-pressed={labels} onClick={() => setLabels(!labels)}>
                Labels
              </button>
            </div>
            <div className="row">
              <button type="button" onClick={() => void moveHandset(handsetAt === 'cups' ? 'phone' : 'cups')} disabled={phase !== 'idle'}>
                {handsetAt === 'cups' ? 'Put the handset on the phone' : 'Put the handset in the cups'}
              </button>
            </div>
          </div>
          <p id="device-help" className="muted">
            Click the keys, the ON/OFF switch or the handset. While the model has focus, typed letters are sent as TTY tones,
            arrow keys turn the view, Page Up and Page Down zoom and Home resets it. Shift on the model stays down for one key,
            as on the real device.
          </p>
        </div>
      ) : (
        <p className="notice">
          The 3D view needs WebGL, which this browser does not provide. The parts of the TTY are described below, and the
          simulated call still prints on the paper. To type the replies yourself, use the <Link href="/tty">virtual TTY</Link>.
        </p>
      )}
      {notice && <p className="warn">{notice}</p>}
      {api.error && (
        <p className="notice bad" role="alert">
          {api.error}
        </p>
      )}
      <div className="row">
        <button
          type="button"
          aria-pressed={api.listening}
          onClick={() => {
            if (api.listening) api.stopListening();
            else {
              if (!on) switchPower(true);
              void api.startListening();
            }
          }}
          disabled={micProblems.length > 0 && !api.listening}
        >
          Listen through the microphone
        </button>
        <span className="muted">Receive from another TTY or from GhostLine on another device.</span>
      </div>
      <section aria-labelledby="parts-heading">
        <h2 id="parts-heading">Parts</h2>
        <dl className="parts">
          {PARTS.map((p) => (
            <div key={p.id} className={focus === p.id ? 'focus' : undefined}>
              <dt>
                {gl ? (
                  <button type="button" onClick={() => goPart(p.id)} aria-label={`Show the ${p.name.toLowerCase()}`}>
                    {p.name}
                  </button>
                ) : (
                  p.name
                )}
              </dt>
              <dd>{p.text}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section aria-labelledby="paper-heading">
        <h2 id="paper-heading">Paper (the whole call)</h2>
        <Transcript turns={api.turns} />
        <LiveAnnouncer text={api.announcement} />
      </section>
      <p className="muted">
        Size and features follow a published user guide for a 1990s US desk TTY: 254 × 241 × 76 mm, 50 keys, a 20-character
        display and a 24-column printer. The sounds are synthesized in the browser. Real TTYs make no confirmation beeps, so
        there are none here. Try the flat <Link href="/tty">virtual TTY</Link> on a phone.
      </p>
    </>
  );
}
