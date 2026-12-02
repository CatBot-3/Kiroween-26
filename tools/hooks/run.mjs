#!/usr/bin/env node
// Wrapper for every Kiro command hook: runs the command after `--` and appends
// one line to .kiro/hook-runs.log so the write-up can quote real firing counts
// (docs/KIRO_PLAYBOOK.md section 5). Never logs command output or file contents.
//
//   node tools/hooks/run.mjs <hook-name> -- <command...>
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2);
const sep = argv.indexOf('--');
if (sep < 1 || sep === argv.length - 1) {
  console.error('usage: node tools/hooks/run.mjs <hook-name> -- <command...>');
  process.exit(64);
}
const name = argv[0];
const [cmd, ...args] = argv.slice(sep + 1);

const root = fileURLToPath(new URL('../../', import.meta.url));
const start = Date.now();
const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
const code = r.status ?? (r.error ? 127 : 1);
const ms = Date.now() - start;

mkdirSync(root + '.kiro', { recursive: true });
appendFileSync(root + '.kiro/hook-runs.log', `${new Date().toISOString()},${name},${code},${ms}\n`);
process.exit(code);
