import { mkdir, writeFile } from 'node:fs/promises';
import nodemailer from 'nodemailer';
import { createMailer } from '../src/scheduler/mail';

jest.mock('node:fs/promises', () => ({ mkdir: jest.fn(), writeFile: jest.fn() }));
jest.mock('nodemailer', () => ({ createTransport: jest.fn() }));

const gmail = { GMAIL_USER: 'school@gmail.com', GMAIL_APP_PASSWORD: 'aaaa bbbb cccc dddd' };
const resend = { RESEND_API_KEY: 'test-key', EMAIL_FROM: 'School <support@example.org>' };
const production = { NODE_ENV: 'production' };
const message = ['job-1', 'student@example.org', 'Verify your email at https://school.example/verify-email#token'] as const;
const smtp = jest.fn();

beforeEach(() => {
  jest.resetAllMocks();
  (nodemailer.createTransport as jest.Mock).mockReturnValue({ sendMail: smtp });
  jest.spyOn(global, 'fetch').mockRejectedValue(new Error('Unexpected HTTP call'));
});
afterEach(() => jest.restoreAllMocks());

describe('queued email delivery', () => {
  it('requires a complete provider for production and catches partial Gmail settings', () => {
    expect(() => createMailer(production)).toThrow('RESEND_API_KEY');
    expect(() => createMailer({ ...production, EMAIL_FROM: resend.EMAIL_FROM })).toThrow();
    expect(() => createMailer({ ...production, ...resend, GMAIL_USER: gmail.GMAIL_USER })).toThrow();
    expect(() => createMailer({ ...production, ...gmail, GMAIL_APP_PASSWORD: 'short' })).toThrow();
    expect(writeFile).not.toHaveBeenCalled();
  });

  it('preserves file delivery in development without provider credentials', async () => {
    await createMailer({ NODE_ENV: 'development' })(...message);
    expect(mkdir).toHaveBeenCalledWith('.local', { recursive: true });
    expect(writeFile).toHaveBeenCalledWith('.local/job-1.txt', message[1] + '\n' + message[2], { mode: 0o600 });
    expect(fetch).not.toHaveBeenCalled();
    expect(smtp).not.toHaveBeenCalled();
  });

  it.each([{}, { ...resend, EMAIL_FROM: 'Aryam Music School <onboarding@resend.dev>' }])(
    'uses Gmail directly without a custom Resend sender',
    async (provider) => {
      const send = createMailer({ ...production, ...gmail, ...provider });
      await send(...message);
      expect(nodemailer.createTransport).toHaveBeenCalledWith(expect.objectContaining({
        host: 'smtp.gmail.com', port: 465, secure: true,
        auth: { user: gmail.GMAIL_USER, pass: 'aaaabbbbccccdddd' },
      }));
      expect(smtp).toHaveBeenCalledWith(expect.objectContaining({
        from: { name: 'Aryam Music School', address: gmail.GMAIL_USER },
        to: { name: '', address: message[1] },
        text: message[2], messageId: '<aryam-job-1@gmail.com>',
      }));
      expect(fetch).not.toHaveBeenCalled();
      expect(writeFile).not.toHaveBeenCalled();
    },
  );

  it.each([{}, gmail])('preserves Resend success and the job idempotency key', async (backup) => {
    jest.mocked(fetch).mockResolvedValue(new Response('{}'));
    await createMailer({ ...production, ...resend, ...backup })(...message);
    expect(fetch).toHaveBeenCalledWith('https://api.resend.com/emails', expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ 'Idempotency-Key': message[0] }),
    }));
    expect(smtp).not.toHaveBeenCalled();
  });

  it.each([401, 403, 429])('falls back after an explicit Resend rejection (%i)', async (status) => {
    jest.mocked(fetch).mockResolvedValue(new Response(null, { status }));
    await createMailer({ ...production, ...resend, ...gmail })(...message);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(smtp).toHaveBeenCalledTimes(1);
  });

  it('leaves uncertain delivery to the queue instead of sending a duplicate', async () => {
    const send = createMailer({ ...production, ...resend, ...gmail });
    jest.mocked(fetch).mockRejectedValueOnce(new Error('Timeout'));
    await expect(send(...message)).rejects.toThrow('Timeout');
    for (const status of [409, 422, 500, 504]) {
      jest.mocked(fetch).mockResolvedValueOnce(new Response(null, { status }));
      await expect(send(...message)).rejects.toThrow('Resend delivery failed');
    }
    expect(smtp).not.toHaveBeenCalled();
    expect(writeFile).not.toHaveBeenCalled();
  });

  it('propagates errors when all available providers fail', async () => {
    jest.mocked(fetch).mockResolvedValue(new Response(null, { status: 403 }));
    await expect(createMailer({ ...production, ...resend })(...message)).rejects.toThrow();
    smtp.mockRejectedValueOnce(new Error('SMTP unavailable'));
    await expect(createMailer({ ...production, ...resend, ...gmail })(...message)).rejects.toThrow('SMTP unavailable');
    expect(writeFile).not.toHaveBeenCalled();
  });

  it('rejects an injected recipient before calling either provider', async () => {
    const send = createMailer({ ...production, ...gmail, ...resend });
    await expect(send('id', 'valid@example.org\r\nBcc: other@example.org', 'text')).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
    expect(smtp).not.toHaveBeenCalled();
  });
});
