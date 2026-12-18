import { GraphQLError } from 'graphql';
import { Role } from '../../../generated/client';
import type { Reward } from '../../../generated/client';
import {
  createReward,
  listRewards,
  RewardImageNotFoundError,
  RewardNotFoundError,
  updateReward,
} from '../../services/rewardService';
import type { UpdateRewardInput } from '../../services/rewardService';
import { allRoles, requireRole } from '../../utils/auth';
import {
  badUserInput,
  validateOptionalPositiveInt,
  validatePositiveInt,
  validateRewardDescription,
  validateRewardTitle,
} from '../../utils/validation';
import type { GraphQLContext } from '../context';

type CreateRewardArgs = {
  input: {
    title: string;
    description?: string | null;
    cost: number;
    imageId?: string | null;
    redemptionLimit?: number | null;
    stockLimit?: number | null;
  };
};

type UpdateRewardArgs = {
  id: string;
  input: {
    title?: string | null;
    description?: string | null;
    cost?: number | null;
    imageId?: string | null;
    redemptionLimit?: number | null;
    stockLimit?: number | null;
    archived?: boolean | null;
  };
};

function toRewardError(error: unknown, rewardId?: string): unknown {
  if (error instanceof RewardNotFoundError) {
    return new GraphQLError(error.message, { extensions: { code: 'NOT_FOUND', id: rewardId } });
  }

  if (error instanceof RewardImageNotFoundError) {
    return badUserInput(error.message, 'imageId');
  }

  return error;
}

function requireNonNull<T>(value: T | null, field: string): T {
  if (value === null) {
    throw badUserInput(`${field} cannot be null`, field);
  }

  return value;
}

export const rewardResolvers = {
  Query: {
    rewards: async (
      _parent: unknown,
      args: { includeArchived?: boolean | null },
      ctx: GraphQLContext
    ): Promise<Reward[]> => {
      const includeArchived = args.includeArchived ?? false;
      requireRole(ctx.auth, includeArchived ? [Role.ADMIN] : allRoles);

      return listRewards(ctx.prisma, includeArchived);
    },
  },

  Mutation: {
    createReward: async (
      _parent: unknown,
      args: CreateRewardArgs,
      ctx: GraphQLContext
    ): Promise<Reward> => {
      requireRole(ctx.auth, [Role.ADMIN]);
      const { input } = args;

      try {
        return await createReward(ctx.prisma, {
          title: validateRewardTitle(input.title),
          description: validateRewardDescription(input.description ?? null),
          cost: validatePositiveInt(input.cost, 'cost'),
          imageId: input.imageId ?? null,
          redemptionLimit: validateOptionalPositiveInt(
            input.redemptionLimit ?? null,
            'redemptionLimit'
          ),
          stockLimit: validateOptionalPositiveInt(input.stockLimit ?? null, 'stockLimit'),
        });
      } catch (error) {
        throw toRewardError(error);
      }
    },

    updateReward: async (
      _parent: unknown,
      args: UpdateRewardArgs,
      ctx: GraphQLContext
    ): Promise<Reward> => {
      requireRole(ctx.auth, [Role.ADMIN]);
      const { input } = args;
      const update: UpdateRewardInput = {};

      if (input.title !== undefined) {
        update.title = validateRewardTitle(requireNonNull(input.title, 'title'));
      }

      if (input.description !== undefined) {
        update.description = validateRewardDescription(input.description);
      }

      if (input.cost !== undefined) {
        update.cost = validatePositiveInt(requireNonNull(input.cost, 'cost'), 'cost');
      }

      if (input.imageId !== undefined) {
        update.imageId = input.imageId;
      }

      if (input.redemptionLimit !== undefined) {
        update.redemptionLimit = validateOptionalPositiveInt(
          input.redemptionLimit,
          'redemptionLimit'
        );
      }

      if (input.stockLimit !== undefined) {
        update.stockLimit = validateOptionalPositiveInt(input.stockLimit, 'stockLimit');
      }

      if (input.archived !== undefined) {
        update.archived = requireNonNull(input.archived, 'archived');
      }

      try {
        return await updateReward(ctx.prisma, args.id, update);
      } catch (error) {
        throw toRewardError(error, args.id);
      }
    },
  },

  Reward: {
    imageId: (reward: Reward) => reward.image_id,
    redemptionLimit: (reward: Reward) => reward.redemption_limit,
    stockLimit: (reward: Reward) => reward.stock_limit,
    archivedAt: (reward: Reward) => reward.archived_at?.toISOString() ?? null,
    createdAt: (reward: Reward) => reward.created_at.toISOString(),
    updatedAt: (reward: Reward) => reward.updated_at.toISOString(),
  },
};
