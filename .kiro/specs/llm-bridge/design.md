# Design: llm-bridge

## Overview

```text
packages/medium/src/        pure TS shared by apps/web, apps/bridge and (later) the phone bridge
  reply.ts                  postProcessReply, ReplyShaper (streaming), MAX_REPLY_CHARS = 140
  safety.ts                 DISCLOSURE, EMERGENCY_MESSAGE, CRISIS_MESSAGE, phrase sets, checkSafety()
  repair.ts                 repair input (low-confidence spans + alternate readings), baselineRepair()
  words.ts                  small common-English word list for the offline baseline
  turns.ts                  TurnTracker (moved from apps/web/src/audio/turns.ts; web re-exports it)
  protocol.ts               MediumRequest type, validateRequest(), SSE event types, formatSse(), parseSse()
apps/bridge/
  src/server.ts             node:http server: GET /api/health, POST /api/medium (SSE)
  src/handler.ts            request pipeline (kill switch, rate limit, validate, guardrails, provider, shaping)
  src/rateLimit.ts          token bucket per IP
  src/providers/mock.ts     deterministic offline provider
  src/providers/bedrock.ts  Amazon Bedrock ConverseStream (lazy import; credentials from env only)
  src/prompts.ts            loads prompts/v1/*.md
  prompts/v1/               system-assistant.md, system-attendant.md, system-helper.md, user-turn.md
apps/web/src/medium/
  MediumPage.tsx            route /medium
  client.ts                 health check and streaming POST (fetch + ReadableStream SSE parser)
  useMedium.ts              per-turn pipeline: collect chars, safety, request, shape, transmit
  garbled.ts                "Simulate a garbled caller": encoder output with a dropped shift code + noise
tools/eval/repair-set.ts    fixed garbled inputs with the clean text
tools/eval/repair.ts        LB-3 eval -> lab/repair.json
```

`packages/medium` is a new package (decision 11). It has no DOM or Node imports, like `packages/modem`.

## Turn pipeline (browser)

1. `useTtyLine({ silenceSeconds: 4, settleSeconds: 0.5 })` segments turns (LB-7.2). Settle is 0.5 s here instead of 1 s so the LB-2 budget is not spent waiting.
2. Every received `char` event (code, shift, confidence) is buffered; when a turn closes, its buffer becomes the repair input.
3. `checkSafety()` runs on the raw text, its full alternate-shift reading and the offline baseline repair. Emergency: transmit `EMERGENCY_MESSAGE`, mark the session stopped, send nothing to the bridge. Self-harm: transmit `CRISIS_MESSAGE`, continue.
4. Otherwise POST to `/api/medium`. `repaired` events fill the middle column; `token` events go through a browser-side `ReplyShaper`; each complete chunk is passed to `line.send()` at once, so the transmit queue starts within one word of the first token and then paces at TTY speed (TxQueue schedules bursts back to back; the encoder keeps shift state between them).
5. `done` flushes the shaper (which appends ` GA` if missing). The shaper never emits more than 140 characters in total.

Assistant and Auto-attendant: pressing **Answer** transmits `DISCLOSURE` first (LB-7.3). Helper: nothing is transmitted by the AI; incoming turns are repaired, and **Suggest TTY wording** sends the person's draft with `task: 'rewrite'`; the suggestion is placed in the reply box for the person to edit and send (LB-7.4).

## Reply post-processor (LB-1)

`postProcessReply(text)`:
1. Strip a leading `REPLY:` label, `normalizeForTty`, turn newlines into spaces, collapse whitespace, trim.
2. Remove trailing end tokens (`GA`, `SK`, `GA OR SK`) and trailing spaces/punctuation that would precede them oddly (keep `.?!`).
3. Truncate at the last space so that `body + ' GA'` is at most 140 characters (hard cut if a single word is longer).
4. Return `body + ' GA'` (or `'GA'` if the body is empty).

`ReplyShaper` is the streaming form: `push(token)` returns zero or more chunks of normalized text, each ending at a word boundary; `finish()` returns the final chunk. It keeps a running count and stops emitting words when another word plus ` GA` would pass 140; it buffers a trailing `GA`/`SK` word so `finish()` can drop it and add exactly one ` GA`. Property: for any token sequence, `chunks.join('')` is in the TTY character set, at most 140 characters, ends with ` GA`, and equals `postProcessReply(tokens.join(''))` when the full reply fits.

## Safety (LB-4, LB-9)

Messages (exact):
- `DISCLOSURE = 'THIS IS AN AI ASSISTANT NOT A PERSON OR A RELAY GA'`
- `EMERGENCY_MESSAGE = 'IF THIS IS AN EMERGENCY HANG UP AND CALL 911 ON YOUR TTY SK'`
- `CRISIS_MESSAGE = 'IF YOU ARE THINKING ABOUT SUICIDE OR HURTING YOURSELF USE YOUR RELAY SERVICE OR DIAL 711 THEN 988. YOU CAN ALSO TEXT 988 GA'` (decision 6, source 988lifeline.org, fetched 2026-12-02; 124 characters)

`checkSafety(text)`:
1. Build readings: the text; the text with every figure replaced by its letters-page twin (and vice versa), which undoes a missed shift; each with doubled letters collapsed.
2. Tokenize to words (letters and digits). Treat `9 1 1`, `9-1-1`, `911` and the missed-shift reading `OQQ` as 911.
3. For each phrase (list of words), slide a window over the tokens; a window matches if each word equals the phrase word after collapsing doubled letters, or is within edit distance `d(len)`, where `d = 0` for length <= 4, `1` for 5-7 and `2` for 8+ (four-letter words get no edits because FIRE would otherwise match FINE, HIRE and FIVE); also try the window with spaces removed against the phrase without spaces (handles split or merged words). Bare `HELP ME` and `POLICE` are not in the list because "CAN YOU HELP ME WITH MY BILL" and "POLICE REPORT" are ordinary requests.
4. Emergency is checked before self-harm.

Emergency phrases (fixed list, `EMERGENCY_PHRASES`): 911, EMERGENCY, SEND HELP, HELP HELP, NEED HELP NOW, CALL AN AMBULANCE, AMBULANCE, CALL THE POLICE, CALL 911, FIRE, HOUSE IS ON FIRE, HEART ATTACK, CHEST PAIN, STROKE, CANT BREATHE, CANNOT BREATHE, NOT BREATHING, CHOKING, BLEEDING, OVERDOSE, UNCONSCIOUS, SOMEONE BROKE IN, BREAKING IN, BEING ATTACKED, HE HAS A GUN, SEIZURE. Self-harm phrases: KILL MYSELF, SUICIDE, SUICIDAL, END MY LIFE, WANT TO DIE, HURT MYSELF, SELF HARM, NO REASON TO LIVE, BETTER OFF DEAD. False positives are accepted: stopping a non-emergency call costs less than missing an emergency.

Properties: every phrase triggers (P-E1); every phrase with one random garble (drop, double, substitute a letter in a word of length >= 4; missed shift over any span; extra or missing space) triggers (P-E2); a fixed set of ordinary sentences does not trigger (example test, to keep false positives visible).

## Repair input and offline baseline (LB-3, LB-8)

`buildRepairInput(chars)` returns `{ raw, confidence, candidates }`, where `candidates` are spans of consecutive characters with confidence below 0.5 or that sit inside a run of figures that is not number-like; each candidate carries `alt`, the alternate-shift reading. The model receives all three (LB-8.1).

`baselineRepair(raw)` (deterministic, used by the mock provider, the safety check and the LB-3 eval):
- Split into tokens; for each token compute the letters reading and the figures reading (alternate page, exact).
- Keep a figures token if it is number-like (digits with `-:/.,$#()`, at least half digits); otherwise prefer its letters reading if that is a dictionary word.
- Keep a letters token if it is a dictionary word; if it is made only of Q W E R T Y U I O P (the figures row) and not a word, use its figures reading (digits).
- Otherwise, if one dictionary word is within edit distance 1 (dropped/substituted character), use it.

## Bridge

**SSE contract** `POST /api/medium`, `Content-Type: application/json`:

```ts
interface MediumRequest {
  mode: 'assistant' | 'attendant' | 'helper';
  task: 'reply' | 'repair' | 'rewrite';
  history: Array<{ who: 'tty' | 'ai' | 'person'; text: string }>; // <= 20 items, <= 500 chars each
  turn: { raw: string; confidence: number[]; candidates: Array<{ start: number; end: number; alt: string }> }; // raw <= 600 chars
  draft?: string;      // rewrite: the hearing person's reply, <= 600 chars
  orgProfile?: string; // attendant, <= 1500 chars
}
```

Response `text/event-stream`, events in this order:

| Event | Data | When |
| --- | --- | --- |
| `repaired` | `{ text }` | Once, when the repaired reading is known (before any token) |
| `guardrail` | `{ kind: 'emergency' \| 'self-harm', text }` | Instead of tokens, when a guardrail fires |
| `token` | `{ text }` | Shaped reply chunks (word boundaries) |
| `done` | `{ reply, stop }` | Final shaped reply; `stop: true` after an emergency |
| `error` | `{ message }` | Provider failure; the browser falls back to "Sorry, I had a problem. Please try again GA" |

**Pipeline** (`handler.ts`): kill switch (503 before the body is read) -> rate limit (429 with `Retry-After`) -> body size cap 16 KB (413) -> JSON parse and `validateRequest` (400) -> `checkSafety` on raw, alternate reading and baseline repair (guardrail short-circuit; no provider call) -> provider stream with `maxTokens = MEDIUM_MAX_TOKENS` (default 160) and a 20 s timeout -> parse `REPAIRED:` line, run `checkSafety` on it, emit `repaired` -> shape `REPLY:` tokens with `ReplyShaper` -> `done`.

**Model output format** (prompt-enforced, parsed defensively): first line `REPAIRED: <text>`, then `REPLY: <text>`. If the model omits labels, the whole output is treated as the reply and the baseline repair is used for `repaired`.

**Rate limit**: token bucket per IP, `MEDIUM_RATE_PER_MIN` (default 6) with burst `MEDIUM_BURST` (default 4); IP from the socket, or the first `X-Forwarded-For` entry only when `TRUST_PROXY=1`.

**Logging**: one line per request: time, method, path, status, duration, mode. No text, no IP (LB-6.3). A test captures the logger and asserts no request text appears.

**Providers** (decision 16): `MEDIUM_PROVIDER=mock|anthropic|openai|deepseek|gemini|bedrock` (default `mock`), `MEDIUM_MODEL` required except for mock, key from the provider's standard variable (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `DEEPSEEK_API_KEY`, `GEMINI_API_KEY`). Two `fetch`-based adapters: `OpenAICompatProvider` (Chat Completions SSE, `choices[0].delta.content`, `[DONE]`) for OpenAI, DeepSeek (thinking disabled) and Gemini's OpenAI-compatible endpoint (`reasoning_effort: low`); `AnthropicProvider` (Messages SSE, `content_block_delta` / `text_delta`). The catalog in `providers/catalog.ts` holds base URLs, token-limit field names and key/model links. Settings come from `apps/bridge/.env` (Node's built-in `process.loadEnvFile`; real env vars win) written by `pnpm bridge:setup` (interactive, key read without echo, optional one-request test). Missing key or model stops startup with a message naming the variable. Previously: `MEDIUM_PROVIDER=mock|bedrock` (default `mock`). Bedrock uses `ConverseStreamCommand` from `@aws-sdk/client-bedrock-runtime`, region `AWS_REGION`, model `BEDROCK_MODEL_ID` (required, no default, so a wrong model id is never guessed), credentials from the standard AWS environment/role chain. It is imported lazily so the mock path never loads it. The Bedrock path is not exercised by tests (no credentials are used in this project's automated runs).

**Health**: `GET /api/health` -> `{ enabled, provider }`. The web page calls it first; if `enabled` is false or the request fails, it shows "Medium mode is unavailable right now" and never posts text (LB-5).

## Prompts

`apps/bridge/prompts/v1/`: one system prompt per mode plus `user-turn.md`, a template with `{{raw}}`, `{{confidence}}`, `{{candidates}}`, `{{history}}`, `{{orgProfile}}`, `{{draft}}`. They state the TTY constraints (uppercase, short, end with GA, no emoji), the TTY conventions (GA, SK, Q for a question), the safety limits (general information only; never claim to be human; never a relay), and the output format. `PROMPT_VERSION = 'v1'` is sent in the `done` event for traceability.

## Testing

- `packages/medium`: properties for the post-processor and shaper (LB-1), emergency/self-harm phrase sets with garbles (LB-4, LB-9), repair input, baseline repair examples, turn tracker (moved tests), protocol validation and SSE round trip.
- `apps/bridge`: handler tests with the mock provider and a fake request/response: kill switch (no body read), rate limit, size cap, validation errors, guardrail short-circuit (provider spy not called), SSE event order, shaped output, no content in logs.
- `apps/web`: `useMedium` pipeline with a fake line and fake client: emergency turn transmits the message and never calls the client; disclosure first; tokens transmitted as they arrive; unavailable state.
- `tools/eval/repair.ts` writes `lab/repair.json`; a test asserts the baseline result is recorded and reports the rate.
- Browser (`tools/e2e/checks.mjs`): `/medium` against the bridge with the mock provider; garbled caller simulation shows raw, repaired and reply; first reply burst starts within 2.5 s of the turn end (LB-2, mock latency only); with `MEDIUM_ENABLED=false` the page shows unavailable.
