import { Controller, Get, Post, Patch, Delete, Param, Body, Query } from '@nestjs/common';
import {
  IsString,
  IsIn,
  IsInt,
  IsBoolean,
  IsOptional,
  Min,
  Max,
  Length,
  IsISO8601,
  Matches,
  MaxLength,
} from 'class-validator';
import { PartialType } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import {
  Actor,
  Admin,
  allow,
  audit,
  check,
  db,
  emit,
  env,
  Me,
  meeting,
  minutes,
  notify,
  now,
  Tx,
} from '../common/core';
import { occurrences, expired, windowState } from './rules';
import { validImage } from '../storage/images';
import { closeConnections, dropAccess } from '../livekit/media';
import type { Meeting } from '@prisma/client';

class Group {
  @Length(1, 80) @Matches(/\S/) name!: string;
  @Length(1, 80) category!: string;
  @Length(1, 2000) description!: string;
  @Length(1, 1000) introduction!: string;
  @IsOptional() @IsString() coverImageKey?: string;
  @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?: string;
}
class GroupEdit extends PartialType(Group) {}
class Lesson {
  @Length(1, 128) title!: string;
  @IsOptional() @MaxLength(2000) description?: string;
  @IsISO8601() @Matches(/(Z|[+-]\d\d:\d\d)$/) startTime!: string;
  @IsISO8601() @Matches(/(Z|[+-]\d\d:\d\d)$/) endTime!: string;
  @IsOptional() @IsInt() @Min(1) @Max(1000) capacity?: number;
  @IsOptional() @IsBoolean() independentPracticeEnabled?: boolean;
}
class Schedule extends Lesson {
  @IsString() groupId!: string;
}
class Series extends Schedule {
  @IsInt() @Min(2) @Max(52) weeks!: number;
}
class LessonEdit extends PartialType(Lesson) {}
class Extension {
  @IsInt() @Min(1) @Max(480) minutes!: number;
}
class Cancel {
  @IsOptional() @MaxLength(500) reason?: string;
}
const openWindow = Number(env.ADMISSION_WINDOW_MINUTES || 15);
export const past = (m: Meeting) =>
  expired(+m.endTime, Date.now(), Number(env.MEETING_GRACE_PERIOD_MINUTES || 15));
const current = ['ACTIVE', 'OPEN', 'UPCOMING'];
function times(startTime: Date, endTime: Date) {
  check(+startTime < +endTime && endTime > now(), 'Check the lesson times');
  return {
    startTime,
    endTime,
    admissionOpensAt: new Date(+startTime - minutes(openWindow)),
    status: windowState(+startTime, Date.now(), openWindow),
  };
}
export async function finish(tx: Tx, m: Meeting, actorId: string | null, cancel?: Cancel) {
  check(
    current.includes(m.status) && (!cancel || m.status !== 'ACTIVE'),
    'Meeting cannot be closed this way',
  );
  const event = cancel ? 'meeting.cancelled' : 'meeting.ended';
  const meetingId = m.id;
  await tx.meeting.update({
    where: { id: m.id },
    data: cancel
      ? { status: 'CANCELLED', cancelledAt: now(), cancellationReason: cancel.reason }
      : { status: 'ENDED', actualEndTime: now() },
  });
  await tx.joinRequest.updateMany({ where: { meetingId }, data: { status: 'EXPIRED' } });
  await closeConnections(tx, meetingId, undefined, 'Meeting closed');
  await tx.teachingSession.deleteMany({ where: { meetingId } });
  await tx.mediaLease.deleteMany({ where: { meetingId } });
  if (m.status === 'ACTIVE')
    await tx.job.create({ data: { kind: 'close', payload: { room: m.roomName } } });
  await audit(tx, actorId, event, m.id);
  await notify(
    tx,
    event,
    m.title + (cancel ? ' was cancelled' : ' ended'),
    m.id,
    undefined,
    false,
    !!cancel,
  );
  await tx.job.create({
    data: { kind: 'event', payload: { event: 'join_request.expired', meetingId } },
  });
}
export async function transition(
  id: string,
  action: string,
  actorId: string | null,
  extra?: Extension | Cancel,
) {
  return db.$transaction(async (tx) => {
    const m = await meeting(tx, id, true);
    if (!actorId && action === 'end') check(past(m), 'Lesson was extended');
    if (action === 'end' || action === 'cancel')
      return finish(tx, m, actorId, action === 'cancel' ? (extra as Cancel) : undefined);
    check(current.includes(m.status) && !past(m), 'This meeting has closed');
    let event: string;
    if (action === 'start') {
      check(m.status !== 'ACTIVE');
      await tx.meeting.update({ where: { id }, data: { status: 'ACTIVE', actualStartTime: now() } });
      event = 'meeting.started';
    } else if (action === 'open') {
      check(m.status === 'UPCOMING' && m.admissionOpensAt <= now(), 'Admission is not open yet');
      await tx.meeting.update({ where: { id }, data: { status: 'OPEN' } });
      event = 'meeting.opened';
    } else {
      check(action === 'extend' && m.status === 'ACTIVE');
      await tx.meeting.update({
        where: { id },
        data: { endTime: new Date(+m.endTime + minutes((extra as Extension).minutes)) },
      });
      event = 'meeting.extended';
    }
    await audit(tx, actorId, event, id);
    await notify(
      tx,
      event,
      m.title +
        (action === 'open'
          ? ' starts soon. Admission is open.'
          : action === 'start'
            ? ' has started'
            : ' was extended'),
      id,
      undefined,
      false,
      action === 'open',
    );
  });
}
async function schedule(u: Actor, b: Schedule, weeks = 1) {
  return db.$transaction(
    async (tx) => {
      const { groupId, title, description, capacity, independentPracticeEnabled } = b;
      await lockGroup(tx, groupId);
      check(Date.parse(b.startTime) < Date.parse(b.endTime), 'End must follow start');
      const seriesId =
        weeks > 1
          ? (await tx.meetingSeries.create({ data: { groupId, weeks, createdBy: u.id } })).id
          : null;
      const result = [];
      for (const slot of occurrences(Date.parse(b.startTime), Date.parse(b.endTime), weeks)) {
        const m = await tx.meeting.create({
          data: {
            groupId,
            seriesId,
            title,
            description,
            capacity,
            independentPracticeEnabled,
            ...times(slot.startTime, slot.endTime),
            createdBy: u.id,
            roomName: randomUUID(),
            timezone: env.DEFAULT_TIMEZONE || 'Africa/Nairobi',
          },
        });
        result.push(m);
        await audit(tx, u.id, 'meeting.scheduled', m.id);
      }
      await notify(
        tx,
        'meeting.scheduled',
        title + ' scheduled' + (weeks > 1 ? ' for ' + weeks + ' weeks' : ''),
        result[0].id,
      );
      if (result[0].status === 'OPEN')
        await notify(
          tx,
          'meeting.opened',
          title + ' starts soon. Admission is open.',
          result[0].id,
          undefined,
          false,
          true,
        );
      return result;
    },
    { timeout: 30000 },
  );
}
async function lockGroup(tx: Tx, id: string) {
  await tx.$executeRaw`SELECT id FROM "MusicGroup" WHERE id=${id} FOR UPDATE`;
  check(await tx.musicGroup.count({ where: { id, status: 'ACTIVE' } }), 'Group unavailable');
}
async function edit(tx: Tx, u: Actor, id: string, b: LessonEdit, offset = 0) {
  const m = await meeting(tx, id, true);
  check(current.includes(m.status) && !past(m));
  if (m.status === 'ACTIVE') check(!b.startTime && !b.endTime, 'Use extend for active lessons');
  if (b.capacity)
    check(
      b.capacity >= (await tx.joinRequest.count({ where: { meetingId: id, status: 'APPROVED' } })),
      'Capacity below reservations',
    );
  const start = b.startTime ? new Date(Date.parse(b.startTime) + offset) : m.startTime;
  const end = b.endTime ? new Date(Date.parse(b.endTime) + offset) : m.endTime;
  const { startTime, endTime, ...rest } = b;
  const result = await tx.meeting.update({
    where: { id },
    data: { ...rest, ...(startTime || endTime ? times(start, end) : {}) },
  });
  if (result.status === 'UPCOMING' && m.status === 'OPEN')
    await tx.joinRequest.updateMany({
      where: { meetingId: id, status: { in: ['APPROVED', 'PENDING'] } },
      data: { status: 'CANCELLED', cancelledAt: now() },
    });
  if (
    result.status === 'ACTIVE' &&
    !result.independentPracticeEnabled &&
    !(await tx.teachingSession.count({ where: { meetingId: id } }))
  ) {
    for (const lease of await tx.mediaLease.findMany({
      where: { meetingId: id, userIdRef: { role: 'STUDENT' } },
    }))
      await dropAccess(tx, lease.userId, id);
  }
  await audit(tx, u.id, 'meeting.updated', id);
  await notify(tx, 'meeting.updated', result.title + ' was updated', id);
  return result;
}
function visible(u: Actor) {
  return u.role === 'ADMIN' ? {} : { status: 'ACTIVE' };
}
async function list(u: Actor, groupId?: string, id?: string) {
  const rows = await db.meeting.findMany({
    where: { groupId, id, groupIdRef: visible(u), ...(!id ? { status: { in: current } } : {}) },
    orderBy: { startTime: 'asc' },
    include: {
      viaJoinRequest_meetingId: {
        where: u.role === 'ADMIN' ? {} : { userId: u.id },
        select: { id: true, status: true },
      },
      viaMeetingParticipant_meetingId: {
        where: { participantStatus: 'CONNECTED' },
        select: { userIdRef: { select: { role: true, fullName: true } } },
      },
      viaSafetyReport_meetingId: {
        where: { status: 'OPEN', ...(u.role === 'ADMIN' ? {} : { reportedBy: u.id }) },
        select: { id: true },
      },
    },
  });
  return rows.map(
    ({
      viaJoinRequest_meetingId: requests,
      viaMeetingParticipant_meetingId: people,
      viaSafetyReport_meetingId: reports,
      ...m
    }) => ({
      ...m,
      request: u.role === 'STUDENT' ? requests[0] : undefined,
      pending: requests.filter((r) => r.status === 'PENDING').length,
      participants: people.length,
      teachers: people.filter((p) => p.userIdRef.role === 'ADMIN').map((p) => p.userIdRef.fullName),
      alerts: reports.length,
    }),
  );
}
@Controller()
export class Lessons {
  @Get('groups') groups(@Me() u: Actor, @Query('q') q?: string, @Query('category') category?: string) {
    check((!q || typeof q === 'string') && (!category || typeof category === 'string'));
    return db.musicGroup.findMany({
      where: { deletedAt: null, ...visible(u), category, name: { contains: q, mode: 'insensitive' } },
      orderBy: { createdAt: 'asc' },
    });
  }
  @Get('groups/:id') group(@Me() u: Actor, @Param('id') id: string) {
    return db.musicGroup.findFirstOrThrow({ where: { id, deletedAt: null, ...visible(u) } });
  }
  @Admin() @Post('groups') async create(@Me() u: Actor, @Body() b: Group) {
    if (b.coverImageKey) await validImage(u, b.coverImageKey);
    const group = await db.$transaction(async (tx) => {
      const g = await tx.musicGroup.create({ data: { ...b, createdBy: u.id } });
      await audit(tx, u.id, 'group.created', g.id);
      return g;
    });
    emit('group.created');
    return group;
  }
  @Admin() @Patch('groups/:id') update(@Me() u: Actor, @Param('id') id: string, @Body() b: GroupEdit) {
    return this.change(u, id, b);
  }
  @Admin() @Delete('groups/:id') archive(@Me() u: Actor, @Param('id') id: string) {
    return this.change(u, id, { status: 'INACTIVE' }, true);
  }
  private async change(u: Actor, id: string, b: GroupEdit, archive = false) {
    if (b.coverImageKey) await validImage(u, b.coverImageKey);
    const action = b.status === 'INACTIVE' ? 'group.deactivated' : 'group.updated';
    const row = await db.$transaction(async (tx) => {
      const g = await tx.musicGroup.update({
        where: { id, deletedAt: null },
        data: { ...b, ...(archive ? { deletedAt: now(), status: 'ARCHIVED' } : {}) },
      });
      if (g.status !== 'ACTIVE')
        check(
          !(await tx.meeting.count({ where: { groupId: id, status: { in: current } } })),
          'Close or cancel lessons first',
        );
      await audit(tx, u.id, archive ? 'group.archived' : action, id);
      return g;
    });
    emit(action);
    return row;
  }
  @Get('groups/:id/meetings') forGroup(@Me() u: Actor, @Param('id') id: string) {
    return list(u, id);
  }
  @Get('meetings') all(@Me() u: Actor) {
    return list(u);
  }
  @Get('meetings/:id') async one(@Me() u: Actor, @Param('id') id: string) {
    return (await list(u, undefined, id))[0];
  }
  @Admin() @Post('meetings') async createLesson(@Me() u: Actor, @Body() b: Schedule) {
    return (await schedule(u, b))[0];
  }
  @Admin() @Patch('meetings/:id') updateLesson(
    @Me() u: Actor,
    @Param('id') id: string,
    @Body() b: LessonEdit,
  ) {
    return db.$transaction((tx) => edit(tx, u, id, b));
  }
  @Admin() @Post('admin/meeting-series') series(@Me() u: Actor, @Body() b: Series) {
    return schedule(u, b, b.weeks);
  }
  @Admin() @Patch('admin/meeting-series/:id') updateSeries(
    @Me() u: Actor,
    @Param('id') seriesId: string,
    @Body() b: LessonEdit,
  ) {
    return db.$transaction(
      async (tx) => {
        const rows = await tx.meeting.findMany({
          where: { seriesId, status: 'UPCOMING' },
          orderBy: { startTime: 'asc' },
        });
        check(rows.length);
        for (let i = 0; i < rows.length; i++) await edit(tx, u, rows[i].id, b, 604800000 * i);
      },
      { timeout: 30000 },
    );
  }
  @Admin() @Post('meetings/:id/cancel') cancel(
    @Me() u: Actor,
    @Param('id') id: string,
    @Body() b: Cancel,
  ) {
    return transition(id, 'cancel', u.id, b || {});
  }
  @Admin() @Post('admin/meetings/:id/open') open(@Me() u: Actor, @Param('id') id: string) {
    return transition(id, 'open', u.id);
  }
  @Admin() @Post('admin/meetings/:id/start') start(@Me() u: Actor, @Param('id') id: string) {
    return transition(id, 'start', u.id);
  }
  @Admin() @Post('admin/meetings/:id/end') end(@Me() u: Actor, @Param('id') id: string) {
    return transition(id, 'end', u.id);
  }
  @Admin() @Post('admin/meetings/:id/extend') extend(
    @Me() u: Actor,
    @Param('id') id: string,
    @Body() b: Extension,
  ) {
    return transition(id, 'extend', u.id, b);
  }
  @Admin() @Get('admin/dashboard') async dashboard(@Me() u: Actor) {
    const [groups, meetings, students] = await Promise.all([
      this.groups(u),
      list(u),
      db.user.count({ where: { role: 'STUDENT', accountStatus: 'ACTIVE' } }),
    ]);
    return { groups, meetings, students, serverTime: now() };
  }
}
