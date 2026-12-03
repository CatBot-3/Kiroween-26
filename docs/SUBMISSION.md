# Submission

Everything needed for the Devpost submission. Deadline **Fri 2026-12-04, 2:00 PM PT (5:00 PM ET)**; target submit time 2:00 PM ET.

## Checklist (from the official rules)

- [x] Public GitHub repo with source, assets and run instructions
- [x] GitHub detects the MIT license in `LICENSE`
- [x] Root `.kiro/` tracked in Git
- [ ] Working app URL; any credentials go in the Devpost form
- [ ] Text description of features and functionality
- [ ] Demo video under 3 minutes, public on YouTube, showing the app on its intended device, with no unlicensed third-party trademarks or copyrighted material (music, sound effects, logos)
- [ ] Write-up of how Kiro was used: IDE / CLI / Web / Crew, custom agents, hooks, specs, steering, MCP, property-based testing, powers
- [ ] Category: Resurrection
- [ ] Best Student Project: LinkedIn, student email, year, degree, school
- [ ] Optional Bonus Blog Prize: public post on a third-party blog platform, written for Kiroween 2026, URL in the form
- [ ] Optional Social Blitz: post starting with `#KiroweenHackathon26`, URL in the form
- [ ] Pre-existing code disclosed (should be none beyond standard libraries)

## Judging map (each criterion 20%)

| Criterion | Our evidence | Where judges see it |
| --- | --- | --- |
| Potential Impact | FCC phase-out, copper sunset, the users table, recordings use case | Video 0:15-0:35, description |
| Technological Implementation | Own modem, three oracles, CER chart, property tests, honest Kiro story | Lab page, README Kiro table, `.kiro/` |
| Design | Phosphor TTY look with high contrast, keyboard and screen-reader support, visual audio indicators | Live app, `/tty` on a phone |
| Innovation / Idea | LLM repairs a protocol with no error correction; output shaped to 6.5 characters per second | `/medium`, video 1:20-2:05 |
| Presentation | Tight 3-minute video with captions, judges' quick tour | YouTube, README top |

## Demo video script (target 2:50, captions burned in)

Captions are mandatory: much of the audience the product serves is Deaf.

| Time | Picture | Words (caption) |
| --- | --- | --- |
| 0:00-0:15 | Black screen, TTY chirps play, text appears letter by letter | "This sound is someone trying to talk to you." |
| 0:15-0:35 | Headlines: FCC proposal, copper retirement; a TTY photo you own or a licensed one | "TTY is being phased out. The people who rely on it are still here." |
| 0:35-1:20 | Phone running `/tty` next to a laptop running `/live`; type, reply; then drop a recording into `/decode` | "No hardware. No install. Just a browser." |
| 1:20-2:05 | `/medium`: garbled input repaired, AI reply plays as tones; the emergency guardrail firing | "Baudot has no error correction. An AI reads it anyway." |
| 2:05-2:35 | Lab CER chart; `.kiro/` tree; a hook firing in the log | "Measured, not just demoed. Built spec-first with Kiro." |
| 2:35-2:50 | Title card and URL | "The line is dying. The people on it are not." |

## English submission draft

Open the voicemail sample and a string of telephone tones becomes a message asking someone to call back at 555-0199. Each character was there in the recording. GhostLine brings the Baudot text telephone into a browser so someone receiving that message can read it without finding a hardware TTY.

The recording decoder runs on the device. The virtual TTY also turns keystrokes into tones, and its three-turn simulated call works without microphone access. Medium adds a text bridge for repairing damaged turns and streaming replies at TTY speed. Its offline demo uses a rule-based repairer and a scripted responder. The Lab page lets visitors change the simulated channel and compare the sound with the decoded text.

Kiro developed seven feature specs from briefs and used them to implement the modem, browser features and bridges. The most revealing test came from another modem. Our encoder and decoder agreed with one another, but our decoder misread eight of twelve recordings made by minimodem. After a number followed by a space, minimodem switched back to letters. Kiro updated the spec and decoder, and GhostLine now reads all twelve recordings. In the reverse direction minimodem reads all eight clean GhostLine recordings. Claude supplied the independent fixtures. Codex reviewed the release and tested that a failed provider receives no credit for repairs made by the offline fallback.

The offline repairer recovered 41 of 60 messages on its tuning set and 35 of 60 when the same sentences were damaged differently. We also tried a small local model (Qwen2.5-1.5B). Alone it recovered 9 of 60 and made the text worse (character errors 12.2% against 4.1% before repair). An optional hybrid that accepts model words only under strict checks accepted none and matched the rules at 41 of 60, so it is off by default and the demo uses the offline mock. On the same simulated call the first tone arrived in about 0.9 s on an RTX 4060 (first fresh run 1.27, 0.93, 0.88 s) against about 3.9 s on the earlier Intel run. Real phone-to-laptop performance, hosted deployment and a real Twilio call still need measurement. GhostLine is a prototype for ordinary conversations and recordings. It cannot provide emergency or relay service.

## Evaluation evidence

Source: `lab/repair.json` (shown on the Lab page) and `lab/evidence/README.md`. Same 60 sentences in every row.

| Repairer | Exact | CER after (before: 4.15%) |
| --- | --- | --- |
| Rules, seed 2026 (tuned on this set) | 41/60 | 1.07% |
| Rules, seed 7 (held-out damage) | 35/60 | 1.46% |
| Qwen2.5-1.5B alone, CUDA | 9/60 | 12.20% |
| Optional hybrid, default off | 41/60 | 1.07% |

The hybrid gives no improvement. First tone: RTX 4060 first fresh browser series 1.266, 0.927, 0.878 s; Intel 6.396, 3.905, 3.898 s; a separate warmed CUDA benchmark 0.91, 0.89, 0.88 s (not a cold-start claim). Measured by Codex on Windows; not reproduced by Kiro CLI.

The candidate demo (`docs/demo/GhostLine-demo.mp4`, captions in `GhostLine-English.srt`) uses the mock provider. Still open: physical phone-to-laptop test, hosted app URL, cloud deployment, real Twilio call, YouTube upload and the Devpost form boxes above.

## Captions for the local mock demo

| Time | Screen | Caption |
| --- | --- | --- |
| 0:00–0:20 | Decode the phone-line voicemail sample. Hold on the callback number. | “These tones carry a voicemail. Here is the number the caller asked me to dial.” |
| 0:20–0:50 | Open the virtual TTY and simulate an incoming call. Show the caller, reply and transmit light. | “Each letter travels as a tone. You can follow who has the line by watching the display.” |
| 0:50–1:25 | In Medium, show the offline-provider banner, answer, then simulate a garbled caller. Hold on the raw and repaired number. | “One lost shift changes how the next characters read. The offline demo restores the number and plays a scripted reply.” |
| 1:25–1:55 | In Lab, show the noise curve, then play the simulated channel. | “At 15 dB the simulated phone channel decoded cleanly. Dropouts erased audio and produced about five percent character errors.” |
| 1:55–2:20 | Show the minimodem fixture, regression test and Kiro spec amendment side by side. | “A second modem exposed an error our round trips missed. Returning to letters after a space fixed all twelve test recordings.” |
| 2:20–2:30 | Return to the voicemail transcript. | “Try the voicemail or the three-turn call with any headphones or with the sound muted.” |
