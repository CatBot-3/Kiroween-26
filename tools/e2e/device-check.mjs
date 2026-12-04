// Browser checks for the 3D TTY at /device (tty-3d): clicking 3D parts, typing, the simulated
// call, tour mode and the 375 px layout. Needs a running dev server or preview build.
//   node tools/e2e/device-check.mjs [baseUrl] [check names...]
// Uses the locally installed Chrome or Edge through playwright-core (CHROME_PATH overrides).
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:5174';
const only = new Set(process.argv.slice(3));
const CHROME = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
].find((p) => p && existsSync(p));
if (!CHROME) throw new Error('No Chrome or Edge found; set CHROME_PATH.');

const results = [];
const check = async (name, fn) => {
  if (only.size && !only.has(name)) return;
  const t = Date.now();
  try {
    const note = await fn();
    results.push({ name, ok: true, ms: Date.now() - t, note });
  } catch (e) {
    results.push({ name, ok: false, ms: Date.now() - t, note: e instanceof Error ? e.message : String(e) });
  }
};
// No fake-media flags: a getUserMedia call would fail, which proves the 3D page needs no microphone.
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const errors = [];
const newPage = async (viewport = { width: 1280, height: 900 }) => {
  const p = await browser.newPage({ viewport });
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return p;
};
const paperText = (p) => p.evaluate(() => document.querySelector('ol[aria-label=Paper]')?.textContent ?? '');
/** Click the centre of a 3D object on screen. */
const clickObject = async (p, which) => {
  const pt = await p.evaluate((which) => {
    const s = window.__tty3d;
    const o = which.startsWith('key:') ? s.model.keys.get(which.slice(4)).mesh : s.model[which];
    const v = o.getWorldPosition(o.position.clone());
    if (which.startsWith('key:')) v.y += 4;
    const r = s.renderer.domElement.getBoundingClientRect();
    const q = s.project(v);
    return { x: r.left + q.x, y: r.top + q.y };
  }, which);
  await p.mouse.click(pt.x, pt.y);
};

await check('device-interact', async () => {
  const p = await newPage();
  await p.goto(`${base}/device?debug`, { waitUntil: 'load' });
  await p.waitForFunction(() => !!window.__tty3d, null, { timeout: 20000 });
  await p.evaluate(() => window.__tty3d.flyTo({ pos: [0, 330, 330], target: [0, 30, 40] }, 0));
  await p.waitForTimeout(500);
  // The rocker turns the TTY on.
  await clickObject(p, 'rocker');
  await p.getByRole('button', { name: 'Turn off' }).waitFor({ timeout: 3000 });
  // Clicking a 3D key sends it; Shift latches for one key.
  await clickObject(p, 'key:H');
  await clickObject(p, 'key:I');
  // Typing while the 3D view has focus sends tones too.
  await p.getByRole('group', { name: /3D model of a desk TTY/ }).focus();
  await p.keyboard.type(' 2 GA');
  await clickObject(p, 'key:LSHIFT');
  await clickObject(p, 'key:.');
  await p.waitForFunction(() => /hi 2 ga\?/i.test(document.querySelector('ol[aria-label=Paper]')?.textContent ?? ''), null, { timeout: 15000 });
  // Device sounds played (synthesized buffers on their own AudioContext).
  const snd = await p.evaluate(() => ({ played: window.__ttySounds.played, state: window.__ttySounds.state }));
  if (snd.played < 10 || snd.state !== 'running') throw new Error(`device sounds: ${JSON.stringify(snd)}`);
  // Backspace explains itself and sends nothing.
  await clickObject(p, 'key:BKSP');
  await p.getByText('Baudot has no backspace').waitFor({ timeout: 3000 });
  const t = await paperText(p);
  await p.close();
  return `typed on the 3D keys and keyboard: ${JSON.stringify(t.replace(/You \(printed in lowercase\)/, ''))}; ${snd.played} sounds played`;
});

await check('device-call', async () => {
  const p = await newPage();
  await p.goto(`${base}/device?debug`, { waitUntil: 'load' });
  await p.waitForFunction(() => !!window.__tty3d, null, { timeout: 20000 });
  // Record what the model and the text status show while the call runs (T3-6.4, T3-6.5, T3-2.1).
  await p.evaluate(() => {
    const seen = { ringLamp: false, signalLamp: false, tonesInText: false, sendingText: false, handsetInCups: false, rxWave: false, txWave: false };
    window.__seen = seen;
    const tick = () => {
      const s = window.__tty3d;
      if (!s) return;
      const m = s.model;
      if (m.lamps.ring.emissiveIntensity > 0) seen.ringLamp = true;
      if (m.lamps.signal.emissiveIntensity > 0) seen.signalLamp = true;
      if (m.waves.rx.some((w) => w.visible)) seen.rxWave = true;
      if (m.waves.tx.some((w) => w.visible)) seen.txWave = true;
      if (s.handsetAt === 'cups' && document.querySelector('.light.tone.on')) seen.handsetInCups = true;
      if (document.querySelector('.light.tone.on')) seen.tonesInText = true;
      if (document.querySelector('.light.tx.on')) seen.sendingText = true;
    };
    setInterval(tick, 50);
  });
  await p.getByRole('button', { name: 'Simulate incoming call' }).click();
  await p.getByText('Ringing on').waitFor({ timeout: 3000 });
  const want = ['APPOINTMENT ON FRIDAY GA', 'hi sam this is the clinic', 'CAN I MOVE IT TO 3 PM? GA', 'yes 3 pm friday is booked ga', 'GREAT THANK YOU. BYE SK', 'bye sk'];
  for (const w of want) {
    try {
      await p.waitForFunction((w) => (document.querySelector('ol[aria-label=Paper]')?.textContent ?? '').includes(w), w, { timeout: 60000 });
    } catch {
      const status = await p.evaluate(() => document.querySelector('[role=status]')?.textContent);
      throw new Error(`waiting for "${w}"; status "${status}"; paper ${JSON.stringify(await paperText(p))}`);
    }
  }
  await p.waitForFunction(() => /handset is back/.test(document.querySelector('[role=status]')?.textContent ?? ''), null, { timeout: 30000 });
  const end = await p.evaluate(() => ({ seen: window.__seen, handset: window.__tty3d.handsetAt }));
  await p.close();
  const missing = Object.entries(end.seen).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) throw new Error(`never seen during the call: ${missing.join(', ')}`);
  if (end.handset !== 'phone') throw new Error(`handset ended at ${end.handset}`);
  return 'rang (flasher lit), handset to the cups, six turns printed (caller in capitals, reply in lowercase), signal light and both cup rings shown, handset returned';
});

await check('device-tour', async () => {
  const p = await newPage({ width: 1280, height: 720 });
  await p.goto(`${base}/device?tour=1`, { waitUntil: 'load' });
  await p.waitForSelector('.device3d canvas');
  const chrome = await p.evaluate(() => getComputedStyle(document.querySelector('.site-header')).display);
  if (chrome !== 'none') throw new Error('site header is visible in tour mode');
  await p.waitForFunction(() => /rings/.test(document.querySelector('.device-caption')?.textContent ?? ''), null, { timeout: 15000 });
  await p.waitForFunction(() => /display/.test(document.querySelector('.device-caption')?.textContent ?? ''), null, { timeout: 30000 });
  await p.close();
  return 'kiosk layout, captions follow the call';
});

await check('device-reduced-motion', async () => {
  const p = await newPage();
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.goto(`${base}/device?debug`, { waitUntil: 'load' });
  await p.waitForFunction(() => !!window.__tty3d, null, { timeout: 20000 });
  await p.getByRole('group', { name: 'Views' }).getByRole('button', { name: 'Back' }).click();
  await p.waitForTimeout(60);
  const z = await p.evaluate(() => window.__tty3d.camera.position.z);
  if (z > -500) throw new Error(`camera did not jump to the back view (z = ${z})`);
  await p.getByRole('button', { name: 'Simulate incoming call' }).click();
  await p.waitForFunction(() => window.__tty3d.handsetAt === 'cups', null, { timeout: 6000 });
  // While tones come in, the receive ring over the cup is one steady ring, not a pulse.
  await p.waitForFunction(() => window.__tty3d.model.waves.rx.some((w) => w.visible), null, { timeout: 15000 });
  const rings = [];
  for (let i = 0; i < 8; i++) {
    rings.push(await p.evaluate(() => window.__tty3d.model.waves.rx.map((w) => (w.visible ? `${w.scale.x.toFixed(3)}/${w.material.opacity.toFixed(2)}` : '-')).join(' ')));
    await p.waitForTimeout(60);
  }
  if (new Set(rings).size !== 1) throw new Error(`receive ring changes with reduced motion: ${rings.join(' | ')}`);
  await p.getByRole('button', { name: 'Stop simulated call' }).click();
  await p.close();
  return 'view buttons jump; handset moves without animation; receive ring steady';
});

await check('device-375', async () => {
  const p = await newPage({ width: 375, height: 740 });
  await p.goto(`${base}/device`, { waitUntil: 'load' });
  await p.waitForSelector('.device3d canvas');
  await p.waitForTimeout(500);
  const w = await p.evaluate(() => document.documentElement.scrollWidth);
  await p.close();
  if (w > 375) throw new Error(`scrollWidth ${w} > 375`);
  return 'no horizontal scroll at 375 px';
});

await browser.close();
if (errors.length) results.push({ name: 'console-errors', ok: false, note: errors.join(' | ') });
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ms !== undefined ? ` (${r.ms} ms)` : ''}  ${r.note ?? ''}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
