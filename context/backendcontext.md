# PilotDaily backend context

Last updated 31 December 2026, India time. This log starts with the first backend work in this checkout. Dates come from Git history, local file creation times and the development session. Append a dated entry after each work session.

## Start here

PilotDaily is a two-person YouTube automation SaaS. The user owns backend development. Their teammate owns the next frontend changes. The team chose independently deployable FastAPI microservices with separate data ownership. Run locally first and containerize later. Work inside PilotDaily on `backend-microservices`. Preserve Supabase Auth and the existing UI. Keep the original n8n export, renderer and Compose files in the parent workspace untouched.

**Current milestone:** One real YouTube channel was authorized successfully. Account linking works. Automatic per-user publishing is still pending.

**Checkout warning:** At handover, HEAD was `1960faf`. The Integration service, access routes, tests and December 31 handover documents were still in the working tree. Identity routes had staged changes. Check `git status -sb`, `git diff` and `git diff --cached` before editing. A fresh clone at this commit lacks the YouTube work.

## 30 December 2026 — Baseline, Identity and persistence

### Starting point

- Baseline commit `9ead515` contained a plain JavaScript frontend, Node server, Supabase sign-in, member management and an existing workflow launcher. The current UI lives in `frontend/entry.js`, `frontend/app.js` and `frontend/index.html`.
- Inspected the parent workspace. The n8n workflow combines research, Gemini scripting, rendering and private upload using a configured YouTube account. The Python renderer accepts three captions and produces an 18-second vertical MP4. The prototype uses a fixed channel and settings.
- Wrote [the microservices proposal](../BACKEND_ARCHITECTURE.md). It describes the target architecture. Implementation decisions below supersede its original folder layout and deployment order.

### Delivered and tested

- Created `backend/identity` on port 8001. Node on port 3182 validates the existing Supabase session and forwards the verified subject and an internal key to FastAPI. Verified the signed-in account through the browser.
- Added SQLAlchemy, psycopg and Alembic. Tested local PostgreSQL persistence across Python processes and isolation using temporary records. Local PostgreSQL on 55432 remains a fallback.
- Connected the existing Channel profile form to the backend. Initialization creates a row once using the verified subject and optional Google display name. Later logins preserve edits. Personal name and channel name are separate.
- Moved development to shared Supabase PostgreSQL. Verified migration `001_identity` and a real preferences save. A partial profile can be saved before onboarding is complete. The frontend normalizes Indian phone numbers and splits new hashtag entries on spaces or commas. Older records may contain multiple tags in one string.
- Renamed the branch from `backend/microservices` because the remote already had a branch named `backend`. Commits on `backend-microservices` include `5e94542` (Identity and profile form), `9cabd8e` (shared database and partial saves) and `1960faf` ([Mac setup](../docs/macbook-setup.md)).
- Started the Integration service and access checks that evening. The next day's work completed the first live authorization test.

## 31 December 2026 — YouTube authorization and access

### Configuration and implementation

- Created a PilotDaily Google Cloud project, enabled YouTube Data API v3, configured consent, created a Web OAuth client and added test accounts. Requested `youtube.readonly` and `youtube.upload`. Local callback is exactly `http://127.0.0.1:3182/api/v1/youtube/callback`.
- Created the dedicated Supabase role and schema `pilotdaily_integration`. Applied the Integration migration for `oauth_flows` and `channels`. The services share a PostgreSQL project and own separate schemas and credentials.
- Implemented `backend/integration` on port 8002. It generates a Google consent URL, binds one-time state and PKCE to the signed-in subject for ten minutes, exchanges the code, checks permissions and fetches the channel. It stores one active channel per user with an AES-GCM encrypted refresh token. Disconnect deletes the local grant and pending flows. Google-side revocation is separate.
- Added Node routes in `backend/access.mjs`, `backend/auth.mjs` and `backend/server.mjs`. Profile completion requires full name, phone, channel name, niche, language, region and at least one audience age group. The verified YouTube title can differ from the editable profile. The YouTube Google account can differ from the login account.

### Evidence and limits

- Seven Node tests passed. A simulated OAuth test covered account binding, callback replay, isolation and disconnect. The simulation was run interactively.
- Live test used the signed-in browser and a console POST because the Connect button was pending. Before consent, access returned `youtube_required`. After Google returned to Channel profile, access returned `ready`, `locked: false` and the verified channel title. No upload was performed.
- The existing n8n workflow still uploads through its own credential. Node checks access, workflow assignment and `N8N_YOUTUBE_CHANNEL_ID` before allowing a run. Keep that guard in place. A ready account alone does not establish a safe upload destination.

## Runtime reference

| Component | Location | Responsibility |
| --- | --- | --- |
| Website and Node | `http://127.0.0.1:3182` | Browser cookie, Supabase verification, gateway and legacy run endpoint |
| Identity | `backend/identity` on 8001 | `pilotdaily_identity.user_profiles` keyed by Supabase subject, preferences in JSONB |
| Integration | `backend/integration` on 8002 | Google OAuth, encrypted credentials and channel verification |

Start each Python service from its own directory and virtual environment with `python -m uvicorn app.main:app --reload --port PORT`, replacing PORT with 8001 or 8002. Run `node backend/server.mjs` from the repository root. Restart Node after changing its code and sign in again because sessions live in memory. Use the same browser and hostname for sign-in and OAuth.

- All three processes on one machine must share a private `IDENTITY_INTERNAL_KEY`. Node reads the root `.env`. Identity needs the key in its process environment. Integration reads `backend/integration/.env`.
- Identity uses `IDENTITY_DATABASE_URL`, then its ignored shared URL file, then local PostgreSQL. Verify the active target before migrations. Integration uses `INTEGRATION_DATABASE_URL`. Reuse the team's existing `INTEGRATION_KEY` wherever the same encrypted records are read. Never replace it casually. Keep credentials, connection strings, tokens and OAuth URLs out of Git and handovers.
- The Google client secret was partially visible in a development screenshot. Confirm rotation before wider testing. Replace local demo gateway keys with random values.
- Run `npm run check` from PilotDaily. For a live check, sign in and open `/api/v1/access` on Node. A 404 previously meant an older Node process was still running. A successful `/api/session` only confirms the local session. Protected requests also verify with Supabase.

## Next work

1. Review and commit the pending backend and documentation changes before the teammate pulls. Coordinate UI work through the [frontend handoff](../docs/frontend-handoff.md). The profile form is wired. The popup, channel card and visible locks remain pending.
2. Follow the [API contract](../docs/onboarding-api.md) for `profile_required`, `youtube_required`, `youtube_unavailable` and `ready`. Verify a second account, denied consent, no channel, disconnect and reconnect through a browser. Improve callback error feedback and add repeatable integration tests.
3. Before production, address direct JWT verification in Python, session durability, production redirect configuration and Google verification. Shared development data can affect real records. Use isolated test accounts.
4. Planned backend work includes per-user AI provider credentials, Generation with n8n, renderer, storage and SSE, then Publishing with user-specific uploads, schedules, history and analytics. Nginx and Docker come later.

See the [31 December handover](../docs/handover-2026-12-31.md) for the team-facing summary. The user prefers simple Hindi or Hinglish explanations and one step at a time for manual setup. Keep teammate documentation in English.
