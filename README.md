# Aryam

A single-school music classroom application. The Next.js client and NestJS API deploy independently. Students browse groups freely. An approval reserves a seat in one lesson. Each lesson uses a separate LiveKit room.

## Neon Postgres

From the root, use Node 22.12+ and the Neon CLI. This setup targets the **production** branch of `round-block-25377032`. Confirm the link before deploying if this checkout already has a `.neon` file. Complete browser sign-in when prompted. If the global install fails, substitute `npx neon@latest` for `neon`.

```sh
npm ci
npm i -g neon@latest
neon init -y --org-id org-little-heart-02466140 --project-id round-block-25377032 --branch production --services postgres
neon deploy
npm run neon:finish
```

The CLI writes to the root `.env` if present, otherwise `.env.local`. Keep both files private. The root scripts send the pooled `DATABASE_URL` to the NestJS Prisma client and map `DATABASE_URL_UNPOOLED` to Prisma's `DIRECT_URL` for migrations. The separate API container needs these same values supplied as `DATABASE_URL` and `DIRECT_URL`. The browser needs neither.

`npm run neon:finish` installs both apps' dependencies, runs `npm run build`, confirms the production endpoint through the CLI, **applies pending Prisma migrations** and runs `npm run neon:verify`. The migration needs permission to install `btree_gist`. No accounts or lesson data are seeded. For a build alone, run `npm run deps` followed by `npm run build`.

Verification checks migration status on the direct connection, starts both compiled apps on loopback with scheduled jobs disabled and a temporary signing key, then checks the login page and the API's database readiness query before stopping them. A successful check writes a timestamp and pass messages to `.local/neon-verification.log`. Run the data-writing tests below only against isolated databases.

For persistent production startup, configure the [API and frontend services](docs/deployment.md) first. The root `npm start` requires the API's production settings in the process environment or `backend/.env` and uses the root Neon database URLs. `API_PORT` and `WEB_PORT` default to 4000 and 3000.

## Local development

Use Node 22.12 or later, npm, Docker Compose and a modern browser. Use a disposable local database. The Compose file exposes PostgreSQL on loopback port 5439 and LiveKit on ports 7880–7882. Keep the included development credentials local.

1. From the root run `docker compose up -d`. Copy `backend/.env.example` to `backend/.env` and `frontend/.env.example` to `frontend/.env.local`.
2. Generate a JWT signing secret with `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"` and set `JWT_SECRET` in the backend file.
3. Run the following commands in `backend/`. The migration needs permission to install the PostgreSQL extension `btree_gist`.

```sh
npm install
npm run build
npm run migrate
```

4. Supply `ADMIN_EMAIL`, `ADMIN_NAME` and `ADMIN_PASSWORD` through the process environment. Use a unique password of at least 14 characters. Run `npm run admin`, then clear the bootstrap variables. Repeat with a different email for a second administrator. The command only creates new accounts.
5. In `backend/`, run `npm run seed` to create the six example groups, then `npm start`. Rebuild after changing TypeScript. The API runs at [localhost:4000](http://localhost:4000/api/v1/health/ready). [Swagger](http://localhost:4000/docs) is available outside production.
6. In another terminal in `frontend/` run `npm install` followed by `npm run dev`. Open [Aryam](http://localhost:3000). Use localhost consistently so cookie and origin checks work.
7. In a separate browser profile register an adult test student. With neither Resend nor Gmail configured in development, open the verification link from the newest matching message in `backend/.local/`. Those files contain secrets. Keep them private and erase them after testing. See [backend email delivery](docs/deployment.md#backend-email-delivery) for Gmail SMTP and Resend configuration.

Use **Manage → Schedule** to create a lesson within 15 minutes. Submit a request from the student dashboard. Approve it in **Requests**, start the lesson, and join from both browsers. If independent practice is off, connect the administrator first. Check the webhook endpoint if connected users do not appear. Uploads require R2 configuration.

## Checks

- From the root, run `node --experimental-strip-types backend/test/rules.mjs` on Node 22.12 for a dependency-free check.
- From `backend/`, run `npm test`. Run `psql -X -d "$DIRECT_URL" -f test/constraints.sql` on an isolated, migrated test database. With PGHOST, PGPORT, PGUSER, PGDATABASE and NODE_ENV=test set for that database, run `node test/race.mjs` for a two-connection capacity race.
- The [CI workflow](.github/workflows/ci.yml) supplies two test administrators and runs the REST and browser tests against a fresh database. These tests create data. Never point them at a shared school environment.
- From `frontend/`, run `npm run build`, `npx playwright install chromium`, and `npm test` with the frontend and API running as described in CI. Set `MEDIA_TEST=1` only for the six-room test with local media and webhooks enabled. It needs six seeded groups without conflicting lessons.
- See [verification](docs/verification.md) for test scope and remaining acceptance gates.

## Project guide

[Approved SRS](docs/SRS.md) · [Architecture](docs/architecture.md) · [API](docs/api.md) · [Safeguarding](docs/safeguarding.md) · [Deployment](docs/deployment.md)

The implementation has not been deployed or certified for use with minors. The school must approve jurisdiction, age classification, consent, supervision and retention policies before enabling minor access.

## Release checks

The CI workflow now starts a LiveKit server for the six-room Playwright test. A manual release on the protected default branch can deploy to preconfigured Coolify applications after checks pass. See [deployment settings](docs/deployment.md#running-a-gated-release) and the [pending safeguarding decision](docs/approval-record.md).

For offline checks with Node 22.12 or newer, run the following from the root.

```sh
node --experimental-strip-types --test backend/test/eligibility.mjs frontend/tests/capture.mjs .github/coolify.test.mjs
node --experimental-strip-types backend/test/rules.mjs
```

After installing frontend dependencies and Playwright Chromium, run the browser-only capture and loopback check with `node --experimental-strip-types frontend/tests/webrtc.mjs`. It uses synthetic capture devices and WebRTC peer connections. The separate multi-room test requires the running API, frontend and LiveKit server.
