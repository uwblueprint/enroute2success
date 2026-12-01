import { Prisma, type Homework, type PrismaClient } from '../../generated/client';
import { StudentNotFoundError } from './sessionFeedbackService';

export async function listSessionHomework(
  prisma: PrismaClient,
  sessionId: string,
  sent?: boolean | null
) {
  const where = sent == null ? {} : { sent_at: sent ? { not: null } : null };
  const session = await prisma.session.findUnique({
    where: { id: sessionId },
    select: {
      homework: {
        where,
        include: { files: true },
        orderBy: { created_at: 'asc' },
      },
    },
  });

  return session?.homework ?? null;
}

export async function listStudentHomework(prisma: PrismaClient, studentId: number) {
  return prisma.homework.findMany({
    where: {
      receiver: studentId,
      sent_at: { not: null },
      session: { status: { not: 'draft' } },
    },
    include: { files: true },
    orderBy: { session: { start_datetime: 'desc' } },
  });
}

export async function getSessionWithStudentHomework(
  prisma: PrismaClient,
  sessionId: string,
  studentId: number
) {
  return prisma.session.findUnique({
    where: { id: sessionId, status: { not: 'draft' } },
    select: {
      homework: {
        where: { receiver: studentId, sent_at: { not: null } },
        include: { files: true },
      },
    },
  });
}

export async function lockHomeworkRecipients(tx: Prisma.TransactionClient, studentIds: number[]) {
  const ids = [...new Set(studentIds)];
  if (ids.length === 0) return;

  const students = await tx.$queryRaw<{ membership_id: number }[]>`
    SELECT "membership_id" FROM "students"
    WHERE "membership_id" IN (${Prisma.join(ids)})
    ORDER BY "membership_id" FOR NO KEY UPDATE
  `;
  if (students.length !== ids.length) throw new StudentNotFoundError();
}

export async function syncHomeworkFileRecipients(
  tx: Prisma.TransactionClient,
  homework: Pick<Homework, 'receiver' | 'sent_at'>,
  previousFileIds: string[],
  desiredFileIds: string[]
) {
  if (homework.sent_at === null) return;

  const studentId = homework.receiver;
  const desired = new Set(desiredFileIds);
  if (desired.size > 0) {
    await tx.fileRecipient.createMany({
      data: [...desired].map((fileId) => ({
        file_id: fileId,
        student_id: studentId,
        independently_granted: false,
      })),
      skipDuplicates: true,
    });
  }

  const removed = previousFileIds.filter((id) => !desired.has(id));
  if (removed.length > 0) {
    await tx.fileRecipient.deleteMany({
      where: {
        student_id: studentId,
        file_id: { in: removed },
        independently_granted: false,
        file: { homework: { none: { receiver: studentId, sent_at: { not: null } } } },
      },
    });
  }
}
