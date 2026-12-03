import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MESSAGES, POINTS, specHash } from './repair-lockbox.ts';
import { CLEAN, SPACED_NUMBERS } from './repair-set.ts';
import { FRESH_CLEAN, FRESH_CONTROLS } from './repair-fresh-set.ts';

const manifest = JSON.parse(readFileSync(new URL('./repair-lockbox.manifest.json', import.meta.url), 'utf8'));

describe('LB-3 lockbox is locked', () => {
  it('spec matches the manifest written before any arm ran', () => {
    expect(specHash()).toBe(manifest.specSha256);
    expect(MESSAGES).toHaveLength(manifest.messages);
    expect(MESSAGES.length * POINTS.reduce((n, p) => n + p.seeds, 0)).toBe(manifest.trials);
  });
  it('shares no whole sentence with the fixed, fresh or control sets', () => {
    const old = new Set<string>([...CLEAN, ...SPACED_NUMBERS, ...FRESH_CLEAN, ...FRESH_CONTROLS].map(String));
    for (const m of MESSAGES) expect(old.has(m.text)).toBe(false);
  });
});
