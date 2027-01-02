# Aryam staging target

**Proposed only.** The hostnames below are placeholders under the institution's domain. The repository, Coolify server, application IDs, Neon branch and LiveKit project have not been connected or provisioned.

Use the GitHub Actions workflow **Aryam**, choose **Run workflow** on the repository's default branch and set **target** to **staging**. The local branch is main. The workflow defaults to checks only.

| Component | Proposed resource | Configuration |
|---|---|---|
| API | aryam-api-staging | Coolify Dockerfile, build context /backend, port 4000, one replica |
| Website | aryam-web-staging | Coolify Dockerfile, build context /frontend, port 3000 |
| Database | aryam-staging | Isolated Neon branch with synthetic data |
| Media | aryam-staging | Isolated LiveKit Cloud project with signed webhooks |

## GitHub environment staging

| Name | Value |
|---|---|
| WEB_ORIGIN | https://staging.<domain> |
| API_ORIGIN | https://api-staging.<domain> |
| COOLIFY_ORIGIN | HTTPS origin of the existing Coolify control panel |
| COOLIFY_API_UUID | API application ID from Coolify |
| COOLIFY_WEB_UUID | Web application ID from Coolify |
| COOLIFY_TOKEN | Environment secret containing a scoped deployment token |

Replace <domain> with a domain controlled by the institution. Use bare origins without trailing slashes. Keep the website and API on the same parent domain for the session cookie.

## Service configuration

- Set FRONTEND_URL to WEB_ORIGIN and API_URL to API_ORIGIN on the API. Keep MINOR_POLICY_VERSION empty pending institutional approval.
- Supply the pooled and direct Neon URLs as DATABASE_URL and DIRECT_URL. Configure the JWT secret, LiveKit credentials, [email provider](deployment.md#backend-email-delivery), and private R2 bucket in Coolify. Use staging credentials only.
- Set the web build arguments NEXT_PUBLIC_API_URL to API_ORIGIN followed by /api/v1, NEXT_PUBLIC_WEBSOCKET_URL to API_ORIGIN and NEXT_PUBLIC_LIVEKIT_URL to the LiveKit project's WSS URL.
- Send signed LiveKit events to API_ORIGIN followed by /api/v1/webhooks/livekit.
- The release checks API_ORIGIN followed by /api/v1/health/ready and WEB_ORIGIN followed by /login. Confirm both deployments report the tested commit.

See [deployment and migration steps](deployment.md) and [verification requirements](verification.md) before rollout.
