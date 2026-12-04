import { PointsTransactionKind } from '../../generated/client';
import type { PointsTransaction, Prisma, PrismaClient } from '../../generated/client';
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

export type AdjustStudentPointsInput = {
  studentId: number;
  amount: number;
  note: string | null;
  staffId: string;
};

// Can take a balance below 0, e.g. when a coach takes back points a student already spent.
export async function adjustStudentPoints(
  prisma: PrismaClient,
  input: AdjustStudentPointsInput
): Promise<PointsTransaction> {
  return prisma.$transaction(
    async (tx) => {
      await lockStudentPoints(tx, input.studentId);

      const transaction = await tx.pointsTransaction.create({
        data: {
          membership_id: input.studentId,
          kind: PointsTransactionKind.ADJUSTMENT,
          amount: input.amount,
          note: input.note,
          created_by: input.staffId,
        },
      });

      await tx.student.update({
        where: { membership_id: input.studentId },
        data: { points: { increment: input.amount } },
      });

      return transaction;
    },
    { isolationLevel: 'ReadCommitted' }
  );
}
