import { db, log } from '../src/common/core';
import { createMailer } from '../src/scheduler/mail';
import { Tasks } from '../src/scheduler/tasks';

jest.mock('../src/livekit/media', () => ({}));
jest.mock('../src/meetings/lessons', () => ({}));
jest.mock('../src/storage/images', () => ({}));
jest.mock('../src/scheduler/mail', () => ({ createMailer: jest.fn() }));
jest.mock('../src/common/core', () => ({
  env: {},
  db: { job: { findMany: jest.fn(), updateMany: jest.fn(), update: jest.fn(), delete: jest.fn() } },
  now: () => new Date(),
  minutes: (n: number) => n * 60000,
  log: { warn: jest.fn() },
}));

const send = jest.fn();
const job = {
  id: 'message-1',
  kind: 'mail',
  attempts: 0,
  dueAt: new Date(0),
  payload: { to: 'student@example.org', text: 'Verification link' },
};

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(createMailer).mockReturnValue(send);
  (db.job.findMany as jest.Mock).mockResolvedValue([job]);
});

it('only delivers once when two workers read the same due email', async () => {
  let dueAt = job.dueAt;
  (db.job.updateMany as jest.Mock).mockImplementation(async ({ where, data }) => {
    if (where.id !== job.id || where.dueAt !== dueAt) return { count: 0 };
    dueAt = data.dueAt;
    return { count: 1 };
  });
  await Promise.all([new Tasks().mail(), new Tasks().mail()]);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith(job.id, job.payload.to, job.payload.text);
  expect(db.job.delete).toHaveBeenCalledTimes(1);
  expect(db.job.update).not.toHaveBeenCalled();
});

it('schedules a retry without logging message contents or SMTP errors', async () => {
  (db.job.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
  send.mockRejectedValueOnce(new Error('Sensitive SMTP response'));
  await new Tasks().mail();
  expect(db.job.delete).not.toHaveBeenCalled();
  expect(db.job.update).toHaveBeenCalledWith({
    where: { id: job.id },
    data: { attempts: { increment: 1 }, dueAt: expect.any(Date) },
  });
  expect(log.warn).toHaveBeenCalledWith({ job: job.id, kind: 'mail' }, 'Retrying external operation');
});
