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
