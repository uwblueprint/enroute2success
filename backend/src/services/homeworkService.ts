import { Prisma, Role, type File, type Homework, type PrismaClient } from '../../generated/client';
import { isWithinSessionEditWindow } from '../utils/datetime';
import { SessionNotFoundError, StudentNotFoundError } from './sessionFeedbackService';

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

export type UpdateHomeworkInput = {
  content: string;
  fileIds: string[];
  links: string[];
};

export type HomeworkAssignmentInput = UpdateHomeworkInput & { studentIds: number[] };

export class HomeworkReferenceNotFoundError extends Error {}
export class HomeworkEditWindowError extends Error {}
export class InvalidHomeworkError extends Error {
  constructor(
    message: string,
    readonly field: string
  ) {
    super(message);
  }
}

async function prepareHomeworkWrite(
  tx: Prisma.TransactionClient,
  role: Role,
  sessionId: string,
  studentIds: number[],
  fileIds: string[]
) {
  const [session] = await tx.$queryRaw<{ start_datetime: Date }[]>`
    SELECT "start_datetime" FROM "session" WHERE "id" = ${sessionId}::uuid FOR SHARE
  `;
  if (!session) throw new SessionNotFoundError();

  await lockHomeworkRecipients(tx, studentIds);
  if (role !== Role.ADMIN && !isWithinSessionEditWindow(session.start_datetime)) {
    throw new HomeworkEditWindowError(
      'Homework can only be edited from the session date through the seventh calendar day afterward'
    );
  }

  const ids = [...new Set(fileIds)];
  if (!ids.length) return;
  const files = await tx.$queryRaw<Pick<File, 'status'>[]>`
    SELECT "status" FROM "files" WHERE "id" = ANY(${ids}::uuid[]) ORDER BY "id" FOR SHARE
  `;
  if (files.length !== ids.length) throw new HomeworkReferenceNotFoundError('File not found');
  if (files.some((file) => file.status !== 'ready')) {
    throw new InvalidHomeworkError('Homework attachments must be ready', 'fileIds');
  }
}

const assignmentState = { id: true, sent_at: true, files: { select: { id: true } } } as const;
type AssignmentState = Prisma.HomeworkGetPayload<{ select: typeof assignmentState }>;

function requirePublishedContent(content: string) {
  if (!content.trim()) {
    throw new InvalidHomeworkError('Published homework requires nonblank instructions', 'content');
  }
}

function matchesAssignment(
  row: AssignmentState & Pick<Homework, 'content' | 'links'>,
  input: UpdateHomeworkInput
) {
  const fileIds = new Set(input.fileIds);
  return (
    row.content === input.content &&
    row.links.length === input.links.length &&
    row.links.every((link, index) => link === input.links[index]) &&
    row.files.length === fileIds.size &&
    row.files.every((file) => fileIds.has(file.id))
  );
}

async function editAssignment(
  tx: Prisma.TransactionClient,
  existing: AssignmentState,
  { content, links, fileIds }: UpdateHomeworkInput,
  firstPublication?: { sent_at: Date; giver: string }
) {
  if (existing.sent_at !== null) requirePublishedContent(content);

  const saved = await tx.homework.update({
    where: { id: existing.id },
    data: { ...firstPublication, content, links, files: { set: fileIds.map((id) => ({ id })) } },
    include: { files: true },
  });
  await syncHomeworkFileRecipients(
    tx,
    saved,
    existing.files.map((file) => file.id),
    fileIds
  );
  return saved;
}

async function writeHomeworkAssignments(
  prisma: PrismaClient,
  sessionId: string,
  assignments: HomeworkAssignmentInput[],
  staffId: string,
  role: Role,
  action: 'save' | 'send'
) {
  return prisma.$transaction(
    async (tx) => {
      const studentIds = assignments.flatMap((group) => group.studentIds);
      const fileIds = assignments.flatMap((group) => group.fileIds);
      await prepareHomeworkWrite(tx, role, sessionId, studentIds, fileIds);
      const existing = await tx.homework.findMany({
        where: { session_id: sessionId, receiver: { in: studentIds } },
        include: { files: true },
      });
      const byStudent = new Map(existing.map((row) => [row.receiver, row]));
      const publication = action === 'send' ? { sent_at: new Date(), giver: staffId } : undefined;
      const saved = [];
      for (const group of assignments) {
        if (publication) requirePublishedContent(group.content);
        for (const receiver of group.studentIds) {
          const row = byStudent.get(receiver);
          if (row) {
            if (publication && row.sent_at !== null && matchesAssignment(row, group)) {
              saved.push(row);
              continue;
            }
            const firstPublication = row.sent_at === null ? publication : undefined;
            saved.push(await editAssignment(tx, row, group, firstPublication));
          } else {
            const created = await tx.homework.create({
              data: {
                session_id: sessionId,
                receiver,
                giver: staffId,
                sent_at: publication?.sent_at,
                content: group.content,
                links: group.links,
                files: { connect: group.fileIds.map((id) => ({ id })) },
              },
              include: { files: true },
            });
            await syncHomeworkFileRecipients(tx, created, [], group.fileIds);
            saved.push(created);
          }
        }
      }
      return saved;
    },
    { isolationLevel: 'ReadCommitted' }
  );
}

export function saveHomework(
  prisma: PrismaClient,
  sessionId: string,
  assignments: HomeworkAssignmentInput[],
  staffId: string,
  role: Role
) {
  return writeHomeworkAssignments(prisma, sessionId, assignments, staffId, role, 'save');
}

export function sendHomework(
  prisma: PrismaClient,
  sessionId: string,
  assignments: HomeworkAssignmentInput[],
  staffId: string,
  role: Role
) {
  return writeHomeworkAssignments(prisma, sessionId, assignments, staffId, role, 'send');
}

export async function updateHomework(
  prisma: PrismaClient,
  id: string,
  input: UpdateHomeworkInput,
  role: Role
) {
  return prisma.$transaction(
    async (tx) => {
      const target = await tx.homework.findUnique({
        where: { id },
        select: { session_id: true, receiver: true },
      });
      if (!target) throw new HomeworkReferenceNotFoundError('Homework not found');

      await prepareHomeworkWrite(tx, role, target.session_id, [target.receiver], input.fileIds);
      const existing = await tx.homework.findUnique({ where: { id }, select: assignmentState });
      if (!existing) throw new HomeworkReferenceNotFoundError('Homework not found');
      return editAssignment(tx, existing, input);
    },
    { isolationLevel: 'ReadCommitted' }
  );
}
