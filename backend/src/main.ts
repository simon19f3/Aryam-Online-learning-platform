import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import {
  Controller,
  Get,
  Module,
  ValidationPipe,
  Catch,
  ArgumentsHost,
  HttpException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import * as Sentry from '@sentry/node';
import helmet from 'helmet';
import { Auth, Profile, Students } from './auth/accounts';
import { Tasks } from './scheduler/tasks';
import { Media } from './livekit/media';
import { Images } from './storage/images';
import { Classroom } from './moderation/classroom';
import { Lessons } from './meetings/lessons';
import { Admissions } from './admission/requests';
import { db, env, Gateway, guard, Guest, log, now, origin, prod } from './common/core';
const databaseCheck = env.NODE_ENV === 'test' && env.ARYAM_DATABASE_CHECK === '1';
@Controller('health')
class Health {
  @Guest() @Get('live') live() {
    return { ok: true, serverTime: now() };
  }
  @Guest() @Get('ready') async ready() {
    try {
      await db.$queryRaw`SELECT 1 FROM "User" LIMIT 1`;
      return this.live();
    } catch {
      throw new ServiceUnavailableException();
    }
  }
}
@Module({
  imports: [ScheduleModule.forRoot()],
  controllers: [Auth, Profile, Students, Lessons, Admissions, Classroom, Media, Images, Health],
  providers: databaseCheck ? [Gateway] : [Gateway, Tasks],
})
class AppModule {}
@Catch()
class Errors {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    if (error instanceof HttpException) return res.status(error.getStatus()).json(error.getResponse());
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2025') return res.status(404).json({ message: 'Record not found' });
      if (
        ['P2002', 'P2004', 'P2034'].includes(error.code) ||
        error.message.includes('schedule_overlap')
      )
        return res
          .status(409)
          .json({ message: 'Conflict. Check the schedule, name and available seats.' });
    }
    log.error({ kind: error instanceof Error ? error.name : 'unknown' }, 'Request failed');
    if (env.SENTRY_DSN) Sentry.captureMessage('Unhandled API failure');
    res.status(500).json({ message: 'Unable to complete the request' });
  }
}
async function main() {
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 32)
    throw Error('Set JWT_SECRET to at least 32 random characters');
  if (
    prod &&
    (!origin.startsWith('https://') ||
      !env.LIVEKIT_URL?.startsWith('wss://') ||
      !env.LIVEKIT_API_SECRET ||
      !env.LIVEKIT_API_KEY ||
      !env.RESEND_API_KEY ||
      !env.EMAIL_FROM)
  )
    throw Error('Missing production configuration');
  if (env.SENTRY_DSN)
    Sentry.init({
      dsn: env.SENTRY_DSN,
      sendDefaultPii: false,
      beforeSend(event) {
        delete event.request;
        delete event.breadcrumbs;
        return event;
      },
    });
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
    logger: ['warn', 'error'],
  });
  app.setGlobalPrefix('api/v1');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
  if (env.TRUST_PROXY_HOPS) app.set('trust proxy', Number(env.TRUST_PROXY_HOPS));
  app.useBodyParser('json', { type: ['application/json', 'application/webhook+json'], limit: '256kb' });
  app.enableCors({ origin, credentials: true });
  app.useGlobalGuards(guard);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      validationError: { target: false, value: false },
    }),
  );
  app.useGlobalFilters(new Errors());
  if (!prod)
    SwaggerModule.setup(
      'docs',
      app,
      SwaggerModule.createDocument(
        app,
        new DocumentBuilder().setTitle('Aryam').setVersion('1').addBearerAuth().build(),
      ),
    );
  await app.listen(Number(env.PORT || 4000), databaseCheck ? '127.0.0.1' : '0.0.0.0');
  log.info('Aryam API ready');
}
void main();
