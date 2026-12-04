// Browser checks for the home page's scroll story (site-flow SF-10).
// Needs a running dev server or preview build.
//   node tools/e2e/home-check.mjs [baseUrl] [check names...]
// Uses the locally installed Chrome or Edge through playwright-core (CHROME_PATH overrides).
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:5173';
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

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const errors = [];
const newPage = async (opts = { viewport: { width: 1280, height: 800 } }) => {
  const p = await browser.newPage(opts);
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  return p;
};
const ROUTES = ['/live', '/medium', '/tty', '/device', '/decode', '/lab'];

/**
 * Wait until the stage has caught up with the scroll: since site-polish SP-3.1 it follows a damped
 * story position (data-settled), so a pose is read once it is reached, not while it is on its way.
 */
const settled = async (p) => {
  await p.waitForTimeout(150);
  await p.waitForFunction(() => document.querySelector('.stage')?.dataset.settled !== 'false', null, { timeout: 5000 }).catch(() => {});
  await p.waitForTimeout(200);
};

/** Scroll so that an anchor's centre sits at the middle of the window; returns the stage's pose. */
const scrollToAnchor = async (p, name) => {
  await p.evaluate((name) => {
    const el = document.querySelector(`[data-anchor="${name}"]`);
    const r = el.getBoundingClientRect();
    window.scrollTo(0, Math.round(scrollY + r.top + r.height / 2 - innerHeight / 2 + 2));
  }, name);
  await settled(p);
  return p.evaluate(() => ({ pose: document.querySelector('.stage')?.dataset.pose, progress: Number(document.querySelector('.stage')?.dataset.progress) }));
};

await check('home-sections', async () => {
  const p = await newPage();
  await p.goto(`${base}/`, { waitUntil: 'load' });
  await p.getByRole('heading', { level: 1, name: 'GhostLine' }).waitFor({ timeout: 5000 });
  // SF-1.4: one h1. site-polish SP-4.1 removed the aria-hidden copy of the title that drew some
  // letters in front of the model (the TTY now covers the lower third of the letters in one
  // layer), so this checks the layer that replaced it: the shadow on the letters is hidden from
  // assistive tech and sits after the title, below the canvas (z 0 against the stage's z 1).
  const hero = await p.evaluate(() => {
    const h1 = document.querySelector('h1#home-title');
    const shadow = document.querySelector('.hero-shadow');
    return {
      h1: document.querySelectorAll('h1').length,
      copies: document.querySelectorAll('.hero-title-front').length,
      shadow: shadow?.getAttribute('aria-hidden'),
      order: !!(h1 && shadow && h1.compareDocumentPosition(shadow) & Node.DOCUMENT_POSITION_FOLLOWING),
      z: [h1 && getComputedStyle(h1).zIndex, shadow && getComputedStyle(shadow).zIndex],
    };
  });
  if (hero.h1 !== 1 || hero.copies !== 0 || hero.shadow !== 'true' || !hero.order || hero.z[0] !== '0' || hero.z[1] !== '0') throw new Error(`hero title layers ${JSON.stringify(hero)}`);
  // SF-1.1: sections in order, as text.
  const h2 = await p.locator('main h2').allTextContents();
  const want = ['What is a TTY?', 'Why it still matters', 'What this project is', 'Try this project'];
  if (JSON.stringify(h2.slice(0, want.length)) !== JSON.stringify(want)) throw new Error(`section headings ${JSON.stringify(h2)}`);
  const text = await p.locator('main').innerText();
  for (const s of ['answer a TTY text-telephone call', 'Sound on', 'internet did not reach', 'Almost no one they call has a TTY', 'FCC proposed ending TTY relay mandates', '(510) 288-0375', 'It is not a relay service.', 'For emergencies, call 911 directly from your TTY.']) {
    if (!text.includes(s)) throw new Error(`missing text: ${s}`);
  }
  // SF-1.4: the scroll hint is a link to section 1; the toggle starts off.
  if ((await p.getByRole('link', { name: /how a TTY works/ }).getAttribute('href')) !== '#what-is-a-tty') throw new Error('scroll hint does not link to section 1');
  const toggles = p.getByRole('button', { name: 'Sound on' });
  if ((await toggles.count()) < 1) throw new Error('no Sound on toggle');
  for (const v of await toggles.evaluateAll((els) => els.map((e) => e.getAttribute('aria-pressed')))) if (v !== 'false') throw new Error('sound is not off by default');
  // SF-5.1: the three cases and their links.
  const tries = await p.getByRole('link', { name: /^Try it/ }).evaluateAll((els) => els.map((e) => e.getAttribute('href')));
  if (JSON.stringify(tries) !== JSON.stringify(['/live', '/medium?mode=attendant', '/medium?mode=assistant'])) throw new Error(`Try it links ${JSON.stringify(tries)}`);
  // SF-1.6: the two buttons in section 3.
  for (const [name, href] of [['Answer a TTY call by voice', '/live'], ['Let an AI answer', '/medium?mode=attendant']]) {
    if ((await p.getByRole('link', { name, exact: true }).getAttribute('href')) !== href) throw new Error(`${name} does not go to ${href}`);
  }
  // SF-9.2 (amended 2026-12-05, decision 31): the only phone number on the page is the live TTY
  // line, in the "Have a TTY" block, next to what answers it and the 911 sentence.
  const all = await p.locator('body').innerText();
  const numbers = [...all.matchAll(/\(?\b\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b|\b1[-. ]?8\d\d[-. ]?\d{3}[-. ]?\d{4}\b/g)].map((m) => m[0]);
  if (numbers.some((n) => n !== '(510) 288-0375')) throw new Error(`a phone number other than the TTY line is shown: ${numbers.join(', ')}`);
  const have = await p.locator('.try-have').innerText();
  for (const s of ['(510) 288-0375', 'An AI demo front desk for a fictional clinic answers, not a person.', 'It is not a relay service.', 'For emergencies, call 911 directly from your TTY.']) {
    if (!have.includes(s)) throw new Error(`"Have a TTY" block is missing: ${s}`);
  }
  if ((await p.locator('.try-have a').getAttribute('href')) !== 'tel:+15102880375') throw new Error('the TTY number is not a tel: link');
  // SF-7: nav reaches every tool; footer says what GhostLine is not and links every tool and the repo.
  // site-polish SP-1.1: three of the links moved into the bar's More menu, so it is opened first.
  await p.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' }).click();
  const nav = await p.getByRole('navigation', { name: 'Main' }).getByRole('link').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
  await p.keyboard.press('Escape');
  for (const r of ROUTES) if (!nav.includes(r)) throw new Error(`nav has no link to ${r}`);
  const footer = p.locator('footer');
  const ft = await footer.innerText();
  for (const s of ['not a relay service', 'not for emergencies', 'TTY users can call 911 directly', 'not yet been tested with TTY users']) if (!ft.includes(s)) throw new Error(`footer is missing: ${s}`);
  const fl = await footer.getByRole('link').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
  for (const r of [...ROUTES, 'https://github.com/CatBot-3/Kiroween-26']) if (!fl.includes(r)) throw new Error(`footer has no link to ${r}`);
  // The Try it link for case 2 opens /medium with Auto-attendant selected.
  await p.getByRole('link', { name: /^Try it: an AI front desk/ }).click();
  await p.waitForURL(/\/medium\?mode=attendant$/);
  const attendant = p.getByRole('radio', { name: /^Auto-attendant/ });
  await attendant.waitFor({ timeout: 10000 });
  if (!(await attendant.isChecked())) throw new Error('/medium?mode=attendant did not select Auto-attendant');
  await p.close();
  return `h1 and ${want.length} section headings in order; texts, links, footer and nav ok; only phone number is the TTY line, with its limits; /medium?mode=attendant opens in Auto-attendant`;
});

await check('site-bar', async () => {
  // site-polish SP-1: the top bar's links and groups, More and Aa by keyboard (Escape closes and
  // returns focus), the sound button on the home page only, transparent over the hero and solid
  // after it, scroll-padding-top from the bar's height, and no heading under the bar.
  const p = await newPage();
  await p.goto(`${base}/`, { waitUntil: 'load' });
  await p.getByRole('heading', { level: 1, name: 'GhostLine' }).waitFor({ timeout: 5000 });
  const nav = p.getByRole('navigation', { name: 'Main' });
  for (const [name, href] of [['Answer a call', '/live'], ['AI on the line', '/medium'], ['Try a TTY', '/device']]) {
    if ((await nav.getByRole('link', { name, exact: true }).getAttribute('href')) !== href) throw new Error(`${name} does not go to ${href}`);
  }
  if ((await p.getByRole('banner').getByRole('link', { name: 'GhostLine' }).getAttribute('href')) !== '/') throw new Error('the wordmark does not go home');
  // More, by keyboard.
  const more = nav.getByRole('button', { name: 'More' });
  if ((await more.getAttribute('aria-expanded')) !== 'false') throw new Error('More starts open');
  await more.focus();
  await p.keyboard.press('Enter');
  for (const [name, href] of [['Virtual TTY', '/tty'], ['Decode a recording', '/decode'], ['Lab', '/lab']]) {
    const a = nav.getByRole('link', { name, exact: true });
    await a.waitFor({ state: 'visible', timeout: 2000 });
    if ((await a.getAttribute('href')) !== href) throw new Error(`More: ${name} does not go to ${href}`);
  }
  if ((await more.getAttribute('aria-expanded')) !== 'true') throw new Error('More has no aria-expanded=true when open');
  await p.keyboard.press('Tab');
  await p.keyboard.press('Escape');
  if ((await more.getAttribute('aria-expanded')) !== 'false') throw new Error('Escape did not close More');
  if (!(await more.evaluate((b) => b === document.activeElement))) throw new Error('Escape did not return focus to More');
  // Aa, by keyboard: High contrast and Text size.
  const aa = p.getByRole('button', { name: 'Text size and contrast' });
  await aa.focus();
  await p.keyboard.press('Enter');
  const pop = p.getByRole('group', { name: 'Text size and contrast' });
  await pop.waitFor({ state: 'visible', timeout: 2000 });
  if ((await aa.getAttribute('aria-expanded')) !== 'true') throw new Error('Aa has no aria-expanded=true when open');
  if ((await pop.getByRole('radio').count()) !== 3) throw new Error('Text size does not offer 3 sizes');
  await p.keyboard.press('Tab');
  if (!(await pop.getByRole('button', { name: 'High contrast' }).evaluate((b) => b === document.activeElement))) throw new Error('Tab from Aa does not reach High contrast');
  await p.keyboard.press('Space');
  if ((await p.evaluate(() => document.documentElement.dataset.theme)) !== 'contrast') throw new Error('High contrast did not switch the theme');
  await p.keyboard.press('Space');
  await p.keyboard.press('Escape');
  if ((await aa.getAttribute('aria-expanded')) !== 'false' || !(await aa.evaluate((b) => b === document.activeElement))) throw new Error('Escape did not close Aa and return focus');
  // The sound button shows the hero toggle's state.
  if ((await p.locator('.nav-sound').getAttribute('aria-pressed')) !== 'false') throw new Error('bar sound button not off by default');
  // Transparent over the hero, solid after it.
  const barAt = (y) =>
    p.evaluate(async (y) => {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 400));
      const h = document.querySelector('.site-header');
      return { over: h.hasAttribute('data-over-hero'), bg: Number(getComputedStyle(h, '::before').opacity) };
    }, y);
  const top = await barAt(0);
  const after = await barAt(await p.evaluate(() => document.querySelector('.home-hero').getBoundingClientRect().height + 50));
  if (!top.over || top.bg > 0.05) throw new Error(`bar not transparent over the hero ${JSON.stringify(top)}`);
  if (after.over || after.bg < 0.95) throw new Error(`bar not solid after the hero ${JSON.stringify(after)}`);
  // scroll-padding-top is at least the bar's height.
  const pad = await p.evaluate(() => ({ pad: parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop), bar: document.querySelector('.site-header').getBoundingClientRect().height }));
  if (!(pad.pad >= pad.bar)) throw new Error(`scroll-padding-top ${pad.pad} is less than the bar's ${pad.bar} px`);
  // No heading sits under the bar at any story position.
  const covered = [];
  for (const a of ['hero', 'tty', 'phone', 'cups', 'leave', 'project', 'try']) {
    await scrollToAnchor(p, a);
    const hit = await p.evaluate(() => {
      const bar = document.querySelector('.site-header').getBoundingClientRect().bottom;
      const shown = (el) => {
        for (let e = el; e; e = e.parentElement) if (Number(getComputedStyle(e).opacity) < 0.05) return false;
        return !!el.offsetParent;
      };
      return [...document.querySelectorAll('main h1, main h2, main h3')]
        .filter((h) => shown(h))
        .filter((h) => {
          const r = h.getBoundingClientRect();
          return r.bottom > 0 && r.top < bar - 0.5;
        })
        .map((h) => h.textContent.trim());
    });
    if (hit.length) covered.push(`${a}: ${hit.join(', ')}`);
  }
  if (covered.length) throw new Error(`headings under the bar: ${covered.join('; ')}`);
  // Other pages: the same bar without the sound button.
  await p.goto(`${base}/live`, { waitUntil: 'load' });
  await p.getByRole('heading', { level: 1 }).waitFor({ timeout: 10000 });
  if (await p.locator('.site-header .nav-sound').count()) throw new Error('a sound button in the bar on /live');
  if ((await nav.getByRole('link', { name: 'Answer a call', exact: true }).getAttribute('aria-current')) !== 'page') throw new Error('/live is not marked as the current page');
  await p.close();
  return 'links and More group ok; More and Aa open by keyboard, Escape closes and returns focus; High contrast toggles; transparent over the hero, solid after; scroll-padding covers the bar; no heading under the bar at 7 story positions; no sound button on /live';
});

await check('home-375', async () => {
  const p = await newPage({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });
  await p.goto(`${base}/`, { waitUntil: 'load' });
  await p.getByRole('heading', { level: 1, name: 'GhostLine' }).waitFor({ timeout: 5000 });
  await p.waitForTimeout(500);
  const widths = [];
  const height = await p.evaluate(() => document.documentElement.scrollHeight);
  for (const f of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
    await p.evaluate((y) => window.scrollTo(0, y), Math.round(f * height));
    await p.waitForTimeout(250);
    widths.push(await p.evaluate(() => document.documentElement.scrollWidth));
  }
  if (widths.some((w) => w > 375)) throw new Error(`home is ${Math.max(...widths)}px wide at a 375px viewport`);
  const small = await p.evaluate(() =>
    [...document.querySelectorAll('main p')]
      .filter((e) => e.offsetParent && e.textContent.trim().length > 40)
      .map((e) => parseFloat(getComputedStyle(e).fontSize))
      .filter((s) => s < 18),
  );
  if (small.length) throw new Error(`${small.length} paragraphs below 18 px`);
  // SF-6.7: a tapped 3D key types.
  await p.goto(`${base}/?debug`, { waitUntil: 'load' });
  await p.waitForFunction(() => !!window.__homeStage, null, { timeout: 20000 });
  await scrollToAnchor(p, 'try');
  await p.waitForTimeout(500);
  const pt = await p.evaluate(() => {
    const s = window.__homeStage;
    const V = s.camera.position.constructor;
    const v = s.model.keys.get('H').mesh.getWorldPosition(new V());
    v.y += 4;
    const q = s.project(v);
    return { x: q.x, y: q.y };
  });
  await p.touchscreen.tap(pt.x, pt.y);
  await p.waitForFunction(() => /h/.test(document.querySelector('ol[aria-label=Paper]')?.textContent ?? ''), null, { timeout: 5000 });
  if ((await p.evaluate(() => document.documentElement.scrollWidth)) > 375) throw new Error('sideways scroll after typing');
  // The menu holds the nav on a phone.
  await p.getByRole('button', { name: 'Menu' }).tap();
  await p.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Lab', exact: true }).waitFor({ state: 'visible', timeout: 2000 });
  await p.keyboard.press('Escape');
  const pages = [];
  for (const r of ROUTES) {
    await p.goto(base + r, { waitUntil: 'load' });
    await p.waitForTimeout(400);
    const w = await p.evaluate(() => document.documentElement.scrollWidth);
    if (w > 375) throw new Error(`${r} is ${w}px wide at a 375px viewport`);
    pages.push(r);
  }
  await p.close();
  return `no sideways scroll on / at 6 scroll points or on ${pages.join(', ')}; paragraphs >= 18 px; a tapped 3D key types; menu opens the nav`;
});

await check('home-lazy', async () => {
  // SF-3.2 and tty-3d T3-4.2 as amended: three.js loads on / only after the hero heading is in the page.
  const p = await newPage();
  await p.addInitScript(() => {
    let v;
    Object.defineProperty(window, '__THREE__', {
      configurable: true,
      get: () => v,
      set: (x) => {
        v = x;
        window.__threeSeen = { h1: !!document.querySelector('h1#home-title'), lede: !!document.querySelector('.hero-lede'), at: performance.now() };
      },
    });
  });
  await p.goto(`${base}/`, { waitUntil: 'load' });
  await p.waitForSelector('.stage canvas', { timeout: 20000 });
  const seen = await p.evaluate(() => window.__threeSeen);
  await p.close();
  if (!seen) throw new Error('three.js never reported loading on /');
  if (!seen.h1 || !seen.lede) throw new Error('three.js loaded before the hero text was in the page');
  return `hero heading and sentence in the page before three.js (loaded at ${Math.round(seen.at)} ms); one canvas`;
});

await check('home-poses', async () => {
  const p = await newPage();
  await p.goto(`${base}/`, { waitUntil: 'load' });
  await p.waitForSelector('.stage canvas', { timeout: 20000 });
  if ((await p.locator('canvas').count()) !== 1) throw new Error('more than one canvas on the home page');
  const seen = [];
  for (const a of ['hero', 'tty', 'phone', 'cups', 'leave', 'project', 'try']) {
    const r = await scrollToAnchor(p, a);
    seen.push(`${a}:${r.pose}`);
    if (r.pose !== a) throw new Error(`at anchor ${a} the stage shows ${r.pose}`);
  }
  // Between two anchors the pose is interpolated with scroll (not cut): read once the damped
  // position has settled there (site-polish SP-3.1).
  await p.evaluate(() => {
    const a = document.querySelector('[data-anchor="leave"]').getBoundingClientRect();
    const b = document.querySelector('[data-anchor="project"]').getBoundingClientRect();
    window.scrollTo(0, Math.round(scrollY + (a.top + b.top) / 2 - innerHeight / 2));
  });
  await settled(p);
  const mid = await p.evaluate(() => Number(document.querySelector('.stage').dataset.progress));
  if (!(mid % 1 > 0.05 && mid % 1 < 0.95)) throw new Error(`no interpolation between leave and project (progress ${mid})`);
  // The canvas never takes input (SF-3.3).
  const pe = await p.evaluate(() => getComputedStyle(document.querySelector('.stage canvas')).pointerEvents);
  if (pe !== 'none') throw new Error(`canvas pointer-events ${pe}`);
  await p.close();
  return `${seen.join(' ')}; interpolated between anchors (${mid.toFixed(2)}); canvas ignores input`;
});

await check('home-reduced-motion', async () => {
  // SF-3.5: each section shows its end state; changes are cuts.
  const p = await newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  await p.goto(`${base}/`, { waitUntil: 'load' });
  await p.waitForSelector('.stage canvas', { timeout: 20000 });
  const want = { hero: 'hero', tty: 'cups', phone: 'cups', cups: 'cups', leave: 'leave', project: 'project', try: 'try' };
  const seen = [];
  for (const [a, end] of Object.entries(want)) {
    const r = await scrollToAnchor(p, a);
    seen.push(`${a}:${r.pose}`);
    if (r.pose !== end) throw new Error(`with reduced motion, at ${a} the stage shows ${r.pose}, not the end state ${end}`);
    if (r.progress % 1 !== 0) throw new Error(`with reduced motion the pose is interpolated (${r.progress}) at ${a}`);
  }
  await p.close();
  return seen.join(' ');
});

/** Counts audio contexts and started sources (every sound the page plays starts one). */
const countAudio = () => {
  window.__audio = { contexts: 0, starts: 0 };
  const AC = window.AudioContext;
  window.AudioContext = class extends AC {
    constructor(...a) {
      super(...a);
      window.__audio.contexts++;
    }
  };
  // AudioBufferSourceNode declares its own start(), so both prototypes are wrapped.
  for (const proto of [AudioScheduledSourceNode.prototype, AudioBufferSourceNode.prototype]) {
    const start = proto.start;
    proto.start = function (...a) {
      window.__audio.starts++;
      return start.apply(this, a);
    };
  }
};
const paperText = (p) => p.evaluate(() => document.querySelector('ol[aria-label=Paper]')?.textContent ?? '');
/** Record every 3D key press (debug handle). */
const recordKeys = (p) =>
  p.evaluate(() => {
    const s = window.__homeStage;
    const orig = s.pressKey.bind(s);
    window.__pressed = [];
    s.pressKey = (id, o) => {
      window.__pressed.push(id);
      return orig(id, o);
    };
  });

await check('home-sound', async () => {
  // SF-2.1, SF-2.2: no audio context and no sound while scrolling the whole page before Sound on.
  const p = await newPage();
  await p.addInitScript(countAudio);
  await p.goto(`${base}/`, { waitUntil: 'load' });
  await p.waitForSelector('.stage canvas', { timeout: 20000 });
  await p.mouse.move(640, 400);
  for (let i = 0; i < 120; i++) {
    await p.mouse.wheel(0, 360);
    await p.waitForTimeout(50);
    if (await p.evaluate(() => scrollY + innerHeight >= document.documentElement.scrollHeight - 2)) break;
  }
  await p.waitForTimeout(1500);
  const bottom = await p.evaluate(() => scrollY + innerHeight >= document.documentElement.scrollHeight - 2);
  if (!bottom) throw new Error('did not reach the bottom of the page by scrolling');
  const before = await p.evaluate(() => window.__audio);
  if (before.contexts || before.starts) throw new Error(`sound before Sound on: ${JSON.stringify(before)}`);
  // The hero toggle and the nav toggle show one state.
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.waitForTimeout(300);
  await p.locator('.hero-actions').getByRole('button', { name: 'Sound on' }).click();
  const pressed = await p.getByRole('button', { name: 'Sound on' }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-pressed')));
  if (pressed.length < 2 || pressed.some((v) => v !== 'true')) throw new Error(`toggles after one press: ${pressed}`);
  await p.close();
  return `scrolled to the bottom with the wheel: 0 audio contexts, 0 sounds; both toggles pressed after Sound on`;
});

await check('home-sim', async () => {
  // SF-6.1, SF-6.2, SF-2.5: the 3D TTY types on click and on keys with focus, never without focus.
  const p = await newPage();
  await p.addInitScript(countAudio);
  await p.goto(`${base}/?debug`, { waitUntil: 'load' });
  await p.waitForFunction(() => !!window.__homeStage, null, { timeout: 20000 });
  await scrollToAnchor(p, 'try');
  await p.waitForTimeout(400);
  await recordKeys(p);
  // Typing with the focus elsewhere sends nothing.
  await p.getByRole('heading', { name: 'Try this project' }).click();
  await p.keyboard.type('zq');
  await p.waitForTimeout(500);
  if ((await paperText(p)) !== '' || (await p.evaluate(() => window.__pressed.length))) throw new Error('typing outside the simulator reached it');
  // A click on a 3D key types it.
  const pt = await p.evaluate(() => {
    const s = window.__homeStage;
    const V = s.camera.position.constructor;
    const v = s.model.keys.get('H').mesh.getWorldPosition(new V());
    v.y += 4;
    const q = s.project(v);
    const r = s.renderer.domElement.getBoundingClientRect();
    return { x: r.left + q.x, y: r.top + q.y };
  });
  await p.mouse.click(pt.x, pt.y);
  await p.waitForFunction(() => /h/.test(document.querySelector('ol[aria-label=Paper]')?.textContent ?? ''), null, { timeout: 5000 });
  // Typing while it has focus sends each character and moves its key.
  await p.getByRole('group', { name: /^TTY simulator/ }).focus();
  await p.keyboard.type('i ga');
  await p.waitForFunction(() => /hi ga/.test(document.querySelector('ol[aria-label=Paper]')?.textContent ?? ''), null, { timeout: 8000 });
  const keys = await p.evaluate(() => window.__pressed);
  for (const k of ['H', 'I', 'G', 'A']) if (!keys.includes(k)) throw new Error(`3D key ${k} did not move (${keys.join(',')})`);
  const status = await p.getByRole('group', { name: 'Status lights' }).textContent();
  if (!/Power on/.test(status)) throw new Error('power light not on after typing');
  // The visitor had not used the toggle, so their first key turned sound on.
  const toggle = await p.locator('.nav-sound').getAttribute('aria-pressed');
  const audio = await p.evaluate(() => window.__audio);
  if (toggle !== 'true') throw new Error('sound toggle not on after typing in the simulator');
  if (!audio.contexts) throw new Error('no audio after typing in the simulator');
  await p.close();
  return `focus elsewhere: nothing sent; click on 3D H typed h; focused typing "i ga"; keys ${keys.join('')}; toggle on; ${audio.starts} sounds started`;
});

await check('home-sim-call', async () => {
  // SF-6.3: the simulated call works as on /device.
  const p = await newPage();
  await p.goto(`${base}/`, { waitUntil: 'load' });
  await p.waitForSelector('.stage canvas', { timeout: 20000 });
  await scrollToAnchor(p, 'try');
  await p.getByRole('button', { name: 'Simulate incoming call' }).click();
  await p.getByText('Ringing on').waitFor({ timeout: 3000 });
  for (const w of ['APPOINTMENT ON FRIDAY GA', 'hi sam this is the clinic']) {
    await p.waitForFunction((w) => (document.querySelector('ol[aria-label=Paper]')?.textContent ?? '').includes(w), w, { timeout: 60000 });
  }
  await p.getByRole('button', { name: 'Stop simulated call' }).click();
  await p.close();
  return 'rang, printed the caller and the scripted reply, stopped';
});

await check('home-diagram', async () => {
  // SF-4: editing updates every node; playing sends real tones and highlights each code in order,
  // in every node and on the 3D keys.
  const p = await newPage();
  await p.addInitScript(countAudio);
  await p.goto(`${base}/?debug`, { waitUntil: 'load' });
  await p.waitForFunction(() => !!window.__homeStage, null, { timeout: 20000 });
  const input = p.getByRole('textbox', { name: /Text to send/ });
  const cells = () => p.getByRole('list', { name: /Baudot codes/ }).locator('li').evaluateAll((els) => els.map((e) => e.querySelector('.cell-label')?.textContent));
  await input.fill('HI 5 GA ☺');
  const labels = await cells();
  const want = ['LTRS', 'H', 'I', '␣', 'FIGS', '5', '␣', 'LTRS', 'G', 'A', '␣', '☺'];
  if (JSON.stringify(labels) !== JSON.stringify(want)) throw new Error(`Baudot node shows ${JSON.stringify(labels)}`);
  const dropped = await p.locator('.flow-dropped').textContent();
  if (!dropped?.includes('☺')) throw new Error('unsupported character not listed in words');
  if (!(await p.locator('.flow-status').textContent())?.includes('11 codes')) throw new Error('tones node does not follow the text');
  // Play HELLO GA with the 3D TTY in view.
  await input.fill('HELLO GA');
  await scrollToAnchor(p, 'cups');
  // Reaching the cups types the word once by itself (task 5); let that finish first.
  await p.getByText(/^Sent HELLO GA/).waitFor({ timeout: 8000 });
  await recordKeys(p);
  await p.evaluate(() => {
    window.__seq = [];
    const list = document.querySelector('ol[aria-label^="Baudot codes"]');
    new MutationObserver(() => {
      const i = [...list.querySelectorAll('li')].findIndex((li) => li.getAttribute('aria-current') === 'true');
      const ch = document.querySelector('.flow-char.is-active')?.textContent ?? '';
      const wave = !!document.querySelector('.wave-now');
      if (i >= 0 && window.__seq[window.__seq.length - 1]?.i !== i) window.__seq.push({ i, ch, wave });
    }).observe(list, { attributes: true, subtree: true, attributeFilter: ['aria-current'] });
  });
  const startsBefore = await p.evaluate(() => window.__audio.starts);
  // site-polish SP-3.2: on wide screens the diagram moved into its own beat after the cups, so the
  // page scrolls there (the TTY still in view, handset in the cups) before Play is pressed.
  await scrollToAnchor(p, 'flow');
  await p.getByRole('button', { name: /Play the tones/ }).click();
  await p.getByText(/^Playing HELLO GA/).waitFor({ timeout: 3000 });
  await p.getByText(/^Sent HELLO GA/).waitFor({ timeout: 8000 });
  const seq = await p.evaluate(() => window.__seq);
  const order = seq.map((s) => s.i);
  if (JSON.stringify(order) !== JSON.stringify([0, 1, 2, 3, 4, 5, 6, 7, 8])) throw new Error(`highlight order ${JSON.stringify(order)}`);
  const chars = seq.map((s) => s.ch).join('');
  if (chars !== 'HHELLO␣GA') throw new Error(`text node highlight ${chars}`);
  if (!seq.every((s) => s.wave)) throw new Error('sound wave not highlighted');
  const keys = await p.evaluate(() => window.__pressed.join(','));
  if (keys !== 'H,E,L,L,O,SPACE,G,A') throw new Error(`3D keys ${keys}`);
  const audio = await p.evaluate(() => window.__audio);
  if (audio.starts <= startsBefore) throw new Error('no tones played');
  if ((await p.locator('.nav-sound').getAttribute('aria-pressed')) !== 'true') throw new Error('Play did not turn sound on');
  await p.close();
  return `Baudot node follows edits (shifts, dropped ☺); played HELLO GA: codes 0-8 highlighted in order in text, Baudot and wave; 3D keys ${keys}`;
});

await check('home-story-typing', async () => {
  // SF-3.4, SF-2.4, SF-4.4: when the handset lands in the cups the TTY types the diagram's word, in
  // step with the diagram; silent without Sound on, with sounds and tones after it; nothing moves
  // with reduced motion.
  const run = async ({ soundOn, reduced }) => {
    const p = await newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: reduced ? 'reduce' : 'no-preference' });
    await p.addInitScript(countAudio);
    await p.goto(`${base}/?debug`, { waitUntil: 'load' });
    await p.waitForFunction(() => !!window.__homeStage, null, { timeout: 20000 });
    if (soundOn) await p.locator('.hero-actions').getByRole('button', { name: 'Sound on' }).click();
    await recordKeys(p);
    await p.mouse.move(640, 400);
    const target = await p.evaluate(() => {
      const r = document.querySelector('[data-anchor="cups"]').getBoundingClientRect();
      return Math.round(scrollY + r.top + r.height / 2 - innerHeight / 2 + 40);
    });
    for (let y = 0; y < target; y += 300) {
      await p.mouse.wheel(0, Math.min(300, target - y));
      await p.waitForTimeout(60);
    }
    await p.waitForTimeout(2600);
    const r = await p.evaluate(() => ({ keys: window.__pressed.join(','), audio: window.__audio, status: document.querySelector('.flow-status')?.textContent ?? '' }));
    await p.close();
    return r;
  };
  const quiet = await run({ soundOn: false });
  if (quiet.keys !== 'H,E,L,L,O,SPACE,G,A') throw new Error(`without sound the TTY typed ${quiet.keys}`);
  if (quiet.audio.contexts) throw new Error('the story made sound before Sound on');
  if (!quiet.status.startsWith('Sent HELLO GA')) throw new Error(`diagram status ${quiet.status}`);
  const loud = await run({ soundOn: true });
  if (loud.keys !== 'H,E,L,L,O,SPACE,G,A') throw new Error(`with sound the TTY typed ${loud.keys}`);
  if (!loud.audio.contexts || loud.audio.starts < 9) throw new Error(`with Sound on the story played ${loud.audio.starts} sounds`);
  const still = await run({ soundOn: false, reduced: true });
  if (still.keys) throw new Error(`with reduced motion keys moved: ${still.keys}`);
  return `typed HELLO GA silently (0 audio contexts), then with Sound on (${loud.audio.starts} sounds: handset, keys, tones); reduced motion: no keys move`;
});

await check('home-cases', async () => {
  // SF-5: the window shows one case per step; scrolling and the step buttons move through them; all
  // three are in the reading order and focusing a hidden case's link shows it; the window loops.
  const p = await newPage();
  await p.goto(`${base}/`, { waitUntil: 'load' });
  const steps = p.getByRole('group', { name: 'Use cases' }).getByRole('button');
  if ((await steps.count()) !== 3) throw new Error('no 1-2-3 steps');
  const current = () => steps.evaluateAll((els) => els.findIndex((e) => e.getAttribute('aria-current') === 'step'));
  const shownTitle = () => p.locator('.case-stack > .use-case.shown h3').textContent();
  const centre = async (i) => {
    await p.evaluate((i) => {
      const el = document.querySelector(`.case-spacer[data-step="${i}"]`);
      const r = el.getBoundingClientRect();
      window.scrollTo(0, Math.round(scrollY + r.top + r.height / 2 - innerHeight / 2));
    }, i);
    await p.waitForTimeout(500);
  };
  await centre(0);
  const text0 = await p.locator('.case-window .case-lines').textContent();
  await p.waitForTimeout(1500);
  const text1 = await p.locator('.case-window .case-lines').textContent();
  if (text0 === text1) throw new Error(`the window does not animate (${text0})`);
  await centre(1);
  if ((await current()) !== 1 || !(await shownTitle())?.includes('front desk')) throw new Error('scrolling did not move to case 2');
  if (!(await p.locator('.case-window').getAttribute('aria-label'))?.includes('Auto-attendant')) throw new Error('window does not show case 2');
  await steps.nth(2).click();
  await p.waitForTimeout(1200);
  if ((await current()) !== 2 || !(await shownTitle())?.includes('errand')) throw new Error('step 3 did not show case 3');
  // Focus on a hidden case's link shows that case.
  await p.getByRole('link', { name: /^Try it: answer a TTY call by voice/ }).focus();
  await p.waitForTimeout(1200);
  if ((await current()) !== 0) throw new Error('focusing case 1 did not show it');
  const all = await p.locator('.case-stack h3').allTextContents();
  if (all.length !== 3) throw new Error('not all cases are in the page');
  await p.close();
  // Reduced motion: a list, each window at its last frame, no steps.
  const q = await newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  await q.goto(`${base}/`, { waitUntil: 'load' });
  if (await q.getByRole('group', { name: 'Use cases' }).count()) throw new Error('steps shown with reduced motion');
  const windows = await q.locator('.case-list .case-window').evaluateAll((els) => els.map((w) => w.querySelectorAll('.case-line').length));
  if (JSON.stringify(windows) !== JSON.stringify([4, 3, 5])) throw new Error(`reduced-motion windows show ${JSON.stringify(windows)} lines`);
  await q.waitForTimeout(1500);
  const again = await q.locator('.case-list .case-window').evaluateAll((els) => els.map((w) => w.querySelectorAll('.case-line').length));
  if (JSON.stringify(again) !== JSON.stringify(windows)) throw new Error('a window moved with reduced motion');
  await q.close();
  return 'window animates; scroll and steps move through cases 1-3; focus shows a hidden case; reduced motion: list of 3 still windows (4, 3, 5 lines)';
});

await check('home-text-size', async () => {
  // SF-8.4: at each text size, in both themes, the home page does not scroll sideways.
  const seen = [];
  for (const [w, h] of [[375, 740], [1280, 800]]) {
    for (const [size, theme] of [['m', 'phosphor'], ['l', 'contrast']]) {
      const p = await newPage({ viewport: { width: w, height: h }, isMobile: w < 600, hasTouch: w < 600 });
      await p.addInitScript((s) => localStorage.setItem('ghostline.settings', s), JSON.stringify({ theme, size }));
      await p.goto(`${base}/`, { waitUntil: 'load' });
      await p.waitForTimeout(600);
      const height = await p.evaluate(() => document.documentElement.scrollHeight);
      let max = 0;
      for (const f of [0, 0.25, 0.5, 0.75, 1]) {
        await p.evaluate((y) => window.scrollTo(0, y), Math.round(f * height));
        await p.waitForTimeout(150);
        max = Math.max(max, await p.evaluate(() => document.documentElement.scrollWidth));
      }
      const applied = await p.evaluate(() => `${document.documentElement.dataset.size}/${document.documentElement.dataset.theme}`);
      await p.close();
      if (applied !== `${size}/${theme}`) throw new Error(`settings not applied: ${applied}`);
      if (max > w) throw new Error(`${w}px, text size ${size}, ${theme}: page is ${max}px wide`);
      seen.push(`${w}/${size}/${theme}`);
    }
  }
  return `no sideways scroll at ${seen.join(', ')}`;
});

await check('home-nowebgl', async () => {
  // SF-3.6: without WebGL the same text, a still for each pose, no canvas, no three.js.
  const b = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--disable-3d-apis', '--disable-webgl'] });
  try {
    const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
    p.on('pageerror', (e) => errors.push(String(e)));
    await p.goto(`${base}/`, { waitUntil: 'load' });
    await p.getByRole('heading', { level: 1, name: 'GhostLine' }).waitFor({ timeout: 5000 });
    await p.waitForTimeout(1500);
    if (await p.locator('canvas').count()) throw new Error('a canvas was created without WebGL');
    if (await p.evaluate(() => '__THREE__' in window)) throw new Error('three.js loaded without WebGL');
    const stills = await p.locator('img.slot-still').evaluateAll((els) => els.map((e) => e.getAttribute('src')));
    for (const s of ['/home/hero.webp', '/home/cups.webp', '/home/project.webp', '/home/try.webp']) if (!stills.includes(s)) throw new Error(`no still ${s}`);
    for (const s of stills) {
      const ok = await p.evaluate(async (src) => {
        const r = await fetch(src);
        return r.ok && (r.headers.get('content-type') ?? '').includes('image');
      }, s);
      if (!ok) throw new Error(`still ${s} does not load`);
    }
    const h2 = await p.locator('main h2').count();
    if (h2 < 4) throw new Error('section text missing without WebGL');
    // SF-6.6 (T3-4.1): the simulated call still prints; typing points to /tty.
    if (await p.getByRole('checkbox', { name: /type the replies/ }).count()) throw new Error('manual replies offered with no keyboard');
    if ((await p.getByText('needs WebGL').locator('a').getAttribute('href')) !== '/tty') throw new Error('no link to /tty without WebGL');
    await p.getByRole('button', { name: 'Simulate incoming call' }).click();
    for (const w of ['APPOINTMENT ON FRIDAY GA', 'hi sam this is the clinic']) {
      await p.waitForFunction((w) => (document.querySelector('ol[aria-label=Paper]')?.textContent ?? '').includes(w), w, { timeout: 60000 });
    }
    await p.getByRole('button', { name: 'Stop simulated call' }).click();
    return `no canvas, no three.js; ${stills.length} stills load; text intact; the simulated call printed`;
  } finally {
    await b.close();
  }
});

await browser.close();
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name} (${r.ms} ms)${r.note ? ': ' + r.note : ''}`);
if (errors.length) console.log('page errors:\n  ' + errors.join('\n  '));
const missing = [...only].filter((name) => !results.some((r) => r.name === name));
if (missing.length) console.error('Unknown checks: ' + missing.join(', '));
process.exit(results.every((r) => r.ok) && results.length > 0 && missing.length === 0 ? 0 : 1);
