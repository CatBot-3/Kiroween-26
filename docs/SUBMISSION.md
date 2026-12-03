# Submission

Everything needed for the Devpost submission. Deadline **Fri 2026-12-04, 2:00 PM PT (5:00 PM ET)**; target submit time 2:00 PM ET.

## Devpost form

| Field | Value |
| --- | --- |
| Project name | GhostLine |
| Tagline | A Baudot text telephone in your browser. Decode a voicemail or try a two-way TTY call. |
| Category | Resurrection |
| Source | https://github.com/CatBot-3/Kiroween-26 |
| Working application | Pending the public HTTPS deployment |
| Video | Upload `docs/demo/GhostLine-demo.mp4` as **Public** on YouTube. The English caption file is `docs/demo/GhostLine-English.srt`. |
| Video title | GhostLine · A text telephone in your browser · Kiroween 2026 |
| Built with | TypeScript, React, Vite, Web Audio and AudioWorklet, Node.js, Vitest, fast-check, Playwright, Kiro |

Paste the English description and Kiro-use section below into the draft. In the video description, link the working app and source repository. After both URLs are public, open them signed out, paste them in the form, and submit. The Chicago deadline is **Friday, December 4 at 4 PM CST**. Our target is **1 PM CST**. [Official rules](https://kiroween.devpost.com/rules)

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
| Potential Impact | A TTY voicemail made legible on an ordinary computer | Video opening and description |
| Technological Implementation | Own modem, three oracles, CER chart, property tests, honest Kiro story | Lab page, README Kiro table, `.kiro/` |
| Design | High-contrast options, keyboard controls and visual audio indicators | `/tty` and the demo |
| Innovation / Idea | Decode Baudot on-device, expose the damaged text, and play a reply at TTY speed | `/medium` and the demo |
| Presentation | Captioned browser demo and a short judges' tour | YouTube and README |

## English project description

Open the voicemail sample and a string of telephone tones becomes a message asking someone to call back at 555-0199. Each character was there in the recording. GhostLine brings the Baudot text telephone into a browser so someone receiving that message can read it without finding a hardware TTY.

The recording decoder runs on the device. The virtual TTY also turns keystrokes into tones, and its three-turn simulated call works without microphone access. Medium adds a text bridge for repairing damaged turns and streaming replies at TTY speed. Its offline demo uses a rule-based repairer and a scripted responder. The Lab page lets visitors change the simulated channel and compare the sound with the decoded text.

Kiro developed seven feature specs from briefs and used them to implement the modem, browser features and bridges. The most revealing test came from another modem. Our encoder and decoder agreed with one another, but our decoder misread eight of twelve recordings made by minimodem. After a number followed by a space, minimodem switched back to letters. Kiro updated the spec and decoder, and GhostLine now reads all twelve recordings. In the reverse direction minimodem reads all eight clean GhostLine recordings. Claude supplied the independent fixtures. Codex reviewed the release and tested that a failed provider receives no credit for repairs made by the offline fallback.

The demo runs with an offline rule-based repairer and scripted responses. The rules recovered 41 of 60 messages on our fixed development set. An optional Baudot-aware repairer reached 48 of 60 on that same set, while a separate local Qwen run recovered 9 of 60. In a new synthetic channel evaluation, optional variants improved exact matches and still sometimes changed text the modem had decoded correctly. The Lab and source repository document those experiments. GhostLine is a prototype for ordinary conversations and recordings. It cannot provide emergency or relay service.

## How we used Kiro

We started with seven feature briefs and used Kiro IDE to turn them into specs with requirements, designs and task lists. Kiro built the modem, the browser flows and the bridge. We used project steering to keep protocol, accessibility and testing constraints visible, hooks to run checks around edits, and property tests to exercise the decoder and TTY reply shaping. When minimodem exposed the shift-code bug, Kiro amended the specification and changed the decoder. Both directions of the independent compatibility test passed.

Later, Kiro CLI implemented repair diagnostics and several opt-in repair approaches. Codex gave it measurable tasks and ran independent Windows tests and browser measurements. Kiro locked the inputs and settings for a new synthetic channel test before running the candidate repairers. Those experiments are recorded alongside their limitations, and the public demo uses the offline mock so a judge can reproduce it without an API key. Claude helped prepare the early briefs and independent minimodem fixtures. See `docs/WORKLOG.md`, `lab/evidence/README.md` and `.kiro/` for the record.

## Evaluation evidence

See `lab/repair.json` on the Lab page and `lab/evidence/README.md` for the complete evidence. Each row reports 60 cases. Seed 7 applies different corruption to the same sentences.

| Repairer | Exact | CER after |
| --- | --- | --- |
| Rules, seed 2026 (tuned on this set) | 41/60 | 1.07% |
| Rules, seed 7 (held-out damage) | 35/60 | 1.46% |
| Qwen2.5-1.5B alone, CUDA | 9/60 | 12.20% |
| Optional hybrid, default off | 41/60 | 1.07% |
| Optional Baudot-aware repair with name protection, seed 2026 | 48/60 | 0.68% |

The hybrid matched the offline rules. On a separate set of 450 noisy simulated transmissions, the offline rules produced 54 exact sentences and the highest-scoring experimental arm produced 71. That arm also altered 3 of 30 clean decodes. The experimental repairers remain opt-in. On the same local simulated call, a fresh RTX 4060 series gave 1.27, 0.93 and 0.88 seconds to first tone.

The candidate demo (`docs/demo/GhostLine-demo.mp4`, captions in `GhostLine-English.srt`) uses the mock provider. Still open: physical phone-to-laptop test, hosted app URL, cloud deployment, real Twilio call, YouTube upload and the Devpost form boxes above.

## Video and release handoff

The 1 minute 15 second submission cut shows an actual desktop browser session with burned-in English captions and narration. It opens with the voicemail decoder, then shows the simulated TTY call, Medium with the offline mock, the Lab and the minimodem cross-check. The separate SRT matches the submission cut.

1. Open a Devpost draft and upload the video to YouTube as Public. Keep the two publication URLs in the form draft until ready.
2. Choose hosting. DigitalOcean App Platform is the prepared single-origin route. Its basic web service runs the bridge on the $5/month tier alongside the static frontend. The mock provider requires no model credential or inference spend. Follow [DEPLOY.md](DEPLOY.md) for the host connection and app validation. [DigitalOcean pricing](https://docs.digitalocean.com/products/app-platform/details/pricing/)
3. For a zero-cost alternative, use the existing Netlify/Render fallback. Configure the exact site origin and enable the bridge with `MEDIUM_ENABLED=true`, `MEDIUM_PROVIDER=mock` and `PHONE_ENABLED=false`. A free Render bridge can sleep after 15 minutes and take about one minute to wake. [Fallback setup](DEPLOY.md#alternative-netlify--render) ? [Render free services](https://render.com/docs/free)
4. Verify the approved release branch on public GitHub. From a signed-out browser, test the deployed sample voicemail, three-turn TTY simulation, Medium's repair and scripted reply, and a direct reload of the Lab page. Keep the app available for judging.
5. Open the app and YouTube links signed out, add them to README and Devpost, submit, and confirm the receipt. Add student details in the form only if entering the student prize.
