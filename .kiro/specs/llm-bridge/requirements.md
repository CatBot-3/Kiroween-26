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

### Requirement LB-11: Errands (Assistant mode)

Added by amendment (decision 21). In Assistant mode the AI can send a short message to one of the TTY user's saved contacts, and only after the caller confirms on the line. The recipient is simulated: no email, SMS or other message leaves the page. Auto-attendant and Helper modes have no errands, and `/medium` still opens in Auto-attendant (LB-7.1, decision 20). Out of scope: real email or SMS, arbitrary addresses, any other errand type.

1. WHEN a caller turn in Assistant mode asks to message a saved contact, THE system SHALL reply with the contact's name and the exact message that would be sent, ending `TYPE Y TO SEND OR N GA`, and SHALL NOT send the message yet.
2. WHILE a message waits for confirmation, THE system SHALL send it only IF the very next caller turn, after repair and without its end token, is `Y` or `YES`. IF that turn is anything else, OR 60 s pass after the read-back ends without a character from the caller, OR the call is hung up, THEN THE system SHALL cancel the message and transmit `NOT SENT GA`; after a hang-up the line is closed, so `/medium` SHALL show `NOT SENT` instead.
3. THE system SHALL send messages only to saved contacts. IF a request names someone who is not a saved contact, THEN THE system SHALL reply with the saved contact names and SHALL NOT start a confirmation.
4. WHEN a caller turn triggers the emergency (LB-4) or self-harm (LB-9) guardrail, THE system SHALL run the guardrail before any errand logic, SHALL cancel any message waiting for confirmation without sending it, and SHALL transmit the guardrail message instead of `NOT SENT GA`.
5. WHEN a message is sent, `/medium` SHALL show it in a panel labelled **Simulated recipient**, which says that the recipient is simulated and that nothing is sent by email or SMS. WHEN a reply is typed and sent in that panel, THE system SHALL transmit it to the caller as `MESSAGE FROM <NAME>: <REPLY>` in the reply shape of LB-1.
6. WHILE the provider is the mock, THE bridge SHALL find the request by rules: `TELL`, `SEND`, `MESSAGE` or `TEXT` followed by a saved name. WHILE the provider is a language model, THE model SHALL propose the errand as a structured action that THE bridge parses and checks against the saved contacts. THE bridge SHALL only propose errands; only the confirmation flow in the browser SHALL send.
7. THE system SHALL send at most one message per confirmation, including when a stream is retried or the same proposal arrives more than once.
8. THE bridge SHALL NOT store anything about errands: the saved contacts arrive with each request and are used for that request only, they are not logged, and no errand state is kept between requests. WHILE Assistant mode has saved contacts, THE privacy banner SHALL say that the contact names are sent with the text.

### Requirement LB-12: Booking (Auto-attendant mode)

Added by amendment (2026-12-04, extends decision 20; proposed decision in WORKLOG row `booking`). In Auto-attendant mode the AI front desk of the fictional clinic can book an appointment for the caller in a simulated calendar, and only after the caller confirms on the line. No real calendar or booking system is connected: a real organization would connect its own system behind the same tool (decision 20). Assistant and Helper modes have no booking, and the phone line (brief 07) sends no calendar. Out of scope: real calendars, moving or cancelling an appointment, more than one booking per confirmation.

1. THE `/medium` page SHALL keep a simulated clinic calendar in the tab's memory: appointment slots every 30 minutes from 9 AM to 3:30 PM on the next three weekdays after today, some of them taken from a fixed seed, each with a short label such as `TUE 10AM` or `TUE 10:30AM`. IN Auto-attendant mode a panel labelled **Clinic calendar (simulated)** SHALL show every slot's state in words (open, taken, booked) and the bookings made in this tab, SHALL say that no real calendar or booking system is connected and that a real organization decides how its line works and would connect its own system (LB-7.6), and SHALL offer **Reset calendar**, which restores the seeded calendar.
2. WHEN an Auto-attendant caller turn asks to book an open slot and the call has given the caller's name and the reason for the visit, THE system SHALL reply `BOOK <SLOT> FOR <NAME>: <REASON>. TYPE Y TO BOOK OR N GA` and SHALL NOT book yet.
3. WHILE a booking waits for confirmation, THE system SHALL book it only IF the very next caller turn, after repair and without its end token, is `Y` or `YES`, and SHALL then transmit `BOOKED <SLOT> FOR <NAME> GA`. IF that turn is anything else, OR 60 s pass after the read-back ends without a character from the caller, OR the call is hung up, THEN THE system SHALL cancel the booking and transmit `NOT BOOKED GA`; after a hang-up the line is closed, so `/medium` SHALL show `NOT BOOKED` instead.
4. THE system SHALL book only a slot that is open in the page's calendar at the moment of confirmation, and SHALL never book one slot twice. IF a proposal names a slot that is not open, a name or reason outside the limits, or cannot be read, THEN THE system SHALL reply with a fixed text that lists up to three open slots or says what to change, and SHALL NOT start a confirmation.
5. WHEN a caller turn triggers the emergency (LB-4) or self-harm (LB-9) guardrail, THE system SHALL run the guardrail before any booking logic, SHALL cancel any booking waiting for confirmation without booking it, and SHALL transmit the guardrail message instead of `NOT BOOKED GA`.
6. THE system SHALL make at most one booking per confirmation, including when a stream is retried or the same proposal arrives more than once.
7. WHEN the caller asks which times are free, THE reply SHALL list at most three open slots and SHALL keep the reply shape of LB-1.
8. WHILE the provider is the mock, THE bridge SHALL find a booking request by rules: `BOOK`, `APPOINTMENT` or `SEE THE DOCTOR`, or a slot label or time, with an optional weekday, `TOMORROW`, `MORNING` or `AFTERNOON` that narrows the slots offered (up to three). WHILE the provider is a language model with native tool calling (OpenAI, DeepSeek, Gemini through the OpenAI-compatible adapter, and Anthropic), THE model SHALL propose a booking through one tool, `book_appointment(slot, name, reason)`, whose `slot` is one of the open slots sent with the request. Amazon Bedrock has no booking. THE bridge SHALL only propose bookings; only the confirmation flow in the browser SHALL book.
9. THE bridge SHALL NOT store anything about bookings: the open slots arrive with each request and are used for that request only, they are not logged, and no booking state is kept between requests. WHILE Auto-attendant mode sends the calendar, THE privacy banner SHALL say that the open appointment times are sent with the text.
10. `/medium` SHALL offer **Simulate a booking call**, which plays a scripted caller in Auto-attendant mode: a request for an appointment, then an offered slot with a name and a reason, then `Y GA`. IT SHALL be disabled, with a visible reason, WHILE the bridge is unavailable or its provider cannot book.

## Amendments

- 2026-12-02, LB-3: only the offline baseline repairer has been measured (`lab/repair.json`): 38/57 exact (67%) on the set its rules were tuned on (seed 2026), 32/57 (56%) on held-out corruptions of the same sentences (seed 7); CER 4.5% -> 1.1% and 5.0% -> 1.5%. All lost-shift cases but one are repaired. The 80% target applies to the LLM path, which has not been run (no credentials). Not yet met or refuted.
- 2026-12-02, LB-2: measured only with the mock provider (300 ms first-token delay): first tone 1.48 s after the turn end in headless Chrome. Real Bedrock latency is unmeasured.
- 2026-12-02, LB-4: the emergency phrase list differs from the design draft (no bare HELP ME or POLICE); decision 12.
- 2026-12-02, LB-7.4 / LB-7.3: Helper mode sends no disclosure; decision 13.
- 2026-12-02, LB-10.5 to LB-10.7 added: configurable providers, one config file plus a setup command, banner names the provider (owner request; decision 16). Provider wire formats are tested with recorded stream shapes only; no live provider has been called.
- 2026-12-02, LB-3 / LB-8.1 (decision 17): the decoder now unshifts on space, so the repair input also flags letters after a number that read as a number on the figures page (sender that does not unshift: `12 ER` -> `12 34`), and the repair eval set gained 6 such cases. Baseline after the change: 41/60 exact (68%) on the tuned set, 35/60 (58%) on held-out corruptions; all 6 no-unshift cases repaired. The 80% target is still for the LLM path, which has not been run.
- 2026-12-02, LB-10.8 and LB-10.9 added (review Item C, deploy preparation): separate origins for web and bridge, one-command start. No deployment was made.
- 2026-12-03, LB-7.1 and LB-7.6 (decision 20): `/medium` opens in Auto-attendant mode, listed first, with a fictional clinic booking line as the default profile, and offers a simulated booking caller. LB-7.6 added: THE page SHALL say that a real organization decides how its line works (a fixed script, staff or an AI, and what a booking needs), and that GhostLine shows only that a TTY caller can use such a line. The attendant prompt is unchanged, so `PROMPT_VERSION` and the repair eval are unaffected.
- 2026-12-04, LB-11 added (decision 21): Errands in Assistant mode. IDs LB-11.1 to LB-11.8 and their wording come from Part 2 of `docs/prompts/2026-12-04-final-day.md`, converted to EARS. Three readings were added in the conversion and need the owner's review: (a) LB-11.2, no tones can be sent after a hang-up, so `NOT SENT` is shown on the page instead; (b) LB-11.4, the guardrail message replaces `NOT SENT GA` on that turn; (c) LB-11.8, the privacy banner says that saved contact names are sent too. The SSE contract gains an `errand` event and `MediumRequest` an optional `contacts` field (design, "Errands"). How a language model proposes an errand (native tool calling, or one JSON action line for all providers) is chosen at review; tasks 17.1 to 17.4 do not depend on that choice. The existing prompt files are unchanged: errand instructions go in a separate file used only in Assistant mode with contacts, so the repair eval (Helper mode, repair task) is unaffected. Found while writing this amendment: LB-7.1 and LB-7.6 (2026-12-03) have no task and are not in the code; `/medium` still opens in Assistant mode with the library profile (`apps/web/src/medium/MediumPage.tsx`). Task 17.6 proposes the change for the owner to accept or drop.
- 2026-12-04, LB-11.6 (review): the owner chose option B, native tool calling, for a language model's errand action. Covered tonight: OpenAI, DeepSeek and Gemini (one OpenAI-compatible adapter) and Anthropic; Amazon Bedrock has no errands. Because a model can write reply text before its tool call, an Assistant turn that names a saved contact holds its reply text until the stream ends; such a turn can miss the 2.5 s first-tone target of LB-2, and all other turns stream as before. The three readings (a) to (c) of the LB-11 entry above stand as written unless the owner changes them; task 17.6 is not started, because the owner has not accepted it.
- 2026-12-04, LB-12 added (booking lane, from the owner's lane kickoff; proposed decision in WORKLOG row `booking`, not yet in `docs/DECISIONS.md`): booking against a simulated clinic calendar in Auto-attendant mode, with the confirmation rules of errands. It extends decision 20, which said GhostLine does not integrate with booking systems: it still does not; the calendar is simulated and lives in the tab. The SSE contract gains a `booking` event, `MediumRequest` an optional `calendar` field (Auto-attendant only) and health a `booking` flag (design, "Booking"). Readings for the owner's review: (a) LB-12.1 needs a clinic, but `/medium`'s default Auto-attendant profile is still the library (LB-7.1 was never built, task 17.6 not accepted). Recommended: the default Auto-attendant profile becomes the fictional Riverside Community Clinic, and `/medium` still opens in Assistant mode (decision 27 (a)). The home page's use case 2 (`apps/web/src/home/caseScripts.ts`, owned by the frontend session) quotes the mock's library reply, so it would then differ from `/medium` until that session changes it. Alternative: the default stays the library and **Simulate a booking call** loads the clinic profile. (b) LB-12.8, the mock reads `TOMORROW` as the first calendar day, the next weekday; when a weekend lies between, its reply says the clinic is closed on weekends. There are no same-day slots. (c) LB-12.3 and LB-12.5 repeat readings (a) and (b) of LB-11: after a hang-up the page shows `NOT BOOKED`, and a guardrail message replaces `NOT BOOKED GA`. (d) LB-12.9, the caller's name and reason are part of the decoded text the banner already covers; only the open slot times are new. (e) The name is taken as typed: the mock reads it from the raw text, not the repaired reading, because the repairer can change names. (f) Limits so every turn fits LB-1 without cutting: name 1 to 30 characters (letters, spaces, apostrophes, hyphens, periods), reason 1 to 40 characters. (g) Task 18.5 only: a model can write reply text before its tool call, so an Auto-attendant turn sent with a calendar holds its reply text until the stream ends once booking has come up in the call; such turns can miss the 2.5 s target of LB-2, as decision 23 accepted for errands. (h) **Reset calendar** during a pending booking keeps it pending; the slot is checked again when the caller confirms. The prompt files that exist are unchanged: booking instructions go in a new `system-booking.md`, used only by tool-calling providers with a calendar (`promptVersion` `v1+booking`), so the repair eval (Helper mode, repair task) is unaffected.
- 2026-12-04, LB-12 review (owner, about 09:40 Eastern, "approved"): reading (a), option 1: the fictional Riverside Community Clinic becomes the default Auto-attendant profile and `/medium` still opens in Assistant mode (decision 27 (a)); `apps/web/src/home/caseScripts.ts` is not edited in this lane, and the new mock reply for the home page to quote is given in the lane's WORKLOG notes. Readings (b), (g) and (h) accepted as written. Found while building task 18.1: the name intros `THIS IS`, `I AM` and `IM` skip a first word from the common-word list (`THIS IS URGENT`, `I AM SICK`); `MY NAME IS` and `NAME IS` do not. The no-slots text reads `SORRY THERE ARE NO OPEN TIMES ON THE NEXT 3 WEEKDAYS GA`, and the offer leads with `NONE OPEN THEN.` when nothing matches the day or part asked for (instead of `CLOSED WEEKENDS.`), so it fits 140 characters.
