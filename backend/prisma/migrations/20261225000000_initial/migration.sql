CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE "User" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "fullName" TEXT NOT NULL,
  "email" TEXT NOT NULL UNIQUE,
  "passwordHash" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'STUDENT',
  "profileImageKey" TEXT,
  "accountStatus" TEXT NOT NULL DEFAULT 'ACTIVE',
  "ageCategory" TEXT NOT NULL DEFAULT 'ADULT',
  "emailVerifiedAt" TIMESTAMPTZ(3),
  "lastLoginAt" TIMESTAMPTZ(3),
  "disabledAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);

CREATE TABLE "UserSession" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id"),
  "digest" TEXT NOT NULL UNIQUE,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "revokedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX "UserSession_userId_idx" ON "UserSession" ("userId");

CREATE TABLE "PasswordResetToken" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id"),
  "digest" TEXT NOT NULL UNIQUE,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);

CREATE TABLE "EmailVerificationToken" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id"),
  "digest" TEXT NOT NULL UNIQUE,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);

CREATE TABLE "UserPreference" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "userId" TEXT NOT NULL UNIQUE REFERENCES "User"("id"),
  "music" BOOLEAN NOT NULL DEFAULT false,
  "echo" BOOLEAN NOT NULL DEFAULT true,
  "silent" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);

CREATE TABLE "ConsentRecord" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "studentId" TEXT NOT NULL REFERENCES "User"("id"),
  "consentType" TEXT NOT NULL DEFAULT 'GUARDIAN',
  "status" TEXT NOT NULL,
  "policyVersion" TEXT NOT NULL,
  "verifiedAt" TIMESTAMPTZ(3),
  "revokedAt" TIMESTAMPTZ(3),
  "reviewerId" TEXT NOT NULL REFERENCES "User"("id"),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX "ConsentRecord_studentId_createdAt_idx" ON "ConsentRecord" ("studentId", "createdAt");

CREATE TABLE "MusicGroup" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "name" TEXT NOT NULL UNIQUE,
  "category" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "introduction" TEXT NOT NULL,
  "coverImageKey" TEXT,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "createdBy" TEXT NOT NULL REFERENCES "User"("id"),
  "deletedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);

CREATE TABLE "MeetingSeries" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "groupId" TEXT NOT NULL REFERENCES "MusicGroup"("id"),
  "weeks" INTEGER NOT NULL,
  "createdBy" TEXT NOT NULL REFERENCES "User"("id"),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);

CREATE TABLE "Meeting" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "groupId" TEXT NOT NULL REFERENCES "MusicGroup"("id"),
  "seriesId" TEXT REFERENCES "MeetingSeries"("id"),
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "roomName" TEXT NOT NULL UNIQUE,
  "startTime" TIMESTAMPTZ(3) NOT NULL,
  "endTime" TIMESTAMPTZ(3) NOT NULL,
  "actualStartTime" TIMESTAMPTZ(3),
  "actualEndTime" TIMESTAMPTZ(3),
  "admissionOpensAt" TIMESTAMPTZ(3) NOT NULL,
  "timezone" TEXT NOT NULL DEFAULT 'Africa/Nairobi',
  "status" TEXT NOT NULL DEFAULT 'UPCOMING',
  "capacity" INTEGER NOT NULL DEFAULT 30,
  "isGroupMuted" BOOLEAN NOT NULL DEFAULT false,
  "independentPracticeEnabled" BOOLEAN NOT NULL DEFAULT true,
  "createdBy" TEXT NOT NULL REFERENCES "User"("id"),
  "cancelledAt" TIMESTAMPTZ(3),
  "cancellationReason" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX "Meeting_status_admissionOpensAt_idx" ON "Meeting" ("status", "admissionOpensAt");

CREATE TABLE "JoinRequest" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id"),
  "meetingId" TEXT NOT NULL REFERENCES "Meeting"("id"),
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "requestedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "reviewedBy" TEXT REFERENCES "User"("id"),
  "reviewedAt" TIMESTAMPTZ(3),
  "rejectionReason" TEXT,
  "cancelledAt" TIMESTAMPTZ(3),
  "revokedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  UNIQUE ("userId", "meetingId")
);
CREATE INDEX "JoinRequest_meetingId_status_idx" ON "JoinRequest" ("meetingId", "status");

CREATE TABLE "MeetingParticipant" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id"),
  "meetingId" TEXT NOT NULL REFERENCES "Meeting"("id"),
  "participantStatus" TEXT NOT NULL DEFAULT 'LEFT',
  "isMicrophoneLocked" BOOLEAN NOT NULL DEFAULT false,
  "removedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  UNIQUE ("userId", "meetingId")
);

CREATE TABLE "ParticipantConnection" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "participantId" TEXT NOT NULL REFERENCES "MeetingParticipant"("id"),
  "sid" TEXT NOT NULL UNIQUE,
  "joinedAt" TIMESTAMPTZ(3) NOT NULL,
  "leftAt" TIMESTAMPTZ(3),
  "disconnectReason" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX "ParticipantConnection_participantId_leftAt_idx" ON "ParticipantConnection" ("participantId", "leftAt");

CREATE TABLE "TeachingSession" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "adminId" TEXT NOT NULL UNIQUE REFERENCES "User"("id"),
  "meetingId" TEXT NOT NULL REFERENCES "Meeting"("id"),
  "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "lastActiveAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);

CREATE TABLE "MediaLease" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "userId" TEXT NOT NULL UNIQUE REFERENCES "User"("id"),
  "meetingId" TEXT NOT NULL REFERENCES "Meeting"("id"),
  "sessionId" TEXT NOT NULL REFERENCES "UserSession"("id"),
  "nonce" TEXT NOT NULL UNIQUE,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);

CREATE TABLE "Message" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "meetingId" TEXT NOT NULL REFERENCES "Meeting"("id"),
  "senderId" TEXT NOT NULL REFERENCES "User"("id"),
  "message" TEXT NOT NULL,
  "messageType" TEXT NOT NULL DEFAULT 'TEXT',
  "deletedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX "Message_meetingId_createdAt_idx" ON "Message" ("meetingId", "createdAt");

CREATE TABLE "Notification" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id"),
  "event" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "meetingId" TEXT REFERENCES "Meeting"("id"),
  "readAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification" ("userId", "createdAt");

CREATE TABLE "ModerationEvent" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "meetingId" TEXT NOT NULL REFERENCES "Meeting"("id"),
  "actorId" TEXT NOT NULL REFERENCES "User"("id"),
  "participantId" TEXT REFERENCES "MeetingParticipant"("id"),
  "action" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);

CREATE TABLE "SafetyReport" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "meetingId" TEXT NOT NULL REFERENCES "Meeting"("id"),
  "reportedBy" TEXT NOT NULL REFERENCES "User"("id"),
  "reportedParticipantId" TEXT REFERENCES "MeetingParticipant"("id"),
  "reportType" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "reviewedBy" TEXT REFERENCES "User"("id"),
  "reviewedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);

CREATE TABLE "AuditLog" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "actorId" TEXT REFERENCES "User"("id"),
  "action" TEXT NOT NULL,
  "target" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);

CREATE TABLE "WebhookEvent" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "eventId" TEXT NOT NULL UNIQUE,
  "event" TEXT NOT NULL,
  "sid" TEXT,
  "occurredAt" TIMESTAMPTZ(3) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX "WebhookEvent_sid_event_idx" ON "WebhookEvent" ("sid", "event");

CREATE TABLE "Upload" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id"),
  "key" TEXT NOT NULL UNIQUE,
  "mime" TEXT NOT NULL,
  "size" INTEGER NOT NULL,
  "complete" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);

CREATE TABLE "Job" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
  "kind" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "dueAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX "Job_dueAt_idx" ON "Job" ("dueAt");

ALTER TABLE "User" ADD CHECK (email = lower(trim(email)) AND role IN ('ADMIN','STUDENT') AND "ageCategory" IN ('ADULT','MINOR'));
ALTER TABLE "Meeting" ADD CHECK (capacity > 0 AND "endTime" > "startTime"),
  ADD CHECK (status IN ('UPCOMING','OPEN','ACTIVE','ENDED','CANCELLED')),
  ADD CONSTRAINT schedule_overlap EXCLUDE USING gist
  ("groupId" WITH =, tstzrange("startTime","endTime",'[)') WITH &&)
  WHERE (status NOT IN ('CANCELLED','ENDED'));
CREATE UNIQUE INDEX active_group ON "Meeting" ("groupId") WHERE status='ACTIVE';
ALTER TABLE "JoinRequest" ADD CHECK (status IN ('PENDING','APPROVED','REJECTED','CANCELLED','REVOKED','EXPIRED'));

CREATE FUNCTION reserve_seat() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE seats int;
BEGIN
  IF NEW.status='APPROVED' THEN
    SELECT capacity INTO seats FROM "Meeting" WHERE id=NEW."meetingId" AND status IN ('OPEN','ACTIVE') FOR UPDATE;
    IF seats IS NULL OR (SELECT count(*) FROM "JoinRequest" WHERE "meetingId"=NEW."meetingId" AND status='APPROVED' AND id<>NEW.id) >= seats THEN
      RAISE EXCEPTION 'No available seat' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_capacity BEFORE INSERT OR UPDATE OF status ON "JoinRequest"
  FOR EACH ROW EXECUTE FUNCTION reserve_seat();
