# GhostLine release handoff

Prepared by Codex on December 3 for the owner and Kiro. Baseline `3349138`. This is a work order. Use the spec checkboxes and WORKLOG for actual outcomes. Target December 4 at 1 PM Chicago time, leaving three hours before the official deadline. [Contest rules](https://kiroween.devpost.com/rules)

## Start here

The local preflight ran on December 3 (WORKLOG row 20). The owner deferred paid deployment. The next Kiro assignment is an independent review of the release branch:

> Read AGENTS.md, .do/app.yaml, docs/DEPLOY.md, apps/bridge/src/pipeline.ts and tools/eval/repair{,.test}.ts on the current release branch. For llm-bridge/14 and /16, review the parsed bridge command and the handling of absent repair labels, empty repair text and errors after partial output. Return findings with file/line and the smallest proposed correction, or PASS with the evidence inspected. Also reconcile task 15's Dockerfile wording with the recorded hosting decision. Leave the four unfinished task boxes open. Only review local files. Report commands you actually ran.

With an authenticated Kiro CLI v3 on PATH, Codex can dispatch this from the repo root. This first round only needs read access. Kiro's exit status reports the session outcome; the patch and verification determine acceptance. [Kiro headless CLI](https://kiro.dev/docs/cli/headless/)

```powershell
$brief = 'Read docs/prompts/2026-12-03-release-handoff.md and perform only the quoted review under Start here.'
$brief | kiro-cli chat --v3 --no-interactive --trust-tools=read_file,grep_search
if ($LASTEXITCODE -ne 0) { throw "Kiro session failed ($LASTEXITCODE)" }
```

This machine has Kiro CLI 3.8.1 under WSL. From the repository root in PowerShell, the equivalent dispatch after login is:

```powershell
$brief = 'Read docs/prompts/2026-12-03-release-handoff.md and perform only the quoted review under Start here.'
$brief | wsl -d KernelResearch -- /home/research/.local/opt/ghostline-kiro/kiro-cli chat --v3 --no-interactive --trust-tools=read_file,grep_search
if ($LASTEXITCODE -ne 0) { throw "Kiro review failed ($LASTEXITCODE)" }
```

For each later round, Codex supplies the current SHA, one task ID, allowed paths, the observed failure, and what would count as passing. Kiro returns the SHA, proposed diff or changed paths, checks actually run with results, and the remaining blocker. Use a fresh session per task. With the CLI, Codex applies a reviewed patch in a task branch after checking the base and running `git apply --check`. In IDE editing mode, Kiro owns the files until handoff and Codex reviews the resulting diff. Only Kiro authors or revises specs. If an acceptance check fails, return its relevant output to Kiro for one targeted revision. If the same failure persists, diagnose it before another dispatch. While external access is pending, advance the submission draft and demo rehearsal.

Record completed work in docs/WORKLOG.md with the actual agent, commit under test, result and any missing validation. Distinguish a manually invoked command from an automatic hook. Inspect current task boxes and hook logs before updating the public Kiro write-up. Keep credentials, conversation content and raw CLI session logs out of version control.

## Deploy the mock demo

1. Kiro proposes the fix for .do/app.yaml line 41. PyYAML rejects the plain scalar at column 48. A folded scalar (`>-` followed by the indented existing command) parsed successfully in memory during the audit. Codex verifies the file and the decoded command before any cloud operation.
2. Codex verifies Node 24.x and pnpm 9.15.9, then runs frozen install, typecheck, unit tests and build. Run full CER for modem/channel changes. Use a local production preview plus a mock bridge for the browser smoke test. Require all eight named PASS results: home, decode, live, tty-sim, medium, medium-unavailable, lab, tty-375. The smoke runner now requires the extra checks module and rejects unknown check names.
3. Once the owner has authorized deployment spend, connected DigitalOcean to GitHub and supplied a local authenticated doctl context, validate the app spec with doctl. Look up any existing GhostLine app before choosing create or update. Deploy the reviewed main revision with mock enabled and phone disabled. Record deployment ID, revision, public HTTPS URL and health response. Remember that the app spec enables deploy-on-push.
4. Codex checks direct reloads of /tty and /lab, decodes the supplied voicemail, plays the three-turn simulation, and observes the first streamed reply through the hosted edge. Follow docs/DEPLOY.md for health, rate limits and content-free logging. The second-network and physical-device checks need a real device. Track them individually. Close task 16 only when its post-deployment checks have evidence.

## Verify the remaining claims

| Task | Who and what | Evidence to return |
| --- | --- | --- |
| llm-bridge/14 | Kiro reviews tools/eval/repair.ts with apps/bridge/src/pipeline.ts. Correct the eval's handling of provider errors and add a focused failing-provider regression. Codex verifies with a fake provider first. After owner-configured provider access and an agreed budget, run one real model and exercise /medium. The existing browser smoke check expects the mock banner. | Provider/model, successful model responses, fallback/error count, exact matches and denominator on the fixed set (target 80%), turn-end to first tone (target ≤2.5 s). Report the observed values even when below target. The offline held-out set reuses the same sentences with different corruption. |
| virtual-tty/7 | Owner places a phone running /tty next to a laptop running /live in a quiet room. Do three bidirectional turns over HTTPS. Codex can prepare the script and score the transcripts with the project's CER function. | Device/browser pair, reference and received synthetic phrases, errors per direction. Acceptance ≤2% each way. Capture the demonstration during this session. |
| phone-bridge/6, stretch | With an authorized Twilio number, make a real three-turn call. Keep the public phone switch off otherwise. | Caller-side decoded CER ≤5%. Leave the task open and use the phrase “simulated Twilio call” until verified. |

## Deliver the submission

Codex drafts the English description, captions and Kiro-use section from README, docs/SUBMISSION.md and WORKLOG. Use the voicemail decode as a dependable opener. Show raw/corrected text side by side, label the active provider, then show the Lab curve and the minimodem shift-code fix. The owner records the real-device segment when available and reviews publication. If real model or device testing runs late, show the working simulated path on screen and name the limitation. Skip the optional phone bridge and bonus entries before cutting the core demo.

Before publication, reconcile the README's task count (currently 83 checked, four open), the old repo-visibility note in DEPLOY.md, and Dockerfile wording in llm-bridge task 15 versus the actual deployment choice. Ask the owner to review still-pending product decisions, prioritizing guardrail wording and live-provider choice. Verify the public app and public YouTube video in a signed-out browser, attach both URLs, confirm the MIT GitHub repo and root .kiro folder, then verify the submission receipt in the owner's Devpost account. Use students' personal details only in the bonus form if the owner chooses to enter.
