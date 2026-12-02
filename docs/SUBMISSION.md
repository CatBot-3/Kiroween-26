# Submission

Everything needed for the Devpost submission. Deadline **Fri 2026-12-04, 2:00 PM PT (5:00 PM ET)**; target submit time 2:00 PM ET.

## Checklist (from the official rules)

- [ ] Public GitHub repo (not GitLab or Bitbucket) with all source, assets and run instructions
- [ ] Open source license detectable and shown in the repo's About panel (MIT in `LICENSE`)
- [ ] `/.kiro` at the repo root, not in `.gitignore`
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

## Devpost write-up skeleton

1. **Inspiration**: the FCC phase-out and who is left on the line.
2. **What it does**: the five routes, one paragraph each.
3. **How we built it**: architecture diagram; the modem; the three oracles; the LLM bridge.
4. **How we used Kiro**: the table from `docs/KIRO_PLAYBOOK.md` section 8, filled from the log.
5. **Prior art and honest positioning**: the table from `docs/DEVELOPMENT.md` section 4.
6. **Challenges**: what the kill tests found.
7. **Accomplishments**: the CER numbers.
8. **What we learned**.
9. **What's next**: phone-line bridge, user testing with TTY users, RTT interop.
10. **Not a relay service** disclaimer.
