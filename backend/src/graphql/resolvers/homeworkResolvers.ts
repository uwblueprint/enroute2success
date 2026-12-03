import { GraphQLError } from 'graphql';
import type { File, Homework } from '../../../generated/client';
import {
  getSessionWithStudentHomework,
  listSessionHomework,
  listStudentHomework,
} from '../../services/homeworkService';
import { requireManagedActiveStudentId, requireRole, staffRoles } from '../../utils/auth';
import type { GraphQLContext } from '../context';

type SessionHomeworkArgs = {
  sessionId: string;
  sent?: boolean | null;
};

function sessionNotFound(sessionId: string): GraphQLError {
  return new GraphQLError('Session not found', {
    extensions: { code: 'NOT_FOUND', id: sessionId },
  });
}

export const homeworkResolvers = {
  Query: {
    sessionHomework: async (_parent: unknown, args: SessionHomeworkArgs, ctx: GraphQLContext) => {
      requireRole(ctx.auth, staffRoles);

      const homework = await listSessionHomework(ctx.prisma, args.sessionId, args.sent);
      if (homework === null) {
        throw sessionNotFound(args.sessionId);
      }

      return homework;
    },

    myHomework: async (_parent: unknown, _args: unknown, ctx: GraphQLContext) => {
      const studentId = await requireManagedActiveStudentId(ctx.prisma, ctx.auth);
      return listStudentHomework(ctx.prisma, studentId);
    },

    mySessionHomework: async (
      _parent: unknown,
      { sessionId }: { sessionId: string },
      ctx: GraphQLContext
    ) => {
      const studentId = await requireManagedActiveStudentId(ctx.prisma, ctx.auth);
      const session = await getSessionWithStudentHomework(ctx.prisma, sessionId, studentId);
      if (!session) {
        throw sessionNotFound(sessionId);
      }

      return session.homework[0] ?? null;
    },
  },

  Homework: {
    sessionId: (homework: Homework) => homework.session_id,
    studentId: (homework: Homework) => homework.receiver,
    giverId: (homework: Homework) => homework.giver,
    sentAt: (homework: Homework) => homework.sent_at?.toISOString() ?? null,
    createdAt: (homework: Homework) => homework.created_at.toISOString(),
    updatedAt: (homework: Homework) => homework.updated_at.toISOString(),
  },

  File: {
    originalName: (file: File) => file.original_name,
    mimeType: (file: File) => file.mime_type,
    sizeBytes: (file: File) => file.size_bytes,
    status: (file: File) => file.status.toUpperCase(),
    createdAt: (file: File) => file.created_at.toISOString(),
  },
};
