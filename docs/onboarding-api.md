# Onboarding and YouTube access

Use the signed-in Node origin on port 3182. Send same-origin cookies. All account IDs come from the verified session.

1. After login call POST /api/v1/me/initialize with JSON {} to prefill the form. Call GET /api/v1/access to decide what to show.
2. For profile_required, show the Channel profile form. Use missing to highlight fields. Save with PUT /api/v1/me/settings. Partial saves are allowed. Fetch access again after a successful save.
3. For youtube_required or youtube_unavailable allow browsing, editing and connecting. Disable workflow actions. For unavailable show retry. An HTTP error should keep actions locked.
4. POST /api/v1/youtube/connect and navigate to the returned url. The browser returns to /?youtube=connected#profile, cancelled or failed. Recheck access on return. The query string is display feedback only.
5. For ready enable connected features. Existing POST /api/run rechecks both services, assignment and legacy workflow channel configuration. Browser-only demo controls need UI enforcement. Future action APIs must recheck access server-side.
6. DELETE /api/v1/youtube/disconnect removes the local grant and pending flows. To revoke Google access as well use Google account permissions. Recheck access after disconnect.

Example settings payload:

```json
{
  "full_name": "Example User",
  "phone_number": "+919876543210",
  "preferences": {
    "channel": "Example Kitchen", "handle": "", "niche": "Cooking",
    "region": "IN", "language": "Hindi", "timezone": "Asia/Kolkata",
    "categories": ["Cooking"], "hashtags": ["#recipes"], "audience_age_groups": ["18–20"]
  }
}
```

## Integration service setup

In Supabase SQL Editor run once with a unique generated role password:

```sql
BEGIN;
CREATE ROLE pilotdaily_integration LOGIN PASSWORD '<replace-with-generated-password>';
CREATE SCHEMA pilotdaily_integration;
REVOKE ALL ON SCHEMA pilotdaily_integration FROM PUBLIC, anon, authenticated;
GRANT USAGE, CREATE ON SCHEMA pilotdaily_integration TO pilotdaily_integration;
COMMIT;
```

Enable YouTube Data API v3 and configure a Google Web OAuth client with the exact redirect URI below. Add development accounts as test users during testing. Grant YouTube read and upload scopes. Each user uses Google consent.

From backend/integration install requirements.txt in a dedicated virtual environment. Set these environment variables in the service process:

- INTEGRATION_DATABASE_URL uses the Supabase session pooler URI on 5432 with username pilotdaily_integration.PROJECT_REF and URL-encoded role password.
- IDENTITY_INTERNAL_KEY matches Node on this workstation.
- GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET come from Google Cloud.
- YOUTUBE_REDIRECT_URI is http://127.0.0.1:3182/api/v1/youtube/callback
- INTEGRATION_KEY is a base64-encoded random 32-byte AES key. Generate once with openssl rand -base64 32 and keep it private and stable across instances using this database.

Run python -m alembic upgrade head once per database, then python -m uvicorn app.main:app --host 127.0.0.1 --port 8002. Restart Node and Identity after updating code. Keep secrets outside Git.

Only set N8N_YOUTUBE_CHANNEL_ID in Node after verifying that all assigned legacy workflows upload to that single channel. Leave unset when workflows use different credentials. The legacy uploader does not consume the new OAuth grant. Per-user publishing needs the Publishing service.
