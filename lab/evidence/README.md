# Repair eval evidence (llm-bridge task 14)

Corpus: `buildRepairSet(2026)`, 60 cases, same denominator in every row. Model: Qwen2.5-1.5B-Instruct-Q4_K_M through a local llama-server, pure model output (no hybrid).
CER before repair is 4.15% (0.04146), so a CER above that means the step made the text worse.

| Label | Exact | CER after | Model outputs | Errors / fallbacks | Source file | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Rules only (`baselineRepair`), seed 2026 | 41/60 | 1.07% | n/a | n/a | `repair-prior-compaction-10of60.json` (first result) | current, unchanged |
| **Prior** pure model, prompt compaction in place | 10/60 | 11.71% | 60 | 0 / 0 | `repair-prior-compaction-10of60.json` (third result) | superseded: the compaction was reverted (WORKLOG row 25) |
| **Current** pure model, compaction removed, CUDA (RTX 4060, Windows) | 9/60 | 12.20% | 60 | 0 / 0 | `repair-current-cuda-9of60.jsonl.txt` (Codex, `ghostline-cuda-repair.log`) | current pure-model number |

`lab/repair.json` (the file the Lab page shows) now holds the current four-row result, assembled from `lab/repair-hybrid.json` (generated 2026-12-03T15:59:59Z, CUDA llama-server, Codex's Windows run). The prior 10/60 run it replaced is kept in `repair-prior-compaction-10of60.json` and is superseded.

| Label | Exact | CER after | Notes |
| --- | --- | --- | --- |
| Rules only, seed 2026 (tuned on this set) | 41/60 | 1.07% | unchanged |
| Rules only, seed 7 (held-out damage, same sentences) | 35/60 | 1.46% | fairer number |
| **Current** pure model (Qwen2.5-1.5B Q4_K_M, CUDA) | 9/60 | 12.20% | 60 model outputs, 0 errors, 0 fallbacks |
| Optional hybrid (rules + accepted model words), default off | 41/60 | 1.07% | scored on the same 60 model outputs; accepted 0, rejected 57; no improvement over rules |

Source of truth for the table above: `lab/repair-hybrid.json` (untracked until Codex checks; no second copy is stored). The current-run log carries only the summary line Codex printed, so the pure-model row has no per-kind breakdown from that log; the per-kind counts in `lab/repair.json` come from the run that wrote `repair-hybrid.json`.

First tone on the same simulated call (Codex's measurements, Windows temp logs, not in the repo): Intel 6.396, 3.905, 3.898 s. RTX 4060 first fresh browser series 1.266, 0.927, 0.878 s. A separate warmed CUDA benchmark gave 0.91, 0.89, 0.88 s; no cold-start claim is made for that series.

## To reproduce the hybrid experiment (Windows, repo root)

```text
# CUDA llama-server running, apps/bridge/.env pointing at it:
node tools/eval/repair.ts --hybrid
```

`--hybrid` writes `lab/repair-hybrid.json` and leaves `lab/repair.json` alone. A plain `pnpm eval:repair` overwrites `lab/repair.json` with three rows and no hybrid row: copy it first.

## LB-3 name repair: strict vs frozen vs selective (opt-in experiment, 2026-12-03)

Source: `pnpm eval:repair:names:selective` (Codex, Windows), written to the git-ignored `build/repair-names-selective.json` (generated 2026-12-03T17:23:35Z). Codex also reported real Vitest 415/415 across 46 files, typecheck and diff check passing. Kiro ran none of these. `lab/repair.json` is not changed. Arms: strict (`strictShift`), frozen (`protectNames: 'introductions'`), selective (frozen plus `nameRecovery: 'evidence'`). All three are deterministic rules, not Qwen, and all are default off.

| Measurement | strict | frozen | selective |
| --- | --- | --- | --- |
| Fixed corpus seed 2026, exact /60 (uniform 0.9 confidence) | 47 | 48 | 48 |
| Fixed corpus seed 7, exact /60 | 41 | 42 | 42 |
| Fresh corpus, exact /140 | 93 | 93 | 93 |
| Real channel, 4640 trials (29 names x 4 SNR x 40 seeds, 3 to 12 dB, 2% dropouts): exact sentences | 771 | 1286 | 1300 |
| Same, 580 intact decodes: text changed | 286 | 0 | 20 |
| Same, 133 trials with only the name damaged: name exact | 32 | 1 | 24 |
| 456 damaged dictionary-word names, uniform confidence: exact | 394 | 44 | 44 |

Selective equals frozen on the fixed corpora because those fixtures give every character confidence 0.9, so there is no evidence to act on.

Two kinds of confidence appear in the eval, and they must not be mixed:

- **Injected (conditional oracle-position) confidence.** The harness writes low confidence exactly at the damaged character. Production never knows that position. On the dictionary-word names this gives selective 396/456 (strict 402, frozen 44), and 160 of 8000 clean sentences (2.0%) changed when one character was given false doubt. These are diagnostics of the rule, not accuracy.
- **Actual decoder confidence.** The real modem and channel simulator, nothing injected. This is the 4640-trial row. Doubt alone is a weak signal: 1176 low-confidence characters sat on intact text. Selective recovers 24 of 133 damaged names (28 edited), strict recovers 32, and selective changes 3.4% of intact decodes (20/580) where strict changes 49% (286/580).

Known regression, kept visible: with uniform confidence, dictionary-word names (names that are also words) drop from 394/456 (strict) to 44/456 for both frozen and selective (350 lost, none gained). Freezing names costs these cases unless real low-confidence evidence exists.

Limits. The 48/60 is a development-set result of deterministic optional repair. Both fixed corpora were read while the rules were developed. It is not Qwen accuracy, not production accuracy and not real-phone accuracy. The real-channel run uses one template, one threshold (0.5, not swept) and given or dictionary names. Selective and freeze stay opt-in; the LB-3 task is not ticked.

## LB-3 lockbox: one-shot check of the d9d18b5 candidates (2026-12-03)

Command: `pnpm eval:repair:lockbox` (`node tools/eval/repair-lockbox.ts`; about 8 s). Kiro ran it once on Linux Node 24.11 (temporary, removed). Result: `lab/evidence/repair-lockbox.json` (a second run refuses to overwrite it). Per-trial outputs: ignored `build/repair-lockbox-trials.json`.

**What it is.** 30 new synthetic TTY messages (20 main, 10 controls; names that are dictionary words and uncommon names, clock times, numbers, GA/SK), sent through the real modem encode, `simulateChannel` and `decodeSamples` with actual decoder confidence. Points: clean (no noise, 1 seed) and 12, 8, 5 dB SNR with 2% dropouts (5 seeds each): 480 trials. Strings, protected fields, points, seeds (base 880011) and the recommendation rule were hashed before any arm ran: spec sha256 `5cdbfc58ce75c4795dfe1c3a76e748e5049be2fda1131ede83e1b19a55672e60` (`tools/eval/repair-lockbox.manifest.json`, which also pins the candidate source hashes; source unchanged from d9d18b5). **Written after algorithm development by the same author: not externally blinded.** Three short generic 4-word runs (`AT 9 AM GA`, `AFTER 6 PM GA`, `I HAVE A QUESTION`) occur in older sets; no whole sentence does. All messages are single transmissions, not turn-by-turn context.

Arms: offline rule (`baselineRepair`), strict, frozen, selective, exactly the `ARMS` of `repair-names-selective.ts`. No arm sees the sent text or the damage position.

| Pooled over 3 noisy points (450 trials, 34 intact decodes) | rule | strict | frozen | selective |
| --- | --- | --- | --- | --- |
| Exact sentences | 54 | 68 | 71 | 70 |
| CER (raw 8.8%) | 8.4% | 7.6% | 7.6% | 7.6% |
| Intact decodes altered (wrong edit) | 6/34 | 6/34 | 4/34 | 4/34 |
| Newly exact vs rule / regressed vs rule | n/a | 14 / 0 | 17 / 0 | 16 / 0 |
| Protected fields kept (of 555) | 363 | 364 | 374 | 373 |
| Changed text now exact / still wrong | 26 / 241 | 40 / 248 | 41 / 239 | 40 / 242 |

Clean point (30 trials, all decode intact): rule altered 5, strict 4, frozen 3, selective 3 (e.g. `SUITE` to `QUITE`, `LEASE` to `PLEASE`, `ID` to `DID`, strict `DR YU` to `DR YOU`). Pooled noisy results are per condition in the JSON (`clean`, `snr12`, `snr8`, `snr5`, groups `main`, `control`, `all`). The 12 dB point: exact 17 / 22 / 23 / 23 of 150.

**Reading it.** Every candidate beat the rule on exact, CER and fields, with 0 regressions. But the gain is small in absolute terms (54 to 70 of 450, 12% to 16%), the channel left only 34 of 450 decodes intact (raw CER 8.8% even at 12 dB), and every arm, including the rule, altered clean-intact text. Intact-decode counts are tiny (34), so the altered-rate figures (12% to 18%) have wide uncertainty. One seed of 30 messages, one author, one template family.

**Recommendation (rule fixed beforehand).** All three candidates fail the predeclared DEMO test (intact altered above 2%, and not 0 on the clean point). Keep strict, frozen and selective **experimental, off by default**. Frozen and selective are modestly better than strict on this lockbox (fewer wrong edits, more fields kept); they do not meet the bar. No tuning was done. The published default and `lab/repair.json` are unchanged.
