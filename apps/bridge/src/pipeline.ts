import {
  EMERGENCY_MESSAGE,
  ReplyShaper,
  baselineRepair,
  checkSafety,
  swapShift,
  type MediumEvent,
  type MediumRequest,
} from '@ghostline/medium';
import { PROMPT_VERSION, buildPrompt } from './prompts.ts';
import type { Provider } from './providers/types.ts';

export interface PipelineDeps {
  provider: Provider;
  maxTokens: number;
  timeoutMs: number;
}

const REPAIRED = /^\s*REPAIRED\s*:\s*(.*)$/i;
const REPLY_LABEL = /^\s*REPLY\s*:\s*/i;
export const FALLBACK_REPLY = 'SORRY I HAD A PROBLEM. PLEASE TRY AGAIN GA';

/**
 * One Medium turn, independent of HTTP so the phone bridge can reuse it.
 * Order: guardrails on the raw text (no model call) -> model stream -> REPAIRED
 * line -> guardrails on the repaired text -> shaped reply tokens -> done.
 */
export async function runMediumTurn(req: MediumRequest, deps: PipelineDeps, emit: (e: MediumEvent) => void, outer?: AbortSignal): Promise<void> {
  const raw = req.turn.raw;
  const baseline = baselineRepair(raw);

  if (req.task !== 'rewrite') {
    const safety = checkSafety(raw, swapShift(raw), baseline);
    if (safety.kind) {
      emit({ event: 'repaired', data: { text: baseline } });
      emit({ event: 'guardrail', data: { kind: safety.kind, text: safety.message! } });
      emit({ event: 'done', data: { reply: safety.message!, stop: safety.kind === 'emergency', promptVersion: PROMPT_VERSION } });
      return;
    }
  }

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Error('provider timeout')), deps.timeoutMs);
  const onOuter = () => ac.abort(new Error('client went away'));
  outer?.addEventListener('abort', onOuter, { once: true });

  const shaper = new ReplyShaper();
  let buf = '';
  let phase = 'head' as 'head' | 'reply' | 'stopped';
  let repairedSent = false;

  const sendRepaired = (text: string): boolean => {
    repairedSent = true;
    const t = text.trim() || baseline;
    if (req.task !== 'rewrite') {
      const s = checkSafety(t);
      if (s.kind === 'emergency') {
        emit({ event: 'repaired', data: { text: t } });
        emit({ event: 'guardrail', data: { kind: 'emergency', text: EMERGENCY_MESSAGE } });
        emit({ event: 'done', data: { reply: EMERGENCY_MESSAGE, stop: true, promptVersion: PROMPT_VERSION } });
        return false;
      }
      if (s.kind === 'self-harm') {
        emit({ event: 'repaired', data: { text: t } });
        emit({ event: 'guardrail', data: { kind: 'self-harm', text: s.message! } });
        emit({ event: 'done', data: { reply: s.message!, stop: false, promptVersion: PROMPT_VERSION } });
        return false;
      }
    }
    emit({ event: 'repaired', data: { text: t } });
    return true;
  };

  const feedReply = (text: string) => {
    if (req.task === 'repair') return; // Helper repair: no reply
    const chunk = shaper.push(text);
    if (chunk) emit({ event: 'token', data: { text: chunk } });
  };

  try {
    const { system, user } = buildPrompt(req);
    for await (const delta of deps.provider.stream({ system, user, request: req, maxTokens: deps.maxTokens, signal: ac.signal })) {
      if (phase === 'stopped') break;
      if (phase === 'reply') {
        feedReply(delta);
        continue;
      }
      buf += delta;
      const nl = buf.indexOf('\n');
      if (nl >= 0) {
        const first = buf.slice(0, nl);
        const rest = buf.slice(nl + 1);
        const m = first.match(REPAIRED);
        if (m) {
          if (!sendRepaired(m[1])) {
            phase = 'stopped';
            ac.abort();
            break;
          }
          phase = 'reply';
          feedReply(rest.replace(REPLY_LABEL, ''));
        } else {
          // No label: the model answered directly. Use the baseline as the repaired reading.
          if (!sendRepaired(baseline)) {
            phase = 'stopped';
            ac.abort();
            break;
          }
          phase = 'reply';
          feedReply(buf);
        }
        buf = '';
      } else if (buf.length > 400) {
        if (!sendRepaired(baseline)) {
          phase = 'stopped';
          ac.abort();
          break;
        }
        phase = 'reply';
        feedReply(buf);
        buf = '';
      }
    }
    if (phase === 'stopped') return;
    if (phase === 'head') {
      // Stream ended without a newline.
      const m = buf.match(REPAIRED);
      if (!sendRepaired(m ? m[1].replace(/\bREPLY\s*:.*$/i, '') : baseline)) return;
      const replyPart = m ? (buf.match(/REPLY\s*:\s*(.*)$/i)?.[1] ?? '') : buf;
      feedReply(replyPart);
    }
    if (req.task === 'repair') {
      emit({ event: 'done', data: { reply: '', stop: false, promptVersion: PROMPT_VERSION } });
      return;
    }
    const last = shaper.finish();
    if (last) emit({ event: 'token', data: { text: last } });
    emit({ event: 'done', data: { reply: shaper.sent, stop: false, promptVersion: PROMPT_VERSION } });
  } catch (err) {
    if (outer?.aborted) return;
    if (!repairedSent) emit({ event: 'repaired', data: { text: baseline } });
    emit({ event: 'error', data: { message: err instanceof Error && /timeout/.test(err.message) ? 'The AI took too long to answer.' : 'The AI provider failed.' } });
    emit({ event: 'done', data: { reply: req.task === 'repair' ? '' : FALLBACK_REPLY, stop: false, promptVersion: PROMPT_VERSION } });
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onOuter);
  }
}
