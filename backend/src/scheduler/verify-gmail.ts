import 'dotenv/config';
import { configureGmail } from './mail';

async function verify() {
  const gmail = configureGmail(process.env);
  if (!gmail) throw Error('Missing Gmail settings');
  await gmail.transport.verify();
  console.log('Gmail SMTP connection and authentication succeeded. No email was sent.');
}

verify().catch((error: unknown) => {
  // SMTP error messages may contain addresses or other sensitive account details.
  const code = (error as { code?: string })?.code;
  if (code === 'EAUTH') console.error('Gmail rejected authentication. Check the account and app password.');
  else if (code) console.error('Gmail SMTP connection failed. Check DNS and outbound TLS on port 465.');
  else console.error('Check GMAIL_USER and GMAIL_APP_PASSWORD in the backend runtime.');
  process.exitCode = 1;
});
