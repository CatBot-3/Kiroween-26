# GhostLine: Development Document

Kiroween 2026 entry, Resurrection category. Drafted 2026-11-29 during planning with Claude (claude.ai chat); see `docs/WORKLOG.md` row 1. This is the long-form reference. Agents: read `AGENTS.md` first, then only the sections you need.

## Contents

1. Status and quick facts
2. Background
3. Product
4. Prior art and positioning
5. Feature spec
6. TTY protocol reference
7. Architecture and tech stack
8. Core DSP design
9. LLM bridge design
10. Testing and evaluation
11. Risks and day-1 kill tests
12. Schedule
13. Sources

---

## 1. Status and quick facts

GhostLine is a browser-based TTY (Baudot text telephone) that decodes and sends TTY tones with no hardware, plus an LLM bridge that lets a TTY user hold a conversation with an AI. "GhostLine" is a working name.

| Item | Value |
| --- | --- |
| Hackathon | [Kiroween 2026](https://kiroween.devpost.com/), [rules](https://kiroween.devpost.com/rules) |
| Category | Resurrection (also eligible for Best Student Project: Resurrection) |
| Submission deadline | Fri 2026-12-04, 2:00 PM PT (5:00 PM ET) |
| Kiro credit request deadline | Tue 2026-12-01, 12:00 PM PT (3:00 PM ET); one-time 4,000 credits |
| Team | Solo |
| Repo | Not created yet. Must be public on GitHub, OSI license visible in About, `/.kiro` at root |
| Live URL | Not deployed yet |

Judging: Stage One is pass/fail (fits the theme, reasonably uses the required tools). Stage Two scores five equally weighted criteria, 20% each: Potential Impact, Technological Implementation, Design, Innovation/Idea, Presentation.

Decisions so far are in `docs/DECISIONS.md`.

## 2. Background

TTY is a 1960s text telephone that the US is now officially phasing out, while a remaining group of users still depends on it. The analog phone network it runs on is being retired too.

**What a TTY is.** A small machine with a keyboard and a one-line display. The handset sits on two rubber acoustic cups, or the device plugs into the phone jack. Each typed character goes down the line as tones; the TTY at the other end turns them back into text. Nobody listens to the tones. Conversations are half-duplex: people take turns and type `GA` ("go ahead") ([Gallaudet TAP](https://tap.gallaudet.edu/Standards/IVR/IVRBackgroundPaper.html)).

**The problem today.** When a TTY calls someone without one, the hearing person only hears chirps. The traditional fix is a relay service, where an operator reads the text aloud and types the spoken replies ([TRS](https://wikipedia.com/wiki/7-1-1)).

**Who still uses it.** The FCC's 2013 TTY transition report estimated about 100,000 TTY users in the US and over 20,000 emergency calls from TTY users per year ([DCMP summary](https://dcmp.org/learn/static-assets/560_telecommunications-and-individuals-who-are-deaf-or-hard-of-hearing-devices-and-software.pdf)). The number today is lower. Reasons people stay include no other service in rural areas, cost, and older users needing the simplicity of a TTY ([Gallaudet TAP](https://tap.gallaudet.edu/Presentations/Disability%20Access%20Issues_files/textonly/slide8.html)). DeafBlind users can pair a TTY with a refreshable braille display ([Telebraille](https://wikipedia.com/wiki/7-1-1)).

**Why now.**

- On 2025-11-20 the FCC adopted a proposal to move users off declining analog relay services, including ending TTY mandates ([ISE Magazine](https://www.isemag.com/industry-trends-and-research/article/55332857/fcc-moves-to-transition-from-analog-to-ip-based-relay-services-for-enhanced-accessibility); [Federal Register](https://www.govinfo.gov/content/pkg/FR-2026-01-02/pdf/2025-24210.pdf)). The FCC describes TTY as antiquated and obsolete ([FCC DA-24-1266](https://docs.fcc.gov/public/attachments/DA-24-1266A1_Rcd.pdf)).
- AT&T plans to retire copper landline service across nearly all of its footprint by 2029; fire panels, elevator phones and alarms on those lines go dark without a replacement ([DataRemote](https://dataremote.com/sunset-copper-lines)). TTY is one more device that only speaks analog telephone.

Pitch: **the line is dying, the people on it are not.**

## 3. Product

GhostLine turns any laptop or phone browser into a TTY, and lets an AI take one side of a TTY conversation. No hardware, no install, and the audio never leaves the browser.

| User | Situation | Need |
| --- | --- | --- |
| Hearing person or small organization without a TTY (clinic, library, landlord, family) | Gets a TTY call or a voicemail full of chirps | Read it and reply without buying hardware or enterprise software |
| TTY user | Wants help or answers in text at their own pace | An assistant reachable from the device they own; 1-800-ChatGPT is voice-only ([TechCrunch](https://techcrunch.com/2024/12/18/openai-brings-chatgpt-to-your-landline/)) |
| Organization with a TTY line | Calls arrive when nobody who knows TTY is around | An auto-attendant that converses in TTY and takes a message |

iPhone has built-in Software TTY, but only on supporting carriers in the US and Canada ([Apple](https://webcf.waybackmachine.org/web/20220725180021/https://support.apple.com/en-bn/HT207033)). Large organizations have products such as NexTalk. GhostLine targets everyone else.

**Scenarios, in build order**

1. **Decode a recording.** Drop in a WAV or MP3 of a TTY call or voicemail; get a timestamped transcript with per-character confidence. A message recorded as tones is unreadable to its recipient today ([US 2010/0293232](https://uspto.report/patent/app/20100293232)).
2. **Answer a live call.** Phone on speaker next to the laptop; text appears as it arrives; when the caller types `GA`, type back and GhostLine plays the reply as tones.
3. **AI on the line ("Medium" mode).** Decoded turns go to an LLM; its reply is constrained to TTY-safe text and sent as tones.
4. **Hearing-side helper.** The LLM repairs garbled incoming text and rewrites replies into short TTY-style text.

**Non-goals.** Not a relay service, not FCC-certified. Not for emergencies (the AI tells callers to dial 911 directly). Only US 45.45-baud Baudot.

**Amended 2026-12-03 (decision 19).** The earlier non-goal "No speech-to-text relay" is replaced by voice mode on `/live` (brief 08, spec `voice-mode`): the hearing user's browser reads the caller's text aloud with an on-device voice and turns the user's speech into TTY text, on the device where possible. This is still not a relay service: there is no operator and no certification.

**Design requirements from the users.** Large text, high contrast, full keyboard use, screen-reader labels, and a visual indicator for every audio event. See steering `accessibility.md`.

## 4. Prior art and positioning

Decoding TTY tones is a solved problem. Our originality comes from the product layer: who it serves, how robust it is in real conditions, and the LLM bridge. Cite all of this in the Devpost write-up; judges who find it themselves will mark us down for hiding it.

| Layer | What exists | What it means for us |
| --- | --- | --- |
| Decoder algorithms | [Asterisk `tdd.c`](https://asterisk-dev.phreaknet.org/db/d68/tdd_8c.html) (GPL v2, from the Zapata library); [spandsp V.18](https://gitea.osmocom.org/retronetworking/freeswitch/src/commit/ccc23b7870817d6778b4831b32e78048f964c47e/libs/spandsp/src/v18.c); [minimodem](https://manpages.ubuntu.com/manpages/lunar/man1/minimodem.1.html) `tdd` mode; [TDDEmulator](https://www.github.com/jbush001/TDDEmulator/blob/master/README) (Java) | Nothing new in the algorithm. minimodem is our test oracle |
| Browser experiments | ["Sonic Screwdriver"](https://homepages.plus.net/dougrice./dev/UART/micBaudotDecode.html), a Web Audio page tested against a real Ultratec Supercom; its author says it is not ready for live calls. A [browser RTTY decoder](https://acesso.github.io/rtty-decoder) for ham radio | Feasibility is proven; the gap is robustness and usability |
| Character tables | [baudot.js](https://www.npmjs.com/package/baudot) (MIT) with a US-TTY alphabet | Usable as a dependency |
| Products | iPhone Software RTT/TTY (carrier-dependent, US and Canada); [NexTalk](https://askjan.org/vendors/NexTalk-Inc.cfm) for government and call centers; [AsTTYSpy](https://github.com/InterLinked1/AsTTYSpy) for Asterisk | Big organizations and iPhone users on supporting carriers are covered |
| Patents | TTY over VoIP error correction and packet reconstruction, e.g. [US 7,376,127](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/7376127) | Automatic TTY-to-text is not a new idea |

**Where GhostLine is different**

1. Zero-install, any device, local audio, for people who will never buy enterprise software.
2. Recordings as a first-class input.
3. Measured robustness: CER against noise and phone-channel distortion, published in the app.
4. The LLM bridge: Baudot has no error correction and an LLM reads noisy text well; GhostLine uses that pairing in both directions.

**Code policy.** Write our own modem. Run minimodem only as an external tool; never copy from GPL projects. Disclose any pre-existing code as the rules require.

## 5. Feature spec

Six Must features make the submission; everything else is cut first. Numeric targets are proposals to confirm after the first measurement. Each feature has a brief in `docs/briefs/`, from which Kiro creates the spec.

| ID | Feature | Priority | Brief | Acceptance summary |
| --- | --- | --- | --- | --- |
| F1 | Modem core library | Must | 01 | 0 errors on clean round trip and against minimodem; target CER at most 1% at 15 dB |
| F2 | Decode a recording | Must | 02 | WAV/MP3/M4A/WebM in, transcript out; 5-minute file in under 5 s |
| F3 | Live decode | Must | 03 | Mic processing off; character within 300 ms of its stop bit |
| F4 | Transmit | Must | 03 | Continuous-phase FSK; receive muted during transmit + 200 ms; preview of normalized text |
| F5 | Virtual TTY device | Must | 04 | Phone-to-laptop conversation through the air; simulated call for judges |
| F6 | LLM bridge ("Medium") | Must | 05 | TTY-safe replies at most 140 characters ending in `GA`; repair layer; safety guardrails |
| F7 | Lab page | Should | 06 | CER chart from eval output; channel simulator; spectrogram |
| F8 | Accessibility and theme | Should | steering | WCAG AA, keyboard, live region, phosphor theme with high-contrast toggle |
| F9 | Phone-line bridge | Could | 07 | Real call through a telephony provider; video only |
| F10 | RTTY (ham radio) mode | Could | none | Same engine with 170 Hz shift and 1.5 stop bits |
| F11 | 50-baud TTY, other V.18 modes | Won't | none | Out of scope |
| F12 | Speech-to-text relay | Won't, replaced by F13 (decision 19) | none | A relay service is regulated; F13 is the user's own browser converting speech, with no operator |
| F13 | Voice mode on `/live`: read aloud, talk to reply | Must (added 2026-12-03, decision 19) | `voice-mode` | Main story after decision 19 |

## 6. TTY protocol reference

US TTY is 5-bit Baudot sent as two audio tones at 45.45 baud, with no carrier, no handshake and no error correction.

| Parameter | Value | Source |
| --- | --- | --- |
| Mark (binary 1) | 1400 Hz ±1% | [3GPP GTT-010031](https://www.3gpp.org/ftp/workshop/Archive/0104GTT/Docs/PDF/GTT-010031.pdf) |
| Space (binary 0) | 1800 Hz ±1% | same |
| Bit duration | 22.00 ± 0.40 ms (45.45 baud) | same |
| Frame | 1 start bit (space), 5 data bits LSB first, stop bit(s) as mark | [Adafruit](https://www.digikey.com/en/maker/projects/clue-text-telephone-transmitter/1fd15597a91f4e6eb8a04464b7f1b9f8), [US 7,376,127](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/7376127) |
| Character time | At least 154 ms, about 6.5 characters per second | US 7,376,127 |
| Idle | Silent between transmissions | [US 7,162,012](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/7162012), [US 7,411,941](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/7411941) |
| Character sets | Letters and figures pages, switched by LTRS and FIGS codes; uppercase only | [TAPR paper](https://tapr.org/wp-content/uploads/DCC2014-Radioteletype-Over-Sampling-Decoder-K0JJR.pdf) |
| Error correction | None; half-duplex | [Gallaudet TAP](https://tap.gallaudet.edu/Standards/IVR/IVRBackgroundPaper.html) |

**Stop bits are ambiguous across sources.** Patents describe 7 tones per character (one stop bit, 154 ms). RTTY uses 1.5 and minimodem's `tdd` mode uses 2.0. Rule: the receiver accepts any stop period of at least 1 bit; the transmitter's value is set on day 1 by what minimodem decodes cleanly.

**Character tables.** Generate from baudot.js `US_TTY`, confirm against minimodem; ITA2 and US-TTY differ in some figures characters.

**Shift handling.** Losing one LTRS or FIGS code can garble everything after it ([Asterisk forum](https://community.asterisk.org/t/question-about-tdd-baudot-deaf/3349)). The transmitter sends the mode code before any shift and at least every 72 characters ([Adafruit](https://www.digikey.com/en/maker/projects/clue-text-telephone-transmitter/1fd15597a91f4e6eb8a04464b7f1b9f8)).

**Voice on the same call.** The protocol is carrierless partly so people can mix voice and TTY on one call (US 7,162,012). The decoder must ignore speech.

**Conventions.** `GA` ends a turn, `SK` ends the call, `GA OR SK` offers both. Check other abbreviations (for example `Q` for a question mark) with Deaf community sources before the LLM uses them.

**Channel facts.** G.711 phone audio carries TTY well; compressed codecs such as AMR or GSM distort it ([US 8,331,356](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/8331356); [Avaya](https://support.avaya.com/elmodocs2/mm/r3_1_doc/CD_Master/a_mss_mas/tips_tty.htm)); lost VoIP packets carrying tones cannot be rebuilt by normal voice techniques ([US 7,386,100](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/7386100)).

## 7. Architecture and tech stack

Everything is TypeScript. The modem is a pure library with no DOM, so the same code runs in Node tests, an AudioWorklet and the file decoder. The only server is a thin proxy that holds the LLM key.

```mermaid
flowchart LR
  subgraph Browser
    MIC[Microphone or file] --> BP[Band-pass 1-2.2 kHz]
    BP --> DET[Tone detectors 1400 / 1800 Hz]
    DET --> CLS[Classifier: silence / tone / voice]
    CLS --> FR[UART framer]
    FR --> BD[Baudot shift decoder]
    BD --> UI[Transcript UI + live region]
    BD --> TURN[Turn segmenter: GA / SK / 4 s silence]
    TURN --> REP[Repair candidates]
    POST[Reply post-processor] --> ENC[Encoder: continuous-phase FSK]
    ENC --> SPK[Speaker]
    ENC -. mutes during TX .-> CLS
  end
  REP --> PROXY[apps/bridge SSE proxy]
  PROXY --> LLM[(LLM provider)]
  LLM --> PROXY
  PROXY --> POST
```

| Part | Choice | Why |
| --- | --- | --- |
| Monorepo | pnpm workspaces | One install, shared types |
| Modem | `packages/modem`, plain TS, sample-rate agnostic | Testable in Node, reusable in the worklet |
| Channel simulator | `packages/channel` | Shared by tests, eval and the Lab page |
| Web app | Vite + React + TS in `apps/web` | Fast; static hosting |
| Live audio | AudioWorklet runs the decoder and posts characters to the UI | Low latency, no dropped frames |
| Playback | Encoder renders a `Float32Array`, played via `AudioBufferSourceNode` | Exact timing |
| File input | `decodeAudioData` on an `OfflineAudioContext` | WAV, MP3, M4A, WebM in-browser |
| Tests | Vitest + fast-check | Property-based tests |
| LLM proxy | `apps/bridge`, one SSE endpoint on a serverless function | Key off the client; rate limiting |
| Hosting | Any HTTPS static host | `getUserMedia` needs a secure context |
| License | MIT | Required by the rules |

Open decision: LLM provider. Amazon Bedrock fits the AWS sponsor; any streaming API works. Decide on day 1 by available keys.

Repo layout is in steering `structure.md`.

## 8. Core DSP design

The receive path is: band-pass, two tone detectors, a per-millisecond classifier, a UART framer, then the Baudot shift layer. All thresholds below are starting points; tuned values go into steering `tty-protocol.md`.

### 8.1 Tone detection

For each tone frequency f, over a sliding window of N samples, the detector computes a phase-independent power:

```latex
P_f = \Big(\sum_{n} x[n]\cos\frac{2\pi f n}{f_s}\Big)^2 + \Big(\sum_{n} x[n]\sin\frac{2\pi f n}{f_s}\Big)^2
```

Using both cosine and sine makes the result independent of the signal's phase; with only one, a 90-degree offset would read as zero.

- Window W = 5 ms, hop 1 ms. Frequency resolution is about 1/W = 200 Hz, half the 400 Hz tone separation, and bit edges are located within 1-2 ms.
- Band-pass 1000-2200 Hz first, to drop hum and most speech energy.
- Soft decision per hop: d = (P_mark - P_space) / (P_mark + P_space), in [-1, 1]. Positive is mark, negative is space, |d| is confidence.

### 8.2 Classifier (per hop)

| State | Rule |
| --- | --- |
| Silence | P_mark + P_space below the noise floor + 10 dB (floor = running minimum of band energy over 2 s) |
| Tone | Purity (P_mark + P_space) / band energy at least 0.6 |
| Voice / other | Energy present but purity low. Never starts a frame |

This is a detection problem with two error types: a low threshold turns noise into garbage characters; a high one misses real ones. Tune on fixtures with known answers, not by eye.

### 8.3 Framer (UART state machine)

1. **Idle.** Wait for tone state with d < 0 for at least 3 consecutive hops: a start-bit candidate at time t0.
2. **Confirm.** At t0 + 11 ms (middle of the start bit) the signal must still be space; otherwise back to idle.
3. **Data.** For k = 0..4, bit k is the sign of the mean d over the middle half of the interval [t0 + (k+1)·Tb, t0 + (k+2)·Tb], with Tb = 22 ms. Bits arrive LSB first.
4. **Stop.** The mean d over the first stop-bit interval must be positive; otherwise emit a framing-error event and return to idle.
5. **Emit** the 5-bit code with confidence = minimum |mean d| over its bits. The next start bit may follow at once.

Resynchronizing on every start bit is why ±0.4 ms timing error never accumulates.

### 8.4 Baudot layer

Shift state starts as LTRS. LTRS and FIGS codes switch state and are emitted as shift events. Space, CR and LF are valid in both pages. Each character event keeps its raw code, so the repair layer can compute the other page's reading exactly.

### 8.5 Encoder

1. `normalizeForTty`: uppercase; transliterate (for example accented letters to plain); drop the rest and report it.
2. Codes with shift insertion; a mode code before any shift and at least every 72 characters.
3. Frame bits: 1 start, 5 data LSB first, stop bits from config.
4. Continuous-phase FSK: a phase accumulator advances by 2πf/fs per sample, so frequency changes at bit edges without phase jumps.
5. Level -6 dBFS; 5 ms raised-cosine fade only at the start and end of a transmission.
6. Whether a short mark lead-in helps real TTYs lock on is decided on day 1 against minimodem.

### 8.6 Self-echo gate

While transmitting and for 200 ms after, the decoder input is ignored and the UI shows "receive muted".

### 8.7 Channel simulator (`packages/channel`)

Composable, seeded stages: resample to 8 kHz; band-pass 300-3400 Hz; G.711 mu-law encode and decode; white noise at a given in-band SNR; tone frequency offset (via the encoder, ±1%); bit timing scale (±0.4 ms); dropouts of 20 ms frames with probability p; speech overlay from a license-checked clip; short room reverb. The same stages feed tests, the eval sweep and the Lab page.

### 8.8 Performance

Two quadrature correlators cost a few multiply-adds per sample per tone, trivial at 48 kHz. The decoder runs inside the AudioWorklet on 128-sample quanta and posts events through its MessagePort.

## 9. LLM bridge design

The LLM bridge pairs two facts: Baudot has no error correction, and LLMs read noisy text well. GhostLine uses the model to repair what arrives and constrains what it sends to what a TTY can carry.

### 9.1 Modes

| Mode | Who is on the TTY | What the AI does |
| --- | --- | --- |
| Assistant | A TTY user | Answers questions in short TTY-style turns |
| Auto-attendant | A caller to an organization's TTY line | Greets, answers from a short org profile, takes a message |
| Helper | Hearing person using GhostLine | Repairs incoming text; rewrites the person's reply into short TTY text |

### 9.2 Turn pipeline

1. **Segment.** A turn ends on `GA`, `GA OR SK`, `SK`, or 4 s of silence.
2. **Repair candidates.** For low-confidence spans, compute the alternate-shift reading. Because every code has one letter and one figure, a missed shift maps letters to figures in a fixed, invertible way.
3. **Model call.** Send raw text, per-character confidence and candidates. The model returns the repaired reading and its reply.
4. **Post-process.** Uppercase, TTY character set, at most 140 characters (about 22 s of tones), ends with ` GA`. Enforced in code.
5. **Stream and pace.** Start transmitting once the first words arrive; the encoder queue plays at 6.5 characters per second while the model keeps generating.
6. **Show everything.** Raw, repaired and reply text side by side. Raw text is never hidden.

### 9.3 Safety

- First AI turn: `THIS IS AN AI ASSISTANT NOT A PERSON OR A RELAY GA`.
- Emergency intent, including garbled spellings, ends the conversation with `IF THIS IS AN EMERGENCY HANG UP AND CALL 911 ON YOUR TTY SK`. Tested against a fixed phrase set.
- Self-harm intent returns crisis resources. Verify current TTY access instructions for 988 before shipping and record the source in `docs/DECISIONS.md`.
- General information only; no medical, legal or financial advice.

### 9.4 Proxy (`apps/bridge`)

- `POST /api/medium` with `{ mode, history, turn: { raw, confidence, candidates }, orgProfile? }`; responds as Server-Sent Events with `repaired`, `token` and `done` events.
- Per-IP rate limit, token cap, no content logging, kill switch `MEDIUM_ENABLED`.
- Prompts are versioned files in `apps/bridge/prompts/`.
- Privacy banner in the UI: in Medium mode, decoded text is sent to an AI provider; audio never leaves the browser.

## 10. Testing and evaluation

Three independent oracles, because round trip alone only proves self-consistency.

| Layer | What | Proves |
| --- | --- | --- |
| Round trip | Our encoder -> our decoder, all characters, 8 / 44.1 / 48 kHz | The code agrees with itself |
| minimodem cross-check | minimodem WAVs decoded by us; our WAVs decoded by minimodem | We match an independent implementation |
| Channel simulator | Fixtures through phone-channel stages at swept SNR | Robustness in realistic conditions |
| Real audio | Day-1 acoustic test recordings, committed as fixtures | It works through real speakers and microphones |

**Property tests (fast-check, fixed seeds in CI).** Round trip over the character set; normalize is idempotent; the encoder never goes more than 72 characters without a mode code; no characters from silence, noise or speech-like signals; the LLM post-processor always returns valid TTY text of at most 140 characters ending in ` GA`; every emergency phrase triggers the emergency message.

**CER eval.** `pnpm eval:cer` sweeps SNR 0-30 dB in 3 dB steps, for each channel condition, and writes `lab/cer.json` for the Lab chart. CI fails if CER at 15 dB rises more than 0.5 percentage points over `lab/cer-baseline.json`.

**Fixtures.** `tools/fixtures/make.sh` uses minimodem (`--tx tdd`) on Linux, WSL or CI to make golden WAVs, committed with their expected text. On Windows, run it in WSL or let CI do it.

**Kiro's property-based testing.** Kiro can derive properties from spec requirements and generate tests; this is an IDE-only feature ([Kiro specs](https://kiro.dev/docs/specs/)). Use it on the `modem-core` and `llm-bridge` specs.

## 11. Risks and day-1 kill tests

| ID | Risk | Test on day 1 | If it fails |
| --- | --- | --- | --- |
| K1 | A phone on speaker suppresses TTY tones with its own noise processing | Call between two phones; play a minimodem WAV next to phone A; record phone B's speaker with the laptop; decode with minimodem | Demo leans on recordings, the virtual TTY over the air, and the phone-line bridge |
| K2 | The browser ignores the request to turn off mic processing | Loopback test in Chrome and Firefox; read back the applied constraints | Warn in the UI; recommend Chrome |
| K3 | Stop bits or character table mismatch real devices | minimodem cross-check both ways | Fix tables and config before any UI work |
| K4 | LLM latency, cost or abuse on a public URL | Measure time to first token; set rate limits | Smaller model; cached demo conversation for judges |
| K5 | Solo, about 4.5 days | Cut lines in the schedule | Drop Should and Could items first |
| K6 | Kiro credits do not arrive | Check after requesting | Low-credit plan in `docs/KIRO_PLAYBOOK.md` |
| K7 | Being read as a relay or emergency service | Copy review | Disclaimers, safety guardrails |
| K8 | Microphone permission or HTTPS problems on the demo host | Deploy on day 3, test on a phone | Switch host |

## 12. Schedule

Times are Eastern. Feature freeze is Friday 10:00 AM; submit by 2:00 PM ET to keep a 3-hour buffer before the 5:00 PM ET deadline.

```mermaid
gantt
  dateFormat YYYY-MM-DD
  axisFormat %a %d
  section Setup
  Register on Devpost, request credits, repo, steering   :a1, 2026-11-29, 1d
  section Modem
  Kill tests K1-K3, modem-core spec and tasks             :b1, 2026-11-30, 1d
  Robustness, channel sim, CER eval, recording-decoder    :b2, 2026-12-01, 1d
  section Product
  live-audio, virtual-tty, first deploy                   :c1, 2026-12-02, 1d
  llm-bridge, lab page if time, accessibility pass        :c2, 2026-12-03, 1d
  section Ship
  Freeze, video, README, write-up, blog, submit           :d1, 2026-12-04, 1d
```

| Day | Must finish | Cut line if behind |
| --- | --- | --- |
| Sun 11-29 | Devpost registration; Kiro credit request (deadline Tue 3:00 PM ET); public repo with LICENSE and `.kiro/`; this folder opened in Kiro; `modem-core` spec created | none |
| Mon 11-30 | K1-K3 done; tables, encoder, detector, framer; minimodem fixtures; round-trip property test | none |
| Tue 12-01 | Classifier and voice rejection; channel simulator; first CER sweep; `/decode` page | Drop speech overlay and reverb stages |
| Wed 12-02 | `/live` and `/tty`; public deploy; phone-to-laptop test | Drop F7 (lab page) |
| Thu 12-03 | `/medium` with proxy and guardrails; accessibility pass | Drop F9, F10, theme polish |
| Fri 12-04 | Video, README judges' tour, Devpost write-up, blog post, social post; submit by 2:00 PM ET | Blog and social posts are optional bonuses |

## 13. Sources

All links above were opened during planning on 2026-11-29. Key ones: [Kiroween 2026](https://kiroween.devpost.com/) and [rules](https://kiroween.devpost.com/rules); [FCC NPRM coverage](https://www.isemag.com/industry-trends-and-research/article/55332857/fcc-moves-to-transition-from-analog-to-ip-based-relay-services-for-enhanced-accessibility); [3GPP TTY modem spec](https://www.3gpp.org/ftp/workshop/Archive/0104GTT/Docs/PDF/GTT-010031.pdf); [minimodem](https://manpages.ubuntu.com/manpages/lunar/man1/minimodem.1.html); [Gallaudet TAP](https://tap.gallaudet.edu/Standards/IVR/IVRBackgroundPaper.html); [Kiro docs](https://kiro.dev/docs/steering/).
