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
}
