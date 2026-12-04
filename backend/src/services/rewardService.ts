import { PointsTransactionKind } from '../../generated/client';
import type { PointsTransaction, Prisma, PrismaClient, Reward } from '../../generated/client';
import { lockStudentPoints } from './pointsService';

export type CreateRewardInput = {
  title: string;
  description: string | null;
  cost: number;
  imageId: string | null;
  redemptionLimit: number | null;
  stockLimit: number | null;
};

// Omitted fields stay as they are. Null clears a nullable field.
export type UpdateRewardInput = Partial<CreateRewardInput> & {
  archived?: boolean;
};

export class RewardNotFoundError extends Error {
  constructor() {
    super('Reward not found');
    this.name = 'RewardNotFoundError';
  }
}

export class RewardImageNotFoundError extends Error {
  constructor() {
    super('Image not found, or its upload has not finished');
    this.name = 'RewardImageNotFoundError';
  }
}

export class InsufficientPointsError extends Error {
  constructor(balance: number, cost: number) {
    super(`This reward costs ${cost} points, but the balance is ${balance}`);
    this.name = 'InsufficientPointsError';
  }
}

export class RedemptionLimitReachedError extends Error {
  constructor(limit: number) {
    super(`This reward can only be redeemed ${limit} time${limit === 1 ? '' : 's'} per student`);
    this.name = 'RedemptionLimitReachedError';
  }
}

export class OutOfStockError extends Error {
  constructor() {
    super('This reward is out of stock');
    this.name = 'OutOfStockError';
  }
}

async function assertImageReady(prisma: PrismaClient, imageId: string | null): Promise<void> {
  if (imageId === null) {
    return;
  }

  const file = await prisma.file.findUnique({ where: { id: imageId }, select: { status: true } });

  if (!file || file.status !== 'ready') {
    throw new RewardImageNotFoundError();
  }
}

export async function listRewards(
  prisma: PrismaClient,
  includeArchived: boolean
): Promise<Reward[]> {
  return prisma.reward.findMany({
    where: includeArchived ? {} : { archived_at: null },
    orderBy: [{ cost: 'asc' }, { title: 'asc' }],
  });
}

export async function createReward(
  prisma: PrismaClient,
  input: CreateRewardInput
): Promise<Reward> {
  await assertImageReady(prisma, input.imageId);

  return prisma.reward.create({
    data: {
      title: input.title,
      description: input.description,
      cost: input.cost,
      image_id: input.imageId,
      redemption_limit: input.redemptionLimit,
      stock_limit: input.stockLimit,
    },
  });
}

export async function updateReward(
  prisma: PrismaClient,
  rewardId: string,
  input: UpdateRewardInput
): Promise<Reward> {
  const existing = await prisma.reward.findUnique({ where: { id: rewardId } });

  if (!existing) {
    throw new RewardNotFoundError();
  }

  if (input.imageId !== undefined) {
    await assertImageReady(prisma, input.imageId);
  }

  const data: Prisma.RewardUncheckedUpdateInput = {
    title: input.title,
    description: input.description,
    cost: input.cost,
    image_id: input.imageId,
    redemption_limit: input.redemptionLimit,
    stock_limit: input.stockLimit,
  };

  // Archiving an archived reward keeps its original archived_at.
  if (input.archived !== undefined && input.archived !== (existing.archived_at !== null)) {
    data.archived_at = input.archived ? new Date() : null;
  }

  return prisma.reward.update({ where: { id: rewardId }, data });
}

// Null when the reward has no stock limit.
export async function getStockRemaining(
  prisma: PrismaClient,
  reward: Reward
): Promise<number | null> {
  if (reward.stock_limit === null) {
    return null;
  }

  const redeemed = await prisma.pointsTransaction.count({
    where: { reward_id: reward.id, kind: PointsTransactionKind.REDEMPTION },
  });

  return Math.max(reward.stock_limit - redeemed, 0);
}

export async function redeemReward(
  prisma: PrismaClient,
  rewardId: string,
  studentId: number,
  userId: string
): Promise<PointsTransaction> {
  return prisma.$transaction(
    async (tx) => {
      // Lock order: student, then reward. Redemptions of the same reward by different students
      // queue on the reward row, so stock can't be oversold.
      const balance = await lockStudentPoints(tx, studentId);
      await tx.$queryRaw`SELECT 1 FROM "rewards" WHERE "id" = ${rewardId}::uuid FOR UPDATE`;
      const reward = await tx.reward.findUnique({ where: { id: rewardId } });

      if (!reward || reward.archived_at) {
        throw new RewardNotFoundError();
      }

      if (balance < reward.cost) {
        throw new InsufficientPointsError(balance, reward.cost);
      }

      if (reward.redemption_limit !== null) {
        const redeemedByStudent = await tx.pointsTransaction.count({
          where: {
            reward_id: reward.id,
            membership_id: studentId,
            kind: PointsTransactionKind.REDEMPTION,
          },
        });

        if (redeemedByStudent >= reward.redemption_limit) {
          throw new RedemptionLimitReachedError(reward.redemption_limit);
        }
      }

      if (reward.stock_limit !== null) {
        const redeemed = await tx.pointsTransaction.count({
          where: { reward_id: reward.id, kind: PointsTransactionKind.REDEMPTION },
        });

        if (redeemed >= reward.stock_limit) {
          throw new OutOfStockError();
        }
      }

      const transaction = await tx.pointsTransaction.create({
        data: {
          membership_id: studentId,
          kind: PointsTransactionKind.REDEMPTION,
          amount: -reward.cost,
          reward_id: reward.id,
          created_by: userId,
        },
      });

      await tx.student.update({
        where: { membership_id: studentId },
        data: { points: { decrement: reward.cost } },
      });

      return transaction;
    },
    { isolationLevel: 'ReadCommitted' }
  );
}
