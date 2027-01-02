# Staging and production runbook

Use an isolated Neon branch, LiveKit project, R2 bucket, sending domain and secrets per environment. The root Compose file and development keys are exclusively for local testing. No cloud accounts, secrets, domain names or TLS certificates ship with this repository.

## Hostinger VPS with a Vercel project address

Use the [Hostinger Coolify template](https://www.hostinger.com/support/9615197-how-to-use-the-coolify-vps-template-at-hostinger/). Claim the initial administrator account before exposing the control panel. Use the server's real default hostname in place of `srv123.hstgr.cloud`. Confirm its DNS resolves to your server and allow public HTTP and HTTPS on ports 80 and 443. Keep ports 3000 and 4000 internal.

For this setup, use the following routes in place of the sibling origins in steps 3–5 below. Both apps run on the VPS. The Vercel project provides the public address and forwards browser traffic to the VPS using [external rewrites](https://vercel.com/docs/routing/rewrites). Check [Hobby eligibility](https://vercel.com/docs/plans/hobby) before using a free plan for an organization.

1. Import the GitHub repository into Vercel with root directory `vercel` and framework preset Other. Set only `ARYAM_ORIGIN=https://srv123.hstgr.cloud`. The [Vercel config](../vercel/vercel.ts) expects the default Hostinger hostname. Record the actual production URL Vercel assigns. Keep API keys and database URLs out of Vercel.
2. Connect the repository's main branch to two Coolify Dockerfile applications. Set these [HTTPS routes](https://coolify.io/docs/core/networking/domains) and enable **Keep paths as-is** under Advanced → Proxy for the API. Confirm the certificate is valid for the Hostinger hostname. Leave the VPS origin unproxied by Vercel DNS to prevent loops.

| App | Directory | Dockerfile | Internal port | Coolify domains |
|---|---|---|---|---|
| API | `/backend` | `/Dockerfile` | 4000 | `https://srv123.hstgr.cloud/api` and `https://srv123.hstgr.cloud/socket.io` |
| Web | `/frontend` | `/Dockerfile` | 3000 | `https://srv123.hstgr.cloud` |

3. Set backend runtime `FRONTEND_URL` to the exact production Vercel origin (no trailing slash), `API_URL` to the VPS origin, and `NODE_ENV=production`. Store the JWT secret, database connections and provider settings in the API resource only. Use the production Vercel origin for R2 CORS and the direct VPS URL for the LiveKit webhook.
4. Set the web build arguments `NEXT_PUBLIC_API_URL=/api/v1`, `NEXT_PUBLIC_WEBSOCKET_URL=https://srv123.hstgr.cloud` and `NEXT_PUBLIC_LIVEKIT_URL` to the LiveKit WSS endpoint. The browser uses the public site for cookie-based authentication and opens the Socket.IO connection directly to the VPS. Rebuild when these values change.
5. Set GitHub's `WEB_ORIGIN` to the production Vercel origin and `API_ORIGIN` to the VPS origin. Check `/api/v1/health/ready` over HTTPS on both hosts and `/login` on the Vercel host. Verify sign-in, refresh, sign-out and WebSocket updates from the Vercel site before admitting users.

## Build and release

1. Review the npm lockfiles. On a clean network-enabled build agent, run `npm ci`, `npm --prefix backend ci`, `npm --prefix frontend ci` and `npm run build` from the root. Run CI against the approved commit and run the staging media suite separately.
2. Give the Neon migration role permission to install btree_gist. Set DATABASE_URL to the pooled TLS connection string and DIRECT_URL to the direct TLS connection string for migrations. Use a restricted application role. Confirm automated backups and the recovery window for the selected Neon plan.
3. Create two Dockerfile resources in Coolify, with base directories /backend and /frontend. Set ports 4000 and 3000. Use one backend replica. Configure the variables in each .env.example from the Coolify secret store. Set NODE_ENV to production. Generate separate high-entropy JWT and LiveKit secrets. Do not expose backend secrets as Docker build arguments.
4. Configure sibling HTTPS origins such as school.example.org and api.example.org for the same-site cookie. FRONTEND_URL must exactly match the browser origin without a trailing slash. Set API_URL to the public API origin. Configure NEXT_PUBLIC_API_URL with the /api/v1 suffix, NEXT_PUBLIC_WEBSOCKET_URL with the HTTPS API origin and NEXT_PUBLIC_LIVEKIT_URL with the WSS project URL. Supply the three public values as frontend build arguments. Rebuild the client when they change.
5. Set DNS, enable managed TLS and HTTP-to-HTTPS redirects, and forward WebSocket upgrades on /socket.io/. Block direct public access to backend ports. Set TRUST_PROXY_HOPS only to the known number of trusted proxy hops and ensure the ingress replaces forwarded headers. Do not log cookies, query strings or authorization headers. Restrict migration and bootstrap access to operators.
6. Enter the LiveKit Cloud URL, API key and API secret. Configure a signed webhook to https://api.example.org/api/v1/webhooks/livekit. Preserve Authorization, Content-Type and the original request bytes. Keep recording, inbound participant data publishing by students, and remote unmute disabled. Check [LiveKit revocation behavior](https://docs.livekit.io/frontends/reference/tokens-grants/) and [RoomService removal](https://docs.livekit.io/reference/other/roomservice-api/) against the staging project.
7. Use a private R2 bucket. Grant the API access to pending/ and images/. Configure CORS for PUT and Content-Type from the exact frontend origin. Add a lifecycle rule to purge abandoned pending/ objects. Test rejected content types, oversize files and successful image display. Configure [backend email delivery](#backend-email-delivery). Test verification, recovery, reminders and cancellation delivery with authorized test addresses.
8. Set SENTRY_DSN and LOG_LEVEL. Configure alerts on failed readiness, socket reconnect storms, old Job.dueAt timestamps, recurring media retries and failed webhook deliveries. Keep MINOR_POLICY_VERSION unset until [institutional review](safeguarding.md) is complete.
9. Create a recovery point. Run npm run migrate once from the backend image with the migration credentials. Run npm run admin with temporary bootstrap variables in a protected console, then npm run seed for the optional groups. Remove bootstrap variables. Deploy the API and check /api/v1/health/live and /api/v1/health/ready. Deploy the frontend and test /login, token rotation, socket authentication and a complete lesson.
10. Keep the previous image digests and corresponding migration revision. Avoid overlapping schedulers during rollout. Confirm a redeploy preserves a test meeting and its independent approvals. Enable deployment from the protected branch only after CI succeeds.

## Backend email delivery

In Coolify, open the backend's **Environment Variables** and select **Production**. Add each value separately. Enable runtime access, disable build access, and keep secrets hidden from logs. Use an HTTPS `FRONTEND_URL` without a trailing slash so links open the deployed web app.

| Configuration | How the queue delivers mail |
| --- | --- |
| `GMAIL_USER` and `GMAIL_APP_PASSWORD` only | Sends from the authenticated Gmail address. |
| Gmail and a Resend test sender such as `onboarding@resend.dev` | Uses Gmail directly because the [Resend test sender](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain) only reaches the account owner. |
| `RESEND_API_KEY` and `EMAIL_FROM` on a verified domain | Uses Resend first. If Gmail is configured, switches to it on HTTP 401, 403 or 429. |
| Neither configured | Production refuses to start. Development writes private messages to `backend/.local/`. |

For Gmail, use a dedicated school account with [2-Step Verification and an app password](https://support.google.com/accounts/answer/185833). Set `GMAIL_USER` to the full email address. Set `GMAIL_APP_PASSWORD` to the generated 16-character app password. Spaces between groups are accepted. Never use the account's normal password. Revoke the app password when retiring the integration.

Redeploy the backend. In the backend container terminal, run `npm run gmail:verify` to check DNS, outbound TLS to `smtp.gmail.com` on port 465 and authentication without sending mail. Then use an authorized test inbox to register an adult account, verify its email and complete a password reset. Confirm the links use the correct site and arrive once. Check [Gmail's sending limits](https://support.google.com/mail/answer/22839) before increasing volume. Using Gmail leaves the Resend domain verification status unchanged.

Network failures, ambiguous Resend results and SMTP failures stay in the retry queue. Resend retries keep the same idempotency key. SMTP uses a stable Message-ID, but a lost acknowledgement can still cause duplicate delivery. Remove both Gmail variables and redeploy to return to Resend-only delivery once the sender domain is verified.

## Restore and rollback

Keep encrypted database backups in institution-controlled storage. Store the R2 recovery copy and its object inventory separately. Practice recovery on a new, access-restricted branch with outbound jobs and real email delivery disabled.

```sh
pg_dump --format=custom --no-owner --file=aryam.dump "$DIRECT_URL"
pg_restore --exit-on-error --no-owner --no-privileges --dbname="$EMPTY_RESTORE_URL" aryam.dump
```

Compare source and restored table counts, migration versions, group references and the latest committed schedule. Run backend/test/constraints.sql on the isolated restored copy. Check a synthetic login, meeting and image reference. Revoke restored sessions before reconnecting real users. Inspect pending jobs and reconcile active media rooms before resuming delivery. Record recovery duration and data loss against the institution's objectives.

For application-only incidents, stop writes and redeploy the last compatible frontend and API digests. When the previous version is incompatible with the database, rehearse a corrective migration or recover to a separate branch. Verify the recovery point and obtain approval for any data loss before cutting over. Keep the failed branch available for investigation.

## Running a gated release

The Aryam GitHub Actions workflow runs tests and Docker builds on pushes and pull requests. For a release, dispatch the workflow on the default branch and choose staging or production. The default choice runs checks only. Releases require a passing test job in the same run. No repository or cloud service is selected automatically.

1. Create the two Coolify Dockerfile applications described above. Point both at the same protected default branch. Disable independent auto-deploys to keep the test gate effective. Arrange for the backend migration to run once before serving the new API. Use the Coolify pre-deployment command when the migration exists in the executing image, or run the migration as a separate release operation using the new image.
2. In GitHub configure environments called staging and production. Limit deployments to the default branch and configure the institution's release reviewers. Use separate resources and tokens per environment.
3. Set environment variables COOLIFY_ORIGIN, API_ORIGIN and WEB_ORIGIN to bare HTTPS origins without trailing slashes, paths or query strings. Set COOLIFY_API_UUID and COOLIFY_WEB_UUID to the corresponding application IDs. Set the environment secret COOLIFY_TOKEN to a scoped Coolify API token. Keep all application credentials in Coolify.
4. In GitHub Actions, select Aryam and then Run workflow. Use staging first. The workflow checks branch head, starts the API deployment, compares the reported commit to the tested SHA, then checks readiness over HTTPS. Only after a match does it deploy and check the frontend. The script aborts on failed or timed-out deployments and unexpected revisions.
5. The Coolify resources pull a branch. Avoid merging changes while a release runs. A mismatch detected after rollout requires operator review. Failed releases do not automatically roll back a successfully deployed API. Follow the rollback procedure above.
6. Before allowing actual students, verify the staging Cloud revocation behavior, live instrument quality, mobile connectivity, recovery and load tests described in verification.md. The automated test server uses synthetic browser devices and a local LiveKit container.

References for the release script include [Coolify deployment requests](https://coolify.io/docs/api/endpoints/deployments/deploy-by-tag-or-uuid) and [deployment status](https://coolify.io/docs/api/endpoints/deployments/get-deployment-by-uuid).
