# Feature briefs

One brief per feature. A brief is **our** input: goal, scope, acceptance criteria, constraints. Kiro turns it into the executable spec in `.kiro/specs/<name>/` (requirements in EARS form, design, tasks). Keep briefs short; put the reasoning in `docs/DEVELOPMENT.md`.

| Brief | Spec folder | Priority | Depends on |
| --- | --- | --- | --- |
| 01-modem-core.md | `.kiro/specs/modem-core/` | Must | none |
| 02-recording-decoder.md | `.kiro/specs/recording-decoder/` | Must | modem-core |
| 03-live-audio.md | `.kiro/specs/live-audio/` | Must | modem-core |
| 04-virtual-tty.md | `.kiro/specs/virtual-tty/` | Must | live-audio |
| 05-llm-bridge.md | `.kiro/specs/llm-bridge/` | Must | live-audio |
| 06-lab-page.md | `.kiro/specs/lab-page/` | Should | modem-core |
| 07-phone-bridge.md | `.kiro/specs/phone-bridge/` | Could | llm-bridge |

## How to turn a brief into a spec in Kiro

1. Open a new Spec session (Feature spec, Requirements-First).
2. Add the brief file to the chat context and paste the prompt at the bottom of the brief.
3. Review `requirements.md` before approving. Check every acceptance criterion from the brief survived and that out-of-scope items stayed out.
4. Approve, let Kiro write `design.md`, review, then `tasks.md`.
5. Log the session in `docs/WORKLOG.md`.

Small specs review better than big ones. If Kiro's task list for one spec passes about 15 tasks, split the brief.
