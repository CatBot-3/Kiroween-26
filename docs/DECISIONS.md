# Decisions

Who proposed and who decided each choice. Add a row whenever a requirement, scope or tool choice changes.

| # | Date | Decision | Proposed by | Decided by | Notes |
| --- | --- | --- | --- | --- | --- |
| 4 | 2026-11-29 | LLM bridge as the headline innovation | Owner | Owner | |
| 5 | 2026-11-29 | Docs and specs kept separate; specs created by Kiro from briefs | Owner asked; Claude designed the layout | Owner | |
| 6 | 2026-11-29 | Write our own modem; minimodem only as an external test oracle; no GPL code | Claude | Owner | Licensing and originality |
| 7 | 2026-12-02 | LLM provider for `apps/bridge`: **Amazon Bedrock** (Converse streaming API), behind a provider interface with a deterministic offline mock used by tests and local dev | Kiro (IDE) | default, pending owner | Owner instruction: use the defaults for 7-9. Bedrock was the stated preference. No real keys were used; the Bedrock path is untested against the live service |
| 8 | 2026-12-02 | Transmit stop bits: **2** | Kiro (IDE) | default, pending owner | Matches minimodem's `tdd` mode (`docs/DEVELOPMENT.md` section 6). The minimodem cross-test that should confirm it has not run: minimodem is not installed on the dev machine (no WSL). CI job `minimodem-oracle` will run it. Receiver accepts any stop period of at least 1 bit either way |
| 9 | 2026-12-02 | 988 wording for the self-harm guardrail: TTY users "use your preferred relay service or dial 711 then 988"; also "text 988" | Kiro (IDE) | default, pending owner | Source: <https://988lifeline.org/help-yourself/for-deaf-hard-of-hearing/>, fetched 2026-12-02 ("For TTY Users: Use your preferred relay service or dial 711 then 988."). Re-check before shipping |
| 10 | 2026-12-02 | Decoder noise floor tracks the running minimum of **residual** energy (band energy minus the tone bins), not band energy | Kiro (IDE) | pending owner | A TTY message has no gaps, so a band-energy minimum rises to the tone level after 2 s and the decoder would call its own signal silence. Steering `tty-protocol.md` updated; modem-core design records the deviation from `DEVELOPMENT.md` 8.2 |
| 11 | 2026-12-02 | Tone purity is checked on the start bit's middle half and on the frame mean, not on the first 3 ms of space | Kiro (IDE) | pending owner | Purity dips to ~0.5 in each mark/space transition. The first CER sweep showed bursts of lost sync at 15 dB (3.0%); after the change 0.0%. Steering updated |
| 12 | 2026-12-02 | Encoder resends FIGS after a space (unshift-on-space safe); `\n` is sent as CR LF; the decoder does not unshift on space | Kiro (IDE) | pending owner | Some TTYs return to letters after a space. Resending FIGS costs one code per number and works with both kinds of receiver |
| 13 | 2026-12-02 | Without minimodem, commit fixtures from our own encoder, named `*_ghostline_*`, and keep MC-2 tests as visible skips | Kiro (IDE) | pending owner | Honest naming per `structure.md`. They are round-trip fixtures, not the independent oracle |
