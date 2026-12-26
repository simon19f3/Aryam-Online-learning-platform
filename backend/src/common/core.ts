import { eligibleUnderPolicy } from './eligibility';
import 'dotenv/config';
import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaClient, Prisma, User } from '@prisma/client';
import { randomBytes, createHash } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { Server, Socket } from 'socket.io';
import { WebSocketGateway, SubscribeMessage } from '@nestjs/websockets';
import { Reflector } from '@nestjs/core';
import pino from 'pino';

export const db = new PrismaClient();
export type Tx = Prisma.TransactionClient;
export const env = process.env;
export const prod = env.NODE_ENV === 'production';
export const origin = env.FRONTEND_URL || 'http://localhost:3000';
export const log = pino({
  level: env.LOG_LEVEL || 'info',
  redact: ['password', 'authorization', 'token', 'email', 'cookie'],
});
export const random = () => randomBytes(32).toString('hex');
export const digest = (s: string) => createHash('sha256').update(s).digest('hex');
export const now = () => new Date();
export const minutes = (n: number) => 60000 * n;
export const pub = { id: true, fullName: true, role: true, profileImageKey: true } as const;
export const profile = {
  ...pub,
  email: true,
  accountStatus: true,
  ageCategory: true,
  emailVerifiedAt: true,
};
export function check(v: unknown, message = 'Invalid request'): asserts v {
  if (!v) throw new BadRequestException(message);
}
export function allow(v: unknown, message = 'Access denied'): asserts v {
  if (!v) throw new ForbiddenException(message);
}
export const Guest = () => SetMetadata('guest', true);
export const Admin = () => SetMetadata('admin', true);
export type Actor = User & { sessionId: string };
export const Me = createParamDecorator(
  (_: unknown, c: ExecutionContext): Actor => c.switchToHttp().getRequest().user,
);
export async function eligible(tx: Tx, user: User) {
  return eligibleUnderPolicy(user, env.MINOR_POLICY_VERSION, (studentId) =>
    tx.consentRecord.findFirst({
      where: { studentId },
      orderBy: [{ createdAt: 'desc' }, { revokedAt: 'asc' }],
    }),
  );
}
async function authenticate(token: string): Promise<Actor> {
  let payload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET!, { algorithms: ['HS256'] }) as jwt.JwtPayload;
  } catch {
    throw new UnauthorizedException();
  }
  if (!payload.sid || !payload.sub) throw new UnauthorizedException();
  const s = await db.userSession.findUnique({
    where: { id: payload.sid },
    include: { userIdRef: true },
  });
  if (
    !s ||
    s.userId !== payload.sub ||
    s.revokedAt ||
    s.expiresAt <= now() ||
    !(await eligible(db, s.userIdRef))
  )
    throw new UnauthorizedException();
  return { ...s.userIdRef, sessionId: s.id };
}
const reflector = new Reflector();
const limits = new Map<string, number>();
let minute = 0;
export const guard = {
  async canActivate(ctx: ExecutionContext) {
    if (ctx.getType() !== 'http') return true;
    const req = ctx.switchToHttp().getRequest();
    if (req.path.toLowerCase().includes('/auth/')) {
      const bucket = Math.floor(Date.now() / 60000);
      if (bucket !== minute) {
        limits.clear();
        minute = bucket;
      }
      const key = req.ip + req.route.path;
      limits.set(key, (limits.get(key) || 0) + 1);
      if (limits.get(key)! > 20) throw new HttpException('Try again in one minute', 429);
    }
    const meta = [ctx.getHandler(), ctx.getClass()];
    if (reflector.getAllAndOverride('guest', meta)) return true;
    req.user = await authenticate(req.headers.authorization?.replace(/^Bearer /, ''));
    if (reflector.getAllAndOverride('admin', meta)) allow(req.user.role === 'ADMIN');
    return true;
  },
};
export const audit = (tx: Tx, actorId: string | null, action: string, target: string) =>
  tx.auditLog.create({ data: { actorId, action, target } });
export async function lock(tx: Tx, key: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
}
export async function meeting(tx: Tx, id: string, write = false) {
  if (write) await lock(tx, 'meeting:' + id);
  const m = await tx.meeting.findUnique({ where: { id } });
  if (!m) throw new NotFoundException();
  return m;
}
export async function access(tx: Tx, id: string, u: Actor) {
  const m = await meeting(tx, id);
  allow(m.status === 'ACTIVE');
  if (u.role !== 'ADMIN') {
    const lease = await tx.mediaLease.findUnique({ where: { userId: u.id } });
    const p = await tx.meetingParticipant.findUnique({
      where: { userId_meetingId: { userId: u.id, meetingId: id } },
    });
    allow(
      lease?.meetingId === id &&
        lease.sessionId === u.sessionId &&
        p?.participantStatus === 'CONNECTED',
    );
    allow(await tx.joinRequest.count({ where: { userId: u.id, meetingId: id, status: 'APPROVED' } }));
    if (!m.independentPracticeEnabled)
      allow(await tx.teachingSession.count({ where: { meetingId: id } }));
  }
  return m;
}
let io: Server | undefined;
export function emit(event: string, meetingId?: string, userId?: string) {
  const targets = ['admin:dashboard'];
  if (userId) targets.push('user:' + userId);
  else if (meetingId) targets.push('meeting:' + meetingId);
  else {
    io?.emit(event, {});
    return;
  }
  io?.to(targets).emit(event, { meetingId });
}
export function evict(userId: string, meetingId?: string) {
  const channel = io?.in('user:' + userId);
  if (meetingId) channel?.socketsLeave('meeting:' + meetingId);
  else channel?.disconnectSockets(true);
}
export async function notify(
  tx: Tx,
  event: string,
  text: string,
  meetingId?: string,
  userId?: string,
  admins = false,
  email = false,
) {
  const users = await tx.user.findMany({
    where: {
      accountStatus: 'ACTIVE',
      ...(admins ? { role: 'ADMIN' } : userId ? { id: userId } : { emailVerifiedAt: { not: null } }),
    },
    select: { id: true, email: true },
  });
  if (!users.length) return;
  await tx.notification.createMany({
    data: users.map((u) => ({ userId: u.id, event, text, meetingId })),
  });
  if (email)
    await tx.job.createMany({
      data: users.map((u) => ({ kind: 'mail', payload: { to: u.email, text } })),
    });
  await tx.job.create({
    data: {
      kind: 'event',
      payload: { event, meetingId: meetingId || '', userId: userId || '', admins },
    },
  });
}
@WebSocketGateway({ cors: { origin, credentials: true }, maxHttpBufferSize: 8192 })
export class Gateway {
  afterInit(server: Server) {
    io = server;
    server.use(async (socket, next) => {
      try {
        socket.data.user = await authenticate(socket.handshake.auth.token);
        next();
      } catch {
        next(new Error('Unauthorized'));
      }
    });
  }
  handleConnection(s: Socket) {
    const u: Actor = s.data.user;
    s.join('user:' + u.id);
    if (u.role === 'ADMIN') s.join('admin:dashboard');
    const expiry = (jwt.decode(s.handshake.auth.token) as jwt.JwtPayload).exp!;
    const timer = setTimeout(() => s.disconnect(true), expiry * 1000 - Date.now());
    s.once('disconnect', () => clearTimeout(timer));
  }
  @SubscribeMessage('subscribe')
  async subscribe(s: Socket, id: string) {
    try {
      if (typeof id !== 'string' || id.length > 64) return false;
      const user = await authenticate(s.handshake.auth.token);
      await access(db, id, user);
      for (const room of s.rooms) if (room.startsWith('meeting:')) await s.leave(room);
      await s.join('meeting:' + id);
      return true;
    } catch {
      return false;
    }
  }
}
export function publishNotification(event: string, meetingId: string, userId: string, admins: boolean) {
  for (const name of [event, 'notification.created', 'dashboard.statistics_updated']) {
    if (name === 'dashboard.statistics_updated' && event.startsWith('participant.')) {
      io?.emit(name, {});
      continue;
    }
    if (admins) io?.to('admin:dashboard').emit(name, { meetingId });
    else if (userId) emit(name, meetingId, userId);
    else io?.emit(name, { meetingId });
  }
}
