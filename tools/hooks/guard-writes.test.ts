import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('./guard-writes.mjs', import.meta.url));
const run = (input: unknown) => spawnSync(process.execPath, [script], { input: JSON.stringify(input) }).status;

describe('guard-writes hook', () => {
  it('allows ordinary writes', () => {
    expect(run({ tool_input: { path: 'a.ts', text: 'export const x = 1;' } })).toBe(0);
  });
  it('blocks a GPL header', () => {
    expect(run({ tool_input: { text: 'This program is free software under the GNU ' + 'General Public License' } })).toBe(2);
  });
  it('blocks something that looks like an AWS key', () => {
    expect(run({ tool_input: { text: 'key = AKIA' + 'ABCDEFGHIJKLMNOP' } })).toBe(2);
  });
});
