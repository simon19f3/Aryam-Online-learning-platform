import { Controller, Post, Delete, Get, Param, Body } from '@nestjs/common';
import { IsOptional, MaxLength } from 'class-validator';
import {
  Actor,
  Admin,
  allow,
  audit,
  check,
  db,
  eligible,
  Me,
  meeting,
  notify,
  now,
  pub,
  Tx,
} from '../common/core';
import { nextDecision } from '../meetings/rules';
import { past } from '../meetings/lessons';
import { dropAccess } from '../livekit/media';

class Reason {
  @IsOptional() @MaxLength(500) reason?: string;
}
export async function decide(tx: Tx, u: Actor, id: string, action: string, reason?: string) {
  const first = await tx.joinRequest.findUniqueOrThrow({ where: { id } });
  const m = await meeting(tx, first.meetingId, true);
  check(['OPEN', 'ACTIVE'].includes(m.status) && !past(m), 'Admission closed');
  const r = await tx.joinRequest.findUniqueOrThrow({ where: { id }, include: { userIdRef: true } });
  const cancel = action === 'cancel';
  allow(cancel ? u.id === r.userId : u.role === 'ADMIN');
  const status = nextDecision(r.status, action);
  check(status, 'Request already reviewed');
  if (status === 'APPROVED') {
    allow(await eligible(tx, r.userIdRef));
    check(
      (await tx.joinRequest.count({ where: { meetingId: m.id, status: 'APPROVED' } })) < m.capacity,
      'All seats are reserved',
    );
  }
  if (status === 'REVOKED') await dropAccess(tx, r.userId, m.id);
  await tx.joinRequest.update({
    where: { id },
    data: {
      status,
      reviewedBy: cancel ? null : u.id,
      reviewedAt: cancel ? null : now(),
      cancelledAt: cancel ? now() : null,
      rejectionReason: reason || null,
      revokedAt: status === 'REVOKED' ? now() : null,
    },
  });
  const event = 'join_request.' + (status === 'PENDING' ? 'created' : status.toLowerCase());
  if (!cancel) await audit(tx, u.id, event, id);
  await notify(
    tx,
    event,
    m.title + ' · ' + status.toLowerCase() + (reason ? ' — ' + reason : ''),
    m.id,
    r.userId,
  );
}
@Controller()
export class Admissions {
  @Post('meetings/:id/requests') request(@Me() u: Actor, @Param('id') meetingId: string) {
    allow(u.role === 'STUDENT');
    return db.$transaction(async (tx) => {
      const m = await meeting(tx, meetingId, true);
      check(['OPEN', 'ACTIVE'].includes(m.status) && !past(m), 'Admission closed');
      const userId = u.id;
      const old = await tx.joinRequest.findUnique({
        where: { userId_meetingId: { userId, meetingId } },
      });
      if (old && old.status !== 'CANCELLED') return old;
      const row = await tx.joinRequest.upsert({
        where: { userId_meetingId: { userId, meetingId } },
        create: { userId, meetingId },
        update: {
          status: 'PENDING',
          requestedAt: now(),
          cancelledAt: null,
          reviewedAt: null,
          reviewedBy: null,
          rejectionReason: null,
        },
      });
      await notify(
        tx,
        'join_request.created',
        u.fullName + ' requested ' + m.title,
        meetingId,
        undefined,
        true,
      );
      return row;
    });
  }
  @Get('meetings/:id/requests/me') mine(@Me() u: Actor, @Param('id') meetingId: string) {
    return db.joinRequest.findUnique({ where: { userId_meetingId: { userId: u.id, meetingId } } });
  }
  @Delete('requests/:id') cancel(@Me() u: Actor, @Param('id') id: string) {
    return db.$transaction((tx) => decide(tx, u, id, 'cancel'));
  }
  @Admin() @Get(['admin/requests', 'admin/meetings/:meetingId/requests']) requests(
    @Param('meetingId') meetingId?: string,
  ) {
    return db.joinRequest.findMany({
      where: { meetingId, status: { notIn: ['EXPIRED', 'CANCELLED'] } },
      include: { userIdRef: { select: pub }, meetingIdRef: { select: { title: true } } },
      orderBy: { requestedAt: 'asc' },
    });
  }
  @Admin() @Post('admin/requests/:id/:action') review(
    @Me() u: Actor,
    @Param('id') id: string,
    @Param('action') action: string,
    @Body() b: Reason,
  ) {
    check(['approve', 'reject', 'revoke', 'reopen'].includes(action));
    return db.$transaction((tx) => decide(tx, u, id, action, b?.reason));
  }
}
