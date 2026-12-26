import {
  Body,
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Req,
  Res,
  UnauthorizedException,
  Delete,
} from '@nestjs/common';
import {
  IsString,
  IsEmail,
  IsIn,
  IsOptional,
  IsBoolean,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';
import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { argon2id, hash, verify } from 'argon2';
import {
  Actor,
  Admin,
  allow,
  audit,
  check,
  db,
  digest,
  eligible,
  env,
  evict,
  Guest,
  lock,
  Me,
  minutes,
  now,
  origin,
  prod,
  profile,
  random,
  Tx,
} from '../common/core';
import { dropAccess } from '../livekit/media';
import { validImage } from '../storage/images';

class Email {
  @IsEmail() @MaxLength(254) email!: string;
}
class Login extends Email {
  @Length(1, 256) password!: string;
}
class Name {
  @Length(2, 80) @Matches(/\S/) fullName!: string;
}
class Password {
  @Length(12, 256) password!: string;
}
class Register extends Password {
  @IsEmail() @MaxLength(254) email!: string;
  @Length(2, 80) @Matches(/\S/) fullName!: string;
  @IsIn(['MINOR', 'ADULT']) ageCategory!: string;
}
class Edit extends Name {
  @IsOptional() @IsString() profileImageKey?: string;
}
class Change extends Password {
  @Length(1, 256) currentPassword!: string;
}
class Preferences {
  @IsBoolean() silent!: boolean;
  @IsBoolean() music!: boolean;
  @IsBoolean() echo!: boolean;
}
class Token {
  @Length(64, 64) token!: string;
}
class Reset extends Token {
  @Length(12, 256) password!: string;
}
class Consent {
  @IsIn(['VERIFIED', 'REVOKED']) status!: string;
  @Length(1, 80) policyVersion!: string;
}
const normalized = (e: string) => e.trim().toLowerCase();
const passwordHash = (s: string) => hash(s, { type: argon2id });
const cookie = 'aryam_session';
const ttl = (value: string, unit: string) => {
  check(new RegExp('^[1-9][0-9]*' + unit + '$').test(value));
  return parseInt(value);
};
const lifetime = () => minutes(ttl(env.REFRESH_TOKEN_TTL || '7d', 'd') * 1440);
function cookieHash(req: Request) {
  allow(req.headers.origin === origin && req.headers['x-aryam'] === '1');
  return digest(
    req.headers.cookie
      ?.split(/; */)
      .find((v) => v.startsWith(cookie + '='))
      ?.slice(cookie.length + 1) || '',
  );
}
async function issue(res: Response, userId: string, sessionId?: string, previous?: string) {
  const secret = random(),
    expiresAt = new Date(Date.now() + lifetime());
  let sid = sessionId;
  if (sid) {
    const changed = await db.userSession.updateMany({
      where: { id: sid, digest: previous, revokedAt: null, expiresAt: { gt: now() } },
      data: { digest: digest(secret), expiresAt },
    });
    if (!changed.count) throw new UnauthorizedException();
  } else {
    sid = (await db.userSession.create({ data: { userId, digest: digest(secret), expiresAt } })).id;
  }
  res.cookie(cookie, secret, {
    httpOnly: true,
    sameSite: 'strict',
    secure: prod,
    path: '/api/v1/auth',
    expires: expiresAt,
  });
  return {
    accessToken: jwt.sign({ sid }, env.JWT_SECRET!, {
      subject: userId,
      expiresIn: ttl(env.ACCESS_TOKEN_TTL || '15m', 'm') * 60,
    }),
  };
}
async function link(tx: Tx, email: string, reset: boolean) {
  const u = await tx.user.findUnique({ where: { email: normalized(email) } });
  if (!u || u.accountStatus !== 'ACTIVE' || Boolean(u.emailVerifiedAt) !== reset) return;
  const token = random(),
    data = {
      userId: u.id,
      digest: digest(token),
      expiresAt: new Date(Date.now() + minutes(reset ? 30 : 1440)),
    };
  if (reset) await tx.passwordResetToken.create({ data });
  else await tx.emailVerificationToken.create({ data });
  const action = reset ? 'reset-password' : 'verify-email';
  const text =
    (reset ? 'Reset your password' : 'Verify your email') +
    ' at ' +
    origin +
    '/' +
    action +
    '#' +
    token;
  await tx.job.create({ data: { kind: 'mail', payload: { to: u.email, text } } });
}
async function revoke(tx: Tx, id: string) {
  await tx.userSession.updateMany({
    where: { userId: id, revokedAt: null },
    data: { revokedAt: now() },
  });
  await dropAccess(tx, id);
  evict(id);
}
async function changePassword(tx: Tx, id: string, passwordHash: string) {
  const u = await tx.user.update({ where: { id }, data: { passwordHash } });
  await tx.passwordResetToken.deleteMany({ where: { userId: id } });
  await revoke(tx, id);
  await tx.job.create({
    data: {
      kind: 'mail',
      payload: {
        to: u.email,
        text: 'Your Aryam password has changed. Contact the school if you did not make this change.',
      },
    },
  });
}
@Controller('auth')
export class Auth {
  @Guest() @Post('register') async register(@Body() b: Register) {
    const email = normalized(b.email),
      encoded = await passwordHash(b.password);
    await db.$transaction(async (tx) => {
      const inserted = await tx.user.createMany({
        data: [
          { email, fullName: b.fullName.trim(), passwordHash: encoded, ageCategory: b.ageCategory },
        ],
        skipDuplicates: true,
      });
      if (inserted.count) await link(tx, email, false);
    });
    return { ok: true };
  }
  @Guest() @Post('login') async login(@Body() b: Login, @Res({ passthrough: true }) res: Response) {
    const u = await db.user.findUnique({ where: { email: normalized(b.email) } });
    if (!u || u.accountStatus !== 'ACTIVE' || !(await verify(u.passwordHash, b.password)))
      throw new UnauthorizedException('Check your email and password');
    allow(u.emailVerifiedAt, 'Verify your email before signing in');
    allow(await eligible(db, u), 'Guardian authorization is pending. Contact the school.');
    await db.user.update({ where: { id: u.id }, data: { lastLoginAt: now() } });
    return issue(res, u.id);
  }
  @Guest() @Post('refresh') async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const hash = cookieHash(req);
    const s = await db.userSession.findUnique({
      where: { digest: hash },
      include: { userIdRef: true },
    });
    if (!s || s.revokedAt || s.expiresAt <= now() || !(await eligible(db, s.userIdRef)))
      throw new UnauthorizedException();
    return issue(res, s.userId, s.id, hash);
  }
  @Guest() @Post('logout') async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const hash = cookieHash(req);
    await db.$transaction(async (tx) => {
      const s = await tx.userSession.findUnique({ where: { digest: hash } });
      if (s) {
        await tx.userSession.update({ where: { id: s.id }, data: { revokedAt: now() } });
        await dropAccess(tx, s.userId, undefined, s.id);
        evict(s.userId);
      }
    });
    res.clearCookie(cookie, { path: '/api/v1/auth' });
  }
  @Post('logout-all') all(@Me() u: Actor) {
    return db.$transaction((tx) => revoke(tx, u.id));
  }
  @Guest() @Post('forgot-password') forgot(@Body() b: Email) {
    return db.$transaction((tx) => link(tx, b.email, true));
  }
  @Guest() @Post('resend-verification') resend(@Body() b: Email) {
    return db.$transaction((tx) => link(tx, b.email, false));
  }
  @Guest() @Post('verify-email') verify(@Body() b: Token) {
    return db.$transaction(async (tx) => {
      const t = await tx.emailVerificationToken.findUnique({ where: { digest: digest(b.token) } });
      check(t && t.expiresAt > now(), 'Verification link is invalid or expired');
      await tx.emailVerificationToken.delete({ where: { id: t.id } });
      await tx.user.update({ where: { id: t.userId }, data: { emailVerifiedAt: now() } });
      await tx.emailVerificationToken.deleteMany({ where: { userId: t.userId } });
    });
  }
  @Guest() @Post('reset-password') async reset(@Body() b: Reset) {
    const encoded = await passwordHash(b.password);
    return db.$transaction(async (tx) => {
      const t = await tx.passwordResetToken.findUnique({ where: { digest: digest(b.token) } });
      check(t && t.expiresAt > now(), 'Reset link is invalid or expired');
      await lock(tx, t.userId);
      await tx.passwordResetToken.delete({ where: { id: t.id } });
      await changePassword(tx, t.userId, encoded);
    });
  }
}
@Controller('users/me')
export class Profile {
  @Get() me(@Me() u: Actor) {
    return db.user.findUnique({ where: { id: u.id }, select: profile });
  }
  @Patch() async update(@Me() u: Actor, @Body() b: Edit) {
    if (b.profileImageKey) await validImage(u, b.profileImageKey);
    return db.user.update({
      where: { id: u.id },
      data: { fullName: b.fullName, profileImageKey: b.profileImageKey },
      select: profile,
    });
  }
  @Patch('password') async password(@Me() u: Actor, @Body() b: Change) {
    allow(await verify(u.passwordHash, b.currentPassword), 'Incorrect password');
    const encoded = await passwordHash(b.password);
    return db.$transaction((tx) => changePassword(tx, u.id, encoded));
  }
  @Get('preferences') prefs(@Me() u: Actor) {
    return db.userPreference.upsert({ where: { userId: u.id }, create: { userId: u.id }, update: {} });
  }
  @Patch('preferences') updatePrefs(@Me() u: Actor, @Body() b: Preferences) {
    return db.userPreference.upsert({
      where: { userId: u.id },
      create: { userId: u.id, ...b },
      update: { ...b },
    });
  }
}
async function student(id: string) {
  return db.user.findFirstOrThrow({ where: { id, role: 'STUDENT' }, select: profile });
}
@Admin()
@Controller('admin/students')
export class Students {
  @Get() list() {
    return db.user.findMany({
      where: { role: 'STUDENT', accountStatus: { not: 'DELETED' } },
      select: profile,
      orderBy: { fullName: 'asc' },
    });
  }
  @Get(':id') get(@Param('id') id: string) {
    return student(id);
  }
  @Patch(':id') async edit(@Me() u: Actor, @Param('id') id: string, @Body() b: Name) {
    await student(id);
    await db.$transaction([
      db.user.update({ where: { id }, data: { fullName: b.fullName } }),
      db.auditLog.create({ data: { actorId: u.id, action: 'student.edit', target: id } }),
    ]);
  }
  @Post(':id/suspend') suspend(@Me() u: Actor, @Param('id') id: string) {
    return this.status(u, id, 'SUSPENDED');
  }
  @Post(':id/reactivate') reactivate(@Me() u: Actor, @Param('id') id: string) {
    return this.status(u, id, 'ACTIVE');
  }
  @Delete(':id') remove(@Me() u: Actor, @Param('id') id: string) {
    return this.status(u, id, 'DELETED');
  }
  private async status(u: Actor, id: string, status: string) {
    const s = await student(id);
    check(s.accountStatus !== 'DELETED');
    await db.$transaction(async (tx) => {
      const deleted = status === 'DELETED';
      await tx.user.update({
        where: { id },
        data: {
          accountStatus: status,
          disabledAt: status === 'ACTIVE' ? null : now(),
          ...(deleted
            ? {
                email: id + '@deleted.invalid',
                passwordHash: '',
                fullName: 'Former student',
                profileImageKey: null,
              }
            : {}),
        },
      });
      if (status !== 'ACTIVE') {
        await revoke(tx, id);
        await tx.joinRequest.updateMany({
          where: { userId: id, status: { in: ['PENDING', 'APPROVED'] } },
          data: { status: 'REVOKED', revokedAt: now() },
        });
      }
      if (deleted) {
        await tx.message.updateMany({
          where: { senderId: id },
          data: { message: '', deletedAt: now() },
        });
        await tx.notification.deleteMany({ where: { userId: id } });
        await tx.job.deleteMany({
          where: { kind: 'mail', payload: { path: ['to'], equals: s.email } },
        });
        await tx.upload.updateMany({ where: { userId: id }, data: { complete: false } });
        await tx.emailVerificationToken.deleteMany({ where: { userId: id } });
        await tx.passwordResetToken.deleteMany({ where: { userId: id } });
      }
      await audit(tx, u.id, 'student.' + status, id);
    });
  }
  @Get(':id/consents') records(@Param('id') id: string) {
    return db.consentRecord.findMany({ where: { studentId: id }, orderBy: { createdAt: 'desc' } });
  }
  @Post(':id/consents') async consent(@Me() u: Actor, @Param('id') id: string, @Body() b: Consent) {
    check((await student(id)).ageCategory === 'MINOR');
    const verified = b.status === 'VERIFIED';
    check(
      !verified || b.policyVersion === env.MINOR_POLICY_VERSION,
      'Institutional policy version is missing or mismatched',
    );
    await db.$transaction(async (tx) => {
      await tx.consentRecord.create({
        data: {
          ...b,
          studentId: id,
          reviewerId: u.id,
          ...(verified ? { verifiedAt: now() } : { revokedAt: now() }),
        },
      });
      if (!verified) await revoke(tx, id);
      await audit(tx, u.id, 'consent.' + b.status, id);
    });
  }
}
