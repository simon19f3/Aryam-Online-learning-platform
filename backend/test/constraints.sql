\set ON_ERROR_STOP on
BEGIN;
INSERT INTO "User"(id,email,"fullName","passwordHash") VALUES ('test1','a@test.invalid','One','-'),('test2','b@test.invalid','Two','-');
INSERT INTO "MusicGroup"(id,name,category,description,introduction,"createdBy") VALUES ('g','Test','Keys','Test','Test','test1');
INSERT INTO "Meeting"(id,"groupId",title,"roomName","startTime","endTime","admissionOpensAt",status,capacity,"createdBy")
VALUES ('m','g','Example','room',now(),now()+interval '1 hour',now(),'OPEN',1,'test1');
INSERT INTO "JoinRequest"("userId","meetingId",status) VALUES ('test1','m','APPROVED'),('test2','m','PENDING');
DO $$
BEGIN
  BEGIN
    UPDATE "JoinRequest" SET status='APPROVED' WHERE "userId"='test2';
    RAISE EXCEPTION 'Overbooking permitted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO "Meeting"("groupId",title,"roomName","startTime","endTime","admissionOpensAt","createdBy")
      VALUES ('g','Overlap','other',now(),now()+interval '1 hour',now(),'test1');
    RAISE EXCEPTION 'Overlap permitted';
  EXCEPTION WHEN exclusion_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO "JoinRequest"("userId","meetingId") VALUES ('test1','m');
    RAISE EXCEPTION 'Duplicate request permitted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  UPDATE "JoinRequest" SET status='REVOKED' WHERE "userId"='test1';
  UPDATE "JoinRequest" SET status='APPROVED' WHERE "userId"='test2';
END $$;
ROLLBACK;
