import { createHash, randomBytes } from 'node:crypto';

export function generateAuthToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hasAuthTokenFormat(rawToken: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(rawToken);
}

export function hashAuthToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

export function getPasswordResetBaseUrl(): URL {
  const configuredUrl = process.env.PASSWORD_RESET_URL?.trim();
  if (!configuredUrl) {
    throw new Error('PASSWORD_RESET_URL is required for password reset emails');
  }

  // URL.parse returns null on failure instead of throwing an error containing the input.
  const url = URL.parse(configuredUrl);
  if (!url || !/^https?:\/\/[^/]/i.test(configuredUrl) || /[\\\s]/.test(configuredUrl)) {
    throw new Error('PASSWORD_RESET_URL must be an absolute HTTP or HTTPS URL');
  }
  if (url.username || url.password) {
    throw new Error('PASSWORD_RESET_URL must not include credentials');
  }
  if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') {
    throw new Error('PASSWORD_RESET_URL must use HTTPS in production');
  }

  return url;
}
