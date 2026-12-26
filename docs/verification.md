# Verification record

## Local checks

- Applied the initial SQL migration on an isolated PostgreSQL 18 cluster and validated all 22 Prisma models with the Prisma 6.19.3 schema engine.
- Transpiled all 28 TypeScript and TSX source and test files with TypeScript 5.9.3 in isolated mode. This checks syntax and emission without resolving external packages.
- Ran 12 deterministic admission and clock checks in backend/test/rules.mjs.
- Used backend/test/constraints.sql to verify rejected overlaps, duplicate admissions, capacity enforcement, and successful reallocation of a revoked seat. The fixture rolls back.
- Ran backend/test/race.mjs with separate PostgreSQL sessions. Two transactions attempted to approve different requests for the last seat. One committed and one received a capacity error.
- Dumped the test database, restored it into a separate database, and ran the constraint checks again successfully. This exercises the schema and constraints on a small synthetic database. A hosted restore and a representative data recovery drill remain outstanding.

- Tested the application eligibility check against twelve combinations of account status, age, verification and consent. An absent policy, unknown age and inconsistent revocation data all deny access.
- Exercised the Coolify client with six simulated scenarios covering successful sequencing, failure, wrong commit, readiness, timeout and missing configuration. No real cloud services were called.
- Parsed the CI, Compose and LiveKit configuration files as YAML. The CI workflow now includes a manual environment release option and a separate local media server.
- Checked the classroom capture option builder with speech and both music echo settings. This only verifies requested constraints. The browser results below cover synthetic capture and local transport.

## Browser media test on 26 December 2026

Playwright ran frontend/tests/webrtc.mjs in headless Microsoft Edge using fake input devices. The test used the classroom capture settings, displayed a camera preview, negotiated a local WebRTC peer connection, read the inbound RTP statistics, and stopped the input tracks after each run.

| Mode | Capture channels | Gain and noise processing | Echo cancellation | Inbound audio / video bytes | All inputs stopped |
|---|---:|---|---|---:|---|
| Speech | 1 | On | On | 734 / 13,631 | Yes |
| Music | 2 | Off | Off | 241 / 9,455 | Yes |
| Music | 2 | Off | On | 764 / 7,519 | Yes |

These short samples demonstrate media flow. They do not measure quality, latency, received stereo fidelity, real instrument behavior or LiveKit routing. The local browser test uses a file fixture to avoid server startup. Set BROWSER_CHANNEL=msedge to repeat it with installed Edge. The bundled Chromium startup timed out on this host.

## Release gates

Both npm installs returned EACCES while connecting to the registry, and the Docker engine pipe was unavailable. Dependency-aware TypeScript builds, Prisma Client generation, Jest, the full Playwright application and multi-room suites, container builds and cloud integrations still require execution in CI or staging. Do not infer production readiness from syntax checks or the database tests.

| Test | Required observation |
|---|---|
| Accounts | Verify registration, single-use links, password reset, expired sessions, replayed cookies, logout-all, suspension and age restrictions. |
| Authorization | Exercise each protected role and resource boundary. Confirm students cannot access email lists, admin channels, another lesson's chat or another guardian record. |
| Webhooks | Send genuine signed join/leave events. Replay and reorder delivery, drop one event and wait for reconciliation. Verify one connection per SID and no stale active state. |
| Media grants | Compare student and teacher permissions. Test camera-only, audio-only, both off, microphone lock before and after joining, and voluntary unmute after release. |
| Revocation | In a private test project save initial and refreshed test grants in memory. After removal try each grant immediately, after one minute and at expiration. Confirm no track or classroom chat access and no new grant issuance. Repeat after suspension, consent revocation, switching and termination. Never store grants in logs or test traces. |
| Independent practice | Move one teacher across six active rooms, observe visible presence, local silence, continued student conversation, independent chat, retained restrictions and working reports. Repeat with supervision required and then with two teachers. |
| Music and network | Use headphones, external microphones, real acoustic strings, keyboard, percussion and vocals. Compare clipping, sustained tones, noise gating and stereo in each mode. Test permission denial, device unplug, packet loss, network handover, background tabs and reconnect. |
| Browser access | Run Chromium, Firefox, Safari, Android and iOS on physical devices. Check keyboard-only navigation, screen reader names, zoom, focus, mobile rotation and one/two/three-column layouts. |
| Load | Seed 1,000 synthetic students in staging. Distribute 100 simultaneous connections across six rooms as 17/17/17/17/16/16, mixing camera and audio-only use. Record p95 API, notification, dashboard and post-permission join times. Compare against 500 ms, 2 s, 3 s and 5 s. Compare displayed countdown to server time within 2 s. Measure availability over a month. |
| Recovery | Repeat a restore on an isolated Neon branch with R2 objects, run the rollback rehearsal, interrupt delivery and verify queued operations resume. |

The six-room Playwright suite starts seven synthetic students and a teacher, with two students in the first room. It checks remote audio and video, local silencing, teacher switching, independent practice, chat isolation, microphone controls and removal. It runs in CI with MEDIA_TEST=1. The 100-user media target needs a separate controlled workload. Use synthetic adults and an approved private test project throughout.
