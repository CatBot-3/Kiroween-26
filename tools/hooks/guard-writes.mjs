#!/usr/bin/env node
// PreToolUse guard for write tools. Reads the hook's JSON event on stdin and
// blocks (exit 2) a write whose content contains a GPL license header or looks
// like an API key or secret. Enforces two AGENTS.md hard rules mechanically.
import { readFileSync } from 'node:fs';

let raw = '';
try {
  raw = readFileSync(0, 'utf8');
} catch {
  process.exit(0);
}

let text = raw;
try {
  const ev = JSON.parse(raw);
  // Collect every string in the tool input, whatever the tool's argument names are.
  const parts = [];
  const walk = (v) => {
    if (typeof v === 'string') parts.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(ev.tool_input ?? ev.toolInput ?? ev.input ?? ev);
  text = parts.join('\n');
} catch {
  /* not JSON: scan the raw text */
}

// Patterns are built from pieces so this file does not match itself.
const GPL = [
  new RegExp('GNU ' + 'General Public License', 'i'),
  new RegExp('GNU ' + 'Lesser General Public', 'i'),
  new RegExp('SPDX-License-Identifier:\\s*' + '(A|L)?GPL', 'i'),
];
const SECRETS = [
  /AKIA[0-9A-Z]{16}/, // AWS access key id
  /\bsk-(ant-|proj-)?[A-Za-z0-9_-]{20,}/, // OpenAI / Anthropic style keys
  /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /aws_secret_access_key\s*=\s*[A-Za-z0-9/+]{30,}/i,
  /\bAC[0-9a-f]{32}\b/, // Twilio account SID
];

for (const re of GPL) {
  if (re.test(text)) {
    console.error('guard-writes: blocked a write containing a GPL license header. No GPL code in GhostLine (AGENTS.md).');
    process.exit(2);
  }
}
for (const re of SECRETS) {
  if (re.test(text)) {
    console.error('guard-writes: blocked a write that looks like it contains a secret. Keys live only in the bridge server environment (AGENTS.md).');
    process.exit(2);
  }
}
process.exit(0);
