# Parallel lanes for the final day (2026-12-04)

Companion to `2026-12-04-final-day.md`. That file says what to do; this one says who works where, so several agent sessions can run at once without breaking each other's builds. Where the two schedules differ, this one wins.

## Why worktrees

On 2026-12-03 the voice-mode and tty-3d sessions worked in the same folder. Row 40 shows the cost: its test run counted the other session's tests, and `pnpm typecheck` failed on `apps/web/src/device/layout.ts`, a file the voice-mode session never touched. Neither session could tell whether its own work was green, and the result is one working tree with two features mixed together and nothing committed.

A git worktree is a second folder attached to the same repository, with its own branch, index and `node_modules`. A session in a worktree builds and tests only its own changes, and its commits are visible to the other worktrees at once, with no push. Git refuses to check out one branch in two worktrees, so only the integrator's folder can commit to `main`.

## Lanes

| Lane | Folder (next to `Kiroween-26`) | Branch | Who | Ports: dev / preview / bridge |
|---|---|---|---|---|
| integrator | `Kiroween-26` (this folder) | `main` | Kiro, Vibe chat, model Auto, Supervised | 5173 / 4173 / 8787 |
| 3d | `../gl-3d` | `tty-3d` | Kiro, running the spec's tasks | 5174 / 4174 / none |
| submission | `../gl-submission` | `submission` | Kiro, Vibe chat | none |
| errands | `../gl-errands` | `errands` | Kiro, Spec mode for the amendment | 5175 / 4175 / 8788 |
| owner | none | none | owner | the deployed site |

What each lane may edit:

| Lane | Owns |
|---|---|
| integrator | merges; `.gitattributes`; `apps/web/vite.config.ts`; `AGENTS.md`; `docs/DECISIONS.md`; WORKLOG row numbers; wiring new checks into `tools/e2e/smoke.mjs` and `checks.mjs` |
| 3d | `apps/web/src/device/`, `.kiro/specs/tty-3d/`, `docs/briefs/09-tty-3d.md`, `tools/e2e/device-*.mjs`; in `apps/web/src/app/App.tsx` the `/device` route only; in `apps/web/src/tty/TtyPage.tsx` the link to `/device` only; `apps/web/package.json` and `pnpm-lock.yaml` for `three` only |
| submission | `docs/SUBMISSION.md`, `README.md`, `docs/demo/` |
| errands | `.kiro/specs/llm-bridge/` (Kiro only), `packages/medium/`, `apps/bridge/`, `apps/web/src/medium/`, a new `tools/e2e/errand-check.mjs` |

Every other file has no owner today. `packages/modem` and `packages/channel` are frozen: no lane needs them, and a change there would need the CER eval. A lane that needs an unowned file stops and asks the owner.

Integrator, errands and submission are required (errands by decision 21). 3d is the only lane that may be parked, so it is the first to pause when the owner's attention or the Kiro credits run short.

## Rules for every lane

1. Stay in your folder and on your branch. Never switch branches, never commit to `main`, never push. Pushing is the owner's.
2. Edit only the files your lane owns. No new dependencies, except `three` in the 3d lane.
3. WORKLOG: append your row as AGENTS.md step 6 says, but write the lane name (`3d`, `submission`, `errands`) where the row number goes. Append only; never change an existing row. `docs/WORKLOG.md` and `.kiro/hook-runs.log` merge with `merge=union` (see `.gitattributes`), so lines appended on different branches merge without conflicts; the integrator numbers the rows after each merge.
4. Text you think belongs in README, SUBMISSION or DECISIONS goes in the notes column of your WORKLOG row. The submission lane and the integrator pick it up.
5. A new browser check goes in its own file under `tools/e2e/` that takes the base URL as its first argument, like `device-check.mjs`. The integrator wires it into `smoke.mjs` when merging.
6. Use your lane's ports and always pass `--strictPort`. Without it Vite quietly takes the next free port, and `smoke.mjs`, which defaults to 4173, then tests another lane's build and reports that result as yours. `N` is your lane's digit (integrator 3, 3d 4, errands 5):

   ```
   pnpm --filter @ghostline/web dev --port 517N --strictPort
   pnpm build && pnpm --filter @ghostline/web preview --port 417N --strictPort
   node tools/e2e/smoke.mjs http://localhost:417N <checks...>
   ```

   The errands lane runs its own bridge on 8788 and points its preview at it (`BRIDGE_ORIGIN` is read by `apps/web/vite.config.ts`; without it the proxy goes to 8787 as before):

   ```
   PORT=8788 pnpm bridge
   BRIDGE_ORIGIN=http://localhost:8788 pnpm --filter @ghostline/web preview --port 4175 --strictPort
   ```

7. Merge-ready means: you ran `git merge main` on your branch; then a frozen install, `pnpm typecheck`, `pnpm test`, `pnpm build` and your lane's browser checks are green in your folder; your WORKLOG row is in and committed. Then tell the owner "ready: <branch> <short sha>".
8. Kiro credits: every lane runs in Kiro, and every window spends credits on its own, so four windows overnight can empty the balance. A premium model costs a multiple of Auto per task (Kiro's models page lists the rates). The integrator's work is mechanical (git, installs, test runs), so it uses Auto. Check the balance before opening each window. If it runs low, pause 3d first; then finish the spec work in Kiro (tty-3d tasks, the LB-11 amendment) and move implementation to Codex, which must say so in its WORKLOG row (AGENTS.md hard rules).
9. Mode: the integrator stays in Supervised mode because it is the only lane that commits to `main`. The other lanes may run in Autopilot overnight; the worst they can do is spoil their own branch.

## Setup (integrator, Thursday evening, about 40 minutes)

The tty-3d code imports `tty/useSimulatedCall.ts` and `audio/components.tsx` from voice-mode, so voice-mode lands on `main` first and the `tty-3d` branch is cut from that.

**S1. Stop the sessions (owner). Done 2026-12-04 about 02:05 UTC.** Every session is stopped. The tty-3d session left no status, so the 3d lane works out its own (see its kickoff). At 01:55 UTC no tty-3d task was ticked, although most task files existed, and `tsc -p apps/web/tsconfig.json` was clean.

**S2. Move the tty-3d files out of the way.** Checked at 01:55 UTC: `App.tsx`, `apps/web/package.json` and `pnpm-lock.yaml` held only tty-3d changes; `HomePage.tsx`, `TtyPage.tsx`, `components.tsx`, `checks.mjs` and `smoke.mjs` held only voice-mode changes. If the 3d session touched any of these later (task 5 adds a link from `/tty`), read `git diff` for that file first.

```
cd ~/Documents/Kiroween26/Kiroween-26
git stash push -u -m "tty-3d wip" -- apps/web/src/device .kiro/specs/tty-3d docs/briefs/09-tty-3d.md tools/e2e/device-check.mjs tools/e2e/device-shots.mjs apps/web/src/app/App.tsx apps/web/package.json pnpm-lock.yaml
git status --short
```

**S3. Verify voice-mode on its own** (Part 0 step 3 of the final-day prompt, without tty-3d):

```
pnpm install --frozen-lockfile
pnpm typecheck && pnpm test && pnpm build
pnpm bridge                                                     # second terminal, mock provider on 8787
pnpm --filter @ghostline/web preview --port 4173 --strictPort   # third terminal
node tools/e2e/smoke.mjs http://localhost:4173
node tools/e2e/smoke.mjs http://localhost:4173 medium           # run twice more; record all three
```

**S4. Commit on `main`, as two commits.**

```
git add -A -- . ':!README.md' ':!docs/prompts' ':!.gitattributes' ':!apps/web/vite.config.ts'
git commit -m "voice-mode/1-6: read the caller aloud and talk to reply on /live (task 7 real-microphone check pending)"
git add -A
git commit -m "docs: README for decision 19, final-day and parallel-lane prompts; union merge for logs; BRIDGE_ORIGIN for previews"
```

Then the owner pushes `main`. It deploys (`deploy_on_push` in `.do/app.yaml`), which gives a live voice-mode URL to record from.

**S5. Create the worktrees and put tty-3d back.**

```
git worktree add ../gl-3d -b tty-3d
git worktree add ../gl-submission -b submission
git worktree add ../gl-errands -b errands
cd ../gl-3d && git stash pop && pnpm install --frozen-lockfile
cd ../gl-errands && pnpm install --frozen-lockfile
```

pnpm links packages from its shared store, so each install takes seconds and little disk. The stash is shared by all worktrees, which is why `git stash pop` works in `gl-3d`.

**S6. Open one window per lane** (Kiro: File, New Window, Open Folder) and paste the lane's kickoff.

## Kickoff messages

Start the integrator first. Open the other three only after it reports S5 done, because their folders do not exist before that. The submission lane writes the submission copy: Devpost text, README and video captions.

**integrator** (Kiro, folder `Kiroween-26`):

```text
You are the integrator for GhostLine's final day: folder ~/Documents/Kiroween26/Kiroween-26, branch main.

Read AGENTS.md, then all of docs/prompts/2026-12-04-parallel-lanes.md, then Part 0 of docs/prompts/2026-12-04-final-day.md.

S1 is done: every other session is stopped. The tty-3d session left no status; the 3d lane will work that out, not you.

Do Setup S2 to S5 from the lanes doc, in order.
S2. Run `git stash list` (it should be empty) and `git diff` on App.tsx, TtyPage.tsx, components.tsx, HomePage.tsx, checks.mjs, smoke.mjs, apps/web/package.json and pnpm-lock.yaml. If any of them mixes tty-3d and voice-mode changes, stop and tell me. Otherwise run the stash command exactly as written.
S3. Verify voice-mode on its own: frozen install, typecheck, test, build; then the bridge (mock, 8787) and the preview on 4173 with --strictPort; smoke with every check; `medium` three times in total. Write down every result.
S4. Only if everything is green, make the two commits exactly as written. If anything is red, commit nothing, report what failed and stop. Do not change feature code to make a check pass without asking me.
S5. Create gl-3d (branch tty-3d), gl-submission (branch submission) and gl-errands (branch errands). In gl-3d, pop the stash named "tty-3d wip" (by its index from `git stash list`), then run a frozen install and `pnpm typecheck`; report the typecheck result but fix nothing there. Run a frozen install in gl-errands.

Then append your WORKLOG row on main (next number; list the checks you ran and their results, including the three medium runs), commit it, and report the commit hashes, the results and "main ready to push". Never push; I push.

After that, wait. When I tell you a branch is ready, merge it as "Merging" in the lanes doc says, one branch at a time.

Never push, edit .kiro/specs, edit files in another lane's folder, or delete a branch or a stash.
```

**3d** (Kiro, folder `gl-3d`):

```text
Read AGENTS.md and docs/prompts/2026-12-04-parallel-lanes.md. You are lane 3d: folder gl-3d, branch tty-3d. You continue the tty-3d spec (.kiro/specs/tty-3d/) from an earlier Kiro session that was stopped tonight without a handoff. Most task files already exist in apps/web/src/device/, but no task in tasks.md is ticked.

1. Status first. Read the spec (requirements, design, tasks) and the device files; run `pnpm typecheck` and `pnpm test apps/web/src/device`. Tick only the tasks whose code exists and whose tests pass, and under each unticked task note what is missing. Commit: "tty-3d: status after handoff".
2. Finish the tasks in order. Tasks 1 to 5 make /device shippable, including what the spec asks for on small screens, with reduced motion and for the fallback. Task 6 (tour mode, screenshots) comes only after 1 to 5 are green. Commit on tty-3d after each green task.
3. Use ports 5174 (dev) and 4174 (preview), always with --strictPort, and check with `node tools/e2e/device-check.mjs http://localhost:5174`. Never use 5173, 4173 or 8787; they belong to the integrator.
4. Edit only the files the lanes doc gives lane 3d: not README, SUBMISSION, DECISIONS, AGENTS.md, checks.mjs or smoke.mjs. Append your WORKLOG row with `3d` where the number goes.
5. When tasks 1 to 5 are green, run the merge-ready check (`git merge main`, frozen install, typecheck, test, build, device-check) and report: merge-ready yes or no, the short sha, and two or three plain sentences on what /device shows, for the submission lane. Then go on with task 6 if there is time. Stop all work at 8:30 AM Eastern and run the check again.
```

**submission** (Kiro, folder `gl-submission`):

```text
Read AGENTS.md and docs/prompts/2026-12-04-parallel-lanes.md. You are lane submission: folder gl-submission, branch submission. You own docs/SUBMISSION.md, README.md and docs/demo/, nothing else. First run `git merge main` so you have the current prompts and decisions.

The story, from decisions 19 to 21 in docs/DECISIONS.md: GhostLine serves the TTY user at both ends of a call. Whoever they call answers by voice on /live, the main feature, which needs no server. When no one can answer, an AI can, on /medium: as an organization's front desk (Auto-attendant, decision 20), or as the TTY user's own assistant that can run an errand, sending a message to a saved contact only after the caller types Y (errands, decision 21; the recipient is simulated, no real email or SMS). The public demo uses the offline mock. The README still calls Medium an "optional experiment" in two places; decision 20 replaced that wording, so fix both. Keep README and SUBMISSION consistent with each other.

Do the text parts of Part 1 of docs/prompts/2026-12-04-final-day.md.
1. SUBMISSION.md: the tagline and opening paragraph given there; keep the decoder, minimodem-bug and evidence paragraphs (trim the repair-experiment detail if it no longer fits); update the Impact, Innovation and Design rows of the judging map; add "We have not tested GhostLine with TTY users."
2. The Kiro-use section, rebuilt from docs/WORKLOG.md including rows 40 and later. Every claim must match a WORKLOG row (AGENTS.md hard rule). Leave a marked spot for the rows the other lanes add tomorrow.
3. Errands is a required feature: describe it in the description and in the Innovation row, with every errands sentence inside <!-- errands --> ... <!-- /errands --> markers, so all of them can be checked against what merged at 11:30. For the 3D model write at most one sentence, inside <!-- if 3d --> ... <!-- /if 3d -->; it stays only if tty-3d merges.
4. Video. Scene 2: a 20 to 30 s Practice call on /live (the caller's text read aloud, the reply spoken, "go ahead" sends it), right after the voicemail opener. Errand scene: 10 to 20 s after the /medium scene (Simulate an errand call: the request, the read-back, Y, the message in the Simulated recipient panel). Label simulated parts as simulated. Write the captions now in docs/demo/scene2-practice-call.md and docs/demo/scene-errand.md. The owner records scene 2 around 8 AM and the errand around 10:30. Cut each in with ffmpeg as a new file next to GhostLine-demo.mp4 (never overwrite the original), keep the total under 3 minutes, and update GhostLine-English.srt to match. If ffmpeg is missing, tell the owner.
5. Commit on submission after each step. Append your WORKLOG row with `submission` where the number goes.

At 11:30 AM Eastern: `git merge main`; check the errands and 3d markers against what merged and settle them with the owner; move Errands in the README from "What's next" to "What it does"; reconcile the README Kiro table counts with .kiro/specs/*/tasks.md; report ready with the short sha.

Never present GhostLine as a relay service or as a way to reach 911. Claim only what the code and the WORKLOG show.
```

**errands** (Kiro, folder `gl-errands`; required, decision 21):

```text
Read AGENTS.md, docs/prompts/2026-12-04-parallel-lanes.md and Part 2 of docs/prompts/2026-12-04-final-day.md. You are lane errands: folder gl-errands, branch errands. Errands is required for the submission (decision 21). First run `git merge main` so you have the current prompts and decisions.

Targets (Eastern): the spec approved tonight; merge-ready by 10:00 AM so it is merged by 10:30 and recorded for the video; 12:00 PM at the very latest.

Step 1, the spec (Kiro only). Amend .kiro/specs/llm-bridge/ with LB-11 Errands: requirements in EARS keeping the IDs LB-11.1 to LB-11.8, the design, tasks 17.x, and an entry in the Amendments section. Errands belongs to Assistant mode; /medium still opens in Auto-attendant (decision 20). In the design, compare two ways for a real model to propose an errand: each provider's native tool calling (say which providers you would cover tonight) or one JSON action in the reply text for all six providers. Give the cost and risk of each; I choose at review. Do not edit docs/DECISIONS.md; put any decision the review produces in the notes of your WORKLOG row (`errands` where the number goes), and the integrator records it. Commit, then stop and wait for my approval. Write no code before I approve.

Step 2, after approval. Order the tasks so the path the public demo uses works first, and commit after each green one:
1. the parser and confirmation state machine in packages/medium, pure functions, with the property tests Part 2 lists;
2. the mock-provider rules in apps/bridge;
3. the web UI in apps/web/src/medium: contacts with ANNA (DAUGHTER), the Simulated recipient panel, the Simulate an errand call button;
4. tools/e2e/errand-check.mjs, a new file that takes the base URL as its first argument (do not edit checks.mjs);
5. the real-provider action, as chosen at review.
Do not edit README or SUBMISSION; put suggested sentences in your WORKLOG notes. Run your own bridge and preview with `PORT=8788 pnpm bridge` and `BRIDGE_ORIGIN=http://localhost:8788 pnpm --filter @ghostline/web preview --port 4175 --strictPort`; never use 5173, 4173 or 8787. Do not touch packages/modem, packages/channel or lab/, and add no dependencies.

When tasks 1 to 4 are green, run the merge-ready check (`git merge main`, frozen install, typecheck, test, build, every smoke check against http://localhost:4175 plus errand-check) and report merge-ready yes or no with the short sha; then go on with task 5. At 10:00 AM Eastern at the latest, run the check again and report. Task 5 is merged separately, by 11:30 AM, if it is green.
```

## Merging (integrator)

For each ready branch, in the order of the schedule:

1. `git merge --no-ff <branch>`. If `apps/web/package.json` changed, run `pnpm install --frozen-lockfile`.
2. Number the new WORKLOG rows: lane names become the next numbers, in merge order. Copy any decision proposed in their notes into `docs/DECISIONS.md` as the owner confirms it.
3. Wire any new check file into `smoke.mjs`.
4. Full verification as in S3, plus the merged lane's checks.
5. Green: commit. Red and not fixed within 15 minutes: `git reset --hard ORIG_HEAD` (the work stays on its branch) and tell the owner.

Not merging is how a lane is parked. `/device` and the errands UI exist only on their branches, so `main` never links to an unfinished page.

## Schedule (Eastern)

| When | What |
|---|---|
| Thu 9:00 to 9:45 PM | Setup; voice-mode on `main`; owner pushes |
| Thu night | errands writes its spec and the owner reviews it before sleeping; then errands code runs in Autopilot. 3d continues on its branch; submission drafts |
| Fri 8:00 AM | Owner records the 20 to 30 s Practice call on the deployed `/live` in Chrome with a real microphone. That is also voice-mode task 7's real-Chrome check; record the result in the WORKLOG |
| 8:30 AM | 3d stops and reports |
| 9:00 AM | Go/no-go: merge tty-3d if merge-ready, else it stays on its branch |
| 10:00 to 10:30 AM | errands merge-ready with tasks 1 to 4 (the mock path the public demo uses) and merged; owner pushes and records the 10 to 20 s errand scene on the deployed `/medium` |
| by 11:30 AM | Second errands merge, the real-provider action (task 5), if green. The owner records its short local clip from `gl-errands` as soon as task 5 passes, labelled with the provider used |
| 11:30 AM | Submission lane's final pass against what merged, including the README Kiro table counts; integrator merges `submission`, numbers rows, checks SUBMISSION against WORKLOG |
| 12:00 to 12:30 PM | Full verification on `main`; owner pushes; check the deploy |
| by 2:00 PM | Owner: video on YouTube, Devpost submitted (official deadline 5:00 PM) |

## Clean-up after submitting

```
git worktree remove ../gl-3d
git worktree remove ../gl-submission
git worktree remove ../gl-errands
```

The branches stay. Delete one only when its work is on `main` or no longer wanted.
