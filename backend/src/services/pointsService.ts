import type { Prisma } from '../../generated/client';
import { StudentNotFoundError } from './sessionFeedbackService';

// Locks the student row and returns its balance. Every change to Student.points takes this lock
// first, so concurrent redemptions, adjustments and feedback sends for one student run one at a
// time and each sees the balance the previous one left.
export async function lockStudentPoints(
  tx: Prisma.TransactionClient,
  studentId: number
): Promise<number> {
  const rows = await tx.$queryRaw<{ points: number }[]>`
    SELECT "points" FROM "students"
    WHERE "membership_id" = ${studentId}
    FOR UPDATE
  `;

  if (rows.length === 0) {
    throw new StudentNotFoundError();
  }

  return rows[0].points;
}
