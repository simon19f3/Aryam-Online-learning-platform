# API guide

Use the base URL `/api/v1`. The exact route inventory is in [SRS section 16](SRS.md). Development Swagger is served at `/docs`, with the JSON document at `/docs-json`. Use JSON request bodies and camelCase names.

| Operation | Input or behavior |
|---|---|
| POST /auth/register | fullName, email, password, ageCategory (ADULT or MINOR). Always creates a student. |
| POST /auth/login | email and password. Returns accessToken and sets an HttpOnly cookie. |
| POST /auth/refresh, /auth/logout | Send credentials, the configured browser Origin, and X-Aryam set to 1. Refresh rotates the cookie. |
| POST /auth/verify-email, /auth/reset-password | token from URL fragment. Reset also requires password. |
| POST /groups | name, category, introduction, description and optional coverImageKey |
| POST /meetings | groupId, title, startTime and endTime as ISO instants with offsets, optional description, capacity and independentPracticeEnabled |
| POST /admin/meeting-series | Same fields plus weeks (2–52). Returns the generated lessons. |
| POST /admin/meetings/{id}/extend | minutes (1–480) |
| POST /admin/requests/{id}/{action} | approve, reject, revoke or reopen. Optional reason. |
| POST /meetings/{id}/token | Active, authorized lesson. Returns a short-lived token and a connection nonce. |
| POST /meetings/{id}/leave | Release the caller’s media session while retaining approval. |
| POST /meetings/{id}/messages | message, maximum 2,000 characters, visible to the classroom |
| POST /meetings/{id}/reports | reportedParticipantId and description |
| POST /admin/students/{id}/consents | status VERIFIED or REVOKED and policyVersion |
| DELETE /admin/students/{id} | Administrator anonymization procedure |
| GET /admin/history | Recently ended meetings for the connection record view |
| POST /uploads/presign | mime and size. PUT the exact bytes to url, then POST key to /uploads/complete. |
| GET /uploads/{key} | Authenticated access to a verified cover or own profile image |

Include the signed bearer token on protected requests. A missing or expired session returns 401. Role or policy denials return 403. Validation failures return 400. A conflict can return 409. Each user has one request per meeting.

Connect Socket.IO to the API origin with `auth.token` set to the bearer token value. The server chooses the user and administrator channels. Emit `subscribe` with a meeting ID and check the Boolean acknowledgment. The client cannot name arbitrary channels. Subscribe again after reconnecting. Fetch current REST state on invalidation. The signed LiveKit route is `POST /api/v1/webhooks/livekit` and consumes application/webhook+json.
