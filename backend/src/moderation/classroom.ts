import { Controller, Get, Post, Patch, Delete, Body, Param } from '@nestjs/common';
import { IsIn, Length, Matches, IsString } from 'class-validator';
import {
  Actor,
  Admin,
  access,
  allow,
  audit,
  check,
  db,
  emit,
  Me,
  meeting,
  notify,
  now,
  pub,
  Tx,
} from '../common/core';
import { decide } from '../admission/requests';

class Chat {
  @Length(1, 2000) @Matches(/\S/) message!: string;
}
class Report {
  @Length(1, 2000) @Matches(/\S/) description!: string;
  @IsString() reportedParticipantId!: string;
}
class Review {
  @IsIn(['OPEN', 'REVIEWING', 'RESOLVED']) status!: string;
}

async function moderate(tx: Tx, u: Actor, meetingId: string, action: string, participantId?: string) {
  const m = await meeting(tx, meetingId, true);
  check(m.status === 'ACTIVE');
  const group = !participantId;
  const locked = action === 'mute-all' || action === 'lock-microphone';
  if (group) await tx.meeting.update({ where: { id: meetingId }, data: { isGroupMuted: locked } });
  const rows = await tx.meetingParticipant.findMany({
    where: { id: participantId, meetingId, userIdRef: { role: 'STUDENT' } },
  });
  if (!group) check(rows.length);
  for (const p of rows) {
    const userId = p.userId;
    if (action === 'remove') {
      const r = await tx.joinRequest.findUniqueOrThrow({
        where: { userId_meetingId: { userId, meetingId } },
      });
      await decide(tx, u, r.id, 'revoke');
      await tx.meetingParticipant.update({ where: { id: p.id }, data: { removedAt: now() } });
      await notify(tx, 'participant.removed', 'You were removed from ' + m.title, meetingId, userId);
    } else if (action === 'request-unmute') {
      await notify(
        tx,
        'participant.permissions_updated',
        'Please turn your microphone on when ready.',
        meetingId,
        userId,
      );
    } else {
      if (!group && action !== 'mute')
        await tx.meetingParticipant.update({
          where: { id: p.id },
          data: { isMicrophoneLocked: locked },
        });
      if (p.participantStatus === 'CONNECTED')
        await tx.job.create({
          data: {
            kind: action === 'mute' ? 'mute' : 'restrict',
            payload: { room: m.roomName, userId, meetingId },
          },
        });
    }
  }
  await tx.moderationEvent.create({ data: { meetingId, actorId: u.id, participantId, action } });
  await audit(tx, u.id, action, participantId || meetingId);
}
@Controller()
export class Classroom {
  @Admin() @Post('admin/meetings/:id/mute-all') muteAll(@Me() u: Actor, @Param('id') id: string) {
    return this.group(u, id, true);
  }
  @Admin() @Post('admin/meetings/:id/unmute-all') release(@Me() u: Actor, @Param('id') id: string) {
    return this.group(u, id, false);
  }
  private async group(u: Actor, id: string, locked: boolean) {
    await db.$transaction((tx) => moderate(tx, u, id, locked ? 'mute-all' : 'unmute-all'));
    emit(locked ? 'group.muted' : 'group.unmuted', id);
  }
  @Admin() @Post('admin/participants/:id/:action') async control(
    @Me() u: Actor,
    @Param('id') id: string,
    @Param('action') action: string,
  ) {
    check(['mute', 'lock-microphone', 'release-mute', 'request-unmute', 'remove'].includes(action));
    const p = await db.meetingParticipant.findUniqueOrThrow({ where: { id } });
    await db.$transaction((tx) => moderate(tx, u, p.meetingId, action, id));
    emit(
      action === 'mute' ? 'participant.muted' : 'participant.permissions_updated',
      p.meetingId,
      p.userId,
    );
  }
  @Get('meetings/:id/participants') async people(@Me() u: Actor, @Param('id') meetingId: string) {
    await access(db, meetingId, u);
    return db.meetingParticipant.findMany({
      where: { meetingId, participantStatus: 'CONNECTED' },
      include: { userIdRef: { select: pub } },
    });
  }
  @Get('meetings/:id/messages') async history(@Me() u: Actor, @Param('id') meetingId: string) {
    await access(db, meetingId, u);
    return (
      await db.message.findMany({
        where: { meetingId, deletedAt: null },
        include: { senderIdRef: { select: pub } },
        orderBy: { createdAt: 'desc' },
        take: 200,
      })
    ).reverse();
  }
  @Post('meetings/:id/messages') send(@Me() u: Actor, @Param('id') id: string, @Body() b: Chat) {
    return this.write(u, id, b.message, false);
  }
  @Admin() @Post('admin/meetings/:id/broadcast') broadcast(
    @Me() u: Actor,
    @Param('id') id: string,
    @Body() b: Chat,
  ) {
    return this.write(u, id, b.message, true);
  }
  private async write(u: Actor, meetingId: string, message: string, broadcast: boolean) {
    await db.$transaction(async (tx) => {
      await access(tx, meetingId, u);
      await tx.message.create({
        data: { meetingId, message, senderId: u.id, messageType: broadcast ? 'ANNOUNCEMENT' : 'TEXT' },
      });
      if (broadcast) {
        await audit(tx, u.id, 'chat.broadcast', meetingId);
        for (const { userId } of await tx.joinRequest.findMany({
          where: { meetingId, status: 'APPROVED' },
        }))
          await notify(tx, 'chat.broadcast', message, meetingId, userId);
      }
    });
    emit('chat.message', meetingId);
  }
  @Admin() @Delete('messages/:id') async erase(@Me() u: Actor, @Param('id') id: string) {
    const row = await db.$transaction(async (tx) => {
      await audit(tx, u.id, 'chat.message_deleted', id);
      return tx.message.update({ where: { id }, data: { deletedAt: now(), message: '' } });
    });
    emit('chat.message_deleted', row.meetingId);
  }
  @Post('meetings/:id/reports') report(@Me() u: Actor, @Param('id') id: string, @Body() b: Report) {
    return this.alert(u, id, b);
  }
  @Post('meetings/:id/request-assistance') assist(@Me() u: Actor, @Param('id') id: string) {
    return this.alert(u, id);
  }
  private async alert(u: Actor, meetingId: string, b?: Report) {
    await db.$transaction(async (tx) => {
      const m = await access(tx, meetingId, u);
      if (b)
        check(
          await tx.meetingParticipant.count({
            where: { meetingId, id: b.reportedParticipantId, userId: { not: u.id } },
          }),
        );
      await tx.safetyReport.create({
        data: {
          meetingId,
          reportedBy: u.id,
          reportedParticipantId: b?.reportedParticipantId,
          reportType: b ? 'PARTICIPANT' : 'ASSISTANCE',
          description: b?.description || 'Administrator requested',
        },
      });
      await notify(
        tx,
        b ? 'safety_report.created' : 'assistance.requested',
        (b ? 'Safety report in ' : 'Help requested in ') + m.title,
        meetingId,
        undefined,
        true,
      );
    });
  }
  @Admin() @Get('admin/reports') reports() {
    return db.safetyReport.findMany({
      include: {
        reportedByRef: { select: pub },
        reportedParticipantIdRef: { include: { userIdRef: { select: pub } } },
        meetingIdRef: { select: { title: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }
  @Admin() @Get('admin/reports/:id') detail(@Param('id') id: string) {
    return db.safetyReport.findUniqueOrThrow({ where: { id } });
  }
  @Admin() @Patch('admin/reports/:id') async review(
    @Me() u: Actor,
    @Param('id') id: string,
    @Body() b: Review,
  ) {
    await db.$transaction(async (tx) => {
      await tx.safetyReport.update({
        where: { id },
        data: { status: b.status, reviewedBy: u.id, reviewedAt: now() },
      });
      await audit(tx, u.id, 'report.' + b.status, id);
    });
    emit('safety_report.updated', undefined, u.id);
  }
  @Get('notifications') notes(@Me() u: Actor) {
    return db.notification.findMany({
      where: { userId: u.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }
  @Patch('notifications/read-all') readAll(@Me() u: Actor) {
    return this.read(u);
  }
  @Patch('notifications/:id/read') async read(@Me() u: Actor, @Param('id') id?: string) {
    await db.notification.updateMany({
      where: { id, userId: u.id, readAt: null },
      data: { readAt: now() },
    });
    emit('notification.read', undefined, u.id);
  }
  @Admin() @Get('admin/activity') activity() {
    return db.auditLog.findMany({
      include: { actorIdRef: { select: pub } },
      orderBy: { createdAt: 'desc' },
      take: 250,
    });
  }
  @Admin() @Get('admin/history') previous() {
    return db.meeting.findMany({
      where: { status: 'ENDED' },
      orderBy: { actualEndTime: 'desc' },
      take: 200,
    });
  }
}
