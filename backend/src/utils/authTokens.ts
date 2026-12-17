import { createHash } from 'node:crypto';

export function hasAuthTokenFormat(rawToken: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(rawToken);
}

export function hashAuthToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}
