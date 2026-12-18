import 'dotenv/config';
import nodemailer from 'nodemailer';
import { getPasswordResetBaseUrl } from '../utils/authTokens';

const smtpUser = process.env.SMTP_USER;
const smtpPass = process.env.SMTP_PASS;
const emailFrom = process.env.EMAIL_FROM ?? smtpUser ?? 'no-reply@enroute2success.org';

const transporter =
  smtpUser && smtpPass
    ? nodemailer.createTransport({
        service: 'gmail',
        auth: { user: smtpUser, pass: smtpPass },
      })
    : null;

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export async function sendEmail(input: SendEmailInput): Promise<void> {
  if (!transporter) {
    throw new Error('Email is not configured: SMTP_USER/SMTP_PASS are not set');
  }

  await transporter.sendMail({
    from: emailFrom,
    to: input.to,
    subject: input.subject,
    html: input.html,
    text: input.text,
  });
}

// NOTE: don't worry abt this linking working for now. that's a frontend issue :D
export async function sendSetPasswordEmail(to: string, setPasswordUrl: string): Promise<void> {
  await sendEmail({
    to,
    subject: 'Set your Enroute2Success password',
    html: `
      <p>Welcome to Enroute2Success!</p>
      <p>Click the link below to set your password and finish setting up your account:</p>
      <p><a href="${setPasswordUrl}">${setPasswordUrl}</a></p>
      <p>This link will expire soon, so please use it right away.</p>
    `,
  });
}

export async function sendPasswordResetEmail(to: string, rawToken: string): Promise<void> {
  const url = getPasswordResetBaseUrl();
  url.searchParams.set('token', rawToken);
  const href = url.href.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  const notice =
    'This link expires in one hour. If you did not request a reset, ignore this email.';

  await sendEmail({
    to,
    subject: 'Reset your EnRoute 2 Success password',
    text: `Reset your EnRoute 2 Success password: ${url.href}\n\n${notice}`,
    html: `
      <p><a href="${href}">Reset your EnRoute 2 Success password</a></p>
      <p>${notice}</p>
    `,
  });
}

// Call after the token transaction commits. SMTP must not delay the public response.
export function schedulePasswordResetEmail(to: string, rawToken: string): void {
  setImmediate(() => {
    sendPasswordResetEmail(to, rawToken).catch(() => {
      // SMTP errors can include the message body.
      console.error('[passwordReset] Failed to send password reset email');
    });
  });
}
