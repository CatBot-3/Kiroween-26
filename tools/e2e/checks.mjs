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
