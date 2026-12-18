import type { PointsTransaction } from '../../../generated/client';

export const pointsTransactionResolvers = {
  PointsTransaction: {
    studentId: (transaction: PointsTransaction) => transaction.membership_id,
    rewardId: (transaction: PointsTransaction) => transaction.reward_id,
    createdById: (transaction: PointsTransaction) => transaction.created_by,
    createdAt: (transaction: PointsTransaction) => transaction.created_at.toISOString(),
  },
};
