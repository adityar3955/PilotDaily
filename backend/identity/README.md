# PilotDaily Identity

Run these PowerShell commands from the PilotDaily repository root for first-time setup.

```powershell
Set-Location backend/identity
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

From `backend/identity`, start the development server with

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8001
```

Open [Swagger UI](http://127.0.0.1:8001/docs) to try the routes. GET / identifies the service and GET /health checks that the process responds. Both are public. These public routes work independently of the database.

Press Ctrl+C to stop the server.

## Local profile and onboarding

Start both processes with the same IDENTITY_INTERNAL_KEY. From this directory, use PowerShell to create a temporary key and start the Python service in a child process which inherits it.

```powershell
$env:IDENTITY_INTERNAL_KEY = .\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_urlsafe(32))"
Start-Process -WindowStyle Hidden -FilePath .\.venv\Scripts\python.exe -ArgumentList '-m','uvicorn','app.main:app','--port','8001' -PassThru
node ../server.mjs
```

Stop any older Identity instance before starting this pair. Sign in at the Node app's configured origin. Use the routes below on that origin with the existing session cookie. Node validates the Supabase session and membership and forwards the verified subject over loopback. Keep the gateway key private.

| Method and route | Behavior |
|---|---|
| GET /api/v1/me | Current user ID, profile fields and completion flag |
| PATCH /api/v1/me | Update full_name or phone_number. Explicit null clears a field |
| GET /api/v1/me/preferences | Saved preferences, initially null |
| PUT /api/v1/me/preferences | Replace preferences |
| GET /api/v1/me/onboarding | Completion flag and missing fields |

Example request bodies for the profile and preferences endpoints follow.

```json
{"full_name":"Demo User","phone_number":"+919876543210"}
```

```json
{"region":"IN","language":"Hindi","timezone":"Asia/Kolkata","audience_age_groups":["18-24"],"categories":["Technology"],"hashtags":["AI"]}
```

Profile and preference writes are stored in PostgreSQL. The completion rule requires a name, phone number and saved preferences.

## Identity database

On this Windows checkout the PostgreSQL binaries are under .local-pg. Run from backend/identity. A fresh checkout can install the same binaries with npm.cmd install --prefix .local-pg @embedded-postgres/windows-x64@19.0.0-beta.20 or use a separately installed PostgreSQL bin directory.

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\start-postgres.ps1 -Bin (Resolve-Path .local-pg/node_modules/@embedded-postgres/windows-x64/native/bin).Path
```

The script starts a project-local PostgreSQL cluster on loopback port 55432, creates a dedicated database and login role, and applies Alembic migrations. The ignored .local-pg directory holds data and local credentials. Keep this directory private. Run the script again after a machine restart.

For an existing database instead, set IDENTITY_DATABASE_URL to its SQLAlchemy postgresql+psycopg URL and run `.\.venv\Scripts\python.exe -m alembic upgrade head` before starting Identity. The database role needs migration permissions in its own database.

The verified Supabase subject is the primary key. Existing in-memory demo data must be entered again. To check persistence, save a profile, restart only Python and request the profile through the Node session again.
## Shared Supabase database

Both developers use the same Supabase project as Auth. A project administrator runs this once in Supabase SQL Editor with a fresh unique password in place of the placeholder. Keep the schema private.

```sql
BEGIN;
CREATE ROLE pilotdaily_identity LOGIN PASSWORD '<replace-with-random-password>';
CREATE SCHEMA pilotdaily_identity AUTHORIZATION pilotdaily_identity;
REVOKE ALL ON SCHEMA pilotdaily_identity FROM PUBLIC, anon, authenticated;
COMMIT;
```

From Connect choose Session pooler (port 5432). Keep the project reference, host and database. Change the username from postgres.PROJECT_REF to pilotdaily_identity.PROJECT_REF. Leave [YOUR-PASSWORD] in the URI to enter the role password separately. Share credentials privately with authorized maintainers.

On each laptop in backend/identity, install requirements and run:

```powershell
.\.venv\Scripts\python.exe configure_shared.py
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m alembic current
```

Run migrations on one machine at a time. Restart Python. The ignored .shared-database-url file takes priority over .local-pg. Deployment uses IDENTITY_DATABASE_URL as a secret pointing to the same database and schema. This variable takes precedence over both files. Use a URL-encoded password in deployment. Remote connections require TLS and session pooling or direct PostgreSQL. Keep Identity internal and use a unique random IDENTITY_INTERNAL_KEY shared only by Node and Python on each installation.

Verify with SELECT count(*) FROM pilotdaily_identity.user_profiles; in the SQL Editor. Both developers and the deployed application will see changes to the same records. Existing local rows require a separate import.
