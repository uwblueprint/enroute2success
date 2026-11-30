import { GraphQLError } from 'graphql';
import type { File, Homework } from '../../../generated/client';
import {
  getSessionWithStudentHomework,
  HomeworkEditWindowError,
  HomeworkReferenceNotFoundError,
  InvalidHomeworkError,
  listSessionHomework,
  listStudentHomework,
  saveHomework,
  updateHomework,
  type HomeworkAssignmentInput,
  type UpdateHomeworkInput,
} from '../../services/homeworkService';
import { SessionNotFoundError, StudentNotFoundError } from '../../services/sessionFeedbackService';
import { requireManagedActiveStudentId, requireRole, staffRoles } from '../../utils/auth';
import { badUserInput } from '../../utils/validation';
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

function validateHomeworkInput(input: UpdateHomeworkInput): UpdateHomeworkInput {
  for (const link of input.links) {
    if (!/^https?:\/\//i.test(link) || !URL.canParse(link)) {
      throw badUserInput('Links must be absolute HTTP or HTTPS URLs', 'links');
    }
  }
  const fileIds = [...new Set(input.fileIds.map((id) => id.toLowerCase()))];
  return { content: input.content, links: input.links, fileIds };
}

function validateAssignments(assignments: HomeworkAssignmentInput[]): HomeworkAssignmentInput[] {
  if (!assignments.length) {
    throw badUserInput('Provide at least one assignment group', 'assignments');
  }
  const seen = new Set<number>();
  return assignments.map((group) => {
    if (!group.studentIds.length) {
      throw badUserInput('Select at least one student per group', 'studentIds');
    }
    for (const id of group.studentIds) {
      if (seen.has(id)) throw badUserInput('Select each student only once', 'studentIds');
      seen.add(id);
    }
    return { ...validateHomeworkInput(group), studentIds: group.studentIds };
  });
}

function toHomeworkError(error: unknown) {
  if (
    error instanceof SessionNotFoundError ||
    error instanceof StudentNotFoundError ||
    error instanceof HomeworkReferenceNotFoundError
  ) {
    return new GraphQLError(error.message, { extensions: { code: 'NOT_FOUND' } });
  }
  if (error instanceof HomeworkEditWindowError) {
    return new GraphQLError(error.message, { extensions: { code: 'FORBIDDEN' } });
  }
  if (error instanceof InvalidHomeworkError) return badUserInput(error.message, error.field);
  return error;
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

  Mutation: {
    saveHomework: async (
      _parent: unknown,
      { sessionId, assignments }: { sessionId: string; assignments: HomeworkAssignmentInput[] },
      ctx: GraphQLContext
    ) => {
      const caller = requireRole(ctx.auth, staffRoles);
      const groups = validateAssignments(assignments);
      try {
        return await saveHomework(ctx.prisma, sessionId, groups, caller.userId, caller.role);
      } catch (error) {
        throw toHomeworkError(error);
      }
    },

    updateHomework: async (
      _parent: unknown,
      { id, input }: { id: string; input: UpdateHomeworkInput },
      ctx: GraphQLContext
    ) => {
      const caller = requireRole(ctx.auth, staffRoles);
      const changes = validateHomeworkInput(input);
      try {
        return await updateHomework(ctx.prisma, id, changes, caller.role);
      } catch (error) {
        throw toHomeworkError(error);
      }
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
