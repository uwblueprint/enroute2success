import { GraphQLError } from 'graphql';
import { Role } from '../../../generated/client';
import type { PointsTransaction, Student } from '../../../generated/client';
import { adjustStudentPoints, listPointsHistory } from '../../services/pointsService';
import type { PointsHistoryEntry, PointsHistoryFilter } from '../../services/pointsService';
import { StudentNotFoundError } from '../../services/sessionFeedbackService';
import { allRoles, assertManagesStudent, requireRole } from '../../utils/auth';
import {
  validatePointsAdjustment,
  validatePointsNote,
  validatePositiveInt,
} from '../../utils/validation';
import type { GraphQLContext } from '../context';

type AdjustStudentPointsArgs = {
  studentId: number;
  amount: number;
  note?: string | null;
};

type AdjustStudentPointsPayload = {
  transaction: PointsTransaction;
  student: Student;
};

export const pointsResolvers = {
  Query: {
    studentPointsHistory: async (
      _parent: unknown,
      args: { studentId: number; filter?: PointsHistoryFilter | null },
      ctx: GraphQLContext
    ): Promise<PointsHistoryEntry[]> => {
      const caller = requireRole(ctx.auth, allRoles);
      const studentId = validatePositiveInt(args.studentId, 'studentId');

      if (caller.role === Role.STUDENT) {
        await assertManagesStudent(ctx.prisma, caller.userId, studentId);
      }

      return listPointsHistory(ctx.prisma, studentId, args.filter ?? 'ALL');
    },
  },

  Mutation: {
    adjustStudentPoints: async (
      _parent: unknown,
      args: AdjustStudentPointsArgs,
      ctx: GraphQLContext
    ): Promise<AdjustStudentPointsPayload> => {
      const caller = requireRole(ctx.auth, [Role.ADMIN, Role.COACH]);
      const studentId = validatePositiveInt(args.studentId, 'studentId');
      const amount = validatePointsAdjustment(args.amount);
      const note = validatePointsNote(args.note ?? null);

      try {
        const transaction = await adjustStudentPoints(ctx.prisma, {
          studentId,
          amount,
          note,
          staffId: caller.userId,
        });
        const student = await ctx.prisma.student.findUniqueOrThrow({
          where: { membership_id: studentId },
        });
        return { transaction, student };
      } catch (error) {
        if (error instanceof StudentNotFoundError) {
          throw new GraphQLError(error.message, {
            extensions: { code: 'NOT_FOUND', id: studentId },
          });
        }

        throw error;
      }
    },
  },

  PointsHistoryEntry: {
    occurredAt: (entry: PointsHistoryEntry) => entry.occurredAt.toISOString(),
  },

  PointsTransaction: {
    studentId: (transaction: PointsTransaction) => transaction.membership_id,
    rewardId: (transaction: PointsTransaction) => transaction.reward_id,
    createdById: (transaction: PointsTransaction) => transaction.created_by,
    createdAt: (transaction: PointsTransaction) => transaction.created_at.toISOString(),
  },
};
