# Architecture

The Next.js App Router uses a shared catch-all page for the authentication and role-specific routes. Keeping the live room mounted across dashboard tabs lets an administrator manage other lessons during teaching. Access tokens stay in memory. Query data and the authenticated Socket.IO connection are discarded at sign-out.

The NestJS application runs as one process. Feature controllers share a Prisma client, request guards and a database-backed job queue. PostgreSQL holds the authoritative schedule and authorization state. The Prisma schema contains 22 models, including MediaLease, Upload and Job. The initial SQL migration adds an exclusion constraint, a partial unique index and a reservation trigger that Prisma cannot express directly.

## Scheduling

Weekly series are materialized transactionally when scheduled, up to 52 occurrences per operation. Each has its own room identifier. The editor interprets wall-clock times in Nairobi, UTC+03. Stored instants use timestamptz. Series edits apply to upcoming lessons. Individual extensions and cancellations act on one meeting. Scheduled ranges are half-open. Overlapping scheduled ranges and two active lessons in one group are rejected.

Meeting operations take transaction-scoped locks. The API counts approvals under the meeting lock. A database trigger also locks the meeting row and checks available capacity. Only pending requests can be withdrawn by the student. Rejected and revoked requests require administrative reopening.

## Media and notifications

A unique MediaLease links a user to a login session, a meeting and a random nonce in signed participant metadata. A teacher becomes present when the participant joins. A full reconnect with a new SID creates a new connection record. The client disconnects before switching. The API removes a remaining old-room participant before issuing a different room grant. LiveKit enforces the per-room identity. The server verifies signed webhooks on raw bytes and periodically compares active rooms with provider state.

Student grants exclude screen sharing, data publishing, metadata changes and recording. Chat travels over the application API. Socket events signal changes and the client refetches authorized state. A room lock restricts current participants and future grants. Releasing it grants permission without switching on a microphone. The last teacher leaving a supervised room triggers student disconnection and preserves admission for a later supervised rejoin.

Cloud removal sends a timestamp cutoff through the RoomService HTTP API. The local server cannot demonstrate Cloud token revocation. Delivery, moderation and room closure jobs are persisted and retried. External calls are asynchronous and may lag database state. Webhook and reconciliation checks are additional safeguards. A provider outage can delay disconnection. Monitor job age and test actual token replay before rollout.

The scheduler polls pending events and media operations every 500 ms, email every two seconds, meeting transitions every five seconds, reconciliation every ten seconds, and cleanup hourly. Use one API replica. Introducing more replicas requires coordinated job claiming and a cross-instance socket adapter.

Mail workers claim each due message by conditionally moving its due time two minutes ahead. This prevents overlapping workers from picking up the same message during a rolling deployment and allows recovery after a crash. A delivery failure schedules a retry. The [mail provider settings](deployment.md#backend-email-delivery) determine whether the worker sends directly through Gmail or tries Resend first.
