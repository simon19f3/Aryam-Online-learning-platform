import { db, env, audit, check, now } from '../common/core';
import { hash, argon2id } from 'argon2';
import { isEmail } from 'class-validator';
async function bootstrap() {
  const email = env.ADMIN_EMAIL?.trim().toLowerCase(),
    password = env.ADMIN_PASSWORD;
  check(
    email && isEmail(email) && password && password.length >= 14,
    'Provide ADMIN_EMAIL and a 14+ character ADMIN_PASSWORD',
  );
  const passwordHash = await hash(password, { type: argon2id });
  await db.$transaction(async (tx) => {
    const admin = await tx.user.create({
      data: {
        fullName: env.ADMIN_NAME || 'Administrator',
        email,
        passwordHash,
        role: 'ADMIN',
        emailVerifiedAt: now(),
      },
    });
    await audit(tx, admin.id, 'admin.bootstrap', admin.id);
  });
}
bootstrap()
  .catch(() => {
    console.error('Bootstrap failed. Check credentials and use an unused email.');
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
