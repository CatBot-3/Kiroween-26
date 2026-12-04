// Browser smoke test against a running build (vite preview), using the locally
// installed Chrome through playwright-core (no browser download).
//   pnpm build && pnpm --filter @ghostline/web preview   (in another terminal)
//   node tools/e2e/smoke.mjs [baseUrl] [checks...]
// Runs all checks by default. Optional check names select a subset.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import checks from './checks.mjs';
import errandChecks from './errand-check.mjs';
import bookingChecks from './booking-check.mjs';

const base = process.argv[2] ?? 'http://localhost:4173';
const only = new Set(process.argv.slice(3));
const root = fileURLToPath(new URL('../../', import.meta.url));
const CHROME = process.env.CHROME_PATH ?? (process.platform === 'win32'
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  : '/usr/bin/google-chrome');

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

export const browserArgs = (micWav) => [
  '--autoplay-policy=no-user-gesture-required',
  '--use-fake-ui-for-media-stream',
  '--use-fake-device-for-media-stream',
  ...(micWav ? [`--use-file-for-fake-audio-capture=${micWav}`] : []),
];

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: browserArgs() });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await check('home', async () => {
  await page.goto(base + '/');
  // site-flow: the home page's h1 is the title GhostLine (was "Answer a TTY call by voice").
  await page.getByRole('heading', { level: 1, name: 'GhostLine' }).waitFor({ timeout: 5000 });
  await page.getByRole('navigation', { name: 'Main' }).waitFor();
});

await check('decode', async () => {
  await page.goto(base + '/decode');
  const notes = [];
  for (const [label, expect] of [
    ['Hello (clean)', 'HELLO THIS IS A TEST GA'],
    ['Voicemail over a phone line', 'PLEASE CALL ME BACK AT 555-0199'],
  ]) {
    await page.getByRole('button', { name: label }).click();
    const list = page.getByRole('list', { name: 'Transcript lines' });
    await list.waitFor({ timeout: 15000 });
    await page.waitForFunction((e) => document.querySelector('.transcript')?.textContent?.includes(e), expect, { timeout: 15000 });
    notes.push(`${label}: ok`);
  }
  await page.getByRole('button', { name: 'Recording with no TTY tones' }).click();
  await page.getByRole('heading', { name: 'No TTY tones found in this file.' }).waitFor({ timeout: 15000 });
  notes.push('empty state ok');
  return notes.join('; ');
});

await checks({ check, page, base, browser, root, CHROME, chromium, browserArgs });

// llm-bridge LB-11: medium-errand (needs the bridge on :8787 with the mock provider).
await errandChecks({ check, base, CHROME, chromium });
// llm-bridge LB-12: medium-booking (same bridge; about 70 s).
await bookingChecks({ check, base, CHROME, chromium });

// site-flow and tty-3d: the home story and /device checks live in their own files (lane rule 5).
// Each runs as a child process; device-check takes about 95 s.
const childCheck = (name, script) => check(name, () =>
  new Promise((resolve, reject) => {
    const file = fileURLToPath(new URL(script, import.meta.url));
    const child = spawn(process.execPath, [file, base], { env: { ...process.env, CHROME_PATH: CHROME }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('error', reject);
    child.on('exit', (code) => {
      const lines = out.split('\n');
      const passed = lines.filter((l) => l.startsWith('PASS')).length;
      const failed = lines.filter((l) => l.startsWith('FAIL'));
      if (code === 0 && passed > 0) resolve(`${script.slice(2)}: ${passed} checks pass`);
      else reject(new Error(failed.join('; ') || out.trim().slice(-500) || `${script.slice(2)} exited with ${code}`));
    });
  }),
);

await childCheck('home-story', './home-check.mjs');
await childCheck('device', './device-check.mjs');
await browser.close();
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name} (${r.ms} ms)${r.note ? ': ' + r.note : ''}`);
if (errors.length) console.log('page errors:\n  ' + errors.join('\n  '));
const missing = [...only].filter((name) => !results.some((r) => r.name === name));
if (missing.length) console.error('Unknown smoke checks: ' + missing.join(', '));
process.exit(results.every((r) => r.ok) && results.length > 0 && missing.length === 0 ? 0 : 1);
