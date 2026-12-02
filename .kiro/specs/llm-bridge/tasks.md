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
