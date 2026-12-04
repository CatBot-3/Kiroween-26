# Deploying GhostLine

The Netlify + Render commands passed all eight browser checks in a clean Windows clone with separate web and bridge origins (WORKLOG row 14). On December 3 the corrected DigitalOcean spec passed local validation with `doctl apps spec validate .do/app.yaml --schema-only`. Account-level validation and public deployment remain open. On December 5 the bridge runs on Render and the phone line is live (decision 31); see the next section.

## Live: phone line and bridge on Render (decision 31)

Set up by the owner on 2026-12-05. No account details, tokens or Render values are in this repo.

| Part | What is set up |
| --- | --- |
| Phone number | Twilio number **(510) 288-0375**. Its voice configuration sends incoming calls to the bridge's webhook, HTTP POST `https://<bridge host>/twilio/voice` |
| Bridge | Render web service (`ghostline-bridge` in `render.yaml`), `node apps/bridge/src/main.ts`. Twilio's media stream connects back to `wss://<bridge host>/twilio/media` |
| Who answers | Auto-attendant mode as the front desk of the fictional clinic, with the offline mock provider (no AI key) |
| Web page | The home page's "Have a TTY" block shows the number and says that an AI demo front desk for a fictional clinic answers (not a person), that it is not a relay service, and to call 911 directly from your TTY in an emergency (site-flow SF-9.2) |

**Settings the line needs on the Render service** (the service's Environment page; secrets only there, never in `render.yaml` or a committed file):

| Variable | Value |
| --- | --- |
| `MEDIUM_ENABLED` and `PHONE_ENABLED` | both exactly `true`; otherwise `/twilio/voice` answers 503 "Phone bridge is turned off." |
| `MEDIUM_PROVIDER` | `mock` |
| `PHONE_MODE` | `attendant` |
| `PHONE_ORG_PROFILE` | the fictional clinic's profile text (the first 1,500 characters are used) |
| `PUBLIC_HOST` | the bridge's host name only, without `https://`; the webhook signature is checked against `https://PUBLIC_HOST/twilio/voice` |
| `TWILIO_AUTH_TOKEN` | the Twilio account's auth token (secret). It checks the webhook signature and, without `PHONE_STREAM_SECRET`, signs the per-call stream token |
| `PHONE_ALLOW_UNSIGNED` | unset; it is for local tunnels only |
| `PHONE_MAX_CALLS` | default 2 calls at once |

**Check the line without calling:** `curl -s -X POST https://<bridge host>/twilio/voice -d CallSid=CAtest`. "Bad signature." (403) means the line is on and rejects unsigned requests; "Phone bridge is turned off." (503) means a kill switch is off.

**Test call:** a test call from `/tty` to the number succeeded on 2026-12-05 (owner; WORKLOG row 73). PB-1.1 still needs a 3-turn call with its CER recorded (phone-bridge task 6.2): use the turns and the CER method under "Phone-to-laptop acceptance" below.

**Keep it running:**

- `render.yaml` sets `MEDIUM_ENABLED` and `PHONE_ENABLED` to `"false"`. Render's docs say a Blueprint sync overwrites dashboard changes that conflict with the Blueprint, and a Blueprint-managed service syncs on each push that changes `render.yaml`, unless Auto Sync is off ([Render Blueprints](https://render.com/docs/infrastructure-as-code), read 2026-12-05). If this service is Blueprint-managed, a commit that edits `render.yaml` turns the line off. Before editing it, set those values there or turn Auto Sync off.
- Every push to `main` redeploys the bridge (`autoDeployTrigger: commit`). A call in progress during the restart may drop.
- On the Free plan the service sleeps after 15 minutes without traffic and takes about a minute to wake (see "Plan" below). A call that arrives while it sleeps may not connect. Use a paid plan while people may call.
- To take the line down: set `PHONE_ENABLED=false` on Render, or remove the webhook from the number in Twilio. Then remove the number from the home page.

## DigitalOcean App Platform, one app (decision 18; not the bridge host since decision 31)

`.do/app.yaml` describes one app with two components on one URL:

| Component | Type | Path | Cost |
| --- | --- | --- | --- |
| `web` | Static site, built with `pnpm --filter @ghostline/web build` | `/` (with `index.html` as the fallback for path routes) | $0 inside a paid app |
| `bridge` | Node service, `node apps/bridge/src/main.ts`, health check `/api/health` | `/api` and `/twilio` (prefix kept) | $5/month (`apps-s-1vcpu-0.5gb`, billed per second) |

Because both are on the same origin, the web app calls `/api` directly: no `VITE_BRIDGE_URL`, no `ALLOWED_ORIGIN`. The bridge reads the visitor's address from App Platform's `do-connecting-ip` header (`CLIENT_IP_HEADER`) for the per-IP rate limit. Medium starts **on** with the offline **mock** provider, which needs no key and costs nothing.

**Steps (command line, with `doctl`):**

1. In the DigitalOcean dashboard, open **Create > App > GitHub**, connect `CatBot-3/Kiroween-26`, then leave the wizard. This enables deployment from the selected GitHub branch.
2. **API > Generate New Token**: name `ghostline-deploy`, the shortest expiry offered, custom scopes `app` (create, read, update, delete) and `account:read`. Copy it once.
3. Run `doctl auth init --context ghostline` in your own terminal and enter the token at the prompt. On the local acceptance machine, the executable is at `$env:LOCALAPPDATA\GhostLine\release-tools\doctl.exe`.
4. Validate with `doctl apps spec validate .do/app.yaml --context ghostline`, then check `doctl apps list --context ghostline`. Once authorized to deploy, use `doctl apps create --spec .do/app.yaml --wait --context ghostline` for the first deployment. For an existing GhostLine app, use `doctl apps update <app-id> --spec .do/app.yaml --wait --context ghostline`.
5. Run the post-deploy checklist below against `https://<app>.ondigitalocean.app`.
6. Afterwards: `doctl auth remove --context ghostline` and delete the token in the dashboard.

**Real AI later:** in the dashboard, open the app's `bridge` component settings, add the provider's key as an **encrypted** variable, and set `MEDIUM_PROVIDER` and `MEDIUM_MODEL`. Never put a key in `.do/app.yaml`.

**Not checked before the first deploy:** whether App Platform's edge passes the streamed reply through without buffering (the `/medium` checklist item shows it), and WebSockets for the optional phone bridge.

## Netlify + Render (the Render half runs the live bridge, decision 31)

| Part | Host | Why |
| --- | --- | --- |
| Web app (`apps/web`) | **Netlify**, static site | HTTPS by default (the microphone needs it); `netlify.toml` at the repo root sets the build; `apps/web/public/_redirects` makes path routes like `/tty` work on reload |
| Bridge (`apps/bridge`) | **Render**, Node web service | Runs a long-lived Node process, which streaming replies (SSE) and the phone bridge's WebSockets need; `render.yaml` at the repo root describes the service |

The web app talks to the bridge directly across origins: the web is built with `VITE_BRIDGE_URL`, and the bridge allows that origin with `ALLOWED_ORIGIN`.

GitHub reported public visibility and detected the MIT license for `CatBot-3/Kiroween-26` on December 3.

## 1. Bridge on Render

1. In the Render dashboard choose **New > Blueprint**, connect GitHub and pick this repo. Render reads `render.yaml`.
2. Render asks for each value marked `sync: false`. For a first deploy with no AI, leave them all empty. The service starts with `MEDIUM_PROVIDER=mock` and `MEDIUM_ENABLED=false`.
3. Deploy. The build runs `npx -y pnpm@9.15.9 install --frozen-lockfile --prod --filter "@ghostline/bridge..."` (about 5 s locally) and starts `node apps/bridge/src/main.ts`. Render's health check calls `/api/health`.
4. Note the service URL, for example `https://ghostline-bridge.onrender.com`.

**Plan.** `render.yaml` uses the Free plan. Free web services spin down after 15 minutes without traffic and take about a minute to wake ([Render docs](https://render.com/docs/free)). If the bridge is asleep, `/medium` will say "unavailable" until it wakes. Switch the service to a paid plan, for example Starter, for the judging window, and back afterwards. That costs money, so it is your decision.

## 2. Web app on Netlify

1. In Netlify choose **Add new project > Import an existing project**, pick this repo. Netlify reads `netlify.toml`: build `pnpm --filter @ghostline/web build`, publish `apps/web/dist`, Node 24.
2. Under **Site configuration > Environment variables** add `VITE_BRIDGE_URL` = `https://<your-render-service>.onrender.com/api`. It is not a secret.
3. Deploy. `VITE_BRIDGE_URL` is baked in at build time, so after changing it, trigger a new deploy.
4. Note the site URL, for example `https://ghostline.netlify.app`.

## 3. Connect them

On Render, set `ALLOWED_ORIGIN` to the Netlify URL exactly: scheme and host, no trailing slash, for example `https://ghostline.netlify.app`. Add more origins separated by commas, for example a custom domain. The bridge answers CORS only for these origins.

## 4. Turn on the AI for judging

On Render, set:

| Variable | Value |
| --- | --- |
| `MEDIUM_PROVIDER` | `anthropic`, `openai`, `deepseek`, `gemini` or `bedrock` (or keep `mock` for the offline demo) |
| `MEDIUM_MODEL` | the model name, from the provider's model list |
| the provider's key | `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `DEEPSEEK_API_KEY` or `GEMINI_API_KEY` (Bedrock uses AWS credentials and `AWS_REGION`) |
| `MEDIUM_ENABLED` | `true` |

Set these in the Render dashboard, not in `apps/bridge/.env`: that file is for local use, and Render's filesystem is rebuilt on every deploy. If the key or model is missing, the bridge refuses to start and its log names the missing variable.

**Spend cap.** Before turning Medium on, set the lowest spending limit the provider offers, and check what it does. Some providers stop requests at the limit; others only send an email. For a prepaid provider, load only a small balance. The bridge's own limits are per client IP: `MEDIUM_RATE_PER_MIN` (default 6), `MEDIUM_BURST` (4) and `MEDIUM_MAX_TOKENS` (160 output tokens per reply). There is no global daily cap in the bridge, so the provider's limit and the kill switch are the real ceiling.

**After judging:** set `MEDIUM_ENABLED=false`. The `/medium` page then shows "Medium mode is unavailable right now" and sends nothing.

## All environment variables

**Web (Netlify, build time):** `VITE_BRIDGE_URL`. Default: same-origin `/api`.

**Bridge (Render):**

| Variable | Default | Notes |
| --- | --- | --- |
| `CLIENT_IP_HEADER` | none | Header the platform sets to the client address; `do-connecting-ip` on App Platform. Overrides `TRUST_PROXY` |
| `PORT` | 8787 (Render sets 10000) | The bridge listens on it |
| `MEDIUM_ENABLED` | off | Must be exactly `true` to answer Medium requests |
| `MEDIUM_PROVIDER` | `mock` | `mock`, `anthropic`, `openai`, `deepseek`, `gemini`, `bedrock` |
| `MEDIUM_MODEL` | none | Required except for `mock` |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `DEEPSEEK_API_KEY`, `GEMINI_API_KEY` | none | Only the active provider's key is read |
| `AWS_REGION` | none | Bedrock only; credentials from the AWS chain |
| `MEDIUM_BASE_URL` | provider default | Proxy or compatible endpoint |
| `ANTHROPIC_VERSION` | value in `providers/anthropic.ts` | API version header |
| `ALLOWED_ORIGIN` | none | Comma-separated web origins allowed by CORS |
| `TRUST_PROXY` | 0 | Number of trusted proxies in front; 1 on Render. Used for the per-IP rate limit |
| `MEDIUM_RATE_PER_MIN`, `MEDIUM_BURST` | 6, 4 | Per-IP token bucket |
| `MEDIUM_MAX_TOKENS` | 160 | Output tokens per reply |
| `MEDIUM_TIMEOUT_MS` | 20000 | Provider timeout |
| `PHONE_ENABLED` | off | `true` on the live line (with `MEDIUM_ENABLED=true`); see "Live: phone line and bridge on Render" above and `apps/bridge/README.md` |
| `PUBLIC_HOST`, `TWILIO_AUTH_TOKEN`, `PHONE_STREAM_SECRET`, `PHONE_MODE`, `PHONE_ORG_PROFILE`, `PHONE_MAX_CALLS`, `PHONE_ALLOW_UNSIGNED` | | Phone bridge only |

## Post-deploy checklist

- [ ] Both URLs open over `https://` with no certificate warning.
- [ ] Reload `https://<site>/lab` directly: the Lab page loads, not a Netlify 404 (SPA fallback).
- [ ] `https://<bridge>/api/health` returns `{"enabled":...,"provider":...}`.
- [ ] On a phone, open `/tty` and press **Simulate incoming call**: three caller turns appear, with no microphone prompt.
- [ ] On the phone, turn the TTY on: the browser asks for the microphone, and the lights react to sound.
- [ ] On a laptop, `/live` with a phone on speaker or a second device running `/tty`: text appears (VT-1.1, and record the CER in `docs/WORKLOG.md`).
- [ ] `/medium` shows the active provider in the privacy banner, not "unavailable". **Simulate a garbled caller**, then **Answer as AI**: raw, repaired and reply columns fill, and the browser console shows no CORS error.
- [ ] Rate limit: from one machine, send 5 quick requests; the 5th must be 429. The `{}` body fails validation, so no AI call is made:
  `for i in 1 2 3 4 5; do curl -s -o /dev/null -w "%{http_code}\n" -X POST https://<bridge>/api/medium -H 'content-type: application/json' -d '{}'; done`
  Expected: `400 400 400 400 429`. Then confirm a request from another network (for example the phone on mobile data) is not blocked. If it is, `TRUST_PROXY` is wrong.
- [ ] Render logs show one line per request with method, path, status, duration and mode, and no conversation text.

## Phone-to-laptop acceptance

For the VT-1.1 physical check, record both device/browser pairs and use a quiet room. Type each row in turn, waiting for the transmit light to clear before replying. Save what each receiver actually displayed.

| Turn | Phone sends | Laptop replies |
| --- | --- | --- |
| 1 | HELLO THIS IS SAM GA | HELLO SAM GO AHEAD GA |
| 2 | CALL ME AT 555-0142 GA | I HAVE 555-0142 GA |
| 3 | MEET AT 10 AM GA | SEE YOU AT 10 AM SK |

Use the exported `cer(reference, received)` from `packages/modem/src/text.ts` for each message. For each direction, divide total edits across its three messages by total reference characters. Record the two percentages alongside the device information in WORKLOG (target ≤2% each).

## Alternatives (not tried)

- **Vercel for the web:** `apps/web/vercel.json` has the SPA rewrite. Set the project's root directory to `apps/web`, the build command to `pnpm --filter @ghostline/web build`, and `VITE_BRIDGE_URL` as above.
- **Railway for the bridge:** same build and start commands as `render.yaml`, with `TRUST_PROXY=1`.
- **Fly.io for the bridge:** would need a Dockerfile, which this repo does not include. It was left out because Docker is not available on the development machine to test it.
