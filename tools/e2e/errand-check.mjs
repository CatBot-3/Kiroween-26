// Browser check `medium-errand` (llm-bridge LB-11, task 17.4): "Simulate an errand call" on /medium
// against the bridge with the mock provider. The read-back, Y, exactly one delivery to the
// Simulated recipient panel, and a reply sent back to the caller.
//
//   PORT=8788 pnpm bridge
//   BRIDGE_ORIGIN=http://localhost:8788 pnpm --filter @ghostline/web preview --port 4175 --strictPort
//   node tools/e2e/errand-check.mjs http://localhost:4175
//
// Also usable from smoke.mjs: `await errandChecks({ check, base, CHROME, chromium })`.
import { fileURLToPath } from 'node:url';

const READ_BACK = 'MESSAGE TO ANNA: I WILL BE LATE FOR DINNER. TYPE Y TO SEND OR N GA';

export default async function errandChecks({ check, base, CHROME, chromium }) {
  await check('medium-errand', async () => {
    const b = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
    try {
      const page = await b.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push(String(e)));
      await page.goto(base + '/medium');
      await page.getByText('Demo server: the AI provider is the offline').waitFor({ timeout: 10000 });
      const t0 = Date.now();
      await page.getByRole('button', { name: 'Simulate an errand call' }).click();
      // LB-11.1: the read-back, built in the browser, as the AI's reply to the request turn.
      const req = page.locator('.medium-row', { hasText: READ_BACK });
      await req.waitFor({ timeout: 60000 });
      const raw = (await req.locator('[role=cell]').nth(0).textContent()) ?? '';
      if (!raw.includes('TELL ANNA')) throw new Error(`request turn not decoded: ${raw}`);
      if (!(await page.getByTestId('errand-status').textContent())?.includes('Nothing has been sent')) throw new Error('no pending status after the read-back');
      if (await page.getByTestId('recipient-inbox').count()) throw new Error('delivered before Y');
      // LB-11.2 and LB-11.5: Y delivers to the simulated recipient.
      const inbox = page.getByTestId('recipient-inbox');
      await inbox.getByText('I WILL BE LATE FOR DINNER').waitFor({ timeout: 45000 });
      const deliveredMs = Date.now() - t0;
      await page.locator('.medium-row', { hasText: 'SENT TO ANNA GA' }).waitFor({ timeout: 20000 });
      await page.getByTestId('errand-status').getByText('Sent to ANNA').waitFor({ timeout: 5000 });
      // LB-11.7: exactly one delivery, also a while later.
      await page.waitForTimeout(5000);
      const items = await inbox.locator('li').count();
      if (items !== 1) throw new Error(`${items} deliveries, expected 1`);
      // LB-11.5: a reply typed as ANNA goes back to the caller as MESSAGE FROM ANNA.
      await page.getByLabel('Reply as ANNA').fill('ok see you soon');
      await page.getByRole('button', { name: 'Send reply to caller' }).click();
      await page.getByTestId('replies-sent').getByText('MESSAGE FROM ANNA: OK SEE YOU SOON GA').waitFor({ timeout: 15000 });
      await page.waitForFunction(() => document.querySelector('.signal')?.getAttribute('data-state') === 'tx', null, { timeout: 15000 });
      if (errs.length) throw new Error('page errors: ' + errs.join('; '));
      return `read-back shown; delivered once after Y, ${(deliveredMs / 1000).toFixed(1)} s after the button; reply sent as MESSAGE FROM ANNA`;
    } finally {
      await b.close();
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { chromium } = await import('playwright-core');
  const base = process.argv[2] ?? 'http://localhost:4175';
  const CHROME = process.env.CHROME_PATH ?? (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome');
  const results = [];
  await errandChecks({
    base,
    CHROME,
    chromium,
    check: async (name, fn) => {
      const t = Date.now();
      try {
        const note = await fn();
        results.push({ name, ok: true, ms: Date.now() - t, note });
      } catch (e) {
        results.push({ name, ok: false, ms: Date.now() - t, note: e instanceof Error ? e.message : String(e) });
      }
    },
  });
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name} (${r.ms} ms)${r.note ? ': ' + r.note : ''}`);
  process.exit(results.every((r) => r.ok) ? 0 : 1);
}
