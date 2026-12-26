import {
  Controller,
  Get,
  Post,
  Req,
  Param,
  UnauthorizedException,
  RawBodyRequest,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Meeting } from '@prisma/client';
import { AccessToken, RoomServiceClient, TrackSource, WebhookReceiver } from 'livekit-server-sdk';
import {
  Actor,
  Admin,
  allow,
  audit,
  check,
  db,
  eligible,
  emit,
  env,
  evict,
  Guest,
  lock,
  Me,
  meeting,
  notify,
  now,
  pub,
  random,
  Tx,
} from '../common/core';
import { expired } from '../meetings/rules';

const server = () => env.LIVEKIT_URL!.replace(/^ws/, 'http');
const rooms = () => new RoomServiceClient(server(), env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);
const sources = (admin: boolean, locked: boolean) =>
  admin
    ? [
        TrackSource.CAMERA,
        TrackSource.MICROPHONE,
        TrackSource.SCREEN_SHARE,
        TrackSource.SCREEN_SHARE_AUDIO,
      ]
    : locked
      ? [TrackSource.CAMERA]
      : [TrackSource.CAMERA, TrackSource.MICROPHONE];

async function remove(room: string, identity: string) {
  const token = new AccessToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, { ttl: 60 });
  token.addGrant({ room, roomAdmin: true });
  const response = await fetch(server() + '/twirp/livekit.RoomService/RemoveParticipant', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + (await token.toJwt()), 'content-type': 'application/json' },
    body: JSON.stringify({ room, identity, revoke_token_ts: Math.floor(Date.now() / 1000) + 1 }),
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok && response.status !== 404)
    throw new ServiceUnavailableException('Media removal failed');
}
export async function closeConnections(tx: Tx, meetingId: string, userId?: string, reason = 'Left') {
  await tx.participantConnection.updateMany({
    where: { participantIdRef: { meetingId, userId }, leftAt: null },
    data: { leftAt: now(), disconnectReason: reason },
  });
  await tx.meetingParticipant.updateMany({
    where: { meetingId, userId },
    data: { participantStatus: 'LEFT' },
  });
}
// End access for supervised students as soon as the last teacher leaves.
async function supervise(tx: Tx, m: Meeting) {
  if (m.independentPracticeEnabled || (await tx.teachingSession.count({ where: { meetingId: m.id } })))
    return;
  const students = await tx.mediaLease.findMany({
    where: { meetingId: m.id, userIdRef: { role: 'STUDENT' } },
  });
  for (const s of students) await dropAccess(tx, s.userId, m.id);
}
export async function dropAccess(tx: Tx, userId: string, meetingId?: string, sessionId?: string) {
  const lease = await tx.mediaLease.findFirst({
    where: { userId, meetingId, sessionId },
    include: { meetingIdRef: true },
  });
  if (!lease) return;
  await tx.mediaLease.delete({ where: { id: lease.id } });
  const teaching = await tx.teachingSession.deleteMany({
    where: { adminId: userId, meetingId: lease.meetingId },
  });
  await closeConnections(tx, lease.meetingId, userId);
  await tx.job.create({
    data: {
      kind: 'remove',
      payload: { room: lease.meetingIdRef.roomName, userId, meetingId: lease.meetingId },
    },
  });
  evict(userId, lease.meetingId);
  if (teaching.count) await supervise(tx, lease.meetingIdRef);
  await tx.job.create({
    data: {
      kind: 'event',
      payload: {
        event: teaching.count ? 'administrator.left' : 'participant.left',
        meetingId: lease.meetingId,
        userId,
      },
    },
  });
}
async function canEnter(tx: Tx, m: Meeting, userId: string, admin: boolean) {
  if (
    m.status !== 'ACTIVE' ||
    expired(+m.endTime, Date.now(), Number(env.MEETING_GRACE_PERIOD_MINUTES || 15))
  )
    return false;
  if (admin) return true;
  const request = await tx.joinRequest.findUnique({
    where: { userId_meetingId: { userId, meetingId: m.id } },
  });
  return (
    request?.status === 'APPROVED' &&
    (m.independentPracticeEnabled || !!(await tx.teachingSession.count({ where: { meetingId: m.id } })))
  );
}
async function issue(u: Actor, meetingId: string) {
  if (!env.LIVEKIT_URL || !env.LIVEKIT_API_KEY || !env.LIVEKIT_API_SECRET)
    throw new ServiceUnavailableException('Media is not configured');
  const userId = u.id,
    admin = u.role === 'ADMIN';
  return db.$transaction(
    async (tx) => {
      await lock(tx, 'media:' + userId);
      const m = await meeting(tx, meetingId, true);
      allow(
        await canEnter(tx, m, userId, admin),
        'Approval and an active classroom are required. Supervised rooms also need an administrator.',
      );
      const old = await tx.mediaLease.findUnique({
        where: { userId },
        include: { meetingIdRef: true },
      });
      if (old && old.meetingId !== meetingId) {
        await remove(old.meetingIdRef.roomName, userId);
        await closeConnections(tx, old.meetingId, userId, 'Switched classroom');
        await tx.teachingSession.deleteMany({ where: { adminId: userId } });
        evict(userId, old.meetingId);
        if (admin) await supervise(tx, old.meetingIdRef);
      }
      const nonce = random(),
        sessionId = u.sessionId;
      await tx.mediaLease.upsert({
        where: { userId },
        create: { userId, meetingId, nonce, sessionId },
        update: { meetingId, nonce, sessionId },
      });
      const participant = await tx.meetingParticipant.upsert({
        where: { userId_meetingId: { userId, meetingId } },
        create: { userId, meetingId },
        update: { removedAt: null },
      });
      if (admin) {
        await audit(tx, userId, 'teaching_session.changed', meetingId);
        await tx.job.create({
          data: { kind: 'event', payload: { event: 'teaching_session.changed', meetingId, userId } },
        });
      }
      const token = new AccessToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, {
        identity: userId,
        name: u.fullName,
        ttl: env.LIVEKIT_TOKEN_TTL || '2m',
        metadata: JSON.stringify({ nonce, role: u.role }),
      });
      token.addGrant({
        roomJoin: true,
        room: m.roomName,
        canPublish: true,
        canSubscribe: true,
        canPublishData: false,
        canUpdateOwnMetadata: false,
        canPublishSources: sources(admin, m.isGroupMuted || participant.isMicrophoneLocked),
      });
      return { token: await token.toJwt(), nonce };
    },
    { timeout: 10000 },
  );
}
async function restrict(room: string, userId: string, locked: boolean) {
  await rooms().updateParticipant(room, userId, undefined, {
    canSubscribe: true,
    canPublish: true,
    canPublishData: false,
    canPublishSources: sources(false, locked),
  });
}
export async function mediaJob(kind: string, room: string, userId: string, meetingId: string) {
  if (kind === 'close') {
    try {
      await rooms().deleteRoom(room);
    } catch (e) {
      if ((e as { code?: string }).code !== 'not_found') throw e;
    }
    return;
  }
  await db.$transaction(
    async (tx) => {
      await lock(tx, 'media:' + userId);
      const lease = await tx.mediaLease.findUnique({ where: { userId } });
      if (kind === 'remove') {
        if (lease?.meetingId !== meetingId) await remove(room, userId);
        return;
      }
      const p = await tx.meetingParticipant.findUnique({
        where: { userId_meetingId: { userId, meetingId } },
        include: { meetingIdRef: true },
      });
      if (!p || p.participantStatus !== 'CONNECTED') return;
      if (kind === 'mute') {
        const info = await rooms().getParticipant(room, userId);
        for (const track of info.tracks)
          if (track.source === TrackSource.MICROPHONE)
            await rooms().mutePublishedTrack(room, userId, track.sid, true);
      } else await restrict(room, userId, p.isMicrophoneLocked || p.meetingIdRef.isGroupMuted);
    },
    { timeout: 10000 },
  );
}
type Remote = {
  identity: string;
  sid: string;
  metadata: string;
  joinedAt: bigint;
  permission?: { canPublishSources: TrackSource[] };
};
async function presence(tx: Tx, m: Meeting, remote: Remote, at: Date, left?: string) {
  const { identity: userId, sid } = remote,
    meetingId = m.id;
  const p = await tx.meetingParticipant.findUnique({
    where: { userId_meetingId: { userId, meetingId } },
    include: { userIdRef: true },
  });
  const admin = p?.userIdRef.role === 'ADMIN';
  if (left) {
    if (!p) return;
    const joined = Number(remote.joinedAt) * 1000;
    await tx.participantConnection.upsert({
      where: { sid },
      create: {
        sid,
        participantId: p.id,
        joinedAt: joined ? new Date(joined) : at,
        leftAt: at,
        disconnectReason: left,
      },
      update: { leftAt: at, disconnectReason: left },
    });
    if (!(await tx.participantConnection.count({ where: { participantId: p.id, leftAt: null } }))) {
      await tx.meetingParticipant.update({ where: { id: p.id }, data: { participantStatus: 'LEFT' } });
      if (admin) {
        await tx.teachingSession.deleteMany({ where: { adminId: userId, meetingId } });
        await supervise(tx, m);
      }
    }
    return;
  }
  const lease = await tx.mediaLease.findUnique({ where: { userId }, include: { sessionIdRef: true } });
  let nonce;
  try {
    nonce = JSON.parse(remote.metadata).nonce;
  } catch {}
  if (
    !p ||
    !lease ||
    lease.meetingId !== meetingId ||
    nonce !== lease.nonce ||
    lease.sessionIdRef.revokedAt ||
    lease.sessionIdRef.expiresAt <= now() ||
    !(await eligible(tx, p.userIdRef)) ||
    !(await canEnter(tx, m, userId, admin))
  ) {
    await tx.job.create({ data: { kind: 'remove', payload: { room: m.roomName, userId, meetingId } } });
    if (lease?.meetingId === meetingId && lease.nonce === nonce)
      await dropAccess(tx, userId, meetingId);
    else if (lease?.meetingId === meetingId) {
      const info = await rooms().getParticipant(m.roomName, userId);
      if (info.sid === sid) await remove(m.roomName, userId);
    }
    return;
  }
  const existing = await tx.participantConnection.findUnique({ where: { sid } });
  if (existing?.leftAt) return;
  if (!existing) {
    await tx.participantConnection.updateMany({
      where: { participantId: p.id, leftAt: null },
      data: { leftAt: at, disconnectReason: 'Reconnected' },
    });
    await tx.participantConnection.create({ data: { participantId: p.id, sid, joinedAt: at } });
    await tx.meetingParticipant.update({
      where: { id: p.id },
      data: { participantStatus: 'CONNECTED' },
    });
  }
  if (admin)
    await tx.teachingSession.upsert({
      where: { adminId: userId },
      create: { adminId: userId, meetingId },
      update: { meetingId, lastActiveAt: now() },
    });
  else if (
    (p.isMicrophoneLocked || m.isGroupMuted) &&
    (!remote.permission?.canPublishSources.length ||
      remote.permission.canPublishSources.includes(TrackSource.MICROPHONE))
  ) {
    await tx.job.create({
      data: { kind: 'restrict', payload: { room: m.roomName, userId, meetingId } },
    });
  }
}
export async function reconcile() {
  if (!env.LIVEKIT_URL) return;
  for (const m of await db.meeting.findMany({ where: { status: 'ACTIVE' } })) {
    const people = await rooms()
      .listParticipants(m.roomName)
      .catch((e) => {
        if (e.code === 'not_found') return [];
        throw e;
      });
    const changed = await db.$transaction(
      async (tx) => {
        const current = await meeting(tx, m.id, true);
        if (current.status !== 'ACTIVE') return false;
        const records = await tx.participantConnection.findMany({
          where: { participantIdRef: { meetingId: m.id }, leftAt: null },
          include: { participantIdRef: true },
        });
        for (const person of people)
          await presence(tx, current, person, new Date(Number(person.joinedAt) * 1000));
        let changed = people.some((p) => !records.some((r) => r.sid === p.sid));
        for (const r of records)
          if (!people.some((p) => p.sid === r.sid) && Date.now() - Number(r.joinedAt) > 15000) {
            changed = true;
            await presence(
              tx,
              current,
              { identity: r.participantIdRef.userId, sid: r.sid, metadata: '', joinedAt: 0n },
              now(),
              'Disconnected',
            );
          }
        await supervise(tx, current);
        return changed;
      },
      { timeout: 15000 },
    );
    if (changed) emit('dashboard.statistics_updated');
  }
}
@Controller()
export class Media {
  @Post('meetings/:id/token') token(@Me() u: Actor, @Param('id') id: string) {
    return issue(u, id);
  }
  @Admin() @Post('admin/meetings/:id/teach') teach(@Me() u: Actor, @Param('id') id: string) {
    return issue(u, id);
  }
  @Post(['admin/meetings/:id/leave', 'meetings/:id/leave']) async leave(
    @Me() u: Actor,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    if (req.path.includes('/admin/')) allow(u.role === 'ADMIN');
    await db.$transaction(async (tx) => {
      await lock(tx, 'media:' + u.id);
      await dropAccess(tx, u.id, id, u.sessionId);
      if (u.role === 'ADMIN') await audit(tx, u.id, 'administrator.left', id);
    });
    emit('dashboard.statistics_updated');
  }
  @Admin() @Get('admin/meetings/:id/connections') connections(@Param('id') meetingId: string) {
    return db.participantConnection.findMany({
      where: { participantIdRef: { meetingId } },
      include: { participantIdRef: { include: { userIdRef: { select: pub } } } },
      orderBy: { joinedAt: 'desc' },
    });
  }
  @Guest() @Post('webhooks/livekit') async webhook(@Req() req: RawBodyRequest<Request>) {
    const receiver = new WebhookReceiver(env.LIVEKIT_API_KEY!, env.LIVEKIT_API_SECRET!);
    const e = await receiver
      .receive(req.rawBody!.toString('utf8'), req.headers.authorization)
      .catch(() => {
        throw new UnauthorizedException();
      });
    check(e.id && e.room?.name);
    const m = await db.meeting.findUnique({ where: { roomName: e.room.name } });
    if (!m) return;
    const at = new Date(Number(e.createdAt) * 1000);
    await db.$transaction(
      async (tx) => {
        const row = await meeting(tx, m.id, true);
        const saved = await tx.webhookEvent.createMany({
          data: [{ eventId: e.id, event: e.event, sid: e.participant?.sid, occurredAt: at }],
          skipDuplicates: true,
        });
        if (!saved.count) return;
        if (e.event === 'room_finished') {
          await tx.participantConnection.updateMany({
            where: { participantIdRef: { meetingId: m.id }, leftAt: null, joinedAt: { lte: at } },
            data: { leftAt: at, disconnectReason: 'Room finished' },
          });
          const idle = await tx.meetingParticipant.findMany({
            where: {
              meetingId: m.id,
              viaParticipantConnection_participantId: { none: { leftAt: null } },
            },
          });
          for (const p of idle) {
            await tx.meetingParticipant.update({
              where: { id: p.id },
              data: { participantStatus: 'LEFT' },
            });
            await tx.teachingSession.deleteMany({ where: { adminId: p.userId, meetingId: m.id } });
          }
        }
        if (!e.participant) return;
        if (e.event === 'participant_joined') {
          const later = await tx.participantConnection.count({
            where: {
              participantIdRef: { meetingId: m.id, userId: e.participant.identity },
              joinedAt: { gt: at },
            },
          });
          if (!later) await presence(tx, row, e.participant, at);
        }
        if (e.event === 'participant_left')
          await presence(tx, row, e.participant, at, String(e.participant.disconnectReason || 'Left'));
        if (e.event === 'track_published' && e.track?.source === TrackSource.MICROPHONE) {
          const p = await tx.meetingParticipant.findUnique({
            where: { userId_meetingId: { userId: e.participant.identity, meetingId: m.id } },
            include: { userIdRef: true },
          });
          if (p?.userIdRef.role === 'STUDENT' && (p.isMicrophoneLocked || row.isGroupMuted)) {
            await tx.job.create({
              data: {
                kind: 'restrict',
                payload: { room: m.roomName, userId: p.userId, meetingId: m.id },
              },
            });
          }
        }
      },
      { timeout: 10000 },
    );
    emit('dashboard.statistics_updated');
    if (e.event === 'participant_joined' || e.event === 'participant_left') {
      const action = e.event === 'participant_joined' ? 'joined' : 'left';
      emit('participant.' + action, m.id);
      if (
        e.participant &&
        (await db.user.count({ where: { id: e.participant.identity, role: 'ADMIN' } }))
      )
        emit(action === 'joined' ? 'administrator.entered' : 'administrator.left', m.id);
    }
  }
}
