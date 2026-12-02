import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The bridge's one config file. Gitignored (".env" in the root .gitignore). */
export const ENV_FILE = fileURLToPath(new URL('../.env', import.meta.url));

/**
 * Load apps/bridge/.env into process.env if it exists (Node's built-in loader,
 * no dependency). Variables already set in the environment win, so a host's
 * secret manager can override the file.
 */
export function loadEnvFile(path = process.env.GHOSTLINE_ENV_FILE || ENV_FILE): boolean {
  if (!existsSync(path)) return false;
  process.loadEnvFile(path);
  return true;
}

/** Parse KEY=VALUE lines (comments and blanks kept as null keys) for the setup tool. */
export function parseEnv(text: string): Array<{ key: string | null; line: string }> {
  return text.split(/\r?\n/).map((line) => {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    return { key: m ? m[1] : null, line };
  });
}

const quote = (v: string) => (/^[A-Za-z0-9_./:@+-]*$/.test(v) ? v : `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`);

/** Set or replace keys in .env text, keeping every other line and comment as it was. */
export function mergeEnv(text: string, values: Record<string, string>): string {
  const lines = parseEnv(text);
  const done = new Set<string>();
  const out = lines.map(({ key, line }) => {
    if (key && key in values) {
      done.add(key);
      return `${key}=${quote(values[key])}`;
    }
    return line;
  });
  while (out.length && out[out.length - 1] === '') out.pop();
  for (const [k, v] of Object.entries(values)) if (!done.has(k)) out.push(`${k}=${quote(v)}`);
  return out.join('\n') + '\n';
}
