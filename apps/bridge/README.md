# apps/bridge

The only GhostLine server. It holds the AI provider credentials and serves:

| Route | Purpose | Spec |
| --- | --- | --- |
| `GET /api/health` | `{ enabled, provider }` for the `/medium` page | llm-bridge |
| `POST /api/medium` | One Medium turn as Server-Sent Events | llm-bridge |
| `POST /twilio/voice` | Twilio voice webhook, answers with TwiML | phone-bridge |
| `GET /twilio/media` (WebSocket) | Twilio bidirectional media stream | phone-bridge |

All settings come from environment variables; see `.env.example`. Never put real values in the repo.

## Local development (offline, no AI)

```text
pnpm bridge          # Medium on, mock provider, port 8787
pnpm dev             # web app; Vite proxies /api to the bridge
```

The mock provider repairs text with GhostLine's built-in rules and answers from templates marked "(DEMO, NO AI MODEL)".

## Amazon Bedrock (decision 7, default pending owner)

```text
MEDIUM_ENABLED=true MEDIUM_PROVIDER=bedrock AWS_REGION=us-east-1 BEDROCK_MODEL_ID=<a model you have access to> pnpm --filter @ghostline/bridge start
```

Credentials come from the standard AWS chain (instance role, profile, or `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` in the server environment). This path has not been run against the live service yet. Measure LB-2 (first tone within 2.5 s) and LB-3 (`pnpm eval:repair` with the same variables) once it is configured.

## Phone bridge (brief 07, stretch)

Untested against a real phone line. To try it:

1. Deploy the bridge on a public HTTPS host (WebSockets must pass through), with `MEDIUM_ENABLED=true`, `PHONE_ENABLED=true`, `PUBLIC_HOST=<host name only>`, `TWILIO_AUTH_TOKEN=<your token>` and optionally `PHONE_MODE=attendant` and `PHONE_ORG_PROFILE`.
2. Buy a Twilio number. Set its voice webhook (HTTP POST) to `https://<PUBLIC_HOST>/twilio/voice`.
3. Call it from a TTY (or from a phone held to a device running `/tty`). The bridge sends the AI disclosure first, then answers each turn.
4. Record the 3-turn CER in `docs/WORKLOG.md` (PB-1.1).

`PHONE_ALLOW_UNSIGNED=1` skips the webhook signature check for local tunnels only. The media stream still requires the per-call token from the TwiML.
