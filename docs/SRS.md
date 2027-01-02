# Music Teaching and Learning Platform — SRS v1.2

**Status:** Final proposed plan for review  
**Project name:** Aryam  
**System type:** Web-based real-time music education platform  
**Architecture:** Modular client–server architecture  
**Implementation status:** Not started

All previous architectural decisions and review recommendations are incorporated, including your latest three confirmations.

---

# 1. Finalized product decisions

| Area | Confirmed decision |
|---|---|
| Institution structure | Single institution |
| Student age range | All ages, including minors |
| Music groups | Classification by instrument or genre |
| Group membership | Not required |
| Meeting admission | Independent administrator approval for each meeting |
| Administrator teaching | One active teaching room per administrator |
| Administrator listening | Switch audio to another room |
| Administrator visibility | Visible to participants in the connected classroom |
| Independent practice | Students continue communicating when the administrator leaves |
| Attendance | Basic join and leave records only |
| Attendance reports | Excluded from initial release |
| Music instruction | Demonstrations, individual performances and feedback |
| Synchronized ensemble performance | Excluded from initial release |
| Audio configuration | Speech mode and music mode |
| Meeting scheduling | Scheduled and recurring lessons |
| Authentication | Token-based role authorization |
| Backend | Single NestJS application instance |
| Media infrastructure | LiveKit Cloud |
| Database | Neon PostgreSQL |
| Deployment | Coolify |
| Dashboard | Responsive 3 × 2 classroom grid |

---

# 2. User roles

## 2.1 Student

Students can:

- Register, verify their email and log in.
- Recover forgotten passwords.
- Manage their profiles.
- Browse available music groups without enrollment.
- View group introductions and descriptions.
- View meeting schedules and countdowns.
- Request admission to a meeting.
- Cancel pending requests.
- Join approved classrooms.
- Switch between classrooms.
- Control their microphones and cameras.
- Select audio and video devices.
- Enable music mode.
- Communicate through classroom chat.
- Receive notifications.
- Leave meetings.

## 2.2 Administrator

Administrators can:

- Create, update, deactivate and archive music groups.
- Manage student accounts.
- Schedule, update, extend and cancel meetings.
- Monitor all classrooms from one dashboard.
- Approve, reject and revoke admission requests.
- Enter individual classrooms.
- Switch between classrooms.
- Teach one classroom at a time.
- Silence incoming classroom audio locally.
- Share their screens.
- Mute individual students.
- Restrict entire classroom microphones.
- Release microphone restrictions.
- Remove participants.
- Broadcast announcements.
- Moderate classroom chat.
- End meetings.
- View basic participant join and leave records.
- Review administrative activity.

Multiple administrators are supported within the same institution.

---

# 3. Music group organization

Music groups classify available learning opportunities.

Example initial groups:

| Group | Category |
|---|---|
| Piano | Keyboard instruments |
| Guitar | String instruments |
| Violin | String instruments |
| Vocal training | Voice |
| Drums | Percussion |
| Saxophone | Wind instruments |

Each group contains:

- Name.
- Category.
- Description.
- Introduction.
- Cover image.
- Activation status.
- Scheduled meetings.
- Current classroom status.

### 3.1 No group membership

Students do not enroll in groups.

All authenticated students can explore every active music group and request admission to its individual meetings.

```mermaid
flowchart TD
    A[Student login] --> B[Browse music groups]
    B --> C[Select group]
    C --> D[View introduction and schedule]
    D --> E[Request meeting admission]
    E --> F[Waiting room]
    F --> G{Administrator decision}
    G -->|Approved| H[Prepare devices]
    G -->|Rejected| I[Receive notification]
    H --> J[Join classroom]
    J --> K[Participate]
    K --> L[Leave or switch classroom]
```

The database and APIs will contain no group membership functionality.

---

# 4. Meeting scheduling

## 4.1 Meeting lifecycle

| Status | Meaning |
|---|---|
| `UPCOMING` | Scheduled meeting |
| `OPEN` | Admission requests are accepted |
| `ACTIVE` | Classroom has started |
| `ENDED` | Classroom has finished |
| `CANCELLED` | Meeting was cancelled |

```mermaid
stateDiagram-v2
    [*] --> UPCOMING
    UPCOMING --> OPEN: Admission window opens
    UPCOMING --> ACTIVE: Early start
    OPEN --> ACTIVE: Administrator starts
    UPCOMING --> CANCELLED: Cancel
    OPEN --> CANCELLED: Cancel
    OPEN --> ENDED: Meeting never started
    ACTIVE --> ENDED: Administrator ends
    ACTIVE --> ENDED: Automatic termination
```

## 4.2 Scheduling rules

| Rule | Behavior |
|---|---|
| Admission opens | 15 minutes before scheduled start |
| Classroom activation | Manual administrator action |
| Early start | Allowed |
| Entry before activation | Prohibited |
| Late admission | Allowed |
| Meeting extension | Allowed |
| Automatic termination | 15 minutes after scheduled end unless extended |
| Overlapping meetings within one group | Prevented |
| Simultaneous meetings across groups | Allowed |
| Recurrence | Weekly initially |
| Default timezone | Africa/Nairobi |
| Database timestamps | UTC |

Each recurring meeting receives its own meeting identifier, LiveKit room and admission records.

## 4.3 Countdown

The frontend calculates countdowns locally using server-synchronized timestamps.

Synchronization occurs when:

- The page loads.
- A schedule changes.
- The browser regains focus.
- A connection is restored.

---

# 5. Admission management

## 5.1 Admission statuses

```text
PENDING
APPROVED
REJECTED
CANCELLED
REVOKED
EXPIRED
```

## 5.2 Admission rules

| Scenario | Behavior |
|---|---|
| Duplicate request | Return existing request |
| Student cancels | Allow another request |
| Administrator rejects | Require administrator reopening |
| Administrator approves | Reserve a student seat |
| Temporary disconnection | Preserve approval |
| Voluntary departure | Allow rejoining while approved |
| Administrator removal | Revoke admission |
| Meeting ends | Expire admission |
| Capacity reached | Prevent further approvals |
| Concurrent approvals | Enforce capacity transactionally |
| Multiple devices | One active classroom connection per student |

Unused approvals can be revoked to release capacity.

## 5.3 Authorization workflow

```mermaid
sequenceDiagram
    participant S as Student
    participant B as NestJS
    participant D as PostgreSQL
    participant A as Administrator
    participant L as LiveKit

    S->>B: Request admission
    B->>D: Validate and save
    B-->>A: New request notification
    A->>B: Approve request
    B->>D: Validate capacity and approve
    B-->>S: Admission approved
    S->>B: Request meeting token
    B->>D: Verify identity and approval
    B-->>S: Short-lived token
    S->>L: Join authorized classroom
    L-->>B: Participant joined
    B->>D: Record join time
```

---

# 6. Independent classrooms and administrator switching

## 6.1 Independent classroom operation

Each scheduled meeting has a separate LiveKit room.

Students remain connected when the administrator switches classrooms.

They can continue:

- Practicing instruments.
- Communicating through audio.
- Sharing video.
- Discussing lessons.
- Sending classroom messages.

Existing microphone restrictions remain effective.

## 6.2 Administrator listening and teaching

**The administrator connects to and hears one classroom at a time.**

The administrator remains visible to students in the currently connected classroom. Switching rooms does not introduce hidden listening functionality.

```mermaid
flowchart TD
    A[Administrator dashboard]

    A --> P[Piano]
    A --> G[Guitar]
    A --> V[Violin]
    A --> D[Drums]
    A --> S[Saxophone]
    A --> C[Vocal training]

    P --> T[Administrator teaching]
    G --> I1[Independent practice]
    V --> I2[Independent practice]
    D --> I3[Independent practice]
    S --> I4[Upcoming lesson]
    C --> I5[Independent practice]
```

### Example switching scenario

| Step | Piano classroom | Guitar classroom |
|---|---|---|
| 1 | Administrator teaching | Students practicing |
| 2 | Administrator silences incoming audio | Students practicing |
| 3 | Administrator leaves | Administrator enters |
| 4 | Students continue independently | Administrator teaching |
| 5 | Students continue independently | Administrator leaves |
| 6 | Administrator returns | Students continue independently |

The administrator continues receiving dashboard statistics and admission notifications for every group during this process.

## 6.3 Audio controls

| Control | Effect |
|---|---|
| Silence incoming audio | Administrator stops hearing the current classroom |
| Restore incoming audio | Administrator hears the current classroom |
| Mute own microphone | Administrator stops transmitting audio |
| Switch classroom | Administrator changes the connected audio and video room |
| Mute participant | Silence a student's microphone |
| Lock microphone | Prevent a student from publishing microphone audio |
| Mute classroom | Restrict student microphones |
| Release classroom mute | Restore student microphone permissions |
| Silence chat notifications | Disable local message notification sounds |
| End classroom | Disconnect everyone and terminate the meeting |

Administrator listening controls affect only the administrator's device.

## 6.4 Switching safeguards

When switching classrooms, the application must:

1. Stop transmitting audio, video and screen sharing to the previous room.
2. Disconnect the administrator's previous media session.
3. Preserve the previous classroom and its participants.
4. Authorize the destination classroom.
5. Connect to the destination classroom.
6. Update administrator presence.
7. Prevent simultaneous teaching sessions.
8. Provide recovery options if connection fails.

---

# 7. Music-friendly audio and video

The platform supports interactive music instruction, demonstrations, individual performances and feedback.

## 7.1 Audio modes

| Setting | Speech mode | Music mode |
|---|---|---|
| Noise suppression | Enabled | Disabled where supported |
| Automatic gain control | Enabled | Disabled where supported |
| Echo cancellation | Enabled | Configurable |
| Stereo audio | Optional | Preferred where supported |
| Audio optimization | Speech | Instruments and vocals |
| Headphones | Optional | Recommended |

## 7.2 Device preparation

Before joining a classroom, users can access:

- Camera preview.
- Microphone selection.
- Speaker selection where supported.
- Camera selection.
- Microphone input indicator.
- Microphone testing.
- Music mode selection.
- Connection status.
- Device permission information.

## 7.3 Classroom features

- Participant video grid.
- Pinned administrator video.
- Active speaker highlighting.
- Participant list.
- Microphone and camera controls.
- Music mode.
- Administrator screen sharing.
- Classroom chat.
- Network quality indicator.
- Audio-only participation.
- Adaptive video quality.
- Automatic reconnection.

Audio stability receives priority when bandwidth is limited.

---

# 8. Moderation and meeting security

## 8.1 Microphone restrictions

Administrators can mute existing microphone tracks or prevent students from publishing microphone audio.

Classroom-wide restrictions apply to existing participants and new arrivals.

Releasing a restriction allows students to enable their own microphones.

Administrators cannot remotely activate student microphones.

## 8.2 Participant removal

Removal performs the following operations:

1. Verify administrator permissions.
2. Revoke the student's admission.
3. Prevent further token issuance.
4. Remove the participant from LiveKit.
5. Apply LiveKit token revocation controls.
6. Detect and disconnect unauthorized reconnections.
7. Record the moderation action.
8. Notify the student.

Previously issued and refreshed tokens must be tested against the selected revocation configuration.

Reference: [LiveKit token grants and revocation](https://docs.livekit.io/frontends/reference/tokens-grants/).

## 8.3 Meeting termination

Ending a classroom must:

- Mark the meeting ended.
- Prevent new admission requests.
- Prevent further token issuance.
- Expire remaining admissions.
- Close the LiveKit room.
- Disconnect participants.
- Record departure times.
- Update dashboard statistics.
- Generate an administrative audit record.

---

# 9. Basic participation records

**Full attendance tracking and reporting are excluded from the initial release.**

The system retains basic participant connection records.

| Student | Classroom | Joined | Left |
|---|---|---|---|
| Student A | Piano | 10:00 | 10:35 |
| Student B | Piano | 10:02 | 10:40 |
| Student A | Piano | 10:38 | 11:00 |

A reconnection creates another connection record when LiveKit establishes a new participant session.

## 9.1 Included

- Participant identity.
- Meeting identity.
- Join timestamp.
- Leave timestamp.
- Basic connection status.
- Disconnect reason where available.
- Administrator access to connection history.

## 9.2 Excluded

- Attendance percentages.
- Attendance duration calculations.
- Present, absent or late classifications.
- Attendance analytics.
- Attendance dashboards.
- CSV attendance exports.
- Dedicated student attendance reports.

These capabilities can be introduced later using the preserved connection records.

---

# 10. Communication and notifications

## 10.1 Classroom chat

Each classroom has a dedicated real-time chat.

Features include:

- Text messages.
- Sender identification.
- Timestamps.
- Administrator announcements.
- Message history.
- Administrator message removal.
- Unread message indicators.
- Local notification silencing.
- Configurable retention.

## 10.2 Notifications

Supported notifications include:

- Admission requested.
- Admission approved.
- Admission rejected.
- Admission revoked.
- Meeting scheduled.
- Meeting updated.
- Meeting starting soon.
- Meeting started.
- Meeting extended.
- Meeting cancelled.
- Meeting ended.
- Participant removal.
- Administrative announcements.

Notifications are persisted in PostgreSQL and delivered through authenticated WebSockets.

---

# 11. Student safeguarding and privacy

The platform serves one institution and supports students of all ages, including minors.

Safeguarding is a core requirement of the initial release.

## 11.1 Initial safeguarding controls

| Feature | Initial policy |
|---|---|
| Student-to-student private messaging | Disabled |
| Administrator-to-student private messaging | Disabled |
| Classroom group chat | Enabled |
| Administrator announcements | Enabled |
| Student email visibility | Hidden from other students |
| Student contact information | Restricted |
| Meeting recording | Disabled |
| Hidden administrator listening | Prohibited |
| Remote microphone activation | Prohibited |
| Remote camera activation | Prohibited |
| Student screen sharing | Disabled |
| Administrator screen sharing | Enabled |
| Participant reporting | Enabled |
| Administrative actions | Audited |

Private messaging can be introduced after the institution approves a suitable safeguarding policy.

## 11.2 Independent practice safeguards

Students can continue communicating when administrators switch classrooms.

The platform will support:

- Visible administrator presence and absence indicators.
- A report-participant action.
- A request-administrator-assistance action.
- Immediate administrator notifications for reports.
- Centralized moderation controls.
- Emergency classroom termination.
- An administrator-controlled independent practice setting.

Independent practice will remain configurable so the institution can apply appropriate supervision rules for younger students.

## 11.3 Registration and consent

The platform must accommodate:

- Adult and minor student registration.
- Age-appropriate privacy information.
- Guardian authorization where required.
- Institution-managed consent records.
- Account suspension.
- Data deletion and anonymization procedures.
- Restricted access to student information.

The institution's operating jurisdiction, age thresholds, consent requirements, supervision policy and retention policy must be established before production use involving minors.

The initial proposed classroom chat retention period is 90 days, configurable according to the approved institutional policy.

---

# 12. Final technology stack

| Layer | Technology |
|---|---|
| Frontend | Next.js App Router |
| Language | TypeScript |
| Styling | Tailwind CSS |
| UI components | shadcn/ui |
| Server state | TanStack Query |
| Forms | React Hook Form |
| Frontend validation | Zod |
| Backend | NestJS |
| Backend validation | class-validator |
| Authentication | JWT and rotating refresh sessions |
| Password hashing | Argon2id |
| Database | PostgreSQL |
| Database hosting | Neon |
| ORM | Prisma |
| Media infrastructure | LiveKit Cloud |
| Media transport | WebRTC |
| Application events | NestJS WebSockets with Socket.IO |
| Background scheduling | NestJS Schedule |
| Image storage | Cloudflare R2 |
| Email delivery | Resend or Gmail SMTP |
| API documentation | Swagger/OpenAPI |
| Logging | Pino |
| Error monitoring | Sentry |
| Unit testing | Jest |
| End-to-end testing | Playwright |
| CI validation | GitHub Actions |
| Containerization | Docker |
| Deployment | Coolify |
| Version control | Git and GitHub |

The initial deployment uses one NestJS instance. Redis, BullMQ and distributed backend infrastructure are deferred until scaling requirements justify them.

---

# 13. System architecture

```mermaid
flowchart TD
    ST[Student browser] --> FE[Next.js frontend]
    AD[Administrator browser] --> FE

    FE <-->|REST API| BE[NestJS backend]
    FE <-->|Authenticated WebSockets| BE
    FE <-->|WebRTC| LK[LiveKit Cloud]

    BE --> AU[Authentication and authorization]
    BE --> US[User management]
    BE --> GR[Music groups]
    BE --> MT[Meeting scheduling]
    BE --> AR[Admission]
    BE --> MO[Moderation]
    BE --> CH[Chat]
    BE --> NT[Notifications]
    BE --> PA[Participant records]
    BE --> SG[Safeguarding]
    BE --> SC[Scheduled jobs]

    BE --> PR[Prisma]
    PR --> DB[(Neon PostgreSQL)]

    BE -->|Room management| LK
    LK -->|Signed webhooks| BE

    BE --> R2[Cloudflare R2]
    BE --> EM[Resend or Gmail SMTP]
    BE --> LOG[Monitoring]
```

### Architectural principles

- Independently deployable frontend and backend.
- Modular, feature-based code organization.
- One backend application for business operations.
- PostgreSQL as the authoritative application data source.
- LiveKit as the media service.
- Authenticated WebSockets for application events.
- Token-based role authorization.
- Server-side enforcement of privileged operations.

---

# 14. Updated project structure

```text
Aryam/
│
├── frontend/
│   ├── src/
│   │   ├── app/
│   │   │   ├── (auth)/
│   │   │   │   ├── login/
│   │   │   │   ├── register/
│   │   │   │   ├── forgot-password/
│   │   │   │   ├── reset-password/
│   │   │   │   └── verify-email/
│   │   │   ├── student/
│   │   │   │   ├── dashboard/
│   │   │   │   ├── groups/
│   │   │   │   ├── meetings/
│   │   │   │   └── profile/
│   │   │   ├── admin/
│   │   │   │   ├── dashboard/
│   │   │   │   ├── groups/
│   │   │   │   ├── meetings/
│   │   │   │   ├── students/
│   │   │   │   ├── requests/
│   │   │   │   ├── reports/
│   │   │   │   ├── activity/
│   │   │   │   └── settings/
│   │   │   └── layout.tsx
│   │   ├── components/
│   │   │   ├── ui/
│   │   │   ├── layout/
│   │   │   ├── navigation/
│   │   │   └── meeting/
│   │   ├── features/
│   │   │   ├── auth/
│   │   │   ├── groups/
│   │   │   ├── meetings/
│   │   │   ├── admission/
│   │   │   ├── classroom/
│   │   │   ├── audio/
│   │   │   ├── participants/
│   │   │   ├── chat/
│   │   │   ├── safeguarding/
│   │   │   └── notifications/
│   │   ├── hooks/
│   │   ├── lib/
│   │   ├── services/
│   │   ├── providers/
│   │   ├── types/
│   │   └── styles/
│   ├── tests/
│   ├── public/
│   ├── Dockerfile
│   ├── package.json
│   └── .env.example
│
├── backend/
│   ├── src/
│   │   ├── auth/
│   │   ├── users/
│   │   ├── groups/
│   │   ├── meetings/
│   │   ├── admission/
│   │   ├── participants/
│   │   ├── moderation/
│   │   ├── safeguarding/
│   │   ├── chat/
│   │   ├── notifications/
│   │   ├── livekit/
│   │   ├── websocket/
│   │   ├── dashboard/
│   │   ├── storage/
│   │   ├── email/
│   │   ├── scheduler/
│   │   ├── audit/
│   │   ├── health/
│   │   ├── common/
│   │   ├── config/
│   │   ├── app.module.ts
│   │   └── main.ts
│   ├── prisma/
│   │   ├── schema.prisma
│   │   ├── migrations/
│   │   └── seed.ts
│   ├── test/
│   ├── Dockerfile
│   ├── package.json
│   └── .env.example
│
├── .github/
│   └── workflows/
├── docs/
│   ├── SRS.md
│   ├── architecture.md
│   ├── api.md
│   ├── safeguarding.md
│   └── deployment.md
├── docker-compose.yml
├── .gitignore
└── README.md
```

The dedicated attendance module and group membership module have been removed.

---

# 15. Final database design

## 15.1 Database entities

| Entity | Responsibility |
|---|---|
| `User` | Student and administrator accounts |
| `UserSession` | Authentication sessions |
| `PasswordResetToken` | Password recovery |
| `EmailVerificationToken` | Email verification |
| `UserPreference` | Audio and notification preferences |
| `ConsentRecord` | Required guardian or institutional authorization |
| `MusicGroup` | Music classification |
| `MeetingSeries` | Recurring schedules |
| `Meeting` | Individual classroom sessions |
| `JoinRequest` | Meeting admission decisions |
| `MeetingParticipant` | Participant permissions and state |
| `ParticipantConnection` | Basic join and leave timestamps |
| `TeachingSession` | Current administrator teaching room |
| `Message` | Classroom communication |
| `Notification` | User notifications |
| `ModerationEvent` | Classroom moderation actions |
| `SafetyReport` | Participant reports and assistance requests |
| `AuditLog` | Administrative actions |
| `WebhookEvent` | LiveKit webhook processing |

## 15.2 Entity relationships

```mermaid
erDiagram
    USER ||--o{ USER_SESSION : owns
    USER ||--o{ CONSENT_RECORD : has
    USER ||--o{ MUSIC_GROUP : creates
    USER ||--o{ MEETING : schedules
    USER ||--o{ JOIN_REQUEST : submits
    USER ||--o{ MEETING_PARTICIPANT : participates
    USER ||--o{ MESSAGE : sends
    USER ||--o{ NOTIFICATION : receives
    USER ||--o{ SAFETY_REPORT : submits
    USER ||--o{ AUDIT_LOG : performs
    USER ||--o| TEACHING_SESSION : teaches

    MUSIC_GROUP ||--o{ MEETING : contains
    MUSIC_GROUP ||--o{ MEETING_SERIES : organizes
    MEETING_SERIES o|--o{ MEETING : generates

    MEETING ||--o{ JOIN_REQUEST : receives
    MEETING ||--o{ MEETING_PARTICIPANT : contains
    MEETING ||--o{ MESSAGE : contains
    MEETING ||--o{ MODERATION_EVENT : records
    MEETING ||--o{ SAFETY_REPORT : receives
    MEETING ||--o{ TEACHING_SESSION : hosts

    MEETING_PARTICIPANT ||--o{ PARTICIPANT_CONNECTION : records
```

## 15.3 Main database fields

### User

```text
id
full_name
email
password_hash
role
profile_image_key
account_status
age_category
email_verified_at
last_login_at
disabled_at
created_at
updated_at
```

### MusicGroup

```text
id
name
category
description
introduction
cover_image_key
status
created_by
created_at
updated_at
deleted_at
```

### Meeting

```text
id
group_id
series_id
title
description
room_name
start_time
end_time
actual_start_time
actual_end_time
admission_opens_at
timezone
status
capacity
is_group_muted
independent_practice_enabled
created_by
cancelled_at
cancellation_reason
created_at
updated_at
```

### JoinRequest

```text
id
user_id
meeting_id
status
requested_at
reviewed_by
reviewed_at
rejection_reason
cancelled_at
revoked_at
updated_at
```

### MeetingParticipant

```text
id
user_id
meeting_id
participant_status
is_microphone_locked
removed_at
created_at
updated_at
```

### ParticipantConnection

```text
id
participant_id
livekit_participant_sid
joined_at
left_at
disconnect_reason
```

### TeachingSession

```text
id
admin_id
meeting_id
started_at
last_active_at
```

### Message

```text
id
meeting_id
sender_id
message
message_type
created_at
updated_at
deleted_at
```

### SafetyReport

```text
id
meeting_id
reported_by
reported_participant_id
report_type
description
status
reviewed_by
reviewed_at
created_at
```

### ConsentRecord

```text
id
student_id
consent_type
status
policy_version
verified_at
revoked_at
created_at
```

## 15.4 Database constraints

- Unique normalized user email.
- Unique LiveKit room identifiers.
- One current admission request per user and meeting.
- One participant record per user and meeting.
- One current teaching session per administrator.
- Unique LiveKit webhook identifiers.
- Unique LiveKit participant connection identifiers.
- Positive meeting capacity.
- Meeting end time later than start time.
- Transactional admission capacity enforcement.
- Prevention of overlapping meetings within the same group.

---

# 16. REST API specification

Base path:

```http
/api/v1
```

## 16.1 Authentication and profiles

```http
POST   /auth/register
POST   /auth/login
POST   /auth/refresh
POST   /auth/logout
POST   /auth/logout-all
POST   /auth/forgot-password
POST   /auth/reset-password
POST   /auth/verify-email
POST   /auth/resend-verification

GET    /users/me
PATCH  /users/me
PATCH  /users/me/password
GET    /users/me/preferences
PATCH  /users/me/preferences
```

## 16.2 Student administration

```http
GET    /admin/students
GET    /admin/students/:id
PATCH  /admin/students/:id
POST   /admin/students/:id/suspend
POST   /admin/students/:id/reactivate
GET    /admin/students/:id/consents
POST   /admin/students/:id/consents
```

## 16.3 Music groups

```http
GET    /groups
GET    /groups/:id
POST   /groups
PATCH  /groups/:id
DELETE /groups/:id
GET    /groups/:id/meetings
```

## 16.4 Meeting scheduling

```http
GET    /meetings
GET    /meetings/:id
POST   /meetings
PATCH  /meetings/:id
POST   /meetings/:id/cancel

POST   /admin/meetings/:id/open
POST   /admin/meetings/:id/start
POST   /admin/meetings/:id/extend
POST   /admin/meetings/:id/end

POST   /admin/meeting-series
PATCH  /admin/meeting-series/:id
```

## 16.5 Admission

```http
POST   /meetings/:id/requests
GET    /meetings/:id/requests/me
DELETE /requests/:id

GET    /admin/requests
GET    /admin/meetings/:id/requests
POST   /admin/requests/:id/approve
POST   /admin/requests/:id/reject
POST   /admin/requests/:id/revoke
POST   /admin/requests/:id/reopen
```

## 16.6 Classroom and moderation

```http
POST   /meetings/:id/token
GET    /meetings/:id/participants

POST   /admin/meetings/:id/teach
POST   /admin/meetings/:id/leave
POST   /admin/meetings/:id/mute-all
POST   /admin/meetings/:id/unmute-all

POST   /admin/participants/:id/mute
POST   /admin/participants/:id/lock-microphone
POST   /admin/participants/:id/release-mute
POST   /admin/participants/:id/request-unmute
POST   /admin/participants/:id/remove

GET    /admin/meetings/:id/connections
```

## 16.7 Communication and safeguarding

```http
GET    /meetings/:id/messages
POST   /meetings/:id/messages
DELETE /messages/:id

POST   /admin/meetings/:id/broadcast

POST   /meetings/:id/reports
POST   /meetings/:id/request-assistance
GET    /admin/reports
GET    /admin/reports/:id
PATCH  /admin/reports/:id

GET    /notifications
PATCH  /notifications/:id/read
PATCH  /notifications/read-all
```

## 16.8 Dashboard and infrastructure

```http
GET    /admin/dashboard
GET    /admin/activity

POST   /uploads/presign
POST   /uploads/complete

POST   /webhooks/livekit

GET    /health/live
GET    /health/ready
```

All protected endpoints enforce server-side authentication, authorization and request validation.

---

# 17. Real-time events

```text
join_request.created
join_request.approved
join_request.rejected
join_request.cancelled
join_request.revoked
join_request.expired

meeting.scheduled
meeting.opened
meeting.started
meeting.updated
meeting.extended
meeting.cancelled
meeting.ended

participant.joined
participant.left
participant.muted
participant.removed
participant.permissions_updated

group.created
group.updated
group.deactivated
group.muted
group.unmuted

chat.message
chat.message_deleted
chat.broadcast

notification.created
notification.read

dashboard.statistics_updated
teaching_session.changed
administrator.entered
administrator.left

safety_report.created
safety_report.updated
assistance.requested
```

### WebSocket channels

```text
user:{userId}
meeting:{meetingId}
admin:dashboard
```

All subscriptions require authorization.

TanStack Query manages server data, cache invalidation and reconnection synchronization.

### LiveKit webhooks

NestJS processes signed LiveKit events including:

```text
room_started
room_finished
participant_joined
participant_left
track_published
track_unpublished
```

Webhook handling includes signature verification, duplicate prevention, delayed-event handling and periodic participant reconciliation.

Reference: [LiveKit webhooks and events](https://docs.livekit.io/intro/basics/rooms-participants-tracks/webhooks-events/).

---

# 18. Authentication and security

| Component | Specification |
|---|---|
| Access token | Signed JWT |
| Access token lifetime | 15 minutes |
| Refresh session lifetime | 7 days |
| Refresh tokens | Rotating and revocable |
| Password hashing | Argon2id |
| Access token storage | Application memory |
| Refresh token storage | Secure, HttpOnly cookie |
| Session persistence | PostgreSQL |
| Initial LiveKit token lifetime | 2 minutes |
| Roles | `STUDENT`, `ADMIN` |
| Administrator creation | Protected bootstrap command |
| Administrator MFA | Recommended before production |

Required protections include:

- Student-only public registration.
- Server-side role validation.
- Resource-level authorization.
- Suspended account enforcement.
- Password reset session revocation.
- Login rate limiting.
- CSRF protections for cookie-based operations.
- Authenticated WebSocket connections.
- Secure file uploads.
- Administrative audit logs.
- HTTPS and WSS.
- Secret management.
- Sensitive log redaction.

---

# 19. Supporting infrastructure

## 19.1 Image storage

Cloudflare R2 stores profile images and group cover images.

Uploads use temporary signed URLs, authorization, generated object names and backend content verification.

Initial supported formats are JPEG, PNG and WebP, with a configurable 5 MB limit.

## 19.2 Email delivery

Queued messages can use Resend or Gmail SMTP for the following purposes.

- Email verification.
- Password recovery.
- Password change notifications.
- Meeting reminders.
- Meeting cancellation notifications.
- Required guardian communications once the consent workflow is approved.

## 19.3 Background scheduling

NestJS Schedule handles:

- Admission opening.
- Meeting expiration.
- Automatic meeting termination.
- Recurring meeting generation.
- Notification reminders.
- Authentication session cleanup.
- Participant reconciliation.
- Chat retention.
- Failed external operation retries.
- Abandoned upload cleanup.

Scheduled operations use persisted state and remain safe to repeat after application restarts.

---

# 20. User interface requirements

## 20.1 Student dashboard

- Music group sidebar.
- Selected group cover image.
- Group introduction and description.
- Meeting schedule.
- Countdown timer.
- Admission request button.
- Admission status.
- Notification center.
- Profile menu.

## 20.2 Administrator dashboard

The desktop dashboard retains the **3 × 2 rectangular group layout**.

```text
┌─────────────────────────────────────────────────────────────────┐
│ Students: 124    Groups: 6    Active: 3    Pending: 12          │
├─────────────────────┬─────────────────────┬─────────────────────┤
│ Piano               │ Guitar              │ Violin              │
│ ● Teaching          │ ● Independent       │ ◷ Upcoming          │
│ 15 participants     │ 10 participants     │ Starts in 24 min    │
│ 3 requests          │ 5 requests          │ 0 requests          │
│ Audio on            │ Disconnected        │                     │
│ [Manage]            │ [Enter]             │ [Manage]            │
├─────────────────────┼─────────────────────┼─────────────────────┤
│ Vocal training      │ Drums               │ Saxophone           │
│ ● Independent       │ ○ Inactive          │ ◷ Upcoming          │
│ 12 participants     │ No meeting          │ Starts in 45 min    │
│ 4 requests          │ 0 requests          │ 0 requests          │
│ Disconnected        │                     │                     │
│ [Enter]             │ [Schedule]          │ [Manage]            │
└─────────────────────┴─────────────────────┴─────────────────────┘
```

Each group card displays:

- Group name.
- Category.
- Meeting status.
- Administrator presence.
- Active participant count.
- Pending requests.
- Group microphone restriction.
- Local connection status.
- Management action.
- Assistance alerts when applicable.

| Screen | Layout |
|---|---|
| Desktop | Three columns |
| Tablet | Two columns |
| Mobile | One column |
| More than six groups | Additional rows |

## 20.3 Individual classroom management

The classroom screen includes:

- Meeting information.
- Participant video area.
- Participant list.
- Admission requests.
- Classroom chat.
- Incoming audio control.
- Microphone and camera controls.
- Group moderation.
- Individual moderation.
- Screen sharing.
- Classroom switching.
- Assistance and safety alerts.
- Meeting extension.
- Meeting termination.

---

# 21. Non-functional requirements

## 21.1 Proposed performance targets

| Metric | Target |
|---|---|
| Registered students | 1,000 |
| Concurrent connected students | 100 |
| Simultaneous classrooms | 6 |
| Default classroom capacity | 30 students |
| Standard API response | p95 within 500 ms |
| Admission notification | p95 within 2 seconds |
| Dashboard updates | p95 within 3 seconds |
| Countdown accuracy | Within 2 seconds |
| Classroom connection | p95 within 5 seconds after device permissions |
| Monthly availability | 99.5% |

These targets must be validated through performance testing.

## 21.2 Reliability

- Automatic reconnection.
- WebSocket resynchronization.
- Database-backed scheduled operations.
- Webhook reconciliation.
- Administrative logging.
- Database backups.
- Restore testing.
- Application rollback procedures.
- Health monitoring.

## 21.3 Accessibility

- Responsive interfaces.
- Keyboard navigation.
- Accessible control labels.
- Visible focus states.
- Sufficient color contrast.
- Clear error messages.
- Explicit device permission feedback.
- Status indicators with text labels.

---

# 22. Deployment

```mermaid
flowchart TD
    GH[GitHub repository] --> CI[GitHub Actions]
    CI --> CO[Coolify]

    CO --> FE[Next.js container]
    CO --> BE[NestJS container]

    FE <-->|HTTPS and WSS| BE

    BE --> DB[(Neon PostgreSQL)]
    BE --> LK[LiveKit Cloud]
    BE --> R2[Cloudflare R2]
    BE --> EM[Resend or Gmail SMTP]

    U[User browsers] --> FE
    U <-->|WebRTC| LK
    LK -->|Webhooks| BE
```

## 22.1 Environments

| Environment | Database | Media |
|---|---|---|
| Development | Local PostgreSQL | Local LiveKit |
| Testing | Isolated PostgreSQL | Test LiveKit |
| Staging | Separate Neon branch | Separate LiveKit project |
| Production | Neon PostgreSQL | LiveKit Cloud |

## 22.2 Frontend environment variables

```env
NEXT_PUBLIC_API_URL=
NEXT_PUBLIC_WEBSOCKET_URL=
NEXT_PUBLIC_LIVEKIT_URL=
```

## 22.3 Backend environment variables

```env
NODE_ENV=
PORT=
FRONTEND_URL=
API_URL=

DATABASE_URL=
DIRECT_URL=

JWT_SECRET=
ACCESS_TOKEN_TTL=15m
REFRESH_TOKEN_TTL=7d

LIVEKIT_URL=
LIVEKIT_API_KEY=
LIVEKIT_API_SECRET=
LIVEKIT_TOKEN_TTL=2m

R2_ENDPOINT=
R2_BUCKET=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=

RESEND_API_KEY=
EMAIL_FROM=
GMAIL_USER=
GMAIL_APP_PASSWORD=

DEFAULT_TIMEZONE=Africa/Nairobi
ADMISSION_WINDOW_MINUTES=15
MEETING_GRACE_PERIOD_MINUTES=15
CHAT_RETENTION_DAYS=90

SENTRY_DSN=
LOG_LEVEL=
```

Production deployment includes independent Dockerfiles, database migrations, SSL certificates, WebSocket proxy configuration, health checks, backups and rollback procedures.

---

# 23. Testing and acceptance criteria

## 23.1 Testing categories

| Category | Coverage |
|---|---|
| Unit testing | Business rules, permissions, scheduling and admission |
| Integration testing | Database, REST, WebSockets and LiveKit |
| End-to-end testing | Complete student and administrator journeys |
| Media testing | Instruments, vocals, music mode and connectivity |
| Security testing | Authorization, sessions, revocation and isolation |
| Performance testing | Simultaneous classrooms and concurrent users |
| Safeguarding testing | Reporting, permission restrictions and privacy |
| Recovery testing | Reconnection, missed events and database restoration |

## 23.2 Core acceptance criteria

| ID | Requirement |
|---|---|
| AC-001 | Students can register and authenticate. |
| AC-002 | Administrators can manage music groups. |
| AC-003 | Students can browse groups without membership. |
| AC-004 | Students can view introductions and schedules. |
| AC-005 | Meeting countdowns remain synchronized. |
| AC-006 | Students can request admission. |
| AC-007 | Administrators receive requests in real time. |
| AC-008 | Only approved students receive authorized meeting tokens. |
| AC-009 | Students control their own microphones and cameras. |
| AC-010 | Administrators can mute individual students. |
| AC-011 | Administrators can restrict entire classroom microphones. |
| AC-012 | The desktop dashboard displays a 3 × 2 grid. |
| AC-013 | Classroom statistics update in real time. |
| AC-014 | Students can switch between authorized classrooms. |
| AC-015 | Classroom chat operates in real time. |
| AC-016 | Basic join and leave timestamps are recorded. |
| AC-017 | Frontend and backend are independently deployable. |
| AC-018 | Production data is hosted on Neon. |
| AC-019 | Coolify manages application deployments. |
| AC-020 | Unauthorized meeting access is prevented. |
| AC-021 | Students can recover forgotten passwords. |
| AC-022 | Suspended accounts lose access. |
| AC-023 | Concurrent approvals cannot exceed capacity. |
| AC-024 | Removed students cannot regain unauthorized access. |
| AC-025 | Approved students can reconnect after temporary disconnection. |
| AC-026 | Administrators can switch between classrooms. |
| AC-027 | Students continue communicating after administrator departure. |
| AC-028 | Each administrator teaches one classroom at a time. |
| AC-029 | Administrators can silence incoming audio independently. |
| AC-030 | Switching audio does not interrupt other classrooms. |
| AC-031 | Administrators are visible in connected classrooms. |
| AC-032 | Classroom mute applies to new participants. |
| AC-033 | Releasing mute does not activate student microphones. |
| AC-034 | Students can prepare devices before joining. |
| AC-035 | Music mode functions on supported browsers. |
| AC-036 | Administrators can share their screens. |
| AC-037 | Meeting termination disconnects participants. |
| AC-038 | WebSocket reconnection restores application state. |
| AC-039 | Additional music groups are supported. |
| AC-040 | Recurring lessons have independent room identifiers. |
| AC-041 | Administrative operations are audited. |
| AC-042 | Students can report participants and request assistance. |
| AC-043 | Safety reports reach authorized administrators. |
| AC-044 | Private messaging is disabled in the initial release. |
| AC-045 | Student contact information is protected. |
| AC-046 | Required consent restrictions are enforced. |
| AC-047 | Database backups can be restored. |
| AC-048 | Application redeployment preserves persistent data. |
| AC-049 | Unauthorized WebSocket subscriptions are rejected. |
| AC-050 | Six independent classrooms operate under the agreed test workload. |

---

# 24. Development milestones

## Phase 0 — Technical validation

- Validate LiveKit audio and video.
- Test real musical instruments.
- Compare speech and music modes.
- Test simultaneous independent classrooms.
- Validate administrator audio switching.
- Validate student communication during administrator absence.
- Test token revocation and participant removal.
- Validate webhook handling and basic connection records.
- Test mobile browsers.

**Deliverable:** Validated real-time classroom architecture.

## Phase 1 — Foundation and authentication

- Initialize frontend and backend.
- Configure TypeScript, Tailwind CSS and shadcn/ui.
- Configure TanStack Query.
- Configure NestJS, Prisma and PostgreSQL.
- Implement authentication and authorization.
- Implement password recovery and email verification.
- Implement account and consent status handling.
- Configure protected dashboards.
- Configure logging and API documentation.

**Deliverable:** Working application foundation and role-based authentication.

## Phase 2 — Music group management

- Implement music group models.
- Implement group administration.
- Configure image storage.
- Build student group navigation.
- Build group introductions.
- Implement category filtering and search.

**Deliverable:** Administrators manage groups and students freely explore lessons.

## Phase 3 — Scheduling and admission

- Implement meeting scheduling.
- Implement weekly recurrence.
- Implement meeting lifecycle.
- Implement synchronized countdowns.
- Implement admission decisions.
- Implement authenticated WebSockets.
- Implement real-time notifications.
- Configure background jobs.

**Deliverable:** Complete scheduling and admission workflow.

## Phase 4 — Live classrooms

- Integrate LiveKit.
- Implement secure token generation.
- Implement device preparation.
- Implement music mode.
- Implement audio and video.
- Implement administrator screen sharing.
- Implement classroom switching.
- Implement independent student practice.
- Implement moderation.
- Implement basic join and leave records.

**Deliverable:** Functional independent virtual music classrooms.

## Phase 5 — Administration, communication and safeguarding

- Implement the centralized 3 × 2 dashboard.
- Implement real-time classroom monitoring.
- Implement administrator listening controls.
- Implement classroom chat.
- Implement announcements.
- Implement account management.
- Implement participant reporting.
- Implement administrator assistance requests.
- Implement administrative activity history.
- Enforce approved safeguarding and supervision policies.

**Deliverable:** Complete administration and classroom management experience.

## Phase 6 — Production readiness

- Complete automated testing.
- Conduct security and privacy testing.
- Validate safeguarding workflows.
- Conduct media quality and performance testing.
- Configure Docker builds.
- Configure GitHub Actions and Coolify.
- Configure production Neon and LiveKit Cloud.
- Configure object storage and email.
- Configure domains and SSL.
- Verify backups and recovery.
- Complete operational documentation.

**Deliverable:** Production-ready initial release.

---

# 25. Future enhancements

The following remain outside the initial implementation:

- Instructor-specific accounts.
- Moderator-specific accounts.
- Full attendance tracking and analytics.
- Attendance exports.
- Recorded lessons.
- Music sheet libraries.
- Assignments.
- Student practice submissions.
- Course progression.
- Payments.
- Certificates.
- AI-assisted music learning.
- Automated performance evaluation.
- Native mobile applications.
- Multiple institutions.
- Specialized synchronized ensemble performance.
- Distributed backend infrastructure.

---

# 26. Final scope summary

| Feature | Initial release |
|---|:---:|
| Student authentication | ✅ |
| Administrator authentication | ✅ |
| Music group classification | ✅ |
| Group membership | ❌ |
| Meeting scheduling | ✅ |
| Recurring lessons | ✅ |
| Countdown timers | ✅ |
| Admission approval | ✅ |
| Independent classrooms | ✅ |
| Administrator room switching | ✅ |
| Administrator local audio silencing | ✅ |
| Independent student practice | ✅ |
| Music-friendly audio | ✅ |
| Screen sharing | ✅ |
| Participant moderation | ✅ |
| Classroom group chat | ✅ |
| Private messaging | ❌ |
| Centralized monitoring | ✅ |
| Basic join and leave records | ✅ |
| Full attendance reports | ❌ |
| Minor student safeguards | ✅ |
| Participant reporting | ✅ |
| Multiple administrators | ✅ |
| Multiple institutions | ❌ |
| Recording | ❌ |
| Payments | ❌ |
| AI features | ❌ |

**The three outstanding product decisions are now resolved.** The remaining institutional consent, supervision and retention policies must be confirmed before production use involving minors.

The architecture is ready for technical validation and phased development following your review. No implementation or workspace modifications have been performed.
