import type { Prisma, PrismaClient, Reward } from '../../generated/client';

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
