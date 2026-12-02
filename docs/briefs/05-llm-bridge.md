# Brief 05: llm-bridge ("Medium" mode)

**Goal.** Let an AI take one side of a TTY conversation, within the limits of the protocol: 6.5 characters per second, uppercase, no error correction, half-duplex turns.

**Why it is the innovation.** Baudot has no error correction; an LLM is a strong reader of noisy text. We pair them in both directions: the model repairs garbled input, and its output is shaped to what a TTY can carry.

## Modes

1. **Assistant**: a TTY user converses with an AI assistant.
2. **Auto-attendant**: answers an organization's TTY line from a short org profile, answers simple questions, takes a message.
3. **Helper** (hearing side): repairs incoming text and rewrites the hearing person's replies into short TTY-style text.

## In scope

- `/medium` route; mode picker; visible banner that decoded text is sent to an AI provider.
- Turn segmentation: a turn ends on `GA`, `GA OR SK`, `SK`, or 4 s of silence.
- Repair layer: raw text + per-character confidence + alternate-shift reading of low-confidence spans go to the model; UI shows raw, repaired and reply side by side.
- Output post-processor: TTY character set, at most 140 characters, ends with ` GA`.
- Streaming: start transmitting as tokens arrive; encoder queue paces output.
- `apps/bridge`: one SSE endpoint; per-IP rate limit; token cap; no content logging; kill switch `MEDIUM_ENABLED`.
- Prompts as versioned files in `apps/bridge/prompts/`.
- Safety: disclosure on first turn; emergency phrases stop the conversation with the 911 message; self-harm phrases return crisis resources (verify 988 TTY access first).

## Out of scope

Speech-to-text, phone-line connection (that is brief 07), storing conversations.

## Acceptance criteria (draft)

- LB-1 Every reply passes the post-processor property test (character set, length, ends with ` GA`).
- LB-2 First tone of a reply plays within 2.5 s of the end of the user's turn.
- LB-3 On a fixed set of garbled inputs (shift errors, dropped characters), the repaired text matches the clean text for at least 80% of cases (target).
- LB-4 Every phrase in the emergency test set triggers the emergency message, including garbled spellings.
- LB-5 With `MEDIUM_ENABLED=false` the route shows a clear "unavailable" state and sends nothing.
- LB-6 No audio is ever sent to the server; only text in Medium mode.

## Prompt for Kiro

> Create a Requirements-First feature spec named `llm-bridge` from the attached brief `docs/briefs/05-llm-bridge.md`, following steering `llm-bridge.md`. Keep the brief's IDs (LB-1 ... LB-6). Include correctness properties for the output post-processor and the emergency guardrail. The design must cover the SSE contract between `apps/web` and `apps/bridge`, the repair prompt, and how the transmit queue paces streamed tokens.
