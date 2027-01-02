import { Injectable } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { db, env, log, minutes, now, publishNotification } from '../common/core';
import { mediaJob, reconcile } from '../livekit/media';
import { past, transition } from '../meetings/lessons';
import { cleanImages } from '../storage/images';
import { createMailer } from './mail';
import type { Job } from '@prisma/client';

@Injectable()
export class Tasks {
  private busy = new Set<string>();
  private readonly sendMail = createMailer(env);

  private async perform(job: Job) {
    const p = job.payload as Record<string, string>;
    if (job.kind === 'event') publishNotification(p.event, p.meetingId, p.userId, Boolean(p.admins));
    else if (job.kind === 'mail') await this.sendMail(job.id, p.to, p.text);
    else await mediaJob(job.kind, p.room, p.userId, p.meetingId);
  }

  private async flush(channel: string) {
    if (this.busy.has(channel)) return;
    this.busy.add(channel);
    try {
      const jobs = await db.job.findMany({
        where: {
          dueAt: { lte: now() },
          kind: channel === 'media' ? { notIn: ['mail', 'event'] } : channel,
        },
        orderBy: { dueAt: 'asc' },
        take: 50,
      });
      for (let i = 0; i < jobs.length; i += 5)
        await Promise.all(
          jobs.slice(i, i + 5).map(async (job) => {
            // SMTP has no idempotency key. Claim each message before delivery
            // so overlapping containers during a rolling update cannot both send it.
            if (job.kind === 'mail') {
              const claim = await db.job.updateMany({
                where: { id: job.id, dueAt: job.dueAt },
                data: { dueAt: new Date(Date.now() + minutes(2)) },
              });
              if (!claim.count) return;
            }
            try {
              await this.perform(job);
              await db.job.delete({ where: { id: job.id } });
            } catch {
              log.warn({ job: job.id, kind: job.kind }, 'Retrying external operation');
              await db.job.update({
                where: { id: job.id },
                data: {
                  attempts: { increment: 1 },
                  dueAt: new Date(Date.now() + 1000 * Math.min(300, 2 ** job.attempts)),
                },
              });
            }
          }),
        );
    } finally {
      this.busy.delete(channel);
    }
  }
  @Interval(500) events() {
    return this.flush('event');
  }
  @Interval(500) media() {
    return this.flush('media');
  }
  @Interval(2000) mail() {
    return this.flush('mail');
  }
  @Interval(5000) async schedule() {
    const rows = await db.meeting.findMany({
      where: {
        OR: [
          { status: 'UPCOMING', admissionOpensAt: { lte: now() } },
          { status: { in: ['OPEN', 'ACTIVE'] }, endTime: { lte: now() } },
        ],
      },
    });
    for (const m of rows) {
      const action = past(m) ? 'end' : m.status === 'UPCOMING' ? 'open' : null;
      if (action)
        await transition(m.id, action, null).catch(() =>
          log.warn({ meeting: m.id }, 'Schedule transition deferred'),
        );
    }
  }
  @Interval(10000) async sync() {
    if (this.busy.has('sync')) return;
    this.busy.add('sync');
    try {
      await reconcile();
    } catch {
      log.warn('Media reconciliation deferred');
    } finally {
      this.busy.delete('sync');
    }
  }
  @Interval(3600000) async clean() {
    const expired = { expiresAt: { lt: now() } };
    await db.passwordResetToken.deleteMany({ where: expired });
    await db.emailVerificationToken.deleteMany({ where: expired });
    await db.userSession.deleteMany({ where: { ...expired, viaMediaLease_sessionId: { none: {} } } });
    await db.message.deleteMany({
      where: {
        createdAt: { lt: new Date(Date.now() - minutes(Number(env.CHAT_RETENTION_DAYS || 90) * 1440)) },
      },
    });
    await cleanImages();
  }
}
