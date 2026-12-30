# PilotDaily

PilotDaily runs a YouTube Shorts workflow with a browser dashboard, a local Node server, Supabase Auth and n8n.

## Run locally

Use Node 22 or newer. No dependency installation or frontend build is required.
On a new checkout, copy `.env.example` to `.env` and follow the [setup guide](docs/setup.md). Keep an existing `.env` in place.

```sh
npm start
```

Open [PilotDaily on port 3182](http://127.0.0.1:3182) when using the current Mac configuration. Without a configured port the server uses [port 3000](http://127.0.0.1:3000). Use the address printed in Terminal. The original `node local-server.mjs` command still works.

## Project map

| Location | Purpose |
| --- | --- |
| `frontend/index.html` | Sign-in and dashboard markup |
| `frontend/styles.css` | Layout, typography and visual effects |
| `frontend/entry.js` | Login, registration and account recovery |
| `frontend/app.js` | Workflow, admin views and run history |
| `frontend/fonts/` | Local fonts and licenses |
| `backend/server.mjs` | HTTP routes, static assets and n8n |
| `backend/auth.mjs` | Supabase sessions and role checks |
| `backend/members.mjs` | Local user access and webhook assignments |
| `backend/tests/` | Automated tests using simulated services |
| `docs/setup.md` | Supabase, n8n and account setup |

`dist` links to `frontend` for older tools. Edit files in `frontend` only. Publish only that folder for the static demo. Keep `.env` and `.pilot-members.json` private and outside Git.

## Local Git workflow

Use `main` for the integrated app. Use `frontend` for interface changes and `backend` for server changes. Each branch contains the complete project. Commit or stash current work before switching branches.

For a frontend change, start from the latest main and check the app before merging.

```sh
git switch frontend
git merge main
# Edit the interface
npm run check
git add frontend
git commit -m "Update dashboard"
git switch main
git merge frontend
```

For server changes use `backend` in place of `frontend`. Run `npm test` for tests alone. Use `npm run dev` for backend watch mode. Server restarts end active sessions and pending email links.
