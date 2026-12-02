# GhostLine

> The line is dying. The people on it are not.

GhostLine turns any browser into a TTY (the text telephone used by Deaf, hard-of-hearing and DeafBlind people) and lets an AI take one side of the call. No hardware, no install, and the audio never leaves your browser.

Built for **Kiroween 2026**, Resurrection category.

<!-- Fill every TODO from docs/WORKLOG.md before submitting. Do not claim anything the log does not show. -->

## Judges' quick tour

1. **Watch the demo video** (under 3 minutes): TODO link
2. **Open the live app**: TODO link. Press "Simulate incoming call" to hear and decode a TTY call without any hardware.
3. **Read "How we used Kiro"** below. It maps to the Technological Implementation criterion.
4. **Look in `.kiro/`**: steering in `.kiro/steering/`, one spec per feature in `.kiro/specs/`, hooks in `.kiro/hooks/`.

## What it does

TODO: one paragraph per feature (decode a recording, live call, virtual TTY, AI on the line, lab).

## How we used Kiro

| Kiro feature | How we used it | Why it mattered |
| --- | --- | --- |
| Specs | TODO | TODO |
| Steering | TODO | TODO |
| Hooks | TODO | TODO |
| Property-based testing | TODO | TODO |
| MCP | TODO | TODO |
| Other tools | TODO: name every other AI tool used and what it did | Honest provenance |

## Prior art

Decoding TTY tones is not new. See `docs/DEVELOPMENT.md` (Prior art) for the projects we learned from and how GhostLine differs.

## Not a relay service

GhostLine is a prototype. It is not a telecommunications relay service and must not be used to reach emergency services. TTY users can call 911 directly.

## License

MIT, see `LICENSE`.
