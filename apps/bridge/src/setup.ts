// pnpm bridge:setup: choose an AI provider, enter its key and model, and write
// apps/bridge/.env (gitignored). The key is read without echo, never printed,
// and only sent to the provider you chose if you ask for a connection test.
import { existsSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { PROVIDER_IDS, type ProviderId } from '@ghostline/medium';
import { PROVIDERS } from './providers/catalog.ts';
import { ENV_FILE, mergeEnv } from './envFile.ts';
import { loadConfig } from './config.ts';
import { makeProvider } from './providers/index.ts';

const rl = createInterface({ input: stdin, output: stdout, terminal: !!stdin.isTTY });
const TARGET = process.env.GHOSTLINE_ENV_FILE || ENV_FILE;

// Buffered line reader: works for a person typing and for piped answers in scripts.
const lines: string[] = [];
const waiting: Array<(l: string | null) => void> = [];
let closed = false;
rl.on('line', (l) => (waiting.length ? waiting.shift()!(l) : lines.push(l)));
rl.on('close', () => {
  closed = true;
  while (waiting.length) waiting.shift()!(null);
});
let muted = false;
const rlOut = rl as unknown as { _writeToOutput?: (s: string) => void };
const writeOriginal = rlOut._writeToOutput?.bind(rl);
rlOut._writeToOutput = (s: string) => {
  if (!muted) writeOriginal?.(s);
  else if (s.includes('\n') || s.includes('\r')) stdout.write('\n');
};

async function ask(prompt: string): Promise<string> {
  stdout.write(prompt);
  const l = lines.length ? lines.shift()! : closed ? null : await new Promise<string | null>((r) => waiting.push(r));
  if (l === null) {
    console.error('\nInput ended. Nothing was written.');
    process.exit(1);
  }
  if (!stdin.isTTY) stdout.write('\n');
  return l.trim();
}

/** Ask without echoing what is typed (for the API key). */
async function askSecret(prompt: string): Promise<string> {
  muted = true;
  try {
    return await ask(prompt);
  } finally {
    muted = false;
  }
}

const existing = existsSync(TARGET) ? readFileSync(TARGET, 'utf8') : '';
const current = Object.fromEntries(
  existing
    .split(/\r?\n/)
    .map((l) => l.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*"?(.*?)"?\s*$/))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => [m[1], m[2]]),
);

console.log('\nGhostLine bridge setup. Writes apps/bridge/.env (never committed).\n');
PROVIDER_IDS.forEach((id, i) => console.log(`  ${i + 1}. ${PROVIDERS[id].label}${current.MEDIUM_PROVIDER === id ? '  (current)' : ''}`));
let provider: ProviderId | undefined;
while (!provider) {
  const a = (await ask(`\nProvider [1-${PROVIDER_IDS.length}]: `)).toLowerCase();
  provider = PROVIDER_IDS[Number(a) - 1] ?? PROVIDER_IDS.find((p) => p === a);
}
const info = PROVIDERS[provider];
const values: Record<string, string> = { MEDIUM_PROVIDER: provider };

if (info.keyEnv) {
  const have = current[info.keyEnv] ? ' (Enter keeps the saved key)' : '';
  console.log(`\nGet a key at ${info.keyUrl}`);
  const key = await askSecret(`${info.keyEnv}${have}: `);
  if (key) values[info.keyEnv] = key;
  else if (!current[info.keyEnv]) {
    console.error('A key is required for this provider. Nothing was written.');
    process.exit(1);
  }
}
if (provider === 'bedrock') {
  console.log('\nBedrock uses your AWS credentials (role, profile or AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY), not a key here.');
  const region = (await ask(`AWS_REGION [${current.AWS_REGION || 'us-east-1'}]: `));
  values.AWS_REGION = region || current.AWS_REGION || 'us-east-1';
}
if (info.kind !== 'mock') {
  const saved = current.MEDIUM_PROVIDER === provider ? current.MEDIUM_MODEL : '';
  console.log(`\nModel names: ${info.modelsUrl}`);
  let model = '';
  while (!model) model = (await ask(`MEDIUM_MODEL${saved ? ` [${saved}]` : ''}: `)) || saved || '';
  values.MEDIUM_MODEL = model;
}
const enable = (await ask(`\nTurn Medium mode on (MEDIUM_ENABLED=true)? [Y/n]: `)).toLowerCase();
values.MEDIUM_ENABLED = enable === 'n' || enable === 'no' ? 'false' : 'true';

writeFileSync(TARGET, mergeEnv(existing, values), { mode: 0o600 });
try {
  chmodSync(TARGET, 0o600);
} catch {
  /* not supported on this file system */
}
console.log(`\nSaved apps/bridge/.env (provider ${info.label}${values.MEDIUM_MODEL ? `, model ${values.MEDIUM_MODEL}` : ''}).`);

if (info.kind !== 'mock') {
  const t = (await ask('Send one short test request to the provider now? [y/N]: ')).toLowerCase();
  if (t === 'y' || t === 'yes') {
    try {
      process.loadEnvFile(TARGET);
      for (const [k, v] of Object.entries(values)) process.env[k] = v; // this run's answers win
      const p = makeProvider(loadConfig());
      const start = Date.now();
      let first = 0;
      let text = '';
      for await (const delta of p.stream({
        system: 'Reply in uppercase, under 10 words, ending with GA.',
        user: 'Say hello to a TTY caller.',
        request: { mode: 'assistant', task: 'reply', history: [], turn: { raw: 'HELLO GA', confidence: [], candidates: [] } },
        maxTokens: 60,
        signal: AbortSignal.timeout(30_000),
      })) {
        if (typeof delta !== 'string') continue; // errand actions are not part of this test
        if (!first) first = Date.now() - start;
        text += delta;
      }
      console.log(`OK: first text after ${first} ms. Reply: ${JSON.stringify(text.trim().slice(0, 80))}`);
    } catch (err) {
      console.error(`Test failed: ${err instanceof Error ? err.message : String(err)}`);
      console.error('Check the key and model name, then run pnpm bridge:setup again.');
    }
  }
}
console.log('\nStart the bridge with: pnpm bridge\n');
rl.close();
