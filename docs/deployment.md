# Staging and production runbook

Use an isolated Neon branch, LiveKit project, R2 bucket, sending domain and secrets per environment. The root Compose file and development keys are exclusively for local testing. No cloud accounts, secrets, domain names or TLS certificates ship with this repository.

## Build and release

1. Install dependencies in both applications with a network-enabled build agent, review the resolved versions and commit the two generated lockfiles before promoting a release. Use npm ci in place of npm install once the lockfiles are available. Run CI against the approved commit and run the staging media suite separately.
2. Give the Neon migration role permission to install btree_gist. Set DATABASE_URL to the pooled TLS connection string and DIRECT_URL to the direct TLS connection string for migrations. Use a restricted application role. Confirm automated backups and the recovery window for the selected Neon plan.
3. Create two Dockerfile resources in Coolify, with base directories /backend and /frontend. Set ports 4000 and 3000. Use one backend replica. Configure the variables in each .env.example from the Coolify secret store. Set NODE_ENV to production. Generate separate high-entropy JWT and LiveKit secrets. Do not expose backend secrets as Docker build arguments.
4. Configure sibling HTTPS origins such as school.example.org and api.example.org for the same-site cookie. FRONTEND_URL must exactly match the browser origin without a trailing slash. Set API_URL to the public API origin. Configure NEXT_PUBLIC_API_URL with the /api/v1 suffix, NEXT_PUBLIC_WEBSOCKET_URL with the HTTPS API origin and NEXT_PUBLIC_LIVEKIT_URL with the WSS project URL. Supply the three public values as frontend build arguments. Rebuild the client when they change.
5. Set DNS, enable managed TLS and HTTP-to-HTTPS redirects, and forward WebSocket upgrades on /socket.io/. Block direct public access to backend ports. Set TRUST_PROXY_HOPS only to the known number of trusted proxy hops and ensure the ingress replaces forwarded headers. Do not log cookies, query strings or authorization headers. Restrict migration and bootstrap access to operators.
6. Enter the LiveKit Cloud URL, API key and API secret. Configure a signed webhook to https://api.example.org/api/v1/webhooks/livekit. Preserve Authorization, Content-Type and the original request bytes. Keep recording, inbound participant data publishing by students, and remote unmute disabled. Check [LiveKit revocation behavior](https://docs.livekit.io/frontends/reference/tokens-grants/) and [RoomService removal](https://docs.livekit.io/reference/other/roomservice-api/) against the staging project.
7. Use a private R2 bucket. Grant the API access to pending/ and images/. Configure CORS for PUT and Content-Type from the exact frontend origin. Add a lifecycle rule to purge abandoned pending/ objects. Test rejected content types, oversize files and successful image display. Set RESEND_API_KEY and an EMAIL_FROM from a verified domain. Test verification, recovery, reminders and cancellation delivery with authorized test addresses.
8. Set SENTRY_DSN and LOG_LEVEL. Configure alerts on failed readiness, socket reconnect storms, old Job.dueAt timestamps, recurring media retries and failed webhook deliveries. Keep MINOR_POLICY_VERSION unset until [institutional review](safeguarding.md) is complete.
9. Create a recovery point. Run npm run migrate once from the backend image with the migration credentials. Run npm run admin with temporary bootstrap variables in a protected console, then npm run seed for the optional groups. Remove bootstrap variables. Deploy the API and check /api/v1/health/live and /api/v1/health/ready. Deploy the frontend and test /login, token rotation, socket authentication and a complete lesson.
10. Keep the previous image digests and corresponding migration revision. Avoid overlapping schedulers during rollout. Confirm a redeploy preserves a test meeting and its independent approvals. Enable deployment from the protected branch only after CI succeeds.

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
