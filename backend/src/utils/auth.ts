import { GraphQLError } from 'graphql';
import { Role } from '../../generated/client';
import type { PrismaClient } from '../../generated/client';
import { managesStudent } from '../services/userService';

export const staffRoles = [Role.ADMIN, Role.COACH, Role.VOLUNTEER] as const;

export const allRoles = [Role.ADMIN, Role.COACH, Role.VOLUNTEER, Role.STUDENT] as const;

export interface AuthenticatedUser {
  userId: string;
  role: Role;
  activeStudentId: number | null;
  credentialVersion: number;
}

export function requireRole(
  caller: AuthenticatedUser | null,
  allowedRoles: readonly Role[]
): AuthenticatedUser {
  if (caller === null) {
    throw new GraphQLError('Authentication required', {
      extensions: { code: 'UNAUTHENTICATED' },
    });
  }

  if (!allowedRoles.includes(caller.role)) {
    throw new GraphQLError('Insufficient permissions', {
      extensions: { code: 'FORBIDDEN' },
    });
  }

  return caller;
}

export async function assertManagesStudent(
  prisma: PrismaClient,
  userId: string,
  studentId: number
): Promise<void> {
  if (!(await managesStudent(prisma, userId, studentId))) {
    throw new GraphQLError('You do not manage this student', {
      extensions: { code: 'FORBIDDEN' },
    });
  }
}

export async function requireManagedActiveStudentId(
  prisma: PrismaClient,
  caller: AuthenticatedUser | null
): Promise<number> {
  const { userId, activeStudentId } = requireRole(caller, [Role.STUDENT]);
  if (activeStudentId === null) {
    throw new GraphQLError('No active student selected', { extensions: { code: 'FORBIDDEN' } });
  }

  await assertManagesStudent(prisma, userId, activeStudentId);
  return activeStudentId;
}
