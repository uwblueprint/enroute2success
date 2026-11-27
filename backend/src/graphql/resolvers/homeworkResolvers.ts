import { GraphQLError } from 'graphql';
import { Role, type File, type Homework } from '../../../generated/client';
import { listSessionHomework, listStudentHomework } from '../../services/homeworkService';
import { managesStudent } from '../../services/userService';
import { requireRole, staffRoles } from '../../utils/auth';
import type { GraphQLContext } from '../context';

type SessionHomeworkArgs = {
  sessionId: string;
  sent?: boolean | null;
};

async function requireManagedActiveStudentId(ctx: GraphQLContext): Promise<number> {
  const { userId, activeStudentId } = requireRole(ctx.auth, [Role.STUDENT]);
  if (activeStudentId === null) {
    throw new GraphQLError('No active student selected', { extensions: { code: 'FORBIDDEN' } });
  }
  if (!(await managesStudent(ctx.prisma, userId, activeStudentId))) {
    throw new GraphQLError('You do not manage this student', { extensions: { code: 'FORBIDDEN' } });
  }

  return activeStudentId;
}

export const homeworkResolvers = {
  Query: {
    sessionHomework: async (_parent: unknown, args: SessionHomeworkArgs, ctx: GraphQLContext) => {
      requireRole(ctx.auth, staffRoles);

      const homework = await listSessionHomework(ctx.prisma, args.sessionId, args.sent);
      if (homework === null) {
        throw new GraphQLError('Session not found', {
          extensions: { code: 'NOT_FOUND', id: args.sessionId },
        });
      }

      return homework;
    },

    myHomework: async (_parent: unknown, _args: unknown, ctx: GraphQLContext) => {
      const studentId = await requireManagedActiveStudentId(ctx);
      return listStudentHomework(ctx.prisma, studentId);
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
