// Screenshots for review (site-flow task 8): the home page at scroll points, and every page.
//   node tools/e2e/home-shots.mjs [baseUrl] [outDir] [--width=1280] [--height=800] [--at=0,0.25,...] [--pages] [--reduced]
// --at takes scroll points as fractions of the page height minus one viewport (0 = top, 1 = bottom),
// or anchors: hero, tty, phone, cups, leave, project, try (the anchor at the middle of the window).
// --pages also shoots every route, full page, at 375 px and 1280 px.
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) ?? `=${d}`).split('=').slice(1).join('=');
const flags = new Set(args.filter((a) => a.startsWith('--')).map((a) => a.split('=')[0]));
const [base = 'http://localhost:4173', outDir = 'build/home-shots'] = args.filter((a) => !a.startsWith('--'));
const W = Number(opt('width', 1280));
const H = Number(opt('height', 800));
const at = opt('at', '0,0.15,0.3,0.5,0.75,1').split(',');
const CHROME = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find((p) => p && existsSync(p));
if (!CHROME) throw new Error('No Chrome found; set CHROME_PATH.');
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, reducedMotion: flags.has('--reduced') ? 'reduce' : 'no-preference', isMobile: W < 600, hasTouch: W < 600 });
const p = await ctx.newPage();
await p.goto(`${base}/`, { waitUntil: 'networkidle' });
await p.waitForSelector('.stage canvas', { timeout: 20000 }).catch(() => {});
await p.waitForTimeout(800);
const tag = `${W}${flags.has('--reduced') ? '-reduced' : ''}`;
for (const a of at) {
  const y = await p.evaluate((a) => {
    const max = document.documentElement.scrollHeight - innerHeight;
    if (/^[0-9.]+$/.test(a)) return Math.round(Number(a) * max);
    const el = document.querySelector(`[data-anchor="${a}"]`) ?? document.querySelector(`[data-slot="${a}"]`);
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.min(max, Math.round(scrollY + r.top + r.height / 2 - innerHeight / 2)));
  }, a);
  await p.evaluate((y) => window.scrollTo(0, y), y);
  await p.waitForTimeout(700);
  const pose = await p.evaluate(() => document.querySelector('.stage')?.dataset.pose ?? 'none');
  const file = join(outDir, `home-${tag}-${String(a).replace('.', '_')}.png`);
  await p.screenshot({ path: file });
  console.log(`${file} (scrollY ${y}, pose ${pose})`);
}
if (flags.has('--pages')) {
  for (const w of [375, 1280]) {
    const c = await browser.newContext({ viewport: { width: w, height: w < 600 ? 740 : 800 }, isMobile: w < 600, hasTouch: w < 600 });
    const q = await c.newPage();
    for (const r of ['/', '/live', '/medium', '/tty', '/device', '/decode', '/lab']) {
      await q.goto(base + r, { waitUntil: 'networkidle' });
      await q.waitForTimeout(r === '/' || r === '/device' ? 2500 : 800);
      const file = join(outDir, `page-${w}${r === '/' ? '-home' : r.replace('/', '-')}.png`);
      await q.screenshot({ path: file, fullPage: true });
      console.log(file);
    }
    await c.close();
  }
}
await browser.close();
