import { PrismaClient } from '@prisma/client';
const db = new PrismaClient();
async function seed() {
  const admin = await db.user.findFirstOrThrow({ where: { role: 'ADMIN' } });
  for (const [name, category, topic] of [
    ['Piano', 'Keyboard instruments', 'chords, scales and hand independence'],
    ['Guitar', 'String instruments', 'fingerpicking and rhythm guitar'],
    ['Violin', 'String instruments', 'bow control and intonation'],
    ['Vocal training', 'Voice', 'breath support, resonance and pitch'],
    ['Drums', 'Percussion', 'grooves, fills and timing'],
    ['Saxophone', 'Wind instruments', 'tone, articulation and phrasing'],
  ])
    await db.musicGroup.upsert({
      where: { name },
      update: {},
      create: {
        name,
        category,
        introduction: 'Explore ' + topic + '.',
        description:
          'Follow a live demonstration, try a short passage and get individual feedback. Bring water and headphones.',
        createdBy: admin.id,
      },
    });
}
seed().finally(() => db.$disconnect());
