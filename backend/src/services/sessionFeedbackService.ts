import { Role } from '../../generated/client';
import type { Prisma, PrismaClient, SessionFeedback } from '../../generated/client';
import { isWithinSessionEditWindow } from '../utils/datetime';

type SessionPointScores = Pick<
  SessionFeedback,
  | 'attendance'
  | 'punctuality'
  | 'teamwork'
  | 'focus'
  | 'discipline'
  | 'respect'
  | 'sportsmanship'
  | 'extra_recognition'
  | 'attended_workshop'
  | 'won_tournament'
>;

export type SessionPointsInput = Omit<
  SessionPointScores,
  'extra_recognition' | 'attended_workshop' | 'won_tournament'
> & {
  extraRecognition: number;
  attendedWorkshop: number;
  wonTournament: number;
};

export type SaveSessionFeedbackInput = {
  sessionId: string;
  studentId: number;
  text: string;
  points: SessionPointsInput;
  staffId: string;
};

export class SessionNotFoundError extends Error {
  constructor() {
    super('Session not found');
    this.name = 'SessionNotFoundError';
  }
}

export class StudentNotFoundError extends Error {
  constructor() {
    super('Student not found');
    this.name = 'StudentNotFoundError';
  }
}

export class SessionFeedbackNotFoundError extends Error {
  constructor() {
    super('Nothing has been saved for this student and session yet');
    this.name = 'SessionFeedbackNotFoundError';
  }
}

export class SessionFeedbackEditWindowError extends Error {
  constructor() {
    super(
      'Points and feedback can only be saved or sent from the session date through the seventh calendar day afterward'
    );
    this.name = 'SessionFeedbackEditWindowError';
  }
}

function toSessionPointScores(points: SessionPointsInput): SessionPointScores {
  return {
    attendance: points.attendance,
    punctuality: points.punctuality,
    teamwork: points.teamwork,
    focus: points.focus,
    discipline: points.discipline,
    respect: points.respect,
    sportsmanship: points.sportsmanship,
    extra_recognition: points.extraRecognition,
    attended_workshop: points.attendedWorkshop,
    won_tournament: points.wonTournament,
  };
}

export function sumSessionPoints(scores: SessionPointScores): number {
  return (
    scores.attendance +
    scores.punctuality +
    scores.teamwork +
    scores.focus +
    scores.discipline +
    scores.respect +
    scores.sportsmanship +
    scores.extra_recognition +
    scores.attended_workshop +
    scores.won_tournament
  );
}

export async function listSessionFeedback(
  prisma: PrismaClient,
  sessionId: string
): Promise<SessionFeedback[]> {
  const session = await prisma.session.findUnique({
    where: { id: sessionId },
    select: { id: true },
  });

  if (!session) {
    throw new SessionNotFoundError();
  }

  return prisma.sessionFeedback.findMany({
    where: { session_id: sessionId },
    orderBy: { created_at: 'asc' },
  });
}

export async function getStudentSessionFeedback(
  prisma: Prisma.TransactionClient,
  studentId: number,
  sessionId: string
): Promise<SessionFeedback | null> {
  return prisma.sessionFeedback.findUnique({
    where: { session_id_membership_id: { session_id: sessionId, membership_id: studentId } },
  });
}

export async function listStudentFeedback(
  prisma: PrismaClient,
  studentId: number
): Promise<SessionFeedback[]> {
  return prisma.sessionFeedback.findMany({
    where: { membership_id: studentId },
    orderBy: { session: { start_datetime: 'desc' } },
  });
}

async function assertVisibleSession(prisma: PrismaClient, sessionId: string): Promise<void> {
  const session = await prisma.session.findUnique({
    where: { id: sessionId },
    select: { status: true },
  });

  if (!session || session.status === 'draft') {
    throw new SessionNotFoundError();
  }
}

export async function listVisibleStudentFeedback(
  prisma: PrismaClient,
  studentId: number
): Promise<SessionFeedback[]> {
  return prisma.sessionFeedback.findMany({
    where: {
      membership_id: studentId,
      sent_at: { not: null },
      text: { not: '' },
      session: { status: { not: 'draft' } },
    },
    orderBy: { session: { start_datetime: 'desc' } },
  });
}

export async function getVisibleStudentSessionFeedback(
  prisma: PrismaClient,
  studentId: number,
  sessionId: string
): Promise<SessionFeedback | null> {
  await assertVisibleSession(prisma, sessionId);
  const feedback = await getStudentSessionFeedback(prisma, studentId, sessionId);

  return feedback?.sent_at && feedback.text !== '' ? feedback : null;
}

// Unlike the feedback reads above, the points reads also return sent rows with an empty message.
export async function listVisibleStudentPoints(
  prisma: PrismaClient,
  studentId: number
): Promise<SessionFeedback[]> {
  return prisma.sessionFeedback.findMany({
    where: {
      membership_id: studentId,
      sent_at: { not: null },
      session: { status: { not: 'draft' } },
    },
    orderBy: { session: { start_datetime: 'desc' } },
  });
}

export async function getVisibleStudentSessionPoints(
  prisma: PrismaClient,
  studentId: number,
  sessionId: string
): Promise<SessionFeedback | null> {
  await assertVisibleSession(prisma, sessionId);
  const feedback = await getStudentSessionFeedback(prisma, studentId, sessionId);

  return feedback?.sent_at ? feedback : null;
}

function assertEditWindow(role: Role, sessionStart: Date): void {
  if (role !== Role.ADMIN && !isWithinSessionEditWindow(sessionStart)) {
    throw new SessionFeedbackEditWindowError();
  }
}

// Locks the student row so saves and sends for the same student run one at a time. Otherwise two
// concurrent requests could both create a row, or both add the same sent points to Student.points.
async function lockStudentForSession(
  tx: Prisma.TransactionClient,
  sessionId: string,
  studentId: number
): Promise<Date> {
  const session = await tx.session.findUnique({
    where: { id: sessionId },
    select: { start_datetime: true },
  });

  if (!session) {
    throw new SessionNotFoundError();
  }

  const locked = await tx.$queryRaw<{ membership_id: number }[]>`
    SELECT "membership_id" FROM "students"
    WHERE "membership_id" = ${studentId}
    FOR UPDATE
  `;

  if (locked.length === 0) {
    throw new StudentNotFoundError();
  }

  return session.start_datetime;
}

export async function saveSessionFeedback(
  prisma: PrismaClient,
  input: SaveSessionFeedbackInput,
  role: Role
): Promise<SessionFeedback> {
  const { sessionId, studentId, text, staffId } = input;
  const scores = toSessionPointScores(input.points);

  return prisma.$transaction(
    async (tx) => {
      const sessionStart = await lockStudentForSession(tx, sessionId, studentId);
      assertEditWindow(role, sessionStart);

      // TODO: Validate student enrollment once the attendance table exists.
      // TODO: Restrict coaches/volunteers to assigned sessions once session assignment exists.

      const existing = await getStudentSessionFeedback(tx, studentId, sessionId);

      if (!existing) {
        return tx.sessionFeedback.create({
          data: {
            session_id: sessionId,
            membership_id: studentId,
            text,
            ...scores,
            given_by: staffId,
            updated_by: staffId,
          },
        });
      }

      const feedback = await tx.sessionFeedback.update({
        where: { id: existing.id },
        data: { text, ...scores, updated_by: staffId },
      });

      // Sent points already count toward the student's total, and edits to them go out right away.
      if (existing.sent_at) {
        const delta = sumSessionPoints(feedback) - sumSessionPoints(existing);

        if (delta !== 0) {
          await tx.student.update({
            where: { membership_id: studentId },
            data: { points: { increment: delta } },
          });
        }
      }

      return feedback;
    },
    { isolationLevel: 'ReadCommitted' }
  );
}

export async function sendSessionFeedback(
  prisma: PrismaClient,
  sessionId: string,
  studentId: number,
  role: Role
): Promise<SessionFeedback> {
  return prisma.$transaction(
    async (tx) => {
      const sessionStart = await lockStudentForSession(tx, sessionId, studentId);
      const existing = await getStudentSessionFeedback(tx, studentId, sessionId);

      if (!existing) {
        throw new SessionFeedbackNotFoundError();
      }

      // Sending again keeps the original sent_at, even after the edit window has closed.
      if (existing.sent_at) {
        return existing;
      }

      assertEditWindow(role, sessionStart);

      const feedback = await tx.sessionFeedback.update({
        where: { id: existing.id },
        data: { sent_at: new Date() },
      });
      const total = sumSessionPoints(feedback);

      if (total !== 0) {
        await tx.student.update({
          where: { membership_id: studentId },
          data: { points: { increment: total } },
        });
      }

      return feedback;
    },
    { isolationLevel: 'ReadCommitted' }
  );
}
