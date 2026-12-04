// Browser check `medium-booking` (llm-bridge LB-12, task 18.4): "Simulate a booking call" on /medium
// against the bridge with the mock provider. The offer of open times, the read-back, the slot not
// booked before Y, exactly one booking after Y in the Clinic calendar (simulated) panel, and Reset calendar.
//
//   PORT=8791 pnpm bridge
//   BRIDGE_ORIGIN=http://localhost:8791 pnpm --filter @ghostline/web preview --port 4177 --strictPort
//   node tools/e2e/booking-check.mjs http://localhost:4177
//
// Also usable from a smoke runner: `await bookingChecks({ check, base, CHROME, chromium })`.
import { fileURLToPath } from 'node:url';
const READ_BACK = /BOOK ((?:MON|TUE|WED|THU|FRI) \d{1,2}(?::30)?[AP]M) FOR SAM LEE: COUGH\. TYPE Y TO BOOK OR N GA/;
export default async function bookingChecks({ check, base, CHROME, chromium }) {
  await check('medium-booking', async () => {
    const b = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
    try {
      const page = await b.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push(String(e)));
      await page.goto(base + '/medium');
      await page.getByText('Demo server: the AI provider is the offline').waitFor({ timeout: 10000 });
      const t0 = Date.now();
      await page.getByRole('button', { name: 'Simulate a booking call' }).click();
      // The button switches to Auto-attendant mode, where the calendar panel and the clinic profile show.
      await page.getByRole('heading', { name: 'Clinic calendar (simulated)' }).waitFor({ timeout: 10000 });
      const profile = await page.getByLabel(/Organization profile/).inputValue();
      if (!profile.startsWith('Riverside Community Clinic')) throw new Error(`default profile is not the clinic: ${profile.slice(0, 40)}`);
      // LB-12.7: the request gets at most three open times in one valid turn.
      const first = page.locator('.medium-row').nth(1);
      await first.getByText('OPEN TIMES:', { exact: false }).waitFor({ timeout: 60000 });
      const rawFirst = (await first.locator('[role=cell]').nth(0).textContent()) ?? '';
      if (!rawFirst.includes('SEE THE DOCTOR')) throw new Error(`request turn not decoded: ${rawFirst}`);
      await first.getByText(/Done/).waitFor({ timeout: 40000 });
      const offer = (await first.locator('[role=cell] .mono').nth(1).textContent()) ?? '';
      const offered = offer.match(/(?:MON|TUE|WED|THU|FRI) \d{1,2}(?::30)?[AP]M/g) ?? [];
      if (!offer.endsWith(' GA') || offer.length > 140 || offered.length < 1 || offered.length > 3) throw new Error(`offer not a valid turn with 1 to 3 times: ${offer}`);
      // LB-12.2: the read-back, built in the browser; nothing booked yet.
      const req = page.locator('.medium-row', { hasText: READ_BACK });
      await req.waitFor({ timeout: 60000 });
      const replyText = (await req.locator('[role=cell] .mono').nth(1).textContent()) ?? '';
      const slot = replyText.match(READ_BACK)?.[1];
      if (!slot || slot !== offered[0]) throw new Error(`read-back slot ${slot} is not the first offered time ${offered[0]}`);
      if (!(await page.getByTestId('booking-status').textContent())?.includes('Nothing has been booked')) throw new Error('no pending status after the read-back');
      const cell = page.locator(`.clinic-calendar td[data-slot="${slot}"]`);
      const held = (await cell.textContent()) ?? '';
      if (!held.includes('not booked') || held.includes('Booked for')) throw new Error(`slot shown as "${held}" before Y`);
      if (await page.getByTestId('booking-list').count()) throw new Error('booked before Y');
      // LB-12.3: Y books, and the calendar says so in words.
      await page.locator('.medium-row', { hasText: `BOOKED ${slot} FOR SAM LEE GA` }).waitFor({ timeout: 45000 });
      const bookedMs = Date.now() - t0;
      await cell.getByText('✓ Booked for SAM LEE: COUGH').waitFor({ timeout: 5000 });
      await page.getByTestId('booking-status').getByText(`Booked ${slot} for SAM LEE`).waitFor({ timeout: 5000 });
      // LB-12.6: exactly one booking, also a while later.
      await page.waitForTimeout(5000);
      const items = await page.getByTestId('booking-list').locator('li').count();
      if (items !== 1) throw new Error(`${items} bookings, expected 1`);
      // LB-12.1: Reset calendar opens the slot again.
      await page.getByRole('button', { name: 'Reset calendar' }).click();
      await cell.getByText('Open', { exact: true }).waitFor({ timeout: 5000 });
      if (await page.getByTestId('booking-list').count()) throw new Error('bookings still listed after Reset calendar');
      if (errs.length) throw new Error('page errors: ' + errs.join('; '));
      return `offered ${offered.join(', ')}; read-back for ${slot}; booked once after Y, ${(bookedMs / 1000).toFixed(1)} s after the button; reset opened it again`;
    } finally {
      await b.close();
    }
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { chromium } = await import('playwright-core');
  const base = process.argv[2] ?? 'http://localhost:4177';
  const CHROME = process.env.CHROME_PATH ?? (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome');
  const results = [];
  await bookingChecks({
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
