import { GraphQLError } from 'graphql';
import { Role } from '../../../generated/client';
import type { SessionFeedback } from '../../../generated/client';
import {
  getStudentSessionFeedback,
  getVisibleStudentSessionFeedback,
  listSessionFeedback,
  listStudentFeedback,
  listVisibleStudentFeedback,
  listVisibleStudentPoints,
  getVisibleStudentSessionPoints,
  saveSessionFeedback,
  sendSessionFeedback,
  SessionFeedbackEditWindowError,
  SessionFeedbackNotFoundError,
  SessionNotFoundError,
  StudentNotFoundError,
  sumSessionPoints,
} from '../../services/sessionFeedbackService';
import type { SessionPointsInput } from '../../services/sessionFeedbackService';
import { allRoles, assertManagesStudent, requireRole, staffRoles } from '../../utils/auth';
import {
  validateFeedbackText,
  validatePositiveInt,
  validateSessionPoints,
} from '../../utils/validation';
import type { GraphQLContext } from '../context';

type SessionArgs = {
  sessionId: string;
};

type StudentArgs = {
  studentId: number;
};

type StudentSessionArgs = SessionArgs & StudentArgs;

type SaveSessionFeedbackArgs = {
  input: {
    sessionId: string;
    studentId: number;
    text: string;
    points: SessionPointsInput;
  };
};

function toGraphQLError(error: unknown, sessionId: string, studentId?: number): unknown {
  if (error instanceof SessionNotFoundError) {
    return new GraphQLError(error.message, { extensions: { code: 'NOT_FOUND', id: sessionId } });
  }

  if (error instanceof StudentNotFoundError) {
    return new GraphQLError(error.message, { extensions: { code: 'NOT_FOUND', id: studentId } });
  }

  if (error instanceof SessionFeedbackNotFoundError) {
    return new GraphQLError(error.message, { extensions: { code: 'NOT_FOUND' } });
  }

  if (error instanceof SessionFeedbackEditWindowError) {
    return new GraphQLError(error.message, { extensions: { code: 'FORBIDDEN' } });
  }

  return error;
}

function requireActiveStudent(ctx: GraphQLContext): number {
  const caller = requireRole(ctx.auth, [Role.STUDENT]);

  if (caller.activeStudentId === null) {
    throw new GraphQLError('No active student selected', {
      extensions: { code: 'FORBIDDEN' },
    });
  }

  return caller.activeStudentId;
}

export const sessionFeedbackResolvers = {
  Query: {
    sessionFeedback: async (
      _parent: unknown,
      args: SessionArgs,
      ctx: GraphQLContext
    ): Promise<SessionFeedback[]> => {
      requireRole(ctx.auth, staffRoles);

      try {
        return await listSessionFeedback(ctx.prisma, args.sessionId);
      } catch (error) {
        throw toGraphQLError(error, args.sessionId);
      }
    },

    studentSessionFeedback: async (
      _parent: unknown,
      args: StudentSessionArgs,
      ctx: GraphQLContext
    ): Promise<SessionFeedback | null> => {
      const caller = requireRole(ctx.auth, allRoles);
      const studentId = validatePositiveInt(args.studentId, 'studentId');

      if (caller.role !== Role.STUDENT) {
        return getStudentSessionFeedback(ctx.prisma, studentId, args.sessionId);
      }

      await assertManagesStudent(ctx.prisma, caller.userId, studentId);

      try {
        return await getVisibleStudentSessionFeedback(ctx.prisma, studentId, args.sessionId);
      } catch (error) {
        throw toGraphQLError(error, args.sessionId, studentId);
      }
    },

    studentFeedback: async (
      _parent: unknown,
      args: StudentArgs,
      ctx: GraphQLContext
    ): Promise<SessionFeedback[]> => {
      const caller = requireRole(ctx.auth, allRoles);
      const studentId = validatePositiveInt(args.studentId, 'studentId');

      if (caller.role !== Role.STUDENT) {
        return listStudentFeedback(ctx.prisma, studentId);
      }

      await assertManagesStudent(ctx.prisma, caller.userId, studentId);

      return listVisibleStudentFeedback(ctx.prisma, studentId);
    },

    sessionPointsForSession: async (
      _parent: unknown,
      args: SessionArgs,
      ctx: GraphQLContext
    ): Promise<SessionFeedback[]> => {
      requireRole(ctx.auth, staffRoles);

      try {
        return await listSessionFeedback(ctx.prisma, args.sessionId);
      } catch (error) {
        throw toGraphQLError(error, args.sessionId);
      }
    },

    studentSessionPoints: async (
      _parent: unknown,
      args: StudentSessionArgs,
      ctx: GraphQLContext
    ): Promise<SessionFeedback | null> => {
      requireRole(ctx.auth, staffRoles);

      const { sessionId, studentId } = args;
      const feedback = await getStudentSessionFeedback(ctx.prisma, studentId, sessionId);
      if (feedback) {
        return feedback;
      }

      const [sessionCount, studentCount] = await Promise.all([
        ctx.prisma.session.count({ where: { id: sessionId } }),
        ctx.prisma.student.count({ where: { membership_id: studentId } }),
      ]);

      if (sessionCount && studentCount) {
        return null;
      }

      const { name, id } =
        sessionCount === 0
          ? { name: 'Session', id: sessionId }
          : { name: 'Student', id: studentId };
      throw new GraphQLError(`${name} not found`, { extensions: { code: 'NOT_FOUND', id } });
    },

    myPoints: async (
      _parent: unknown,
      _args: unknown,
      ctx: GraphQLContext
    ): Promise<SessionFeedback[]> => {
      return listVisibleStudentPoints(ctx.prisma, requireActiveStudent(ctx));
    },

    mySessionPoints: async (
      _parent: unknown,
      args: SessionArgs,
      ctx: GraphQLContext
    ): Promise<SessionFeedback | null> => {
      const studentId = requireActiveStudent(ctx);

      try {
        return await getVisibleStudentSessionPoints(ctx.prisma, studentId, args.sessionId);
      } catch (error) {
        throw toGraphQLError(error, args.sessionId);
      }
    },
  },

  Mutation: {
    saveSessionFeedback: async (
      _parent: unknown,
      args: SaveSessionFeedbackArgs,
      ctx: GraphQLContext
    ): Promise<SessionFeedback> => {
      const caller = requireRole(ctx.auth, staffRoles);
      const { sessionId, points } = args.input;
      const studentId = validatePositiveInt(args.input.studentId, 'studentId');
      const text = validateFeedbackText(args.input.text);
      validateSessionPoints(points);

      try {
        return await saveSessionFeedback(
          ctx.prisma,
          { sessionId, studentId, text, points, staffId: caller.userId },
          caller.role
        );
      } catch (error) {
        throw toGraphQLError(error, sessionId, studentId);
      }
    },

    sendSessionFeedback: async (
      _parent: unknown,
      args: StudentSessionArgs,
      ctx: GraphQLContext
    ): Promise<SessionFeedback> => {
      const caller = requireRole(ctx.auth, staffRoles);
      const studentId = validatePositiveInt(args.studentId, 'studentId');

      try {
        return await sendSessionFeedback(ctx.prisma, args.sessionId, studentId, caller.role);
      } catch (error) {
        throw toGraphQLError(error, args.sessionId, studentId);
      }
    },
  },

  SessionFeedback: {
    sessionId: (feedback: SessionFeedback) => feedback.session_id,
    studentId: (feedback: SessionFeedback) => feedback.membership_id,
    givenById: (feedback: SessionFeedback) => feedback.given_by,
    updatedById: (feedback: SessionFeedback) => feedback.updated_by,
    points: (feedback: SessionFeedback) => feedback,
    sentAt: (feedback: SessionFeedback) => feedback.sent_at?.toISOString() ?? null,
    createdAt: (feedback: SessionFeedback) => feedback.created_at.toISOString(),
    updatedAt: (feedback: SessionFeedback) => feedback.updated_at.toISOString(),
  },

  SessionPoints: {
    extraRecognition: (feedback: SessionFeedback) => feedback.extra_recognition,
    attendedWorkshop: (feedback: SessionFeedback) => feedback.attended_workshop,
    wonTournament: (feedback: SessionFeedback) => feedback.won_tournament,
    total: sumSessionPoints,
  },
};
