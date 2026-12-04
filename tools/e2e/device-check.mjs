// Browser checks for the 3D TTY at /device (tty-3d): clicking 3D parts, typing, the simulated
// call, tour mode (also with reduced motion), reduced motion, a 375 px touch screen, Calibrate
// from the keyboard, three.js loading only on /device, and the page without WebGL.
// Needs a running dev server or preview build.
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

await check('device-tour-reduced-motion', async () => {
  const p = await newPage({ width: 1280, height: 720 });
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.goto(`${base}/device?tour=1&debug`, { waitUntil: 'load' });
  await p.waitForFunction(() => !!window.__tty3d, null, { timeout: 20000 });
  const cam = () => p.evaluate(() => window.__tty3d.camera.position.toArray().map((v) => v.toFixed(2)).join(','));
  // Without reduced motion the intro drifts for 6 s; with it the camera holds still.
  await p.waitForTimeout(300);
  const a = await cam();
  await p.waitForTimeout(400);
  const b = await cam();
  if (a !== b) throw new Error(`camera moves during the intro: ${a} -> ${b}`);
  await p.waitForFunction(() => /rings/.test(document.querySelector('.device-caption')?.textContent ?? ''), null, { timeout: 15000 });
  await p.waitForTimeout(100);
  const c = await cam();
  await p.waitForTimeout(400);
  const d = await cam();
  await p.close();
  if (c === a) throw new Error('the ring shot did not cut to a new camera position');
  if (c !== d) throw new Error(`camera moves after the cut: ${c} -> ${d}`);
  return 'intro holds still, the ring shot is a cut';
});

await check('device-reduced-motion', async () => {
  const p = await newPage();
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.goto(`${base}/device?debug`, { waitUntil: 'load' });
  await p.waitForFunction(() => !!window.__tty3d, null, { timeout: 20000 });
  // Decision 32: Calibrate is the only view button, so a part button moves the camera away first.
  await p.waitForTimeout(400);
  const cam = () => p.evaluate(() => window.__tty3d.camera.position.toArray().map((v) => v.toFixed(1)).join(','));
  const start = await cam();
  await p.getByRole('button', { name: 'Show the back panel' }).click();
  await p.waitForTimeout(60);
  const z = await p.evaluate(() => window.__tty3d.camera.position.z);
  if (z > -200) throw new Error(`camera did not jump to the back panel (z = ${z})`);
  await p.getByRole('group', { name: 'Views' }).getByRole('button', { name: 'Calibrate' }).click();
  await p.waitForTimeout(60);
  if ((await cam()) !== start) throw new Error(`Calibrate did not jump back to the opening view: ${start} -> ${await cam()}`);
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
  return 'part button and Calibrate jump; handset moves without animation; receive ring steady';
});

await check('device-375', async () => {
  const p = await browser.newPage({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await p.goto(`${base}/device?debug`, { waitUntil: 'load' });
  await p.waitForFunction(() => !!window.__tty3d, null, { timeout: 20000 });
  await p.waitForTimeout(500);
  const r = await p.evaluate(() => {
    const s = window.__tty3d;
    const V = s.camera.position.constructor;
    const rect = s.renderer.domElement.getBoundingClientRect();
    // Corners of the TTY (254 x 241 mm, 76 mm high) and of the telephone to its left.
    const corners = [[127, 0, 120.5], [127, 76, -120.5], [-127, 0, 120.5], [-127, 76, -120.5], [-430, 0, 95], [-430, 54, -115]];
    const outside = corners.filter(([x, y, z]) => {
      const q = s.project(new V(x, y, z));
      return q.x < 0 || q.x > rect.width || q.y < 0 || q.y > rect.height;
    });
    const labels = [...document.querySelectorAll('.device3d-label')].filter((l) => l.style.display !== 'none').length;
    return { scrollWidth: document.documentElement.scrollWidth, outside, labels };
  });
  if (r.scrollWidth > 375) throw new Error(`scrollWidth ${r.scrollWidth} > 375`);
  if (r.outside.length) throw new Error(`hero view crops the devices at ${JSON.stringify(r.outside)}`);
  if (r.labels) throw new Error(`${r.labels} part labels shown by default on a phone`);
  // A tap on a 3D key types it.
  await p.getByRole('button', { name: 'Turn on' }).tap();
  // On a phone the 3D view starts below the fold.
  await p.locator('.device3d').scrollIntoViewIfNeeded();
  await p.waitForTimeout(300);
  const pt = await p.evaluate(() => {
    const s = window.__tty3d;
    const V = s.camera.position.constructor;
    const v = s.model.keys.get('H').mesh.getWorldPosition(new V());
    const rect = s.renderer.domElement.getBoundingClientRect();
    const q = s.project(v);
    return { x: rect.left + q.x, y: rect.top + q.y };
  });
  await p.touchscreen.tap(pt.x, pt.y);
  await p.waitForFunction(() => /h/.test(document.querySelector('ol[aria-label=Paper]')?.textContent ?? ''), null, { timeout: 5000 });
  await p.close();
  return 'no horizontal scroll at 375 px; TTY and telephone fully in view; labels off by default; tapping a 3D key types it';
});

await check('device-calibrate-keyboard', async () => {
  // Decision 32: one view button, Calibrate, and no handset button.
  const p = await newPage();
  await p.goto(`${base}/device?debug`, { waitUntil: 'load' });
  await p.waitForFunction(() => !!window.__tty3d, null, { timeout: 20000 });
  const views = p.getByRole('group', { name: 'Views' }).getByRole('button');
  const names = await views.allTextContents();
  if (JSON.stringify(names) !== JSON.stringify(['Calibrate', 'Labels'])) throw new Error(`view buttons ${JSON.stringify(names)}`);
  if (await p.getByRole('button', { name: /handset (in|on)/ }).count()) throw new Error('a handset button is still shown');
  await p.waitForTimeout(400);
  const cam = () => p.evaluate(() => window.__tty3d.camera.position.toArray().map((v) => v.toFixed(1)).join(','));
  const start = await cam();
  // Turn the view with the arrow keys while the model has focus, then Calibrate from the keyboard.
  await p.locator('.device3d').first().focus();
  for (let i = 0; i < 6; i++) await p.keyboard.press('ArrowLeft');
  await p.waitForTimeout(800);
  if ((await cam()) === start) throw new Error('arrow keys did not turn the view');
  await p.getByRole('button', { name: 'Calibrate' }).focus();
  await p.keyboard.press('Enter');
  const back = await p
    .waitForFunction((s) => window.__tty3d.camera.position.toArray().map((v) => v.toFixed(1)).join(',') === s, start, { timeout: 5000 })
    .then(() => true, () => false);
  if (!back) throw new Error(`Calibrate did not return to the opening view: ${start} -> ${await cam()}`);
  await p.close();
  return 'only Calibrate and Labels in Views; no handset button; Calibrate from the keyboard returns to the opening view';
});
await check('device-lazy', async () => {
  // three.js sets window.__THREE__ when it loads. /medium is left out: it calls the bridge.
  // Since the T3-4.2 amendment (decision 26) the home page loads three.js after its hero, so the
  // walk starts from /decode; site-flow's home-lazy checks the home page.
  const p = await newPage();
  await p.goto(`${base}/decode`, { waitUntil: 'load' });
  if (await p.evaluate(() => '__THREE__' in window)) throw new Error('three.js loaded on /decode');
  const nav = p.getByRole('navigation', { name: 'Main' });
  const visited = ['/decode'];
  // site-polish SP-1.1: the bar's links were renamed (Decode -> Decode a recording, Live -> Answer a
  // call, TTY -> Virtual TTY) and three of them moved into its More menu, which is opened first.
  const MORE = new Set(['Decode a recording', 'Virtual TTY', 'Lab']);
  const open = async (name) => {
    if (MORE.has(name)) await nav.getByRole('button', { name: 'More' }).click();
    await nav.getByRole('link', { name, exact: true }).click();
  };
  for (const name of ['Decode a recording', 'Answer a call', 'Virtual TTY', 'Lab']) {
    await open(name);
    await p.waitForTimeout(800);
    visited.push(new URL(p.url()).pathname);
    if (await p.evaluate(() => '__THREE__' in window)) throw new Error(`three.js loaded on ${p.url()}`);
  }
  await open('Virtual TTY');
  await p.getByRole('link', { name: 'See one in 3D' }).click();
  await p.waitForSelector('.device3d canvas', { timeout: 20000 });
  const rev = await p.evaluate(() => window.__THREE__);
  await p.close();
  if (!rev) throw new Error('three.js not reported on /device');
  return `three.js r${rev} not loaded on ${visited.join(', ')}; loaded after the /tty link to /device`;
});

await check('device-nowebgl', async () => {
  const b = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--disable-3d-apis', '--disable-webgl'] });
  try {
    const p = await b.newPage();
    p.on('pageerror', (e) => errors.push(String(e)));
    p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await p.goto(`${base}/device`, { waitUntil: 'load' });
    await p.getByText('needs WebGL').waitFor({ timeout: 15000 });
    if (await p.locator('.device3d canvas').count()) throw new Error('a 3D canvas was created without WebGL');
    await p.getByText('Thermal paper, 58 mm wide').waitFor({ timeout: 2000 });
    if (await p.getByRole('checkbox', { name: /type the replies/ }).count()) throw new Error('manual replies offered with no keyboard');
    await p.getByRole('button', { name: 'Simulate incoming call' }).click();
    await p.getByText('Ringing on').waitFor({ timeout: 3000 });
    for (const w of ['APPOINTMENT ON FRIDAY GA', 'hi sam this is the clinic']) {
      await p.waitForFunction((w) => (document.querySelector('ol[aria-label=Paper]')?.textContent ?? '').includes(w), w, { timeout: 60000 });
    }
    await p.getByRole('button', { name: 'Stop simulated call' }).click();
    return 'text guide shown, no canvas, simulated call rang and printed the caller and the reply';
  } finally {
    await b.close();
  }
});

await browser.close();
if (errors.length) results.push({ name: 'console-errors', ok: false, note: errors.join(' | ') });
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ms !== undefined ? ` (${r.ms} ms)` : ''}  ${r.note ?? ''}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
