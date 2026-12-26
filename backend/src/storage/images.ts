import { Controller, Post, Body, Get, Param, Res, ServiceUnavailableException } from '@nestjs/common';
import { IsIn, IsInt, IsString, Min } from 'class-validator';
import { PutObjectCommand, GetObjectCommand, DeleteObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import sharp from 'sharp';
import type { Response } from 'express';
import { Actor, allow, check, db, env, Me, random } from '../common/core';

const bucket = () => env.R2_BUCKET!;
function client() {
  if (!env.R2_ENDPOINT || !bucket()) throw new ServiceUnavailableException('Images are not configured');
  return new S3Client({
    region: 'auto',
    endpoint: env.R2_ENDPOINT,
    credentials: { accessKeyId: env.R2_ACCESS_KEY_ID!, secretAccessKey: env.R2_SECRET_ACCESS_KEY! },
  });
}
class Upload {
  @IsIn(['image/jpeg', 'image/png', 'image/webp']) mime!: string;
  @IsInt() @Min(1) size!: number;
}
class Complete {
  @IsString() key!: string;
}
export async function validImage(u: Actor, key: string) {
  allow(await db.upload.count({ where: { key, userId: u.id, complete: true } }));
}
export async function cleanImages() {
  for (const row of await db.upload.findMany({
    where: { complete: false, createdAt: { lt: new Date(Date.now() - 3600000) } },
  })) {
    for (const prefix of ['pending/', 'images/'])
      await client().send(new DeleteObjectCommand({ Bucket: bucket(), Key: prefix + row.key }));
    await db.upload.delete({ where: { id: row.id } });
  }
}
@Controller('uploads')
export class Images {
  @Post('presign') async sign(@Me() u: Actor, @Body() b: Upload) {
    check(b.size <= Number(env.UPLOAD_LIMIT_BYTES || 5242880), 'Image too large');
    const key = random();
    const url = await getSignedUrl(
      client(),
      new PutObjectCommand({
        Bucket: bucket(),
        Key: 'pending/' + key,
        ContentType: b.mime,
        ContentLength: b.size,
      }),
      { expiresIn: 300, signableHeaders: new Set(['content-type', 'content-length']) },
    );
    await db.upload.create({ data: { key, userId: u.id, ...b } });
    return { key, url };
  }
  @Post('complete') async complete(@Me() u: Actor, @Body() b: Complete) {
    const row = await db.upload.findFirstOrThrow({
      where: {
        key: b.key,
        userId: u.id,
        complete: false,
        createdAt: { gte: new Date(Date.now() - 600000) },
      },
    });
    const pending = { Bucket: bucket(), Key: 'pending/' + row.key };
    const item = await client().send(new GetObjectCommand(pending));
    check(item.Body && item.ContentLength === row.size);
    const image = sharp(await item.Body.transformToByteArray(), { limitInputPixels: 24000000 });
    const info = await image.metadata();
    check('image/' + info.format === row.mime, 'Image format mismatch');
    const Body = await image
      .rotate()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .webp()
      .toBuffer();
    await client().send(
      new PutObjectCommand({
        Bucket: bucket(),
        Key: 'images/' + row.key,
        ContentType: 'image/webp',
        Body,
      }),
    );
    await client().send(new DeleteObjectCommand(pending));
    await db.upload.update({ where: { id: row.id }, data: { complete: true } });
    return { key: row.key };
  }
  @Get(':key') async image(@Me() u: Actor, @Param('key') key: string, @Res() res: Response) {
    allow(
      await db.upload.count({
        where: {
          key,
          complete: true,
          OR: [
            { userId: u.id },
            ...((await db.musicGroup.count({ where: { coverImageKey: key, status: 'ACTIVE' } }))
              ? [{ key }]
              : []),
          ],
        },
      }),
    );
    const file = await client().send(new GetObjectCommand({ Bucket: bucket(), Key: 'images/' + key }));
    res
      .type('image/webp')
      .set('Cache-Control', 'private, max-age=300')
      .send(Buffer.from(await file.Body!.transformToByteArray()));
  }
}
