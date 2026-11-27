import { GraphQLError } from 'graphql';
import type { File, Homework } from '../../../generated/client';
import { listSessionHomework } from '../../services/homeworkService';
import { requireRole, staffRoles } from '../../utils/auth';
import type { GraphQLContext } from '../context';

type SessionHomeworkArgs = {
  sessionId: string;
  sent?: boolean | null;
};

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
