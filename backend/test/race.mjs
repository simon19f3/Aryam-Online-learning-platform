// Only run against a disposable, migrated test database via PGHOST, PGPORT, PGUSER and PGDATABASE.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';
assert.equal(process.env.NODE_ENV, 'test');
assert.ok(process.env.PGDATABASE);
const run = promisify(execFile);
const sql = (statement) =>
  run('psql', ['-X', '-At', '-v', 'ON_ERROR_STOP=1', '-c', statement], { windowsHide: true });
await sql(`INSERT INTO "User"(id,email,"fullName","passwordHash") VALUES ('race1','race1@test.invalid','One','-'),('race2','race2@test.invalid','Two','-');
INSERT INTO "MusicGroup"(id,name,category,description,introduction,"createdBy") VALUES ('raceg','Race','Keys','Test','Test','race1');
INSERT INTO "Meeting"(id,"groupId",title,"roomName","startTime","endTime","admissionOpensAt",status,capacity,"createdBy")
VALUES ('racem','raceg','Example','race-room',now(),now()+interval '1 hour',now(),'OPEN',1,'race1');
INSERT INTO "JoinRequest"("userId","meetingId") VALUES ('race1','racem'),('race2','racem');`);
try {
  const outcomes = await Promise.allSettled(
    ['race1', 'race2'].map((id) =>
      sql(`BEGIN;
UPDATE "JoinRequest" SET status='APPROVED' WHERE "meetingId"='racem' AND "userId"='${id}';
SELECT pg_sleep(2);
COMMIT;`),
    ),
  );
  const { stdout } = await sql(
    `SELECT count(*) FROM "JoinRequest" WHERE "meetingId"='racem' AND status='APPROVED'`,
  );
  assert.equal(stdout.trim(), '1');
  assert.equal(outcomes.filter((o) => o.status === 'fulfilled').length, 1);
  assert.match(outcomes.find((o) => o.status === 'rejected').reason.stderr, /No available seat/);
  console.log('Concurrent approvals passed. One seat reserved and one rejected.');
} finally {
  await sql(`DELETE FROM "JoinRequest" WHERE "meetingId"='racem';
DELETE FROM "Meeting" WHERE id='racem';
DELETE FROM "MusicGroup" WHERE id='raceg';
DELETE FROM "User" WHERE id IN ('race1','race2');`);
}
