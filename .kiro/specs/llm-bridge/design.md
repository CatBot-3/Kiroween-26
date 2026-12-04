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
  contacts?: Array<{ name: string; label?: string }>; // assistant only, <= 5 (LB-11, section "Errands")
}
```

Response `text/event-stream`, events in this order:

| Event | Data | When |
| --- | --- | --- |
| `repaired` | `{ text }` | Once, when the repaired reading is known (before any token) |
| `guardrail` | `{ kind: 'emergency' \| 'self-harm', text }` | Instead of tokens, when a guardrail fires |
| `errand` | `{ to, text }` | Assistant mode with contacts only: a proposed message, after `repaired` and instead of tokens (LB-11, section "Errands") |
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

## Errands (LB-11, decision 21)

Added by amendment on 2026-12-04. In Assistant mode the AI may propose one errand type: a short message to a saved contact. The bridge only proposes. The browser reads the message back, waits for the caller's `Y`, and only then delivers it to a simulated recipient on the page. Nothing leaves the page, and the bridge keeps nothing.

### Files

```text
packages/medium/src/errands.ts            contacts check, rules parser, proposal check, fixed texts, isConfirmation, errandStep (pure)
packages/medium/src/errands.test.ts       examples
packages/medium/src/errands.prop.test.ts  properties P-R1 to P-R4
packages/medium/src/protocol.ts           MediumRequest.contacts; MediumEvent 'errand'
apps/bridge/src/providers/types.ts        a provider stream item is text or { action }
apps/bridge/src/providers/mock.ts         rules -> action, in Assistant mode with contacts
apps/bridge/src/pipeline.ts               action -> guardrails already passed -> checkProposal -> 'errand' + 'done'
apps/bridge/prompts/v1/system-errands.md  task 17.5 only: errand instructions for a language model
apps/bridge/src/errandTool.ts             task 17.5 only: the send_message tool definition
apps/web/src/medium/useErrands.ts         React state around errandStep: contacts, timer, hang-up, recipient inbox
apps/web/src/medium/processTurn.ts        pending confirmation handled before any request; 'errand' event -> read-back
apps/web/src/medium/ErrandPanels.tsx      Contacts, errand status, Simulated recipient
apps/web/src/medium/errandCall.ts         "Simulate an errand call" script
tools/e2e/errand-check.mjs                browser check medium-errand (base URL as first argument)
```

### One errand, end to end (mock provider)

1. The AI has answered (disclosure sent, LB-7.3). The caller types `TELL ANNA I WILL BE LATE FOR DINNER GA`.
2. Browser: the turn closes; `checkSafety` runs on the raw text, its alternate-shift reading and the baseline repair (LB-4.3). No hit and nothing pending, so it posts the turn with `contacts: [{ name: 'ANNA', label: 'DAUGHTER' }]`.
3. Bridge: guardrails on the raw text, then the provider. The mock repairs with `baselineRepair`, applies the rules, and yields the action `{ type: 'message', to: 'ANNA', text: 'I WILL BE LATE FOR DINNER' }` after its `REPAIRED` line. The pipeline emits `repaired`, runs the repaired-text guardrail, checks the proposal against the request's contacts, and emits `errand { to, text }`, then `done { reply: <read-back> }`. No `token` events on an errand turn.
4. Browser: `errandStep` checks the proposal again, this time against the page's own contacts, and moves to `pending`. It transmits the read-back, built in the browser from the same object that will be delivered: `MESSAGE TO ANNA: I WILL BE LATE FOR DINNER. TYPE Y TO SEND OR N GA` (66 characters, about 11 s of tones). Nothing is delivered yet.
5. When the read-back burst ends, the 60 s deadline starts (LB-11.2).
6. The caller types `Y GA`. The turn closes, and `checkSafety` runs first (LB-11.4). Then `errandStep` sees a confirmation: it delivers the message to the Simulated recipient panel and transmits `SENT TO ANNA GA`. This turn is never posted to the bridge.
7. A reply typed in the panel, `OK SEE YOU SOON`, is transmitted as `MESSAGE FROM ANNA: OK SEE YOU SOON GA`.

Because the read-back and the delivery come from one proposal object, the text the caller confirms is exactly the text delivered (LB-11.1). Whatever words a model chose, the caller confirms what was read back.

### Fixed texts

| Name | Text | When |
| --- | --- | --- |
| `readBack(p)` | `MESSAGE TO <NAME>: <TEXT>. TYPE Y TO SEND OR N GA` (no `.` added if the text already ends in `.`, `?` or `!`) | Proposal accepted (LB-11.1) |
| `SENT_REPLY(p)` | `SENT TO <NAME> GA` | Confirmed and delivered |
| `NOT_SENT` | `NOT SENT GA` | Declined, any other turn, or timeout (LB-11.2) |
| `unknownContactReply` | `I CAN ONLY SEND TO SAVED CONTACTS: ANNA, BOB GA` | Name not saved (LB-11.3) |
| `TOO_LONG` | `THAT MESSAGE IS TOO LONG. PLEASE KEEP IT TO 80 CHARACTERS GA` | Text over `ERRAND_MAX_CHARS` |
| `NOT_SET_UP` | `SORRY I COULD NOT SET UP THAT MESSAGE. PLEASE ASK AGAIN GA` | Malformed or empty action |
| `incomingReply(n, t)` | `postProcessReply('MESSAGE FROM <NAME>: ' + t)` | Reply from the simulated recipient (LB-11.5) |

Limits keep every text within LB-1 without cutting a message: at most 5 contacts, names of 1 to 15 characters, and messages of at most `ERRAND_MAX_CHARS = 80` after `normalizeForTty`. The longest read-back is then 11 + 15 + 2 + 80 + 2 + 22 = 132 characters, and the longest unknown-contact reply is 120. A message is never truncated: if it is too long, the caller is asked for a shorter one. The recipient's reply box limits its length so that `MESSAGE FROM <NAME>: ... GA` fits in 140 characters (118 for ANNA), and it shows the `SendPreview`.

### Contacts

`{ name: string; label?: string }`. Names are uppercased and may use A-Z, space, apostrophe and hyphen, 1 to 15 characters, unique. Labels follow the same rules, up to 20 characters. The page starts with `ANNA (DAUGHTER)` and lets the user add (up to 5) and remove contacts. Contacts live only in the tab's memory: a reload brings back the default list. They are sent with each Assistant-mode turn, so a model can understand "MY DAUGHTER". The mock rules match names only.

### Rules parser (mock provider, LB-11.6)

`findErrandIntent(raw, repaired, contacts)` returns `{ kind: 'message', to, text }`, `{ kind: 'unknown', name }`, or `null`:

1. Tokenize the repaired reading. `baselineRepair` keeps token positions, so each token also has its raw reading. A token names a contact if either reading equals a saved name. This matters because the repairer can change a name (it reads `BEN` as `BEEN`). Raw tokens that are saved names keep their raw reading inside the message too.
2. Skip lead-in words at the start: `HI HELLO OK OKAY PLEASE CAN COULD WOULD WILL YOU I ID WANT LIKE TO`.
3. The next word must be `TELL`, `SEND`, `MESSAGE` or `TEXT`. Then skip one optional filler: `TO`, `A MESSAGE TO`, `A TEXT TO` or `A NOTE TO`.
4. If the next word names a saved contact: skip one optional `THAT`, `SAYING`, `TO SAY` or `TO`. The message is the rest of the turn, with the end token (`GA`, `SK`, `GA OR SK`) and trailing spaces removed. An empty message gives `null`.
5. If the next word is not a saved name and not in `WORDS` (the 563-word common-English list the baseline repairer uses; it has ME, YOU, IT, HER, THEM, MY, A, THE, FOR, ABOUT, WHAT), the result is `{ kind: 'unknown' }`. So `TELL BOB HI GA` lists the saved names, while `TELL ME A JOKE GA` is an ordinary turn. A name that is also a common word (BILL) is only an errand when it is saved.

The verb must come at the start (after lead-ins), so `DID YOU TELL ANNA` is not an errand. The mock is a set of rules, not a model, and the page says so.

For an unknown name, the mock yields an action for the unknown `to`. The bridge's proposal check then produces the listing reply, which is the same code path a model's action takes.

### Confirmation (LB-11.2)

`isConfirmation(text)`: uppercase, remove a trailing end token and trailing `.` or `!`, collapse spaces; true only for `Y` or `YES`. The browser applies it to the baseline repair of the turn. That is the repaired reading here, because a confirmation turn never goes to the bridge, so it also never reaches the model. A missed shift turns `Y` into `6`, and `6` is not accepted, so the message is cancelled. That is the safe direction: a lost confirmation costs the caller one retry, while a wrong send cannot be undone. `YES PLEASE` also cancels: the read-back says exactly what to type.

### State machine (pure, `errandStep`)

```ts
interface ErrandState {
  pending: { id: number; to: string; text: string; deadline: number | null } | null;
  turn: number;          // id of the latest caller turn seen
  proposedTurn: number;  // last turn id that produced an accepted proposal
  nextId: number;
}
type ErrandInput =
  | { type: 'turn'; turn: number; raw: string; repaired: string }   // a caller turn closed
  | { type: 'proposal'; turn: number; to: string; text: string }    // 'errand' event from the bridge
  | { type: 'readBackEnded'; at: number }                           // read-back burst end, AudioContext s
  | { type: 'tick'; now: number; receiving: boolean }               // once a second while pending
  | { type: 'hangup' };
type ErrandEffect =
  | { type: 'transmit'; text: string }
  | { type: 'deliver'; id: number; to: string; text: string }
  | { type: 'cancelled'; id: number; reason: 'declined' | 'timeout' | 'hangup' | 'guardrail' };
function errandStep(s: ErrandState, input: ErrandInput, contacts: Contact[]): { state: ErrandState; effects: ErrandEffect[]; handled: boolean };
```

| State | Input | Result |
| --- | --- | --- |
| any | `turn` with a guardrail hit (`checkSafety` on raw, alternate-shift reading, repaired) | `pending` cleared, `cancelled: guardrail`, no transmit, `handled: false`, so the normal guardrail path transmits its message (LB-11.4) |
| pending | `turn`, `isConfirmation(repaired)` | `deliver` + transmit `SENT_REPLY`, `pending` cleared, `handled: true` |
| pending | any other `turn` | `cancelled: declined` + transmit `NOT_SENT`, `handled: true` (this turn is not posted) |
| idle | `turn` | `turn` id recorded, `handled: false` (normal Medium turn) |
| idle | `proposal` for the latest turn, not yet proposed, contact saved, text ok | `pending` set, transmit `readBack` |
| idle | `proposal`, contact not saved / too long / empty | transmit `unknownContactReply` / `TOO_LONG` / `NOT_SET_UP`; stays idle |
| any | `proposal` for an older turn, for a turn that already proposed, or while pending | ignored, no effects (duplicates and retried streams, LB-11.7) |
| pending | `readBackEnded(at)` | `deadline = at + 60` |
| pending | `tick(now, receiving: false)` with `now >= deadline` | `cancelled: timeout` + transmit `NOT_SENT` |
| pending | `tick` while `receiving` | nothing: the caller is typing, and that turn will be the answer |
| pending | `hangup` | `cancelled: hangup`, no transmit (the page shows NOT SENT) |

`deliver` is produced in exactly one place: the pending-to-idle step on a confirmation turn. Each proposal id therefore reaches it at most once. Retries cannot repeat it, because the confirmation turn is handled in the browser with no network call. Nothing in the project retries streams today; the property tests replay proposals anyway, so any retry added later stays covered.

### Bridge

- `MediumRequest.contacts?: Array<{ name: string; label?: string }>`. `validateRequest` allows it only when `mode === 'assistant'`, with the limits above; anything else is a 400 with a message that names the field (LB-10.1). The phone bridge never sends contacts, so a phone call never gets an errand.
- `MediumEvent` gains `{ event: 'errand'; data: { to: string; text: string } }`. On an errand turn the order is `repaired`, `errand`, `done` (`reply` is the read-back, for logs and clients that ignore `errand`). No `token` events are sent on that turn.
- Provider stream items become `string | { action: unknown }`. Text is handled as today. Only the mock yields actions in tasks 17.1 to 17.4. The three consumers of `stream()` (`pipeline.ts`, `setup.ts`, `providers.test.ts`) skip non-text items, except the pipeline.
- Pipeline, when an action item arrives in Assistant mode with contacts: if `repaired` has not been emitted, emit the baseline repair and run its guardrail first. Then `checkProposal(to, text, contacts)`. If it is ok, emit `errand` and `done`, then stop reading the provider. An unknown name, a too-long text or an empty text sends the matching fixed text through the reply shaper as a normal reply. An action after any reply token has been emitted is ignored, because the caller already has that text. Actions in other modes, or without contacts, are ignored.
- Hold-back gate (chosen with option B at review, because a model can write reply text before its tool call): in Assistant mode with contacts, if a saved name or label appears as a word in the raw text, its baseline repair or the model's `REPAIRED` line, the pipeline holds the shaped reply chunks instead of emitting them. At the end of the stream with no action, the held chunks are emitted in order; on an action, they are dropped. Turns that name no saved contact stream as before, so LB-2 is unchanged for them. A turn that names a contact pays the model's whole generation time before its first tone.
- `GET /api/health` gains `errands: boolean`: true for the mock (rules) and for providers whose adapter offers the tool (`Provider.errands`), false otherwise. The page sends contacts only when it is true.
- LB-11.8: no module-level errand state; contacts are read from the request and dropped with it. The request log line stays as it is (time, method, path, status, duration, mode). A test captures the logger for an errand turn and asserts that neither the contact name nor the message text appears. The timing record gains no text either: its `path` label becomes `errand`.

### Browser

- `useErrands` holds the contacts, the `ErrandState`, the recipient inbox and the outgoing reply queue, all in memory. It runs effects: `transmit` goes through the same ordered `send` chain as replies, and `deliver` goes to the inbox. While a message is pending it ticks once a second: `now` is `ctx.currentTime`, and `receiving` is true when characters of an open caller turn are buffered. `hangup` is sent on Reset and on unmount.
- `processTurn`: the local guardrail block calls `errands.turn()` first, which clears any pending message, then transmits the guardrail as today. With no guardrail hit and a message pending, `errands.turn()` handles the turn: the row shows the raw and repaired text and the reply (`SENT TO ANNA GA` or `NOT SENT GA`), and no request is made. Otherwise the request carries `contacts` (Assistant mode only). On an `errand` event: `errands.propose(turnId, data)` transmits what it returns, later tokens for that turn are ignored, and the row status becomes `errand-pending`.
- Row statuses (words plus icon, never colour alone): `errand-pending` "✉ Read back. Waiting for Y; nothing sent yet", `errand-sent` "✉ Sent to ANNA (simulated recipient)", `errand-cancelled` "Not sent".
- **Contacts** panel, shown in Assistant mode: the list with a Remove button per contact, and an Add form (Name, Relationship) with labels and an error message that says what to fix. Note: "Contacts stay in this tab. Their names are sent with each turn and the server keeps nothing."
- **Errand status** line (`role="status"`, polite): "Waiting for the caller to type Y. Nothing has been sent. Cancels in 60 s.", then "Sent to ANNA" or "Not sent (declined / no answer in 60 s / call ended / emergency message sent)".
- **Simulated recipient** panel: "Simulated recipient. GhostLine sends no email or SMS; messages stay on this page." It lists delivered messages (to, text, time). For each contact that has received a message there is a "Reply as ANNA" box with `SendPreview` and **Send reply to caller**. A reply waits while a confirmation is pending or the caller is typing, then goes through the send chain. The signal indicator already shows the transmission (accessibility steering).
- Privacy banner in Assistant mode with contacts: "...the decoded text of the call and the names of your saved contacts are sent to an AI provider..." (LB-11.8).
- **Simulate an errand call** (`errandCall.ts`). It is disabled, with a visible reason, if ANNA is not a saved contact or the bridge is unavailable. The script:
  1. Reset if a call is in progress, then switch to Assistant mode.
  2. Answer as AI, and wait until the disclosure is queued. Waiting on `answer()` avoids the race noted in WORKLOG row 42.
  3. Play the caller `TELL ANNA I WILL BE LATE FOR DINNER GA` (our encoder, phone channel at 24 dB SNR) after `txBusyUntil + outputLatency + 0.4 s`.
  4. Wait up to 30 s for a pending message, then play `Y GA` after the read-back ends. If no read-back comes, stop with "The errand demo stopped: the AI did not read a message back."
  5. The note under the buttons names each step. Estimated length: about 30 s from the press to `SENT TO ANNA GA`, about 8 s of it the disclosure. To be measured in task 17.4.

### Real model: two ways to propose an errand (B chosen at review)

Both use the same browser contract (`errand` event), the same `checkProposal`, the same state machine and the same prompt file. They differ only in how the model's action reaches the pipeline as `{ action }`. Tasks 17.1 to 17.4 are the same for both. The prompt, `prompts/v1/system-errands.md`, is appended to the Assistant system prompt only when contacts are present, with `{{contacts}}`. It tells the model to propose only for listed names, keep the caller's words, write at most 80 characters, and never say a message was sent. The other prompt files stay byte for byte the same; `done.promptVersion` becomes `v1+errands` on those turns.

**A. One JSON action line in the reply text, for all six providers.** The output format gains an optional second line, `ACTION: {"type":"message","to":"ANNA","text":"I WILL BE LATE FOR DINNER"}`, followed by `REPLY: GA`.
- Code: after the `REPAIRED` line, the pipeline buffers the next line only while it could still begin with `ACTION:` (a few characters), so streaming of ordinary replies is not delayed. `parseErrandAction(line)` in `packages/medium` strips the label and code fences, then requires a JSON object with exactly `type: 'message'`, `to` and `text` as strings. It returns the `{ action }` item the mock already yields. No adapter changes. This covers Anthropic, OpenAI, DeepSeek, Gemini and Bedrock in one change, because all of them already return text.
- Cost tonight: about 1.5 to 2 h. That is the parser (about 50 lines), the prompt file, and tests on recorded model outputs: valid, code-fenced, malformed, unknown name, too long, `ACTION` after `REPLY`, `ACTION` in another mode. A property checks that splitting the same output into deltas at any point gives the same events.
- Risk: format drift (bad JSON, a missing or misplaced line) is handled defensively. It ends in no errand or the `NOT_SET_UP` reply, never in a send. If the model puts `ACTION` after reply text that was already streamed, the action is ignored, but that text may already have said something like "OK I WILL TELL HER". A caller could type an `ACTION:` line themselves. In Assistant mode the caller is the TTY user who owns the contacts, so that equals asking, and the read-back and `Y` still gate it.

**B. Each provider's native tool calling.** One tool, `send_message { to: enum(contact names), text: string, maxLength 80 }`, with `tool_choice: auto`.
- Code: the OpenAI-compatible adapter sends `tools` and accumulates `choices[0].delta.tool_calls[].function.arguments` until `finish_reason: tool_calls`. That one change covers OpenAI, DeepSeek (tool calls in non-thinking mode: api-docs.deepseek.com/guides/tool_calls, read 2026-12-04) and Gemini (function calling on the OpenAI-compatible endpoint: aistudio.google.com/docs/openai, read 2026-12-04; the page shows only a non-streaming example, so streamed tool deltas from Gemini are unverified). The Anthropic adapter sends `tools`, handles `content_block_start` of type `tool_use`, and accumulates `input_json_delta.partial_json` until `content_block_stop` (platform.claude.com streaming docs, read 2026-12-04). Bedrock would need `toolConfig` and ConverseStream `toolUse` deltas, and tool support depends on the model.
- Providers tonight: OpenAI, DeepSeek and Gemini (one adapter) plus Anthropic, which is 4 of the 5 real providers. Bedrock would have no errands, or would need A as a fallback, which means building both.
- Cost tonight: about 3.5 to 4.5 h, with recorded-stream tests per wire format, as in task 12.
- Risk: text can arrive before the tool call. Anthropic's own streaming example sends "Okay, let's check the weather..." before its `tool_use` block. Our browser transmits reply text as it streams (LB-2), so either the bridge holds back Assistant-mode text until the stream ends, which spends the 2.5 s budget on every Assistant turn with contacts, or some text reaches the caller before the read-back. This option also changes the two adapters that every real-provider reply uses, including Auto-attendant, so a bug breaks ordinary replies too. None of it can be tested live tonight without a key.
- Benefit: the provider enforces the arguments' schema (an enum of saved names, a maximum length), models are trained for this format, and the action is kept apart from the text the caller sees. It is the better long-term design, and it can replace A later without changing the browser or the `errand` event.

Kiro recommended A for tonight. Neither option has been run against a real model. Task 14, the first live provider run, is still open and needs the owner's key. So task 17.5 will be verified with recorded outputs, plus one live run only if the owner supplies a key and names the provider for the clip.

**Chosen at review (owner, 2026-12-04): B.** Details for task 17.5:
- Tool `send_message`, offered only in Assistant mode with contacts. Description: "Send a short message for the caller to one of their saved contacts. GhostLine reads it back and sends it only after the caller types Y." Parameters: `{ to: string, enum of saved names; text: string }`, both required (`apps/bridge/src/errandTool.ts`). The schema uses only keywords every provider accepts; the 80-character limit is stated in the description, not as `maxLength`, and there is no `additionalProperties`, because Gemini's function declarations accept a subset of JSON Schema. `strict` is not used; `checkProposal` checks every field anyway.
- Providers tonight: OpenAI, DeepSeek and Gemini through `OpenAICompatProvider` (`tools`, `tool_choice: 'auto'`; tool-call fragments accumulated per `index`, taken as 0 when it is missing; the action is yielded at `finish_reason` or at the end of the stream), and Anthropic through `AnthropicProvider` (`tools`, `tool_choice: { type: 'auto' }`; `content_block_start` of type `tool_use`, `input_json_delta` fragments, parsed at `content_block_stop`). Arguments that do not parse yield an invalid action, which gives `NOT_SET_UP`. Bedrock gets no tool and no errands (`errands: false` in health, and the page says errands are not available with this provider). A custom OpenAI-compatible endpoint (`MEDIUM_BASE_URL`) is sent the tool too; an endpoint that rejects `tools` fails Assistant turns that carry contacts. That is a known risk, not handled tonight.
- `Provider.errands`: `'rules'` (mock), `'tools'` (the two adapters), or absent (Bedrock). The pipeline appends `system-errands.md` and passes the tool only for `'tools'`.
- `system-errands.md` comes after `common.md`, so the TTY rules there apply to every reply; it must not contradict them, and it asks for the message text in uppercase plain words. The prompt tells the model: for a request to message a saved contact, write the `REPAIRED` line, call `send_message` with the caller's own words, and write no `REPLY` line; never say a message was sent; for a name that is not saved, do not call the tool and reply with the saved names. The hold-back gate (section "Bridge") covers models that write text first anyway.
- Tests: recorded stream shapes per wire format (a text-only reply; REPAIRED text then a tool call; a tool call split over many fragments; arguments that do not parse; Gemini-style chunks without `index`), each shown to yield the same `{ action }` the mock yields; request bodies carry `tools` only in Assistant mode with contacts. The model replies in these fixtures come from a stand-in model, a Kiro sub-agent given the exact system prompt, user turn and tool definition (owner, 2026-12-04, because no provider key is configured; steering `testing.md`). They are labelled as such and are not a provider run, so task 14 stays open.

### Not covered

- Caller identity: Assistant mode assumes that the caller is the TTY user who saved the contacts. On a real phone number anyone could call. Errands are browser-only, and the phone bridge sends no contacts. A real deployment would need caller identification first.
- Model paraphrase: a model may reword the message. The read-back shows exactly what will be delivered, and the caller confirms that text.
- A model saying "sent" without an errand: the prompt forbids it, but no code checks the model's free text for it.

### Testing (errands)

- `errands.prop.test.ts` (fast-check, fixed seed): random input sequences (turns biased to `Y GA`, `YES GA`, `N GA`, ordinary words and guardrail phrases; proposals for current, old and repeated turns, saved and unsaved names, long and non-ASCII texts; ticks; read-back ends; hang-ups) run through `errandStep`.
  - P-R1, no send without an immediate Y: every `deliver` comes from the first `turn` after its proposal was accepted, with no timeout or hang-up in between, and that turn passes `isConfirmation` and no guardrail.
  - P-R2, an emergency phrase always cancels: for any pending state, a turn containing any `EMERGENCY_PHRASES` or `SELF_HARM_PHRASES` entry, plain or with one garble (as in P-E2), gives no `deliver`, clears `pending` and returns `handled: false`.
  - P-R3, never more than one send per confirmation: at most one `deliver` per proposal id, total deliveries no more than accepted proposals, and replaying any proposal input never adds a pending message or a delivery.
  - P-R4, the reply shape always holds: every `transmit` text and every `incomingReply` is in the TTY character set, at most 140 characters, ends with ` GA`, and equals `postProcessReply` of itself.
- `errands.test.ts`: rules parser examples (four verbs, fillers, lead-ins, `TELL ME A JOKE`, `DID YOU TELL ANNA`, unknown name, `BEN` read as `BEEN`, lowercase), read-back texts and lengths, `isConfirmation` (`Y`, `YES`, `Y SK`, `6`, `YES PLEASE`), contacts validation.
- `apps/bridge`: an errand turn gives `repaired`, `errand`, `done` and no tokens; no errand in Attendant or Helper mode or without contacts; unknown name gives the listing reply; `TELL ANNA I HAVE CHEST PAIN` gives the guardrail and no errand; contacts validation errors; logs contain no name or message text; the same request twice gives the same events (no state carried).
- `apps/web`: `processTurn` with a fake client and line: the read-back is transmitted and tokens are not; `Y` delivers once and makes no request; `N` transmits `NOT SENT GA` and delivers nothing; an emergency turn while pending transmits only the emergency message; the timeout via ticks; Reset while pending shows NOT SENT.
- Browser, `tools/e2e/errand-check.mjs` (check `medium-errand`): `/medium` against the bridge with the mock provider. Simulate an errand call, then wait for the read-back row, the message in the Simulated recipient panel, and exactly one delivery after a further 5 s. Send a reply as ANNA and see `MESSAGE FROM ANNA: ... GA` sent. Every existing check must still pass.

## Booking (LB-12, extends decision 20)

Added by amendment on 2026-12-04 (booking lane). In Auto-attendant mode the AI front desk of the fictional clinic can book an appointment in a simulated calendar. It follows errands step by step: the bridge only proposes, the browser reads the booking back, and the slot is booked only if the caller's very next turn is `Y`. The calendar lives in the tab; the page sends the open slots with each Auto-attendant turn, and the bridge keeps nothing. A real organization would connect its own system behind the same tool.

### Files

```text
packages/medium/src/booking.ts            calendar, labels, open slots, proposal check, fixed texts, mock rules, bookingStep (pure; usable by the phone bridge later)
packages/medium/src/booking.test.ts       examples
packages/medium/src/booking.prop.test.ts  properties P-B1 to P-B6
packages/medium/src/errands.ts            exports its text helpers for booking.ts; no behaviour change
packages/medium/src/protocol.ts           MediumRequest.calendar (Auto-attendant only); MediumEvent 'booking'
apps/bridge/src/providers/types.ts        a stream item may also be { booking }; Provider.booking
apps/bridge/src/providers/mock.ts         booking rules in Auto-attendant mode with a calendar
apps/bridge/src/pipeline.ts               booking item -> checkBooking -> 'booking' + 'done'
apps/bridge/src/server.ts                 health gains booking
apps/bridge/src/bookingTool.ts            task 18.5 only: the book_appointment tool
apps/bridge/prompts/v1/system-booking.md  task 18.5 only: booking instructions for a language model
apps/web/src/medium/useBooking.ts         React state around bookingStep: calendar, bookings, timer, hang-up, reset
apps/web/src/medium/processTurn.ts        pending booking handled before any request; 'booking' event -> read-back
apps/web/src/medium/BookingPanels.tsx     Clinic calendar (simulated) panel and booking status line
apps/web/src/medium/booking.css           styles for that panel only (the shared styles are not edited)
apps/web/src/medium/bookingCall.ts        "Simulate a booking call" script
apps/web/src/medium/MediumPage.tsx        clinic profile (reading (a)), panel, button, banner
tools/e2e/booking-check.mjs               browser check medium-booking (base URL as first argument)
```

### Calendar

- `makeCalendar(today: Date, seed = CALENDAR_SEED)` returns `{ today, days, slots }`. `today` is the date's weekday (`SUN` to `SAT`); `days` are the next three weekdays after it (Friday, Saturday and Sunday all give `MON TUE WED`). There are no same-day slots, so a slot is never in the past.
- Slots start every 30 minutes from 9 AM to 3:30 PM: 14 a day, 42 in all. A slot is `{ label, day, dayIndex, minutes, taken }`. `taken` comes from a small seeded generator indexed by day position and time, so one seed gives one taken pattern whatever the date. With `CALENDAR_SEED = 2026` about 40% are taken and the first morning keeps at least three open slots (example test).
- Labels: weekday, space, 12-hour time with no leading zero, `:30` only on half hours, then `AM` or `PM`: `MON 9AM`, `MON 9:30AM`, `MON 12PM`, `MON 3:30PM`. The longest has 11 characters. `SLOT_LABEL` is the pattern the bridge validates against.
- `openSlots(cal, bookings)`: slots not taken by the seed and not booked in this tab, in time order.
- `findSlots(open, { day?, part? }, max = 3)`: open slots on that day and in that part (`MORNING` before 12 PM, `AFTERNOON` from 12 PM), at most three.
- The page builds the calendar once, from the browser's local date when `/medium` loads. **Reset calendar** clears this tab's bookings; the seeded slots stay as they were.

### Fixed texts

| Name | Text | When |
| --- | --- | --- |
| `bookingReadBack(p)` | `BOOK <SLOT> FOR <NAME>: <REASON>. TYPE Y TO BOOK OR N GA` (no `.` added if the reason ends in `.`, `?` or `!`) | Proposal accepted (LB-12.2) |
| `bookedReply(p)` | `BOOKED <SLOT> FOR <NAME> GA` | Confirmed and booked |
| `NOT_BOOKED` | `NOT BOOKED GA` | Declined, any other turn, or timeout (LB-12.3) |
| `slotNotOpenReply(open)` | `THAT TIME IS NOT OPEN. OPEN TIMES: <up to 3 slots> GA`, or `SORRY THERE ARE NO OPEN TIMES ON THE NEXT 3 WEEKDAYS GA` | Proposed slot not open (LB-12.4) |
| `NAME_PROBLEM` | `PLEASE TYPE YOUR NAME IN LETTERS, UP TO 30 CHARACTERS GA` | Name empty, too long or with other characters |
| `REASON_TOO_LONG` | `PLEASE GIVE THE REASON IN A FEW WORDS, UP TO 40 CHARACTERS GA` | Reason over `BOOKING_REASON_MAX` |
| `BOOKING_NOT_SET_UP` | `SORRY I COULD NOT SET UP THAT BOOKING. PLEASE ASK AGAIN GA` | Empty reason, or arguments that do not parse |
| `noLongerOpenReply(slot)` | `SORRY <SLOT> IS NO LONGER OPEN. NOT BOOKED GA` | At confirmation the slot is no longer open (a guard; the state machine should never reach it) |

Limits keep every text within LB-1 without cutting: names of 1 to `BOOKING_NAME_MAX = 30` characters (A-Z, space, apostrophe, hyphen, period; starting with a letter; no `GA` or `SK` word), reasons of 1 to `BOOKING_REASON_MAX = 40` after `normalizeForTty`, labels of at most 11. The longest read-back is 5 + 11 + 5 + 30 + 2 + 40 + 1 + 23 = 117 characters. A name or reason is never truncated: the caller is asked again.

### Rules parser (mock provider, LB-12.8)

`findBookingIntent(raw, repaired, history, open, cal)` reads the turn on both readings (raw first, because the repairer can change `MON`, times and names) and returns one of:

- `{ kind: 'propose', slot, name, reason }`: a slot, a name and a reason are known. The slot is passed on even when it is not open, so the bridge's proposal check answers it (the same path a model's action takes).
- `{ kind: 'ask', slot, missing }`: a slot is known; the name or the reason is missing.
- `{ kind: 'offer', slots, closedWeekend }`: booking intent with no single slot; up to three open slots that match the day and part, or the first three open slots if none match.
- `null`: not a booking turn; the mock answers as before.

Booking intent: the turn has `BOOK`, `BOOKING`, `APPOINTMENT`, `SEE THE DOCTOR`, `SEE A DOCTOR`, `FREE`, `AVAILABLE` or a time, or the AI's last turn in `history` was a booking offer or ask. A time is `10AM`, `10 AM`, `10:30`, `10:30AM` or a bare hour from 1 to 12 next to `AT`; hours 9 to 11 without AM or PM read as morning and 12 to 3 as afternoon (the clinic's hours). A day is a weekday name or its first three letters; `TOMORROW` is the first calendar day, and when a weekend lies between today and that day, `closedWeekend` is set. A slot is the open or taken slot with that day and time; a time without a day matches every day, and gives a slot only when exactly one open slot has it (otherwise an offer of those). Name: the words after `MY NAME IS`, `NAME IS`, `THIS IS`, `I AM` or `IM`, up to three words, stopping at `AND`, `FOR`, `IT`, `PLEASE`, punctuation or an end token, taken from the raw text as typed; after `THIS IS`, `I AM` and `IM` a first word from the common-word list is not a name (`I AM SICK`). Reason: the words after `FOR A`, `FOR AN`, `FOR MY`, `ABOUT` or `REASON IS`, up to the end of the clause, at most six words. Slot, name and reason are looked for in the turn first, then in the caller's earlier turns in `history` (newest first).

Mock replies (with the mock's `(DEMO, NO AI MODEL)` prefix; each fits 140 characters, example test):
- offer: `OPEN TIMES: MON 9AM, MON 10AM OR MON 11:30AM. TYPE A TIME, YOUR NAME AND THE REASON GA`, with `CLOSED WEEKENDS.` first when `closedWeekend`, or `NONE OPEN THEN.` first when nothing matched the day or part asked for (then the first three open slots are offered).
- ask: `TO BOOK MON 10AM I NEED YOUR NAME AND THE REASON FOR THE VISIT GA` (or only the missing one).
- propose: the `REPAIRED` line, then a `{ booking }` item instead of a reply.

### Confirmation and state machine (pure, `bookingStep`)

`isConfirmation` from errands, applied to the baseline repair of the turn (a confirmation turn never goes to the bridge). `6` is not `Y`, and `YES PLEASE` cancels, as for errands.

```ts
interface BookingState {
  pending: { id: number; slot: string; name: string; reason: string; deadline: number | null } | null;
  bookings: Booking[];  // made in this tab: { id, slot, name, reason }
  turn: number; proposedTurn: number; nextId: number;
}
type BookingInput =
  | { type: 'turn'; turn: number; raw: string; repaired: string }
  | { type: 'proposal'; turn: number; slot: unknown; name: unknown; reason: unknown }
  | { type: 'readBackEnded'; id: number; at: number }
  | { type: 'tick'; now: number; receiving: boolean }
  | { type: 'hangup' }
  | { type: 'resetCalendar' };
type BookingEffect =
  | { type: 'transmit'; text: string }
  | { type: 'book'; booking: Booking }
  | { type: 'cancelled'; id: number; slot: string; name: string; reason: 'declined' | 'timeout' | 'hangup' | 'guardrail' | 'not-open' };
function bookingStep(s: BookingState, input: BookingInput, cal: Calendar): { state: BookingState; effects: BookingEffect[]; handled: boolean };
```

The table of `errandStep` applies with `deliver` replaced by `book`, `SENT_REPLY` by `bookedReply`, `NOT_SENT` by `NOT_BOOKED` and the contact check by `checkBooking(slot, name, reason, openSlots(cal, s.bookings))`. Two rows are added: a confirmation turn whose slot is no longer open gives `cancelled: not-open` and `noLongerOpenReply` instead of `book`; `resetCalendar` empties `bookings` and keeps `pending`. `book` is produced in exactly one place, the pending-to-idle step on a confirmation turn, and appends to `bookings` in the same step, so a slot can be booked only while it is open and only once.

### Bridge

- `MediumRequest.calendar?: { today: 'SUN' | ... | 'SAT'; open: string[] }`. `validateRequest` allows it only when `mode === 'attendant'`; `open` has at most 42 unique labels matching `SLOT_LABEL`. Anything else is a 400 that names the field. The phone bridge sends no calendar, so a phone call never books.
- `MediumEvent` gains `{ event: 'booking'; data: { slot: string; name: string; reason: string } }`. On a booking turn the order is `repaired`, `booking`, `done` (`reply` is the read-back); no `token` events.
- Provider stream items become `string | { action } | { booking: BookingAction }`, with `BookingAction = { slot: unknown; name: unknown; reason: unknown } | { invalid: true }`. `Provider.booking?: 'rules' | 'tools'`: the mock has `'rules'`; the two adapters get `'tools'` in task 18.5; Bedrock has none.
- Pipeline, when a booking item arrives in Auto-attendant mode on a reply task with a calendar and `provider.booking` set: if `repaired` has not been emitted, emit the baseline repair and run its guardrail first. Then `checkBooking` against the request's open slots. If it is ok, emit `booking` and `done`, then stop reading the provider. Otherwise send the matching fixed text through the reply shaper as a normal reply. A booking item after any reply token, in another mode, or without a calendar is ignored.
- `GET /api/health` gains `booking: boolean`, true when the provider has `booking`. The page sends the calendar only when it is true.
- LB-12.9: no module-level booking state; the open slots are read from the request and dropped with it. The request log line is unchanged. A test captures the logger for a booking turn and asserts that neither the name, the reason nor a slot label appears. The timing record's `path` label becomes `booking`.

### Browser

- `useBooking` builds the calendar once and holds the `BookingState` and the last outcome, in memory. It runs effects (`transmit` through the same ordered send chain as replies), ticks once a second while a booking is pending (as `useErrands`), sends `hangup` on Reset and on unmount, and `resetCalendar` from the panel.
- `processTurn` in Auto-attendant mode with booking available: `booking.step({ type: 'turn' })` runs first (guardrails, then the pending booking), exactly as errands do in Assistant mode; a handled turn shows the raw and repaired text and the reply (`BOOKED ...` or `NOT BOOKED GA`) and makes no request. Otherwise the request carries `calendar`. On a `booking` event, `booking.step({ type: 'proposal' })` transmits what it returns, later tokens of that turn are ignored, and the row status becomes `booking-pending`.
- Row statuses (icon plus words): `booking-pending` "📅 Read back. Waiting for Y; nothing booked yet", `booking-booked` "📅 Booked (simulated calendar)", `booking-cancelled` "✕ Not booked".
- **Booking status** line (`role="status"`, polite): "Waiting for the caller to type Y to book MON 10AM for SAM LEE. Nothing has been booked. It is cancelled 60 s after the read-back.", then "Booked MON 10AM for SAM LEE (simulated calendar)." or "Not booked: the caller did not type Y / no answer within 60 s / the call ended / a safety message was sent instead / the time was no longer open".
- **Clinic calendar (simulated)** panel, in Auto-attendant mode: the note "Simulated: GhostLine is not connected to a real calendar or booking system. A real organization decides how its line works and would connect its own system behind the same tool." (LB-7.6), a table per day (`<table>` with a caption; one row per time; the state as words: Open, Taken, Booked for SAM LEE: COUGH), the list of bookings made in this tab, and **Reset calendar**. Its styles are in `booking.css`, next to the component, using the page's existing colour tokens.
- Privacy banner in Auto-attendant mode with booking available: "...the decoded text of the call and the open appointment times are sent to an AI provider..." (LB-12.9).
- Default Auto-attendant profile (reading (a)): "Riverside Community Clinic / (A fictional clinic for this demo.) / Open Monday to Friday 9 AM to 4 PM, closed weekends. / Appointments are 30 minutes." `/medium` still opens in Assistant mode (decision 27 (a)).
- **Simulate a booking call** (`bookingCall.ts`). It is disabled, with a visible reason, if the bridge is unavailable or health has no `booking`. The script:
  1. Reset if a call is in progress, then switch to Auto-attendant mode.
  2. Answer as AI, and wait until the disclosure is queued.
  3. Play the caller `I NEED TO SEE THE DOCTOR TOMORROW MORNING GA` (our encoder, phone channel at 24 dB SNR) after `txBusyUntil + outputLatency + 0.4 s`.
  4. Wait up to 40 s for that turn's reply to be queued. The slot is the first open slot label in the reply text, or else the first of `findSlots(open, { day: first day, part: 'morning' })`. Play `<SLOT> PLEASE. MY NAME IS SAM LEE AND IT IS FOR A COUGH GA`.
  5. Wait up to 40 s for a pending booking, then play `Y GA` after the read-back ends. If no read-back comes, stop with "The booking demo stopped: the AI did not read a booking back."
  6. The note under the buttons names each step. Estimated length about 75 s, to be measured in task 18.4.

### Real model (task 18.5, native tool calling as decision 23 chose for errands)

- Tool `book_appointment`, offered only in Auto-attendant mode with a calendar that has at least one open slot, because an empty `enum` is not valid JSON Schema (`apps/bridge/src/bookingTool.ts`); with no open slot the booking prompt still lists `(none)`. Description: "Book an appointment for the caller in the clinic calendar. GhostLine reads the booking back and books it only after the caller types Y. Use only an open slot from the list. name: the caller's name as they typed it, at most 30 characters. reason: a few plain words, at most 40 characters." Parameters `{ slot: string, enum of the open slots; name: string; reason: string }`, all required; the same schema subset as `send_message` (no `maxLength`, no `additionalProperties`). `checkBooking` checks every field anyway.
- Adapters: tool-call collection is keyed by tool name, so `send_message` still yields `{ action }` and `book_appointment` yields `{ booking }`, with the same fragment handling (OpenAI-compatible: per `index`, 0 when missing, at `finish_reason` or the end of the stream; Anthropic: `tool_use` blocks, `input_json_delta`, parsed at `content_block_stop`). Arguments that do not parse yield `{ booking: { invalid: true } }`, which gives `BOOKING_NOT_SET_UP`.
- `prompts/v1/system-booking.md` is appended after the attendant prompt only for `'tools'` providers with a calendar, with `{{today}}`, `{{days}}` and `{{open}}`. It tells the model: list at most three open slots in one reply when asked what is free; ask for the name and the reason, one item per turn, if missing; when the slot, name and reason are known, write the `REPAIRED` line, call `book_appointment`, and write no `REPLY` line; never say an appointment is booked. The other prompt files stay byte for byte the same, so the repair eval is unaffected; `done.promptVersion` becomes `v1+booking` on those turns.
- Hold-back gate (reading (g)): in Auto-attendant mode with a calendar and a `'tools'` provider, the reply text is held until the stream ends when the turn or any caller turn in `history` has booking intent words or a time (`mentionsBooking`), so a model that writes text before its tool call does not reach the caller first. Other attendant turns stream as before.
- Tests: recorded stream shapes per wire format (text reply; REPAIRED then a booking tool call; fragments; unparsable arguments; chunks without `index`; a `send_message` call in Auto-attendant mode is ignored); request bodies carry `book_appointment` only in Auto-attendant mode with a calendar. Model replies come from a stand-in model (decision 24), saved as `apps/bridge/src/providers/standin-booking.fixture.json` with its source header; they are not provider runs, and task 14 stays open.

### Not covered

- Caller identity and real availability: the calendar is simulated, and anyone can book any open slot in their own tab.
- Moving or cancelling an appointment on the line; the panel's Reset is the only undo.
- Model paraphrase: the read-back shows exactly what will be booked, and the caller confirms that.

### Testing (booking)

- `booking.prop.test.ts` (fast-check, fixed seed): random input sequences (turns biased to `Y GA`, `YES GA`, `N GA`, `6 GA`, ordinary words and guardrail phrases; proposals for current, old and repeated turns, open, taken and unknown slots, long and odd names and reasons; ticks; read-back ends; hang-ups; calendar resets) through `bookingStep` over calendars from random dates and seeds.
  - P-B1, no booking without an immediate Y: every `book` comes from the first `turn` after its proposal was accepted, with no timeout or hang-up in between, and that turn passes `isConfirmation` and no guardrail.
  - P-B2, only open slots: every `book` names a slot of the calendar that is not taken by the seed and not already in `bookings`.
  - P-B3, never a double booking: `bookings` never holds one slot twice.
  - P-B4, a guardrail always cancels: for any pending state, a turn with any emergency or self-harm phrase, plain or with one garble, gives no `book`, clears `pending` and returns `handled: false`.
  - P-B5, one booking per confirmation: at most one `book` per proposal id, no more bookings than accepted proposals, and replaying any proposal never adds a pending booking or a booking.
  - P-B6, the reply shape always holds: every `transmit` text, and every mock booking reply for random calendars and turns, is in the TTY character set, at most 140 characters, ends with ` GA`, and equals `postProcessReply` of itself.
- `booking.test.ts`: labels and calendar from fixed dates (Monday, Friday, Sunday), seed stability, `findSlots`, `checkBooking` examples, read-back texts and lengths, rules parser examples (the scripted call's three turns, `TOMORROW` on a Friday, a taken slot, a time on several days, name from raw text, missing name or reason, `WHAT TIME DO YOU OPEN` is not a booking).
- `apps/bridge`: a booking turn gives `repaired`, `booking`, `done` and no tokens; no booking in Assistant or Helper mode or without a calendar; a taken slot gives the listing reply; `BOOK MON 10AM FOR SAM LEE, I HAVE CHEST PAIN` gives the guardrail and no booking; calendar validation errors; logs hold no name, reason or slot; the same request twice gives the same events; health `booking`.
- `apps/web`: `processTurn` with a fake client and line: the read-back is transmitted and tokens are not; `Y` books once and makes no request; `N` transmits `NOT BOOKED GA`; an emergency turn while pending transmits only the emergency message; the timeout through ticks; Reset while pending shows NOT BOOKED; errands in Assistant mode are unchanged.
- Browser, `tools/e2e/booking-check.mjs` (check `medium-booking`): `/medium` against the bridge with the mock provider. Simulate a booking call, then wait for the read-back row, see the slot still open before `Y`, then `BOOKED <SLOT> FOR SAM LEE GA`, the slot shown as booked in the calendar panel, exactly one booking after a further 5 s, and the calendar open again after **Reset calendar**. `medium-errand` and every smoke check must still pass.
