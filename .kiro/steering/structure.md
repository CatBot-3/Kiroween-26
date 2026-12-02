---
inclusion: always
---
# Structure

```text
.kiro/            steering, specs (Kiro-generated), hooks. Never gitignored.
packages/modem    baudot tables, encoder, tone detector, framer, decoder
packages/channel  phone-channel simulator
packages/medium   Medium-mode logic shared by web and bridge: reply shaping, guardrails, repair, turns, SSE protocol
apps/web          UI routes: /decode, /live, /tty, /medium, /lab
apps/bridge       LLM proxy (streaming)
tools/fixtures    scripts that call minimodem to make golden WAVs
tools/eval        CER vs SNR sweep -> lab/cer.json
tools/hooks       run.mjs wrapper that logs every hook firing to .kiro/hook-runs.log
tools/e2e         headless-Chrome checks against a running build (playwright-core, local Chrome)
fixtures/         committed <name>.wav + <name>.txt pairs
lab/              eval outputs; cer-baseline.json is the regression baseline
docs/             DEVELOPMENT, KIRO_PLAYBOOK, briefs/, WORKLOG, DECISIONS, SUBMISSION
```

## Rules

- Dependencies point one way: `apps/*` import `packages/*`; packages never import apps; `packages/modem` and `packages/medium` import nothing from the DOM or Node.
- Tests sit next to code as `*.test.ts`. Property tests are named `*.prop.test.ts`.
- Fixture names say what they contain: `hello-ga_minimodem_8k.wav` with `hello-ga_minimodem_8k.txt`.
- One spec per feature, named like its brief: `docs/briefs/01-modem-core.md` -> `.kiro/specs/modem-core/`.
- Commits: `<spec>/<task-id>: <summary>`. Every session adds a row to `docs/WORKLOG.md`.
