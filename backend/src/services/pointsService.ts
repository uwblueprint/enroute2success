import { PointsTransactionKind } from '../../generated/client';
import type { PointsTransaction, Prisma, PrismaClient } from '../../generated/client';
import { StudentNotFoundError, sumSessionPoints } from './sessionFeedbackService';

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

export type PointsHistoryFilter = 'ALL' | 'EARNED' | 'SPENT';

export type PointsHistoryEntry = {
  // The session feedback ID for SESSION entries, otherwise the points transaction ID.
  id: string;
  kind: 'SESSION' | PointsTransactionKind;
  amount: number;
  occurredAt: Date;
  sessionId: string | null;
  sessionName: string | null;
  rewardId: string | null;
  rewardTitle: string | null;
  note: string | null;
};

function matchesFilter(amount: number, filter: PointsHistoryFilter): boolean {
  return filter === 'ALL' || (filter === 'EARNED' ? amount > 0 : amount < 0);
}

// Everything that changed a student's balance, newest first: sent session feedback (dated by the
// session) and points transactions (dated when they happened). Feedback worth 0 points is left out.
// Uses the same visibility rule as the student feedback reads: sent feedback for non-draft sessions.
export async function listPointsHistory(
  prisma: PrismaClient,
  studentId: number,
  filter: PointsHistoryFilter
): Promise<PointsHistoryEntry[]> {
  const [feedback, transactions] = await Promise.all([
    filter === 'SPENT'
      ? []
      : prisma.sessionFeedback.findMany({
          where: {
            membership_id: studentId,
            sent_at: { not: null },
            session: { status: { not: 'draft' } },
          },
          include: { session: { select: { name: true, start_datetime: true } } },
        }),
    prisma.pointsTransaction.findMany({
      where: {
        membership_id: studentId,
        ...(filter === 'EARNED' && { amount: { gt: 0 } }),
        ...(filter === 'SPENT' && { amount: { lt: 0 } }),
      },
      include: { reward: { select: { title: true } } },
    }),
  ]);

  const entries: PointsHistoryEntry[] = [
    ...feedback.map((row) => ({
      id: row.id,
      kind: 'SESSION' as const,
      amount: sumSessionPoints(row),
      occurredAt: row.session.start_datetime,
      sessionId: row.session_id,
      sessionName: row.session.name,
      rewardId: null,
      rewardTitle: null,
      note: null,
    })),
    ...transactions.map((row) => ({
      id: row.id,
      kind: row.kind,
      amount: row.amount,
      occurredAt: row.created_at,
      sessionId: null,
      sessionName: null,
      rewardId: row.reward_id,
      rewardTitle: row.reward?.title ?? null,
      note: row.note,
    })),
  ].filter((entry) => entry.amount !== 0 && matchesFilter(entry.amount, filter));

  return entries.sort(
    (a, b) => b.occurredAt.getTime() - a.occurredAt.getTime() || a.id.localeCompare(b.id)
  );
}
