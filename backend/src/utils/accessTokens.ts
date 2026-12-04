import 'dotenv/config';
import jwt from 'jsonwebtoken';
import { Role } from '../../generated/client';
import type { AuthenticatedUser } from './auth';

const jwtSecret = process.env.JWT_SECRET;

if (!jwtSecret || Buffer.byteLength(jwtSecret, 'utf8') < 32) {
  throw new Error('JWT_SECRET must be set and contain at least 32 bytes');
}

const signingKey = Buffer.from(jwtSecret, 'utf8');

const validRoles: ReadonlySet<unknown> = new Set(Object.values(Role));

function isRole(value: unknown): value is Role {
  return validRoles.has(value);
}

export function generateAccessToken(user: AuthenticatedUser): string {
  return jwt.sign(
    {
      role: user.role,
      activeStudentId: user.activeStudentId,
      credentialVersion: user.credentialVersion,
    },
    signingKey,
    { algorithm: 'HS256', subject: user.userId, expiresIn: 15 * 60 }
  );
}

export function verifyAccessToken(token: string): AuthenticatedUser | null {
  try {
    const payload = jwt.verify(token, signingKey, { algorithms: ['HS256'] });

    if (
      typeof payload === 'string' ||
      typeof payload.sub !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.sub) ||
      !Number.isInteger(payload.iat) ||
      !Number.isInteger(payload.exp)
    ) {
      throw new Error('Invalid access-token claims');
    }

    const role: unknown = payload.role;

    if (!isRole(role)) {
      throw new Error('Invalid access-token role');
    }

    const activeStudentId: unknown = payload.activeStudentId ?? null;

    if (
      activeStudentId !== null &&
      (typeof activeStudentId !== 'number' || !Number.isInteger(activeStudentId))
    ) {
      throw new Error('Invalid active-student claim');
    }

    const credentialVersion: unknown = payload.credentialVersion;

    if (
      credentialVersion !== undefined &&
      (typeof credentialVersion !== 'number' ||
        !Number.isSafeInteger(credentialVersion) ||
        credentialVersion < 0)
    ) {
      throw new Error('Invalid credential-version claim');
    }

    return {
      userId: payload.sub,
      role,
      activeStudentId,
      credentialVersion: credentialVersion ?? 0,
    };
  } catch {
    return null;
  }
}
