// Visual review of the 3D TTY (tty-3d T3-5): renders the model from every side and writes PNGs.
//   node tools/e2e/device-shots.mjs [baseUrl] [outDir] [--isolate] [--only=name,name] [--cups]
//   node tools/e2e/device-shots.mjs [baseUrl] [outDir] --tour-video
// --isolate hides the telephone, handset and cord to see the TTY body alone.
// --cups puts the handset in the cups; default is on the phone.
// --home writes the home page's stills for browsers without WebGL (site-flow SF-3.6) to
// apps/web/public/home/ (or outDir).
// --tour-video records /device?tour (T3-7) as a silent 1920x1080 WebM, tour.webm. Sound is not
// recorded: capture the screen for that. Playwright needs its ffmpeg (PLAYWRIGHT_BROWSERS_PATH).
// Uses the locally installed Chrome or Edge through playwright-core (CHROME_PATH overrides).
import { chromium } from 'playwright-core';
import { mkdirSync, existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')).map((a) => a.split('=')[0]));
const only = (args.find((a) => a.startsWith('--only=')) ?? '').slice(7).split(',').filter(Boolean);
const [base = 'http://localhost:5174', outDir = 'build/device-shots'] = args.filter((a) => !a.startsWith('--'));
const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
].filter(Boolean);
const CHROME = CANDIDATES.find((p) => existsSync(p));
if (!CHROME) throw new Error('No Chrome or Edge found; set CHROME_PATH.');
mkdirSync(outDir, { recursive: true });

const SHOTS = {
  hero: { pos: [60, 400, 560], target: [-150, 30, 0] },
  front: { pos: [0, 45, 900], target: [0, 45, 0] },
  'front-high': { pos: [0, 260, 560], target: [0, 40, 0] },
  back: { pos: [0, 45, -900], target: [0, 45, 0] },
  'back-high': { pos: [40, 260, -560], target: [0, 40, 0] },
  left: { pos: [-900, 60, 0], target: [0, 40, 0] },
  right: { pos: [900, 60, 0], target: [0, 40, 0] },
  top: { pos: [-150, 1150, 0.1], target: [-150, 0, 0] },
  underside: { pos: [-150, -900, 0.1], target: [-150, 0, 0] },
  'three-quarter-back-left': { pos: [-520, 300, -480], target: [-120, 40, 0] },
  'cups-close': { pos: [170, 250, 110], target: [0, 70, -67] },
  'display-close': { pos: [20, 150, 250], target: [5, 44, 0] },
  'printer-close': { pos: [80, 200, 170], target: [0, 85, -35] },
  'keys-low': { pos: [300, 40, 260], target: [0, 30, 60] },
  'cord-close': { pos: [-180, 140, 260], target: [-170, 40, -30] },
  'phone-close': { pos: [-200, 330, 430], target: [-300, 40, 0] },
  'side-grazing': { pos: [-700, 22, 30], target: [0, 30, 0] },
};

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });

if (flags.has('--tour-video')) {
  const size = { width: 1920, height: 1080 };
  const ctx = await browser.newContext({ viewport: size, recordVideo: { dir: outDir, size } });
  const p = await ctx.newPage();
  await p.goto(`${base}/device?tour`, { waitUntil: 'load' });
  // The tour ends on the outro caption, after the call (about 80 s).
  await p.waitForFunction(() => /from your browser/.test(document.querySelector('.device-caption')?.textContent ?? ''), null, { timeout: 240000 });
  await p.waitForTimeout(4000);
  const video = p.video();
  await ctx.close();
  const file = join(outDir, 'tour.webm');
  renameSync(await video.path(), file);
  console.log(file);
  await browser.close();
  process.exit(0);
}
if (flags.has('--home')) {
  // site-flow SF-3.6: stills of the home page's poses for browsers without WebGL, written as WebP
  // with transparency to apps/web/public/home/ (or outDir if given). The page draws one pose
  // filling the window (/?shot=<pose>); the canvas is read right after a render.
  const dir = args.filter((x) => !x.startsWith('--'))[1] ?? 'apps/web/public/home';
  mkdirSync(dir, { recursive: true });
  const { writeFileSync } = await import('node:fs');
  for (const pose of ['hero', 'cups', 'project', 'try']) {
    const p = await browser.newPage({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 1 });
    await p.goto(`${base}/?shot=${pose}&debug`, { waitUntil: 'load' });
    await p.waitForFunction(() => !!window.__homeStage, null, { timeout: 20000 });
    await p.waitForTimeout(1200);
    const url = await p.evaluate(() => {
      const s = window.__homeStage;
      s.renderNow();
      return s.renderer.domElement.toDataURL('image/webp', 0.86);
    });
    const file = join(dir, `${pose}.webp`);
    writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
    console.log(file);
    await p.close();
  }
  await browser.close();
  process.exit(0);
}
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(`${base}/device?debug`, { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__tty3d, null, { timeout: 20000 });
await page.evaluate(({ isolate, cups }) => {
  const s = window.__tty3d;
  const m = s.model;
  if (isolate) {
    m.phone.visible = false;
    m.handset.visible = false;
    m.parts.cord.visible = false;
  }
  if (cups) s.moveHandset('cups', 0);
  s.setVisual({ powered: true, display: 'HELLO THIS IS SAM GA', paper: [
    { who: 'them', text: 'HELLO THIS IS SAM' }, { who: 'them', text: 'CALLING ABOUT MY' }, { who: 'them', text: 'APPOINTMENT ON FRIDAY GA' },
    { who: 'us', text: 'hi sam this is the' }, { who: 'us', text: 'clinic. what can i do' }, { who: 'us', text: 'for you ga' },
  ] });
  // Make the canvas fill the window for clean frames.
  const el = document.querySelector('.device3d');
  Object.assign(el.style, { position: 'fixed', inset: '0', zIndex: '999', maxHeight: 'none', aspectRatio: 'auto', borderRadius: '0', border: '0' });
  document.querySelectorAll('.device3d-label').forEach((l) => (l.style.visibility = 'hidden'));
}, { isolate: flags.has('--isolate'), cups: flags.has('--cups') });
await page.waitForTimeout(2500);
const suffix = flags.has('--isolate') ? '-isolated' : flags.has('--cups') ? '-cups' : '';
for (const [name, shot] of Object.entries(SHOTS)) {
  if (only.length && !only.includes(name)) continue;
  await page.evaluate((s) => window.__tty3d.flyTo(s, 0), shot);
  await page.waitForTimeout(400);
  const file = join(outDir, `${name}${suffix}.png`);
  await page.screenshot({ path: file });
  console.log(file);
}
const gl = await page.evaluate(() => {
  const c = document.querySelector('.device3d canvas');
  const g = c.getContext('webgl2');
  const d = g && g.getExtension('WEBGL_debug_renderer_info');
  return d ? g.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'unknown';
});
console.log('renderer:', gl);
if (errors.length) console.log('page errors:\n' + errors.join('\n'));
await browser.close();
