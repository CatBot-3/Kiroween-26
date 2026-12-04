// Extra browser checks for the live-audio, virtual-tty, llm-bridge and lab-page specs.
// Loaded by tools/e2e/smoke.mjs.
export default async function checks({ check, base, root, CHROME, chromium, browserArgs }) {
  await check('live', async () => {
    // Fake microphone fed from a fixture WAV (it loops). Chrome-only flags.
    const mic = root + 'fixtures/hello-ga_ghostline_48k.wav';
    const b = await chromium.launch({ executablePath: CHROME, headless: true, args: browserArgs(mic) });
    try {
      const page = await b.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push(String(e)));
      await page.goto(base + '/live');
      await page.getByRole('button', { name: 'Start listening' }).click();
      await page.waitForFunction(() => document.querySelector('.conversation')?.textContent?.includes('HELLO THIS IS A TEST GA'), null, { timeout: 20000 });
      const latency = await page.getByTestId('latency').textContent();
      const ms = Number.parseInt(latency ?? '', 10);
      if (!(ms >= 0 && ms < 300)) throw new Error(`median latency ${latency} not under 300 ms`);
      // Send a reply: the line shows Sending / Receive muted (LA-5.1).
      await page.getByLabel(/Message/).fill('THANKS GA');
      await page.getByLabel(/Message/).press('Enter');
      await page.waitForFunction(() => /Sending|Receive muted/.test(document.querySelector('.signal')?.textContent ?? ''), null, { timeout: 5000 });
      await page.waitForFunction(() => document.querySelector('.conversation li.us')?.textContent?.includes('THANKS GA'), null, { timeout: 5000 });
      if (errs.length) throw new Error('page errors: ' + errs.join('; '));
      return `text decoded from fake mic; median latency ${latency}; reply shown as sending`;
    } finally {
      await b.close();
    }
  });

  await check('tty-sim', async () => {
    // No fake-media flags: any getUserMedia call would fail, proving VT-2 needs no microphone.
    const b = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
    try {
      const page = await b.newPage();
      let gum = 0;
      await page.exposeFunction('__gumCalled', () => gum++);
      await page.addInitScript(() => {
        const md = navigator.mediaDevices;
        if (md) md.getUserMedia = (...a) => (window.__gumCalled(), Promise.reject(new DOMException('blocked', 'NotAllowedError')));
      });
      await page.goto(base + '/tty');
      await page.getByRole('button', { name: 'Simulate incoming call' }).click();
      const want = ['APPOINTMENT ON FRIDAY GA', 'CAN I MOVE IT TO 3 PM? GA', 'GREAT THANK YOU. BYE SK'];
      for (const w of want) {
        await page.waitForFunction((x) => document.querySelector('.conversation')?.textContent?.includes(x), w, { timeout: 60000 });
      }
      await page.waitForFunction(() => document.body.textContent?.includes('Call ended (SK).'), null, { timeout: 30000 });
      const us = await page.locator('.conversation li.us').count();
      if (us < 3) throw new Error(`expected 3 replies, saw ${us}`);
      if (gum) throw new Error('getUserMedia was called during the simulated call');
      return '3 caller turns decoded, 3 replies sent, no microphone request';
    } finally {
      await b.close();
    }
  });

  // voice-mode VM-1, VM-2, VM-3, VM-6. Headless Chrome has no speech engines, so both are faked in the page:
  // this checks GhostLine's wiring (read aloud, pause rules, "go ahead" sends), not a real recogniser.
  await check('live-voice', async () => {
    const b = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
    try {
      const page = await b.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push(String(e)));
      await page.addInitScript(() => {
        const w = window;
        w.__spoken = [];
        w.__violations = 0;
        const voice = { name: 'Fake local', lang: 'en-US', localService: true, default: true };
        const synth = {
          speaking: false,
          getVoices: () => [voice],
          speak(u) {
            w.__spoken.push(u.text);
            setTimeout(() => u.onstart?.(), 10);
            setTimeout(() => u.onend?.(), 600);
          },
          cancel() {},
          addEventListener() {},
          removeEventListener() {},
        };
        Object.defineProperty(w, 'speechSynthesis', { value: synth, configurable: true });
        // The real utterance class rejects a fake voice object.
        w.SpeechSynthesisUtterance = class {
          constructor(text) {
            this.text = text;
          }
        };
        class FakeRec {
          static available = async () => 'available';
          running = false;
          start() {
            if (this.running) throw new DOMException('started', 'InvalidStateError');
            this.running = true;
            w.__rec = this;
          }
          abort() {
            this.running = false;
            setTimeout(() => this.onend?.(), 0);
          }
          emit(text) {
            this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: true })] });
          }
        }
        Object.defineProperty(w, 'SpeechRecognition', { value: FakeRec, configurable: true });
        // VM-3.1: the recogniser must never run while the line shows caller tones or our own sending.
        setInterval(() => {
          const state = document.querySelector('.signal')?.getAttribute('data-state');
          if (w.__rec?.running && (state === 'tone' || state === 'tx' || state === 'muted')) w.__violations++;
        }, 20);
      });
      await page.goto(base + '/live');
      await page.getByRole('button', { name: /Talk/ }).click();
      await page.getByRole('button', { name: 'Practice call' }).click();
      await page.waitForFunction(() => document.querySelector('.conversation')?.textContent?.includes('APPOINTMENT ON FRIDAY GA'), null, { timeout: 60000 });
      await page.waitForFunction(() => window.__spoken.some((s) => s.includes('my appointment on friday go ahead')), null, { timeout: 10000 });
      await page.waitForFunction(() => window.__rec?.running && /Listening for your voice/.test(document.querySelector('[data-testid=talk-status]')?.textContent ?? ''), null, { timeout: 10000 });
      await page.evaluate(() => window.__rec.emit('Hi Sam, this is the clinic. What can I do for you? Go ahead.'));
      await page.waitForFunction(() => document.querySelector('.conversation li.us')?.textContent?.toUpperCase().includes('WHAT CAN I DO FOR YOU? GA'), null, { timeout: 5000 });
      await page.waitForFunction(() => document.querySelector('.conversation')?.textContent?.includes('CAN I MOVE IT TO 3 PM? GA'), null, { timeout: 60000 });
      await page.waitForFunction(() => window.__spoken.some((s) => s.includes('can i move it to 3 pm? go ahead')), null, { timeout: 10000 });
      const violations = await page.evaluate(() => window.__violations);
      await page.getByRole('button', { name: 'Stop practice call' }).click();
      if (violations) throw new Error(`recogniser ran during tones ${violations} times (20 ms samples)`);
      if (errs.length) throw new Error('page errors: ' + errs.join('; '));
      return 'caller turns read aloud, spoken reply sent with GA, practice call continued, recogniser never ran during tones';
    } finally {
      await b.close();
    }
  });
  // Needs the bridge on :8787 with the mock provider (pnpm --filter @ghostline/bridge dev).
  await check('medium', async () => {
    const b = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
    try {
      const page = await b.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push(String(e)));
      await page.goto(base + '/medium');
      await page.getByText('Demo server: the AI provider is the offline').waitFor({ timeout: 10000 });
      await page.getByRole('button', { name: 'Answer as AI' }).click();
      // Wait until the disclosure is on the line. The simulated caller is scheduled after
      // txBusyUntil; clicking before the disclosure is queued (slow worklet load) makes the
      // caller overlap it, and the receive mute drops the turn.
      await page.waitForFunction(() => document.querySelector('.signal')?.getAttribute('data-state') === 'tx', null, { timeout: 15000 });
      await page.getByRole('button', { name: 'Simulate a garbled caller' }).click();
      const row = page.locator('.medium-row').nth(1);
      await row.getByText('CALL ME BACK AT 555-0142', { exact: false }).waitFor({ timeout: 40000 });
      const raw = await row.locator('[role=cell]').nth(0).textContent();
      if (raw?.includes('555-0142')) throw new Error(`raw text was not garbled: ${raw}`);
      await row.getByText(/first tone/).waitFor({ timeout: 20000 });
      const info = await row.locator('[role=cell]').nth(2).textContent();
      const secs = Number(info?.match(/first tone ([\d.]+) s/)?.[1]);
      if (!(secs > 0 && secs < 2.5)) throw new Error(`first tone after ${secs} s (LB-2 needs < 2.5 s): ${info}`);
      await row.getByText(/Done/).waitFor({ timeout: 40000 });
      const reply = (await row.locator('[role=cell] .mono').nth(1).textContent()) ?? '';
      if (!reply.endsWith(' GA') || reply.length > 140) throw new Error(`reply not a valid TTY turn: ${reply}`);
      // Emergency caller: guardrail fires in the browser.
      await page.getByRole('button', { name: 'Simulate an emergency call' }).click();
      await page.getByText('Conversation stopped: the emergency message was sent.').waitFor({ timeout: 60000 });
      if (errs.length) throw new Error('page errors: ' + errs.join('; '));
      return `raw "${raw?.trim()}" repaired; first tone ${secs.toFixed(2)} s after turn end (mock provider); emergency stopped the call`;
    } finally {
      await b.close();
    }
  });

  await check('medium-unavailable', async () => {
    const b = await chromium.launch({ executablePath: CHROME, headless: true });
    try {
      const page = await b.newPage();
      let posts = 0;
      await page.route('**/api/health', (r) => r.fulfill({ json: { enabled: false, provider: null } }));
      await page.route('**/api/medium', (r) => (posts++, r.abort()));
      await page.goto(base + '/medium');
      await page.getByRole('heading', { name: 'Medium mode is unavailable right now' }).waitFor({ timeout: 10000 });
      await page.getByRole('button', { name: 'Simulate a garbled caller' }).click();
      await page.waitForTimeout(9000);
      if (posts) throw new Error(`${posts} request(s) posted while unavailable`);
      const answerDisabled = await page.getByRole('button', { name: 'Answer as AI' }).isDisabled();
      if (!answerDisabled) throw new Error('Answer as AI is enabled while unavailable');
      return 'unavailable state shown; no text posted';
    } finally {
      await b.close();
    }
  });

  await check('lab', async () => {
    const b = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
    try {
      const page = await b.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push(String(e)));
      const t0 = Date.now();
      await page.goto(base + '/lab');
      await page.getByRole('img', { name: /CER vs SNR chart/ }).waitFor({ timeout: 5000 });
      const ms = Date.now() - t0;
      if (ms >= 2000) throw new Error(`chart visible after ${ms} ms (LP-3 needs < 2000)`);
      await page.getByRole('button', { name: 'Run and decode' }).click();
      await page.getByText(/Character error rate: /).waitFor({ timeout: 5000 });
      await page.getByRole('button', { name: /Play degraded audio/ }).click();
      await page.waitForFunction(() => /Strongest: (13|14|15|17|18|19)\d\d Hz/.test(document.querySelector('.spectrogram')?.textContent ?? ''), null, { timeout: 8000 });
      if (errs.length) throw new Error('page errors: ' + errs.join('; '));
      return `chart visible in ${ms} ms; simulator decoded; spectrogram saw the tones`;
    } finally {
      await b.close();
    }
  });

  await check('tty-375', async () => {
    const b = await chromium.launch({ executablePath: CHROME, headless: true });
    try {
      const page = await b.newPage({ viewport: { width: 375, height: 740 } });
      for (const path of ['/tty', '/live', '/decode', '/']) {
        await page.goto(base + path, { waitUntil: 'networkidle' });
        await page.waitForTimeout(300);
        const w = await page.evaluate(() => document.documentElement.scrollWidth);
        if (w > 375) throw new Error(`${path}: page is ${w}px wide at a 375px viewport`);
      }
      return 'no horizontal scroll on /tty, /live, /decode, / at 375 px';
    } finally {
      await b.close();
    }
  });
}
