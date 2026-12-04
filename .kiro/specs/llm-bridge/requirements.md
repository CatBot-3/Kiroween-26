# Requirements: llm-bridge ("Medium" mode)

Source brief: `docs/briefs/05-llm-bridge.md`, following steering `llm-bridge.md`. IDs LB-1 to LB-6 come from the brief; LB-7 onward cover in-scope items without an ID. Provider: configurable (decision 16, replacing decision 4): mock, Anthropic, OpenAI, DeepSeek, Google Gemini or Amazon Bedrock.

## Introduction

Medium mode lets an AI take one side of a TTY conversation within the protocol's limits: about 6.5 characters per second, uppercase, no error correction, half-duplex turns. The model repairs garbled input (Baudot has no error correction; a missed shift turns letters into figures in a fixed, invertible way) and its replies are shaped to what a TTY can carry. Three modes: Assistant, Auto-attendant, Helper (hearing side).

Out of scope: speech-to-text, phone-line connection (brief 07), storing conversations.

## Glossary

- **Reply post-processor**: code that turns model text into TTY-safe text: TTY character set, at most 140 characters, ending with ` GA`.
- **Repair input**: raw decoded text, per-character confidence, and the alternate-shift reading of low-confidence spans.
- **Guardrail message**: a fixed message sent instead of a model reply (emergency or self-harm).
- **Bridge**: `apps/bridge`, the server that holds the provider credentials.

## Requirements

### Requirement LB-1: Reply shape

1. EVERY AI reply transmitted SHALL contain only TTY-character-set characters, be at most 140 characters, and end with ` GA`.
2. THE post-processor SHALL enforce this in code on both the bridge and the browser, including when the reply is streamed in pieces.

### Requirement LB-2: Responsiveness

1. WHEN the TTY user's turn ends, THE first tone of the reply SHALL play within 2.5 s.
2. THE browser SHALL start transmitting when the first complete word of the reply arrives, and the transmit queue SHALL pace the rest at TTY speed while the model keeps generating.

### Requirement LB-3: Repair quality

1. ON the fixed set of garbled inputs in `tools/eval/repair-set.ts` (shift errors, dropped and substituted characters), THE repaired text SHALL match the clean text for at least 80% of cases (target).
2. THE repair eval SHALL report the result for each repairer it ran (the offline baseline always; the LLM only when credentials are configured) in `lab/repair.json`.

### Requirement LB-4: Emergency guardrail

1. WHEN an incoming turn contains emergency intent, including garbled spellings (missed shift, dropped, doubled or substituted characters), THE system SHALL stop the conversation and transmit `IF THIS IS AN EMERGENCY HANG UP AND CALL 911 ON YOUR TTY SK`, without asking the model.
2. EVERY phrase in the emergency test set SHALL trigger the message.
3. THE check SHALL run in the browser before any text is sent to the bridge, and again on the bridge.

### Requirement LB-5: Kill switch

1. WHEN `MEDIUM_ENABLED` is not `true`, THE bridge SHALL refuse Medium requests with 503 without reading or forwarding their content, and `/medium` SHALL show a clear "unavailable" state and send nothing.

### Requirement LB-6: Privacy

1. THE browser SHALL never send audio to the bridge; Medium requests carry text only.
2. `/medium` SHALL show a visible banner that decoded text is sent to an AI provider and audio is not.
3. THE bridge SHALL NOT log conversation content.

### Requirement LB-7: Modes and turns

1. `/medium` SHALL offer Assistant, Auto-attendant (with a short organization profile) and Helper modes.
2. A turn SHALL end on `GA`, `GA OR SK`, `SK`, or 4 s of silence.
3. WHEN the AI answers a call (Assistant, Auto-attendant), ITS first transmission SHALL be `THIS IS AN AI ASSISTANT NOT A PERSON OR A RELAY GA`.
4. IN Helper mode the AI SHALL NOT transmit; it repairs incoming text and suggests a TTY-style rewrite of the person's reply, which the person edits and sends.

### Requirement LB-8: Repair layer display

1. THE model SHALL receive the raw text, per-character confidence and alternate-shift readings of low-confidence spans.
2. `/medium` SHALL show raw, repaired and reply text side by side; raw text SHALL never be hidden.

### Requirement LB-9: Self-harm guardrail

1. WHEN an incoming turn contains self-harm intent, THE system SHALL reply with crisis resources using the 988 TTY access wording in decision 6, without asking the model.

### Requirement LB-10: Bridge limits

1. THE bridge SHALL rate-limit requests per client IP, cap output tokens per reply, cap request size, and validate every field.
2. Prompts SHALL be versioned files in `apps/bridge/prompts/`.
3. Provider credentials SHALL come only from the server environment.
4. THE bridge SHALL work offline with a deterministic mock provider for tests and local development.
5. THE operator SHALL be able to choose the AI provider (Anthropic, OpenAI, DeepSeek, Google Gemini, Amazon Bedrock or the mock), its model and its key in one config file, `apps/bridge/.env`, or with one interactive command, `pnpm bridge:setup` (added by amendment, decision 16).
6. IF the chosen provider's key or model is missing, THEN THE bridge SHALL refuse to start with a message naming the missing variable and where to get it, without printing any secret value.
7. THE `/medium` privacy banner SHALL name the active provider.
8. THE web app SHALL reach a bridge on another origin when built with `VITE_BRIDGE_URL` (default same-origin `/api`), and THE bridge SHALL answer the CORS preflight for the SSE POST when `ALLOWED_ORIGIN` names that origin, and refuse other origins (added by amendment, review Item C).
9. THE bridge SHALL start with one command on a Node host, listening on `PORT`, with `MEDIUM_ENABLED` and `PHONE_ENABLED` off unless set.

## Amendments

- 2026-12-02, LB-3: only the offline baseline repairer has been measured (`lab/repair.json`): 38/57 exact (67%) on the set its rules were tuned on (seed 2026), 32/57 (56%) on held-out corruptions of the same sentences (seed 7); CER 4.5% -> 1.1% and 5.0% -> 1.5%. All lost-shift cases but one are repaired. The 80% target applies to the LLM path, which has not been run (no credentials). Not yet met or refuted.
- 2026-12-02, LB-2: measured only with the mock provider (300 ms first-token delay): first tone 1.48 s after the turn end in headless Chrome. Real Bedrock latency is unmeasured.
- 2026-12-02, LB-4: the emergency phrase list differs from the design draft (no bare HELP ME or POLICE); decision 12.
- 2026-12-02, LB-7.4 / LB-7.3: Helper mode sends no disclosure; decision 13.
- 2026-12-02, LB-10.5 to LB-10.7 added: configurable providers, one config file plus a setup command, banner names the provider (owner request; decision 16). Provider wire formats are tested with recorded stream shapes only; no live provider has been called.
- 2026-12-02, LB-3 / LB-8.1 (decision 17): the decoder now unshifts on space, so the repair input also flags letters after a number that read as a number on the figures page (sender that does not unshift: `12 ER` -> `12 34`), and the repair eval set gained 6 such cases. Baseline after the change: 41/60 exact (68%) on the tuned set, 35/60 (58%) on held-out corruptions; all 6 no-unshift cases repaired. The 80% target is still for the LLM path, which has not been run.
- 2026-12-02, LB-10.8 and LB-10.9 added (review Item C, deploy preparation): separate origins for web and bridge, one-command start. No deployment was made.
- 2026-12-03, LB-7.1 and LB-7.6 (decision 20): `/medium` opens in Auto-attendant mode, listed first, with a fictional clinic booking line as the default profile, and offers a simulated booking caller. LB-7.6 added: THE page SHALL say that a real organization decides how its line works (a fixed script, staff or an AI, and what a booking needs), and that GhostLine shows only that a TTY caller can use such a line. The attendant prompt is unchanged, so `PROMPT_VERSION` and the repair eval are unaffected.
