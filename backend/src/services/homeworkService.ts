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
