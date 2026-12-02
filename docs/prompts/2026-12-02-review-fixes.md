# Kiro session prompt: review fixes (2026-12-02)

Written by Claude (claude.ai chat) after a review of the repo on 2026-12-02; see `docs/WORKLOG.md` row 11. Paste the "Kickoff" line into a new Kiro session and attach this file.

**Kickoff:** Follow `docs/prompts/2026-12-02-review-fixes.md` item by item, in order. Read `AGENTS.md` first.

---

## Ground rules for this session

- Follow the `AGENTS.md` workflow: spec amendment before behaviour changes, smallest change, tests green before each commit, one commit per item named `<spec>/<task-id>: <summary>`, one `docs/WORKLOG.md` row per item.
- Do not push, deploy, create accounts, or call paid AI APIs unless the owner gives a key in this session.
- No new features. Items are in priority order; if time runs short, stop after a completed item and say where you stopped.
- Ask the owner before changing any decision marked "pending owner" in `docs/DECISIONS.md`.

## Item A (must): decoder must unshift on space (MC-2.1 failure)

**Evidence.** `fixtures/` now holds minimodem fixtures (WORKLOG row 11). minimodem decodes our encoder's audio correctly (8/8, MC-2.2). Our decoder fails on minimodem's audio wherever figures, a space, then letters occur (4/12 match; `voicemail_minimodem_8k` decodes `APT 4B. THE HEAT IS OUT` as `APT 4B. 5#3 #3-5`). minimodem enables unshift-on-space by default (`baudot_usos = 1` in `src/baudot.c`): its encoder sends no LTRS after a space and its decoder returns to letters on a space. Decision 12 made our decoder not do this. A one-line experiment (set shift to LTRS after emitting a space code, 4) gave 12/12 matches and kept all 9 `_ghostline_` fixtures at 0% CER. The experiment is not in the repo.

**Steps**

1. Run `pnpm test` and record that MC-2.1 fails and MC-2.2 passes (no longer skipped).
2. Amend `.kiro/specs/modem-core/requirements.md` (Amendments section): the receiver returns to LTRS after a space code; the encoder keeps re-sending FIGS after a space (decision 12's encoder half stays, so we interoperate with both kinds of receiver). Cite minimodem's default and the fixtures. Update `design.md` and add task 14 to `tasks.md`.
3. Implement it in `packages/modem/src/decoder.ts`. Check every other place that tracks shift state (for example `RxCore` in `packages/medium`, the phone bridge, `alternateReading`, eval scripts) so behaviour is consistent.
4. Tests: a unit test that a space returns the decoder to letters; MC-2.1 and MC-2.2 pass with no skips; round-trip property tests still pass.
5. Update steering `tty-protocol.md` (the shift rules) and add decision 20 superseding the decoder half of decision 12. Proposed by: Claude (review). Decided by: ask the owner.
6. Tick modem-core task 13.4 (fixtures are committed; MC-2 runs) and task 14.
7. Re-run `pnpm eval:cer` (update `lab/cer-baseline.json` only if numbers change, and say so) and `pnpm eval:repair`. Report the held-out repair number, not only the tuned-set number.
8. New failure mode to check: a transmitter that does NOT unshift on space and sends `12 34` without repeating FIGS will now decode as `12 ER`. Add a repair candidate for this (figures reading of a word that follows figures + space), add cases to the repair eval set, and test it. If this takes more than about an hour, log it as an open follow-up instead.

**Done when:** `pnpm test` is green with 0 skips in MC-2; every minimodem fixture decodes with 0 errors; no CER regression at 15 dB; WORKLOG row written.

## Item B (should): make the Lab CER chart informative and honest

Today every condition except dropouts is 0% from 3 to 30 dB, so the chart is a flat line, and the dropouts line jumps between 3% and 7.5% because it uses 3 seeds.

1. Amend the `lab-page` spec (and modem-core MC-3 eval if needed): sweep SNR from -12 to 30 dB in 3 dB steps; use 10 seeds in the full run (keep `--quick` fast; check total runtime and report it).
2. In the chart's text summary, explain that dropout errors come from lost audio and barely depend on SNR.
3. Caption: "Simulated phone channel. Decoder and encoder cross-checked against minimodem (MC-2)." Only add the minimodem sentence after Item A passes.
4. Regenerate `lab/cer.json`. The 15 dB regression gate stays as it is.

## Item C (must): make web and bridge deployable (prepare only, do not deploy)

1. The web app calls `/api` (proxied to `localhost:8787` in dev). Add `VITE_BRIDGE_URL` (default: same-origin `/api`) and use it in the Medium client.
2. Verify the bridge's `allowedOrigin` handles CORS preflight for the SSE POST from a different origin; add a test.
3. Check how routes are handled. If they are path routes, add the SPA fallback for static hosts (Netlify `public/_redirects`, Vercel `vercel.json` rewrites).
4. Make `apps/bridge` start with one command on a Node host, listening on `PORT`; add a `Dockerfile` if it helps. Keep `MEDIUM_ENABLED` default-off and `PHONE_ENABLED` off.
5. Write `docs/DEPLOY.md`: exact steps for one recommended pair (static web on Vercel or Netlify; bridge on Render, Railway or Fly), every env var, setting a spend cap at the AI provider, turning `MEDIUM_ENABLED=true` for judging, and a post-deploy checklist (HTTPS, microphone on a phone, `/medium` health, rate limit).
6. Test: build with `VITE_BRIDGE_URL` set; run the e2e smoke against `vite preview` plus a local bridge on a different origin.

## Item D (should): housekeeping

1. `docs/DECISIONS.md` rows 1-3 have been missing since before the first commit. Ask the owner whether that was intentional. If not, restore them:
   `| 1 | 2026-11-29 | Enter Kiroween 2026 instead of building an authenticator helper first | Claude | Owner | Timed event; authenticator problem has off-the-shelf fixes |`
   `| 2 | 2026-11-29 | Category: Resurrection | Claude | Owner | Costume Contest ruled out by owner |`
   `| 3 | 2026-11-29 | Project: TTY modem in the browser | Claude | Owner | Guqin notation and other candidates rejected by owner |`
2. List the decisions still "pending owner" with one line each and ask the owner to confirm or change them. Update "Decided by" only for the ones the owner confirms in this session.
3. Hooks: `modem-tests-on-save` and `cer-after-task` have never fired on their own. Item A edits `packages/modem` and runs a spec task, so they should fire now. Report their counts from `.kiro/hook-runs.log` in WORKLOG. If they do not fire, record that and why. Never add log lines by hand.
4. MCP: if Context7 is configured, use it when touching Web Audio, AudioWorklet or Vite APIs and log when it changed an answer. If it is not configured, do not claim it anywhere.

## Item E (last): draft the README "How we used Kiro" table

Use the manual steering `#update-worklog`. Build the table only from `docs/WORKLOG.md`, `.kiro/` and `.kiro/hook-runs.log`; every claim points to a file or a log row. Include the MC-2 story factually (an independent oracle found an interop bug that round-trip tests could not). Name the other tools: Claude (claude.ai chat) wrote the planning docs, steering drafts and briefs (WORKLOG row 1) and the review and minimodem fixtures (row 11). Leave the video and live links as TODO.

## End of session

Give the owner a short summary: items completed, test count, CER at 15 dB, repair numbers, decisions they still need to answer, and the owner-only open items: push to GitHub, deploy, phone-to-laptop test (VT-1.1), speakerphone test (K1), a real AI key for LB-2 and LB-3, the demo video.
