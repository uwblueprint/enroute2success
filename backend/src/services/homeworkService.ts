import type { PrismaClient } from '../../generated/client';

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
