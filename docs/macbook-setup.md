# PilotDaily on macOS

Run the website and Identity service on your Mac using the team's existing Supabase Auth project and PostgreSQL database. The profile test needs two Terminal tabs and internet access. Docker, local PostgreSQL, n8n and the renderer are optional for this test.

## 1. Get the code

Use Terminal with zsh. Check for Git, Node.js 22 or newer and Python 3.12 or newer.

```sh
git --version
node --version
python3 --version
```

If you use Homebrew, install missing tools with `brew install git node python`.

For a fresh checkout, run

```sh
git clone --branch backend-microservices https://github.com/adityar3955/PilotDaily.git
cd PilotDaily
```

For an existing checkout, save your work first. From the PilotDaily folder run

```sh
git fetch origin
git switch backend-microservices
git pull --ff-only origin backend-microservices
```

## 2. Configure login once

From the repository root, create the local settings file if needed and open it.

```sh
test -f .env || cp .env.example .env
open -e .env
```

Set these three entries using the team's existing Supabase project. Save the file as plain text.

```dotenv
SUPABASE_URL=https://PROJECT_REF.supabase.co
SUPABASE_PUBLISHABLE_KEY=YOUR_PROJECT_PUBLISHABLE_KEY
PILOTDAILY_PORT=3182
```

Generate a random key once on this Mac. Both servers use this file to authenticate requests between them.

```sh
(umask 077 && test -s .env.identity-key || (umask 077 && openssl rand -hex 32 > .env.identity-key))
```

## 3. Connect the shared database once

From the repository root run

```sh
cd backend/identity
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
umask 077
.venv/bin/python configure_shared.py
```

1. Open the team's Supabase project. Select **Connect → Session pooler** on port **5432**.
2. In the URI, replace the username prefix `postgres.` with `pilotdaily_identity.`. Keep the project reference, host, port and final `/postgres`. Leave the password placeholder in place.
3. Paste the URI at the first hidden prompt and press Return. The format looks like this.

   ```text
   postgresql://pilotdaily_identity.PROJECT_REF:[YOUR-PASSWORD]@POOLER_HOST:5432/postgres
   ```

4. Enter the `pilotdaily_identity` database role password at the second hidden prompt. Get it privately from the teammate who created the role. This is separate from your PilotDaily sign-in password.
5. After the connection succeeds, confirm the migration version.

```sh
.venv/bin/python -m alembic current
cd ../..
```

The shared schema already exists. Expect `001_identity (head)` for this version. If the revision is missing, confirm the project with your teammate before running migrations. Keep `.env`, `.env.identity-key` and `backend/identity/.shared-database-url` private. The last file stores the database password. An exported `IDENTITY_DATABASE_URL` takes priority over this file.

## 4. Start both servers each development session

Open two Terminal tabs in the PilotDaily repository root. Keep both running.

**Tab 1 — Python Identity**

```sh
export IDENTITY_INTERNAL_KEY="$(cat .env.identity-key)"
cd backend/identity
.venv/bin/python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8001
```

Check [Identity health](http://127.0.0.1:8001/health). Expect `{"status":"healthy"}`.

**Tab 2 — Node and the website**

```sh
export IDENTITY_INTERNAL_KEY="$(cat .env.identity-key)"
node backend/server.mjs
```

Open [PilotDaily](http://127.0.0.1:3182/) and sign in with your own account. Use Ctrl+C in each terminal to stop the servers.

## 5. Verify a real save

1. Open **Channel profile**. Enter a name, channel, niche, viewer age and hashtags. Use your own test account because writes go to the team's shared database.
2. Click **Save profile** and wait for the confirmation. Reload with Command+R and check the saved fields.
3. In the same browser, open [My profile](http://127.0.0.1:3182/api/v1/me) and [My preferences](http://127.0.0.1:3182/api/v1/me/preferences).
4. In Supabase, open **Table Editor → pilotdaily_identity → user_profiles**. Match your user ID. Channel settings and hashtags are inside the `preferences` JSON column.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Login buttons disabled | Check [session status](http://127.0.0.1:3182/api/session) for `configured: true`. Restart Node after editing .env. |
| Session expired | Sign in again after restarting Node. |
| Identity service unavailable | Check Tab 1 for errors and confirm both tabs loaded the same key from the repository root. |
| Port already in use | Stop the previous server with Ctrl+C in its terminal. |
| Database authentication failed | Verify the session pooler username and role password, then rerun the configuration script. |
