# apps/bridge

The only GhostLine server. It holds the AI provider credentials and serves:

| Route | Purpose | Spec |
| --- | --- | --- |
| `GET /api/health` | `{ enabled, provider }` for the `/medium` page | llm-bridge |
| `POST /api/medium` | One Medium turn as Server-Sent Events | llm-bridge |
| `POST /twilio/voice` | Twilio voice webhook, answers with TwiML | phone-bridge |
| `GET /twilio/media` (WebSocket) | Twilio bidirectional media stream | phone-bridge |

## Configuration: one file

Deploying: see `docs/DEPLOY.md` (Netlify for the web, Render for the bridge).

All settings live in **`apps/bridge/.env`** (gitignored). The bridge loads it at startup; variables already set in the host's environment win, so a hosting platform's secret settings can override it. Every setting is listed in `.env.example`.

The easiest way to create it:

```text
pnpm bridge:setup    # pick a provider, paste the key (not shown), enter a model, optional test request
pnpm bridge          # start the bridge on :8787
pnpm dev             # web app; Vite proxies /api to the bridge
```

API keys never go to the browser. The web page only learns which provider is active (for the privacy banner).

## AI providers

| `MEDIUM_PROVIDER` | Key variable | Notes |
| --- | --- | --- |
| `mock` (default) | none | Offline. Repairs with GhostLine's built-in rules; replies are templates marked "(DEMO, NO AI MODEL)" |
| `anthropic` | `ANTHROPIC_API_KEY` | Messages API, streaming |
| `openai` | `OPENAI_API_KEY` | Chat Completions, streaming |
| `deepseek` | `DEEPSEEK_API_KEY` | OpenAI-compatible API; thinking mode turned off for a fast first word |
| `gemini` | `GEMINI_API_KEY` | Gemini's OpenAI-compatible endpoint; reasoning set to `low` (it cannot be turned off) |
| `bedrock` | AWS credential chain | Converse streaming API; `AWS_REGION` |

`MEDIUM_MODEL` is required for every provider except `mock`; there is no default because model names change. `MEDIUM_BASE_URL` points any provider at a proxy or compatible endpoint.

The request formats were checked against each provider's docs on 2026-12-02 and are covered by tests with recorded stream shapes. None of them has been run against the live service from this repo yet. After configuring one, run `pnpm eval:repair` (LB-3) and check the first-tone time on `/medium` (LB-2).

Errands (LB-11, Assistant mode): OpenAI, DeepSeek, Gemini and Anthropic are offered one tool, `send_message`, when the page sends saved contacts; the mock finds errands by rules; Amazon Bedrock has no errands. The bridge only proposes an errand; the browser reads it back and sends it only after the caller types Y. A custom endpoint set with `MEDIUM_BASE_URL` is sent the tool too, so one that rejects `tools` fails Assistant turns that carry contacts.

Without a provider key, tests that need model output (for example the errands tool call) use replies from a stand-in model: a coding agent's sub-agent is given exactly the prompts and tool definition the bridge sends, and its replies are saved as labelled fixtures that the tests wrap in each provider's wire format. These are not provider runs and do not count as LB-2 or LB-3 measurements. Procedure: `.kiro/steering/testing.md`, section "No AI provider key".

## Phone bridge (brief 07, stretch)

Live since 2026-12-05 on (510) 288-0375, with the bridge on Render (decision 31; settings in `docs/DEPLOY.md`). A test call from `/tty` succeeded; the PB-1.1 CER is not measured yet. To set up your own:

1. Deploy the bridge on a public HTTPS host (WebSockets must pass through), with `MEDIUM_ENABLED=true`, `PHONE_ENABLED=true`, `PUBLIC_HOST=<host name only>`, `TWILIO_AUTH_TOKEN=<your token>` and optionally `PHONE_MODE=attendant` and `PHONE_ORG_PROFILE`.
2. Buy a Twilio number. Set its voice webhook (HTTP POST) to `https://<PUBLIC_HOST>/twilio/voice`.
3. Call it from a TTY (or from a phone held to a device running `/tty`). The bridge sends the AI disclosure first, then answers each turn.
4. Record the 3-turn CER in `docs/WORKLOG.md` (PB-1.1).

`PHONE_ALLOW_UNSIGNED=1` skips the webhook signature check for local tunnels only. The media stream still requires the per-call token from the TwiML.
