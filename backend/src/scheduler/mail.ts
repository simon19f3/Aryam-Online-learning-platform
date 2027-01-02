import { isEmail } from 'class-validator';
import { mkdir, writeFile } from 'node:fs/promises';
import nodemailer from 'nodemailer';

const subject = 'Aryam music school';

export function configureGmail(env: NodeJS.ProcessEnv) {
  const user = env.GMAIL_USER?.trim();
  const pass = env.GMAIL_APP_PASSWORD?.replace(/\s/g, '');
  if (!user && !pass) return;
  if (!user || !isEmail(user) || !pass || pass.length !== 16)
    throw Error('Set GMAIL_USER and a 16-character GMAIL_APP_PASSWORD together');
  const transport = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user, pass },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 15000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  return { user, transport };
}

export function createMailer(env: NodeJS.ProcessEnv) {
  const gmail = configureGmail(env);
  const key = env.RESEND_API_KEY?.trim();
  const from = env.EMAIL_FROM?.trim();
  if (!gmail && (!key || !from) && (env.NODE_ENV === 'production' || key))
    throw Error('Configure RESEND_API_KEY and EMAIL_FROM or GMAIL_USER and GMAIL_APP_PASSWORD');

  return async function sendMail(id: string, to: string, text: string) {
    if (!isEmail(to)) throw Error('Invalid email recipient');
    // The sandbox sender can only reach the Resend account owner. Avoid sending
    // other users' addresses and private links to a service that cannot deliver them.
    if (key && from && !(gmail && /@resend\.dev>?$/i.test(from))) {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        signal: AbortSignal.timeout(8000),
        headers: {
          authorization: 'Bearer ' + key,
          'Content-Type': 'application/json',
          'Idempotency-Key': id,
        },
        body: JSON.stringify({ from, to, subject, text }),
      });
      if (response.ok) return;
      // Ambiguous delivery (e.g. a timeout or a server error) must retry with
      // the same Resend key instead of immediately sending a second copy.
      if (!gmail || ![401, 403, 429].includes(response.status))
        throw Error('Resend delivery failed');
    }
    if (gmail) {
      const { user, transport } = gmail;
      await transport.sendMail({
        from: { name: 'Aryam Music School', address: user },
        to: { name: '', address: to },
        subject,
        text,
        messageId: '<aryam-' + id + '@' + user.split('@').pop() + '>',
      });
      return;
    }
    await mkdir('.local', { recursive: true });
    await writeFile('.local/' + id + '.txt', to + '\n' + text, { mode: 0o600 });
  };
}
