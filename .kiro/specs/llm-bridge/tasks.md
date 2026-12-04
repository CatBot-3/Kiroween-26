# Tasks: llm-bridge

**Preconditions.** modem-core, live-audio, virtual-tty done.
**Scope.** New `packages/medium`, new `apps/bridge`, `apps/web/src/medium/`, `tools/eval/repair*`. Steering `llm-bridge.md` applies.

- [x] 1. Create `packages/medium`; move `TurnTracker` there (web re-exports it)
  - _Requirements: LB-7.2_
- [x] 2. `reply.ts`: `postProcessReply`, `ReplyShaper`; property tests
  - _Requirements: LB-1_
- [x] 3. `safety.ts`: messages, phrase sets, `checkSafety`; property tests with garbles and a false-positive example set
  - _Requirements: LB-4, LB-9, LB-7.3_
- [x] 4. `repair.ts` + `words.ts`: repair input, baseline repair; tests
  - _Requirements: LB-8.1, LB-3_
- [x] 5. `protocol.ts`: request validation, SSE format/parse; tests
  - _Requirements: LB-10.1_
- [x] 6. `apps/bridge`: server, handler pipeline, rate limit, logging, prompts v1, mock provider, Bedrock provider (lazy)
  - _Requirements: LB-4.3, LB-5, LB-6.3, LB-10_
- [x] 7. Bridge tests: kill switch, limits, validation, guardrail short-circuit, SSE order, no content in logs
  - _Requirements: LB-5, LB-6.3, LB-10_
- [x] 8. Web client and `useMedium`: health, streaming, shaping, transmit pacing, disclosure, guardrails before network; tests
  - _Requirements: LB-1.2, LB-2.2, LB-4.3, LB-5, LB-7.3_
- [x] 9. `MediumPage`: banner, modes, org profile, raw/repaired/reply columns, Helper rewrite flow, garbled caller simulation, unavailable state
  - _Requirements: LB-6.2, LB-7, LB-8.2_
- [x] 10. Repair eval (`repair-set.ts`, `repair.ts`, `lab/repair.json`)
  - _Requirements: LB-3_
- [x] 11. Browser check against the bridge with the mock provider: columns, first tone within 2.5 s of turn end, unavailable state
  - _Requirements: LB-2, LB-5, LB-8.2_
- [x] 12. Provider catalog and adapters (OpenAI-compatible for OpenAI, DeepSeek, Gemini; Anthropic Messages); config from `MEDIUM_PROVIDER`, `MEDIUM_MODEL`, provider key variables; tests with recorded stream shapes
  - _Requirements: LB-10.3, LB-10.5, LB-10.6_
- [x] 13. `apps/bridge/.env` loading and `pnpm bridge:setup`; startup check; banner names the provider; repair eval uses the configured provider
  - _Requirements: LB-10.5, LB-10.6, LB-10.7, LB-3.2_
- [ ] 14. Run one real provider end to end: `pnpm eval:repair` and first-tone time on `/medium` (needs the owner's key)
  - _Requirements: LB-2, LB-3_
- [x] 15. Deploy preparation: `VITE_BRIDGE_URL`; CORS preflight test; SPA fallback files; one-command bridge start and Dockerfile; `docs/DEPLOY.md`; e2e with web and bridge on different origins
  - _Requirements: LB-10.8, LB-10.9, RD-8.5_
- [ ] 16. Deploy to DigitalOcean App Platform from `.do/app.yaml` (decision 18) and run the post-deploy checklist in `docs/DEPLOY.md`; `CLIENT_IP_HEADER` for the platform's client-address header
  - _Requirements: LB-10.1, LB-10.8, LB-10.9, RD-8.5_
- [ ] 17. Errands in Assistant mode (LB-11, decision 21; design "Errands"). Tasks 17.1 to 17.4 are the mock path the public demo uses: merge-ready by 10:00 AM Eastern on 2026-12-04, merged by 10:30. Task 17.5 merges separately, by 11:30, if it is green. Commit after each green sub-task. Lane `errands` (`docs/prompts/2026-12-04-parallel-lanes.md`): no changes to `packages/modem`, `packages/channel` or `lab/`, and no new dependencies
  - [x] 17.1 `packages/medium/src/errands.ts`: contacts check, rules parser `findErrandIntent`, `checkProposal`, fixed texts, `isConfirmation`, state machine `errandStep`; `protocol.ts`: `contacts` field (Assistant mode only) and the `errand` event; example tests and properties P-R1 to P-R4
    - _Requirements: LB-11.1, LB-11.2, LB-11.3, LB-11.4, LB-11.7, LB-1, LB-10.1_
  - [x] 17.2 `apps/bridge`: a provider stream item may carry an action; mock rules in Assistant mode with contacts; the pipeline turns an action into `errand` + `done` after the guardrails; tests: event order, no errand in other modes or without contacts, unknown name, guardrail first, contacts validation, no names or message text in logs, the same request twice gives the same events
    - _Requirements: LB-11.3, LB-11.4, LB-11.6, LB-11.8_
  - [ ] 17.3 `apps/web/src/medium`: `useErrands`, `processTurn` wiring, Contacts panel with ANNA (DAUGHTER), errand status line, Simulated recipient panel with reply, banner wording, **Simulate an errand call**; tests with a fake client and line
    - _Requirements: LB-11.1, LB-11.2, LB-11.3, LB-11.4, LB-11.5, LB-11.7, LB-11.8_
  - [ ] 17.4 `tools/e2e/errand-check.mjs` (new file, base URL as first argument, check `medium-errand`), run against the preview on 4175 with the bridge on 8788; then the merge-ready check: `git merge main`, frozen install, typecheck, test, build, every smoke check plus `medium-errand`
    - _Requirements: LB-11.1, LB-11.2, LB-11.5, LB-2_
  - [ ] 17.5 Real-provider action, option B as chosen at review (design "Chosen at review"): `send_message` tool in `OpenAICompatProvider` (OpenAI, DeepSeek, Gemini) and `AnthropicProvider`, not Bedrock; `prompts/v1/system-errands.md`; `Provider.errands` and health `errands`; tests with recorded stream shapes; one live run only if the owner supplies a key
    - _Requirements: LB-11.6, LB-11.7, LB-10.2_
  - [ ] 17.6 Not errands; the owner accepts or drops it at review. (a) LB-7.1 and LB-7.6 (amendment of 2026-12-03, no task yet): `/medium` opens in Auto-attendant with a fictional clinic booking profile and a simulated booking caller, and shows the LB-7.6 sentence. (b) The race in WORKLOG row 42: the existing Simulate buttons wait until the disclosure is queued. The existing `medium` check passes in either default mode, because it checks the repaired text and the reply shape only
    - _Requirements: LB-7.1, LB-7.6, LB-7.3_
