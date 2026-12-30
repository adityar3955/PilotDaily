# PilotDaily backend architecture

Proposed for backend/microservices. This repository copy supersedes the parent workspace proposal for one deployable backend. Phase 1 awaits approval.

## Findings from the checkout

- frontend/index.html, entry.js and app.js use browser JavaScript. The local origin/frontend reference has the same frontend and package.json. No React build appears here. Keep the HTTP contract independent of the UI framework.
- backend/server.mjs serves the site and API. auth.mjs handles Supabase Google login with PKCE, email signup and confirmation, password login, recovery, reset, logout, refresh and role checks. The browser holds an opaque cookie. Node holds tokens, pending flows and reset grants in memory. Restarts lose sessions. members.mjs persists member status and webhook routes in a local file. Preserve admin restrictions and suspension checks.
- The dashboard has demo and live runs, status, stage displays, browser-local history, Studio links and member management. POST /api/run sends an empty payload to a selected webhook, permits one in-flight request per process and waits up to 240 seconds for a videoId. Local stage displays and history cannot establish durable job progress or publication.
- The original n8n export combines YouTube trends, news, Gemini scripting, three scenes, MP4 validation and private YouTube upload in one webhook execution. Fixed region, language, credential bindings and upload settings prevent tenant-specific operation. Google sign-in alone does not establish a channel grant.
- renderer/renderer.py provides /health and POST /render. Pillow and FFmpeg produce an 18-second 720x1280 caption video. Input requires a title up to 100 characters and three nonempty captions up to 140 characters each. One render per process, 429 when busy, 504 on timeout. Temporary output disappears after transfer.
- Parent Compose runs only n8n with a persistent volume and an inline encryption key. Keep the original files and volume isolated. Use fresh secrets and a separate volume for this stack. Plan backed-up credential migration before rotating any existing n8n key. Never commit exports containing credentials or log request secrets.

## Deployment and ownership

Browser -> Nginx -> existing Node frontend/session endpoints or one of four FastAPI services. Keep internal APIs, workers, n8n, renderer, PostgreSQL and storage off public gateway routes. Expose only explicitly required callbacks. Use a separate Compose project under PilotDaily/infra with service DNS, isolated volumes and loopback development ports. Keep the existing npm start path available.

Each services/<name> directory has its own image, pinned dependencies, settings, SQLAlchemy models, Alembic history, health/readiness probes, tests and OpenAPI contract. Deploy and roll back independently. Local PostgreSQL can host four databases with distinct restricted roles. Each owner runs its own migrations. No cross-service SQL, joins, foreign keys or shared ORM package. Exchange opaque IDs through versioned APIs. Use additive migrations before removing fields after consumers migrate.

| Owner | Authoritative records | Public routes under /api/v1 |
| --- | --- | --- |
| Identity | Supabase subject mapping, profile, phone, onboarding status, audience age groups, categories, hashtags, region, language, timezone and eventually membership | /me, /me/preferences |
| Integration | YouTube channels and OAuth grants, credential versions, provider/model configuration, usage and access audits | /channels, /credentials, /providers |
| Generation | Pipeline versions, input snapshots, jobs, attempts, ordered events, video metadata and private S3 objects | /jobs, /jobs/{id}/events, /videos |
| Publishing | Schedules, occurrences, upload attempts, receipts, history and analytics snapshots | /schedules, /publications, /analytics |

Supabase remains the identity provider. Node remains the membership authority until a tested import and cutover. Keep legacy webhook routes in Node until retirement. Use the verified subject as tenant key for the initial individual-account model.

## Session compatibility and secrets

1. Preserve /auth/callback and all existing /api endpoints. For new routes Nginx makes a private auth_request to a small Node session adapter. Reuse session renewal, account validation and suspension checks. Reject cross-origin cookie mutations using the configured public origin. Strip incoming identity and authorization headers. Forward only the adapter's access JWT internally, never in the browser response. Keep refresh tokens in Node.
2. Each FastAPI service verifies signature, allowed algorithm, project issuer, audience, expiry and subject. Confirm project signing mode before rollout. Use cached project JWKS with bounded refresh for asymmetric keys. For legacy shared signing use Supabase Auth server validation pending migration. Fail closed on invalid credentials or unavailable verification. See [Supabase JWT guidance](https://supabase.com/docs/guides/auth/jwts). Check ownership for every resource including streams and downloads. Keep admin selection separate from Supabase's authenticated role.
3. Authenticate service calls with scoped service identities and bind background work to an authorized owner and resource. Integration alone decrypts provider secrets. Store AES-GCM ciphertext with authentication tag, unique nonce per key, key version and authenticated owner/provider/record context. Supply keys outside the database through secret mounts. Support rotation, revocation and masked metadata only. Redact logs and execution traces.
4. Connect YouTube separately with expiring single-use state bound to the signed-in account, PKCE, scoped consent and verified channel ID. Integration handles refresh, disconnect and provider calls. Start with one active channel per user as a proposed UI default. Keep channel IDs explicit throughout.

## Generation and publication contracts

- POST /api/v1/jobs accepts an idempotency key, optional topic and pipeline selection. Resolve preferences from Identity and authorized provider references from Integration. Persist the snapshot, queued job and dispatch outbox atomically. Return 202 with job ID. A Generation worker retries dispatch with a stable attempt ID. Reject duplicate execution claims.
- Build a sanitized workflow copy under PilotDaily/workflows. Replace fixed settings with validated inputs. n8n orchestrates research, script, scenes and render through private job-scoped endpoints. Generation validates the active attempt and calls Integration for credentialed operations. No user tokens in n8n. Remove the upload branch from this copy.
- Run a repository-local renderer copy bound to the container network. Generation calls http://renderer:8765/render, validates and streams the MP4 into private S3 storage, then records the object key and marks the job ready. Bound concurrency, back off on 429, limit retries and clean orphaned objects. Give authorized consumers short-lived download links.
- Authenticate internal progress callbacks with signed body, timestamp and replay protection. Deduplicate by attempt and event ID. Reject stale attempts and invalid transitions. Persist ordered events before SSE delivery. Support Last-Event-ID, heartbeat, periodic session revalidation and GET /jobs/{id} recovery. Disable Nginx buffering for streams. Mark stalled work failed after a deadline.
- Publishing claims due occurrences with leases and a unique schedule/time key. Store IANA timezone and next UTC due time. Define behavior for skipped and repeated local times. For auto-generation request a job with the occurrence key and wait for readiness. Recheck automation consent, suspension, channel ownership and video ownership before upload. Require explicit visibility and made-for-kids settings independent of audience age preferences.
- Publishing requests an authorized asset from Generation and directs Integration to perform the credentialed upload. Persist remote video ID and outcome. Reconcile uncertain results before retrying to prevent duplicate uploads. Collect channel/video metrics through Integration and show freshness and authorization failures. Keep operational job metrics separate from YouTube analytics.

## Implementation sequence and acceptance gates

1. **Foundation and authentication.** Capture legacy behavior with npm run check. Add four independently buildable FastAPI services, isolated databases and migration runners, local Compose and Nginx. Add the internal Node adapter and protected Identity GET /api/v1/me returning verified subject only. Verify independent startup and migrations, database isolation, existing login and refresh, disabled accounts, forged headers, invalid JWTs and gateway routing. No workflow execution, provider calls for generation, or UI migration.
2. **Identity and onboarding.** Implement profile and preference validation, persistence and completion rules. Coordinate UI integration behind a flag. Test tenant isolation and partial updates. Rehearse membership import, compare permissions and switch authority only after parity.
3. **Integration.** Implement encrypted credential lifecycle, YouTube consent and provider adapters. Test with fake providers, replayed callbacks, revoked grants, key rotation and cross-account access. Verify a consented test channel before enabling real operations.
4. **Generation.** Add durable dispatch, sanitized n8n copy, renderer, S3-compatible local storage and SSE. Verify duplicate callbacks, restart recovery, concurrent users and playable output without upload. Switch the dashboard behind a flag. Legacy /api/run still uploads and must never be invoked as an automatic fallback.
5. **Publishing.** Add manual publishing, timezone-aware automation, cancellation and history. Test duplicate scheduler workers, disabled schedules and uncertain receipts. Validate private publication with explicit test authorization before enabling automation.
6. **Analytics and release.** Add metrics sync, dashboards, API examples, onboarding guide, deployment and restore runbooks. Test full flows, backups, rollback, log redaction and load. Retire legacy endpoints only after frontend parity and explicit cutover.

For a two-person team, agree on each phase's response examples and error cases before UI work. Backend owns migrations and contract tests. Frontend can develop against fixtures while backend completes the service. Keep docs current in each phase.
