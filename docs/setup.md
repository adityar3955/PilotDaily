# Local setup

The hosted dashboard uses demo data. To run the existing n8n workflow on the same Mac, open the extracted folder in VS Code and start the local app:

```bash
node local-server.mjs
```

Open [127.0.0.1:3182](http://127.0.0.1:3182). Leave n8n and the renderer running. In n8n, click **Execute workflow**, then click **Run workflow** in PilotDaily and confirm. A returned video ID unlocks the YouTube Studio link. The default endpoint is `http://localhost:5678/webhook-test/generate-short`.

If your n8n production webhook is active, start with:

```bash
N8N_WEBHOOK_URL=http://localhost:5678/webhook/generate-short node local-server.mjs
```

For a webhook that uses Bearer authentication, set `WEBHOOK_SECRET` in the terminal environment before starting the server. The browser never receives that value. The local app accepts connections on loopback and uses your existing n8n credentials, renderer and upload configuration.

The dashboard stores preferences and run history in the current browser. The existing webhook receives an empty JSON object and returns a final receipt, so channel settings and intermediate step results come from n8n. This version supports manual runs.

## Supabase sign-in

Use Node 22 or newer. Copy `.env.example` to `.env` and fill in the hosted Supabase project URL and publishable key from Connect. Never use a service role or secret key.

Enable Email, new signups and Confirm email in Supabase Authentication. Sign up creates a normal user. Open confirmation and password reset links in the same browser profile that requested them, with the local server still running. Use the latest link. Keep the default confirmation and recovery templates using the Supabase confirmation URL. Configure custom SMTP for recipients outside your Supabase project team. Reset links open a password-only form valid for up to ten minutes after the callback. Sign in again after changing your password.

Enable Google in Supabase Authentication → Providers. In Google Cloud, register the callback shown by Supabase and save the OAuth client ID and secret in Supabase. See [Google provider setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google).

Add `http://127.0.0.1:3182/auth/callback` to Authentication → URL Configuration → Redirect URLs. If you change the port, also update the redirect URL. Restart after changing settings.

## Sessions and permissions

Local sessions renew Supabase tokens on demand for up to 12 hours. Restarting the server clears sessions and pending sign-in links.

Set `PILOTDAILY_ADMIN` in .env to one Supabase Authentication user UID (preferred) or a confirmed email address, then restart. Without this value admin login is denied. Admin login controls the default workflow, connections and Manage users.

User login registers the account locally after the first successful sign-in. Manage users can pause local access or assign a unique webhook path (webhook/name or webhook-test/name). Duplicate the workflow in n8n, configure that user's own YouTube upload credential and the server's shared webhook authentication, and verify the destination before assigning the path. User workflows share the configured local n8n origin and one run slot. An unassigned user cannot run uploads. Changes take effect on the next API call. Reload the dashboard after assignment. Pausing does not cancel an upload already in progress. The local .pilot-members.json file stores IDs, email addresses, paths and pause states. This is local app management, not a Supabase account directory. Browser storage is shared by browser profile, so use separate browser profiles on shared computers. Use a dedicated project and restrict signups to intended users. Preferences and history use per-user browser storage. Earlier shared data remains in browser storage and is not assigned to any account. Static hosting is demo only.

Run `npm test` to exercise the auth routes with simulated Supabase responses.
