# PilotDaily frontend handoff
## Onboarding and YouTube connection

**Build three things:** a profile popup after sign-in, a YouTube connection card on the existing Channel profile page, and a locked state for automation controls.

A creator can sign in with one email and connect a YouTube channel through another Google account. Typing a channel name saves a preference. Only Google authorization verifies the channel.

### What already works

- Supabase sign-in and the existing Channel profile form are wired up. Profile settings are saved per user in shared PostgreSQL.
- The backend starts Google authorization, verifies the selected channel and stores the encrypted authorization token. We tested one real channel and received the `ready` response.
- The website can ask the backend what to show. Use relative URLs on the existing Node website (locally `http://127.0.0.1:3182`). The browser sends the login cookie automatically. Keep Google secrets, tokens and internal service keys out of frontend code.

### 1. After login, show the profile popup when needed

Reuse the Channel profile form and its existing load and save functions. In `frontend/app.js`, wait for `profileReady` to finish, then request `GET /api/v1/access`. Keep automation disabled while checking. If profile loading fails, show Retry.

| Backend state | What the user sees | What they can do |
| --- | --- | --- |
| `profile_required` | “Complete your profile” popup with saved values filled in | Fill missing fields, save or sign out |
| `youtube_required` | Dashboard with a “Connect YouTube” prompt | Browse pages, view history and edit settings. Automation stays locked |
| `youtube_unavailable` | “We couldn't verify your channel. Try again.” | Browse and retry. Keep automation locked |
| `ready` | Verified channel title and Connected status | Use actions that also pass the workflow checks below |

For the popup, highlight the fields listed in `missing`. The backend requires full name, phone with country code, channel name, niche, language, region and at least one target age group. Show the optional YouTube handle and hashtags too.

Use **Save and continue**. The existing settings endpoint accepts incomplete profiles, so check access again after saving. Keep the popup open if fields are still missing. When `canBrowse` becomes true, let the user explore the dashboard without forcing a YouTube connection. Apply the same rule when a user opens a page directly or refreshes.

### 2. Add a YouTube card to Channel profile

| State | Suggested text and buttons |
| --- | --- |
| Disconnected | **Connect YouTube** · “Connect a channel to unlock automation.” Show **Skip for now** during onboarding |
| Connecting | “Opening Google…” Disable repeated clicks |
| Connected | **Connected · {channel.title}** · Show **Reconnect** and **Disconnect** |
| Cancelled or failed | “Connection wasn't completed. Try again with a Google account that manages a YouTube channel.” Show **Try again** |

**Connect or reconnect**

1. On click, send `POST /api/v1/youtube/connect` with no body. If successful, open the returned `url` in the same tab using `window.location.assign(data.url)`.
2. Google asks the user to choose an account and grant access. The backend handles the callback and returns the browser to `/?youtube=connected#profile`, `/?youtube=cancelled#profile` or `/?youtube=failed#profile`.
3. Read the result for feedback, then fetch access again. Only show Connected when the API confirms it. Display the verified `channel.title` separately from the user's editable channel name. A cancelled reconnect may leave the previous channel connected.

**Disconnect**

Ask “Disconnect this channel from PilotDaily?” On confirmation, send `DELETE /api/v1/youtube/disconnect`, then refresh access. This removes the saved connection from PilotDaily. The user can separately revoke consent in Google Account settings.

### 3. Lock automation wherever it can start

On the Workflow page, show a lock icon and a short reason next to disabled controls. When YouTube is required, link to the connection card. Keep profile editing and sign-out available. Future generation, scheduling and publishing controls should use the same rule.

In `frontend/app.js`, check access in both `renderRun()` and `runWorkflow()`. Keep the existing busy, mode and workflow assignment checks. Update `renderConnections()` to display the verified connection. Keep the standalone demo separate from signed-in accounts.

**Ready means YouTube is connected.** The current n8n uploader still uses a configured channel. The backend also checks workflow assignment and channel match. If Run returns 403, show the server message and recheck access. Per-user publishing is still pending.

### API checklist

| When | Request | Result |
| --- | --- | --- |
| Signed-in page loads | POST `/api/v1/me/initialize` with JSON `{}` | Existing form loads profile and preferences |
| Save form | PUT `/api/v1/me/settings` | Existing form saves profile and preferences |
| After login, save, Google return or disconnect | GET `/api/v1/access` | Refresh popup, card and locks |
| Connect or reconnect | POST `/api/v1/youtube/connect` | Open returned Google URL |
| Disconnect | DELETE `/api/v1/youtube/disconnect` | Refresh after success |

Handle 401 by returning to sign-in. On network failure or 503, keep actions locked and show Retry. Preserve unsaved edits. Use the current access response when rendering controls.

### Quick acceptance test

1. Sign in with a fresh account. Confirm the popup appears and an incomplete save keeps it open.
2. Complete the profile and skip YouTube. Confirm browsing works and Run stays disabled.
3. Cancel Google consent. Confirm the page offers another attempt.
4. Connect a Google test account with a channel. Confirm the verified title appears and survives refresh.
5. Sign in as another user and confirm the first user's details are absent.
6. Disconnect the test channel and confirm automation locks again.

For local setup see [MacBook setup](macbook-setup.md) and [Integration service setup](onboarding-api.md#integration-service-setup). Run Node on 3182, Identity on 8001 and Integration on 8002. Use the team's existing shared schema and encryption key. The Gmail used for YouTube must be on the Google OAuth test-user list during testing.
