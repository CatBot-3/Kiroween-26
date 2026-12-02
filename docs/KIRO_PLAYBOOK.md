# Kiro Playbook

How GhostLine uses Kiro, what we learned from strong past entries, how we spend credits, and what to do if the hackathon credits do not arrive. Written 2026-11-29 during planning; update it as reality differs.

## 0. Do this today

- [ ] Register on [Devpost](https://kiroween.devpost.com/).
- [ ] Request the one-time 4,000 Kiro credits before **Tue 2026-12-01, 12:00 PM PT (3:00 PM ET)**.
- [ ] Open this folder in the Kiro IDE and check the Steering panel shows 3 always-on files plus the conditional ones.
- [ ] Add the Context7 MCP server through Kiro's MCP settings (see section 4).
- [ ] Create the `modem-core` spec from `docs/briefs/01-modem-core.md` and log it in `docs/WORKLOG.md`.

## 1. What strong entries did, and what we copy

Only the first row is a confirmed Kiroween 2025 winner. The others are carefully documented 2026 entries (not yet judged) or winners of other Kiro events; we copy their practices because they are good engineering, not because they won.

| Source | Practice | What we do with it |
| --- | --- | --- |
| [InteractionKit](https://devpost.com/software/kiro-interactionkit), Kiroween 2025 1st place | "How We Used Kiro" table with Feature / How / Why columns | Same table in `README.md`, filled only from `docs/WORKLOG.md` |
| InteractionKit | Three hooks that automate one real, repeated workflow end to end (adding a gesture) | Our hooks automate our repeated workflow: modem change -> tests -> CER eval (section 5) |
| InteractionKit | Two focused extra steering docs (architecture, testing CV modules) | Three always-on files plus focused conditional ones (`tty-protocol`, `testing`, `llm-bridge`, `accessibility`) |
| InteractionKit | MCP (Context7) for current library docs, to cut hallucinated functions | Context7 for Web Audio / AudioWorklet, fast-check, Vite |
| InteractionKit | Specs written for the two apps built on top of the core | One spec per feature, created from a brief |
| [Legacy-JS entry, 2026](https://dev.to/jgcamiloaga/resurrecting-legacy-javascript-with-kiro-specs-hooks-and-1000-generated-inputs-298d) | Small specs; each `tasks.md` starts with Preconditions and Scope; only product, tech and structure steering always on, the rest by file pattern | Same split; briefs say what is out of scope; split a spec that passes about 15 tasks |
| [Ghost Ledger Kit, 2026](https://github.com/alessandrorodriguez881/ghost-ledger-kit) | A manual steering file used to rewrite the Kiro section; every hook run appended to a log; one fresh Kiro conversation per phase; another agent (Claude Code) as reviewer, disclosed; a who-proposed / who-decided table; known limits disclosed | `update-worklog.md` manual steering; `.kiro/hook-runs.log`; fresh session per spec phase; `docs/DECISIONS.md`; provenance in README |
| [HAUNT//HOUND, 2026](https://github.com/screaming-chkn/kiroween) | Command hooks routed through one script that logs every firing; noticed the CLI v2 engine did not load workspace hooks | `tools/hooks/run.mjs` wrapper; use the IDE or CLI v3 for hooks |
| [justrunme-zero, 2026](https://github.com/justrunme/justrunme-zero/pull/80) | Numbered sessions in a Kiro log; counts in the write-up checked against the repo | `docs/WORKLOG.md` rows are numbered; the write-up quotes counts from it |
| [Corgi Quest](https://github.com/thomasnguyen/corgi-quest) | "Judges' Quick Tour" at the top of the README, mapped to the Implementation criterion | Same section in `README.md` |
| [CirKit](https://devpost.com/software/cirkit-n4g13v) | Iterated specs several times; MVP scoped explicitly; stretch goals marked with time budgets | Must / Should / Could in the feature table; cut lines per day |
| [Kiro steering docs](https://kiro.dev/docs/steering/) | One domain per file; explain the reasoning, not just the rule; no secrets | Every steering rule carries its reason |

## 2. Kiro features we use, and where

| Feature | Where | Notes |
| --- | --- | --- |
| Steering | `.kiro/steering/` | `product`, `tech`, `structure` always; `tty-protocol`, `testing`, `llm-bridge`, `accessibility` by `fileMatch`; `update-worklog` manual. `AGENTS.md` at the root is also always loaded ([docs](https://kiro.dev/docs/steering/)) |
| Specs | `.kiro/specs/<feature>/` | Feature specs, Requirements-First, from `docs/briefs/`. Kiro writes `requirements.md`, `design.md`, `tasks.md` ([docs](https://kiro.dev/docs/specs/)) |
| Task execution | Kiro task UI | Run tasks one at a time for the modem (review each); "run all" with waves is fine for UI specs |
| Property-based testing | IDE only | Use on `modem-core` and `llm-bridge` ([docs](https://kiro.dev/docs/specs/correctness/)) |
| Hooks | `.kiro/hooks/` | Create them through the IDE hook UI so the file format is right (section 5) |
| MCP | Kiro MCP settings | Context7 for library docs |
| Custom agent (optional) | `.kiro/agents/` | A read-only reviewer agent created with `/agent create` in Kiro CLI ([docs](https://kiro.dev/docs/cli/custom-agents/creating/)) |
| CLI headless (optional) | Terminal or CI | `kiro-cli chat --no-interactive` with an agent, for scripted reviews ([docs](https://kiro.dev/docs/cli/headless/)) |

## 3. Session rules (one fresh session per phase)

1. One spec phase per Kiro session: requirements, then design, then a batch of tasks. Long sessions drift.
2. Start each session by naming the spec and task IDs. Kiro loads the matching steering automatically.
3. Review every requirements and design document before approving. Check it against the brief.
4. After each session, run `#update-worklog` (manual steering) or write the WORKLOG row yourself.
5. If Kiro gets a protocol fact wrong, fix `tty-protocol.md` first, then retry. Fix the source, not the symptom.

## 4. MCP: Context7

Add it in Kiro's MCP settings panel so Kiro writes the config itself (`.kiro/settings/`). Use it whenever Kiro writes code against Web Audio / AudioWorklet, fast-check, Vite or the chosen LLM SDK. Record in WORKLOG when it caught a wrong API.

## 5. Hooks we want

Kiro hooks exist in two shapes: files the IDE writes, and JSON files in the v1 schema used by the CLI (`version`, `hooks[]`, `trigger`, `matcher`, `action`) ([docs](https://kiro.dev/docs/hooks/)). One 2026 entry found that the CLI does not read the IDE's hook files, and its IDE hooks never ran in CLI sessions ([Ghost Ledger Kit](https://github.com/alessandrorodriguez881/ghost-ledger-kit)). So: create these in the IDE's hook UI, then test each one once and note in WORKLOG that it fired.

Available triggers include File Save / Create / Delete, Prompt Submit, Agent Stop, Pre and Post Tool Use, and Pre and Post Task Execution ([hook types](https://kiro.dev/docs/hooks/types/)).

| Name | Trigger | Matcher | Action | Why |
| --- | --- | --- | --- | --- |
| `modem-tests-on-save` | File Save | `packages/(modem\|channel)/**` | Command: `node tools/hooks/run.mjs modem-tests -- pnpm --filter modem test` | Protocol bugs show up immediately |
| `cer-after-task` | Post Task Execution | tasks in `modem-core` | Command: `node tools/hooks/run.mjs cer -- pnpm eval:cer --quick` | Robustness never regresses silently |
| `guard-writes` | Pre Tool Use | write tools | Command: a script that blocks a write containing a GPL license header or something that looks like an API key | Enforces two hard rules mechanically |
| `worklog-on-stop` | Agent Stop | none | Agent prompt: "Follow #update-worklog for this session" | Keeps provenance current. Agent actions spend credits; disable if credits are tight |

`tools/hooks/run.mjs` appends `timestamp, hook name, exit code, duration` to `.kiro/hook-runs.log`, so the write-up can quote real counts.

Example of the v1 JSON shape, from the Kiro docs (adapt only after checking the IDE output):

```json
{
  "version": "v1",
  "hooks": [{
    "name": "Lint on save",
    "trigger": "PostFileSave",
    "matcher": "\\.(ts|tsx)$",
    "action": { "type": "command", "command": "npx eslint --fix" }
  }]
}
```

## 6. Credit budget (if the 4,000 credits arrive)

Kiro meters credits per prompt: simple prompts can cost under 1 credit, spec task execution usually costs more, and the model choice changes the rate ([pricing](https://kiro.dev/pricing/)). We do not know our per-task cost yet, so budget by share and re-plan after the first spec.

| Use | Share | Notes |
| --- | --- | --- |
| Creating and revising 6 specs | 15% | Requirements and design reviews are cheap and high value |
| `modem-core` task execution | 30% | The hardest code; run tasks singly and review |
| UI specs (`recording-decoder`, `live-audio`, `virtual-tty`, `lab-page`) | 25% | "Run all" in waves is fine |
| `llm-bridge` | 15% | Includes property tests for the guardrails |
| Agent-action hooks | 5% | Command hooks are the default |
| Reserve | 10% | Friday fixes |

After the first spec, write the actual cost per task in WORKLOG and adjust this table.

## 7. If the credits do not arrive: the honest low-credit plan

Kiro has to be genuinely used: Stage One checks that projects reasonably apply the required tools, and the write-up must describe that use. So the plan is to use less Kiro, not to pretend.

**Options**

- **Free plan:** 50 credits a month ([pricing](https://kiro.dev/pricing/)).
- **Upgrade once to Pro ($20 a month, 1,000 credits):** the first upgrade from Free adds 500 trial credits ([pricing](https://kiro.dev/pricing/)). Check the billing date before buying.

**Where 50 credits go, in order**

1. `modem-core` spec: requirements, design, tasks. This is the spec that carries the technical story.
2. Property-based testing on `modem-core` in the IDE.
3. `llm-bridge` spec: requirements, design, tasks.
4. The hooks, created through the IDE (command hooks first).
5. Execute the two or three hardest `modem-core` tasks (framer, classifier) with Kiro.

Everything else is implemented by other agents or by hand from Kiro's `tasks.md`, ticked, and logged in WORKLOG with the tool that did it.

**Write-up wording.** Say exactly what happened, for example: "Kiro generated all specs and implemented N of M tasks; the remaining tasks were implemented by <tool> following Kiro's task lists, and every session is listed in docs/WORKLOG.md." Check the rules for whether other AI tools need to be named; name them anyway.

## 8. The "How we used Kiro" table, at submission time

Built from `docs/WORKLOG.md`, `.kiro/` and `.kiro/hook-runs.log` only, using the manual steering `#update-worklog`.

| Kiro feature | How we used it | Why it mattered |
| --- | --- | --- |
| Specs | N specs, created from briefs; M of K tasks executed by Kiro | Reviewed decisions before code existed |
| Steering | 3 always-on, 4 conditional, 1 manual | Protocol rules held across sessions |
| Property-based testing | Properties P1-Pn from `modem-core` and `llm-bridge` | Found X bugs (list them) |
| Hooks | Names, trigger, firing counts from the log | Caught regressions on save and after tasks |
| MCP | Context7; times it corrected an API | Fewer invented Web Audio calls |
| Other tools | Every other AI tool and what it did | Honest provenance |
