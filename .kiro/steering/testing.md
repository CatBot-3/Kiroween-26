---
inclusion: fileMatch
fileMatchPattern: ["**/*.test.ts", "tools/eval/**", "fixtures/**", "lab/**"]
---
# Testing rules

## Three oracles, because one is not enough

1. **Round trip** (our encoder -> our decoder) proves the code is self-consistent, not that it is right. A shared misreading of the spec (bit order, mark/space swapped) passes round trip.
2. **minimodem cross-check** in both directions proves we match an independent implementation. Golden WAVs live in `fixtures/` so tests run without minimodem installed.
3. **Channel simulator** proves robustness: 8 kHz, 300-3400 Hz band, G.711 mu-law, noise, ±1% frequency offset, ±0.4 ms timing, dropouts.

## Property tests (fast-check, fixed seed in CI)

- decode(encode(s)) == normalize(s) for any string over the TTY character set, at 8, 44.1 and 48 kHz.
- normalize is idempotent.
- The encoder never emits more than 72 characters without a mode code.
- No character events from silence, white noise or a speech-like signal (false alarms at most 1 per minute).
- LLM reply post-processor output is always in the TTY character set, at most 140 characters, and ends with ` GA`.

## Metrics

- CER = (substitutions + deletions + insertions) / reference length, computed by edit distance.
- `pnpm eval:cer` sweeps SNR -12 to 30 dB in 3 dB steps, 10 seeds per point (`--quick`: 1 seed at 0, 15 and 30 dB). CI fails if CER at 15 dB rises more than 0.5 percentage points over `lab/cer-baseline.json`.
- When a change is meant to improve robustness, update the baseline in the same commit and say so in `docs/WORKLOG.md`.
## No AI provider key: a sub-agent stands in for the model (owner, 2026-12-04)
- `pnpm test` never calls a model. It uses the mock provider and recorded outputs.
- When a test needs what a language model would write (a new prompt, a tool call) and no provider key is configured, a sub-agent acts as the model. Kiro uses a Kiro sub-agent; other agents use their own sub-agent or a fresh session. Give it exactly what the bridge sends (the system prompt and user turn from `buildPrompt`, plus any tool definition) and ask for the model's reply only: its text, and any tool call with its arguments. Include cases that should not trigger the behaviour. Send the full system prompt, never a summary: it starts with `apps/bridge/prompts/v1/common.md`, the TTY rules (uppercase plain words, short, ends with GA, no emoji or markdown), so the stand-in answers as the AI side of a TTY call would.
- Save the replies as fixtures next to the test, with a header naming the source: `stand-in model: <agent> sub-agent (<model>), <date>; not a provider call`. Test code wraps them in each provider's wire format, using shapes from the provider docs; the sub-agent does not invent wire formats.
- Stand-in results are not provider measurements. They do not count for LB-2 (latency) or LB-3 (repair rate), and llm-bridge task 14 stays open until a run with a real key. In `docs/WORKLOG.md` write "stand-in model (<agent> sub-agent)", never a provider's name.
