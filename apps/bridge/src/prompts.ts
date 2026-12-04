import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { MediumRequest } from '@ghostline/medium';

/** Prompts are versioned files (steering llm-bridge.md). Change them through the spec. */
export const PROMPT_VERSION = 'v1';
/** Version label for turns that also used the errands prompt (LB-11). */
export const ERRANDS_PROMPT_VERSION = 'v1+errands';

const dir = fileURLToPath(new URL(`../prompts/${PROMPT_VERSION}/`, import.meta.url));
const read = (name: string) => readFileSync(dir + name, 'utf8');
const FILES = {
  common: read('common.md'),
  assistant: read('system-assistant.md'),
  attendant: read('system-attendant.md'),
  helper: read('system-helper.md'),
  user: read('user-turn.md'),
  errands: read('system-errands.md'),
};

const fill = (tpl: string, vars: Record<string, string>) => tpl.replace(/\{\{(\w+)\}\}/g, (_, k: string) => vars[k] ?? '');

/**
 * `errands`: append the errands prompt (Assistant mode with contacts and a tool-calling provider).
 * It comes after common.md, so the TTY rules there still apply to every reply.
 */
export function buildPrompt(req: MediumRequest, opts: { errands?: boolean } = {}): { system: string; user: string } {
  const errands = opts.errands === true && req.mode === 'assistant' && !!req.contacts?.length;
  const contacts = (req.contacts ?? []).map((c) => (c.label ? `${c.name} (${c.label})` : c.name)).join('\n');
  const system = `${FILES.common}\n${fill(FILES[req.mode], { orgProfile: req.orgProfile?.trim() || '(none given)' })}${errands ? `\n${fill(FILES.errands, { contacts })}` : ''}`;
  const history = req.history.length ? req.history.map((h) => `${h.who.toUpperCase()}: ${h.text}`).join('\n') : '(start of call)';
  const candidates = req.turn.candidates.length
    ? req.turn.candidates.map((c) => `${c.start}-${c.end}: ${JSON.stringify(c.alt)} (raw ${JSON.stringify(req.turn.raw.slice(c.start, c.end))})`).join('\n')
    : '(none)';
  const task =
    req.task === 'reply'
      ? errands
        ? 'Write REPAIRED and REPLY, or REPAIRED and a send_message call.'
        : 'Write REPAIRED and REPLY.'
      : req.task === 'repair'
        ? 'Write REPAIRED, then REPLY: GA.'
        : 'Write REPAIRED for the caller turn, and REPLY with the TTY-style rewrite of the draft.';
  const user = fill(FILES.user, {
    history,
    raw: JSON.stringify(req.turn.raw),
    confidence: req.turn.confidence.map((c) => c.toFixed(2)).join(' ') || '(none)',
    candidates,
    draft: req.draft ? JSON.stringify(req.draft) : '(none)',
    task,
  });
  return { system, user };
}
