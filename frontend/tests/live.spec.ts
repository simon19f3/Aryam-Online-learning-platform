import { test, expect, Browser, Page } from '@playwright/test';
import { io } from 'socket.io-client';
import { readdir, readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
const origin = 'http://localhost:4000';
const base = origin + '/api/v1';

async function request(path: string, token = '', body?: object) {
  const res = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw Error(path + ' returned ' + res.status);
  return text ? JSON.parse(text) : null;
}
async function student(login = true) {
  const email = randomUUID() + '@example.test',
    password = randomUUID();
  await request('/auth/register', '', {
    email,
    password,
    ageCategory: 'ADULT',
    fullName: 'Test learner',
  });
  const dir = '../backend/.local';
  let token = '';
  await expect
    .poll(
      async () => {
        for (const file of await readdir(dir).catch(() => [])) {
          if (!file.endsWith('.txt')) continue;
          const message = await readFile(dir + '/' + file, 'utf8');
          if (message.startsWith(email)) {
            token = message.split('#')[1];
            return true;
          }
        }
        return false;
      },
      { timeout: 20000 },
    )
    .toBe(true);
  await request('/auth/verify-email', '', { token });
  if (!login) return { email, password, accessToken: '' };
  const { accessToken } = await request('/auth/login', '', { email, password });
  return { email, password, accessToken };
}
const teacher = async () =>
  (
    await request('/auth/login', '', {
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    })
  ).accessToken;

test('student registration, authenticated events and unauthorized meeting subscription', async ({
  page,
}) => {
  const admin = await teacher(),
    learner = await student();
  const client = io(origin, { auth: { token: learner.accessToken }, transports: ['websocket'] });
  const staff = io(origin, { auth: { token: admin }, transports: ['websocket'] });
  try {
    await expect.poll(() => client.connected && staff.connected).toBe(true);
    const group = (await request('/groups', admin))[0];
    const lesson = await request('/meetings', admin, {
      groupId: group.id,
      title: 'Test admission',
      startTime: new Date(Date.now() + 120000),
      endTime: new Date(Date.now() + 3600000),
    });
    try {
      expect(await client.timeout(3000).emitWithAck('subscribe', lesson.id)).toBe(false);
      await page.goto('/login');
      await page.getByLabel('Email address').fill(learner.email);
      await page.getByPlaceholder('Enter your password').fill(learner.password);
      await page.getByRole('button', { name: 'Sign in' }).click();
      let event = '';
      staff.on('join_request.created', (payload) => {
        event = payload.meetingId;
      });
      await page.getByText('Request admission').first().click();
      await expect.poll(() => event).toBe(lesson.id);
      const [r] = await request('/admin/meetings/' + lesson.id + '/requests', admin);
      await request('/admin/requests/' + r.id + '/approve', admin, {});
      await expect(page.getByText('approved', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Join classroom' })).toBeDisabled();
    } finally {
      await request('/meetings/' + lesson.id + '/cancel', admin, {});
    }
  } finally {
    client.disconnect();
    staff.disconnect();
  }
});

async function assertPlaying(page: Page, kind: 'audio' | 'video') {
  const remote = page.locator('.tile[data-local="false"] ' + kind);
  await expect
    .poll(
      async () =>
        remote.evaluateAll((elements) =>
          elements.some((element) => {
            const media = element as HTMLMediaElement;
            const stream = media.srcObject as MediaStream | null;
            return (
              !media.paused &&
              media.currentTime > 0 &&
              (!(media instanceof HTMLVideoElement) || media.videoWidth > 0) &&
              !!stream?.getTracks().some((t) => !t.muted && t.readyState === 'live')
            );
          }),
        ),
      { timeout: 20000, message: 'Remote ' + kind + ' should play' },
    )
    .toBe(true);
}

test('six independent LiveKit rooms, teacher switching, removal and practice', async ({ browser }) => {
  test.skip(process.env.MEDIA_TEST !== '1', 'Requires isolated LiveKit and signed webhooks');
  test.setTimeout(300000);
  const admin = await teacher();
  const groups = (await request('/groups', admin)).slice(0, 6);
  expect(groups).toHaveLength(6);
  const lessons: string[] = [];
  const pages: Page[] = [];
  async function login(email: string, password: string) {
    const page = await browser.newPage({ baseURL: 'http://localhost:3000' });
    pages.push(page);
    await page.goto('/login');
    await page.getByLabel('Email address').fill(email);
    await page.getByPlaceholder('Enter your password').fill(password);
    const response = page.waitForResponse(
      (r) => r.url() === base + '/auth/login' && r.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Sign in' }).click();
    const { accessToken } = await (await response).json();
    expect(!!accessToken).toBe(true);
    return { page, accessToken };
  }
  const people = (i: number) => request('/meetings/' + lessons[i] + '/participants', admin);
  async function learner(index: number, publish: boolean) {
    const account = await student(false);
    const { page, accessToken } = await login(account.email, account.password);
    const r = await request('/meetings/' + lessons[index] + '/requests', accessToken, {});
    await request('/admin/requests/' + r.id + '/approve', admin, {});
    await page.locator('aside').getByText(groups[index].name, { exact: true }).click();
    await page.getByRole('button', { name: 'Join classroom' }).click();
    const dialog = page.getByRole('dialog');
    if (publish) {
      await dialog.getByLabel('Music mode').check();
      await dialog.getByLabel('Microphone on').check();
      await dialog.getByLabel('Camera on').check();
      await expect(dialog.getByText(/Permission granted/)).toBeVisible();
    }
    await dialog.getByRole('button', { name: 'Join classroom' }).click();
    await expect(page.getByText('Class chat')).toBeVisible({ timeout: 20000 });
    await expect
      .poll(async () => (await people(index)).some((p: { userId: string }) => p.userId === r.userId), {
        timeout: 20000,
      })
      .toBe(true);
    return { page, studentId: r.userId };
  }
  try {
    for (const g of groups) {
      const m = await request('/meetings', admin, {
        groupId: g.id,
        title: 'Live ' + g.name,
        startTime: new Date(Date.now() + 300000),
        endTime: new Date(Date.now() + 3600000),
        independentPracticeEnabled: true,
      });
      lessons.push(m.id);
      await request('/admin/meetings/' + m.id + '/start', admin, {});
    }
    const first = await learner(0, true);
    for (let i = 1; i < 6; i++) await learner(i, false);
    const partner = await learner(0, false);
    await assertPlaying(partner.page, 'audio');
    await assertPlaying(partner.page, 'video');
    const { page: teacherPage } = await login(process.env.ADMIN_EMAIL!, process.env.ADMIN_PASSWORD!);
    for (let i = 0; i < 2; i++) {
      await teacherPage
        .locator('.cards article')
        .filter({ hasText: groups[i].name })
        .getByRole('button', { name: 'Enter' })
        .click();
      await teacherPage.getByRole('dialog').getByRole('button', { name: 'Join classroom' }).click();
      await expect
        .poll(
          async () =>
            (await people(i)).filter(
              (p: { userIdRef: { role: string } }) => p.userIdRef.role === 'ADMIN',
            ).length,
          { timeout: 15000 },
        )
        .toBe(1);
      if (i === 0) {
        await assertPlaying(teacherPage, 'audio');
        await teacherPage.getByRole('button', { name: 'Silence room' }).click();
        await expect
          .poll(() =>
            teacherPage
              .locator('.tile audio')
              .evaluateAll(
                (elements) =>
                  elements.length > 0 && elements.every((e) => (e as HTMLAudioElement).muted),
              ),
          )
          .toBe(true);
        await assertPlaying(partner.page, 'audio');
      }
    }
    await expect.poll(async () => (await people(0)).length).toBe(2);
    await assertPlaying(partner.page, 'audio');
    await first.page.getByLabel('Class message').fill('Still practicing');
    await first.page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(partner.page.getByText('Still practicing')).toBeVisible();
    await expect(teacherPage.getByText('Still practicing')).toHaveCount(0);
    await request('/admin/meetings/' + lessons[0] + '/mute-all', admin, {});
    await expect(first.page.getByRole('button', { name: 'Locked' })).toBeDisabled();
    await request('/admin/meetings/' + lessons[0] + '/unmute-all', admin, {});
    await expect(first.page.getByRole('button', { name: 'Unmute', exact: true })).toBeEnabled();
    const p = (await people(0)).find((p: { userId: string }) => p.userId === first.studentId);
    await request('/admin/participants/' + p.id + '/remove', admin, {});
    await expect(first.page.getByText('Class chat')).toHaveCount(0, { timeout: 15000 });
    await expect.poll(async () => (await people(0)).length).toBe(1);
  } finally {
    await Promise.allSettled(lessons.map((id) => request('/admin/meetings/' + id + '/end', admin, {})));
    await Promise.allSettled(pages.map((p) => p.close()));
  }
});
