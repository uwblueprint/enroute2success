import { makeExecutableSchema } from '@graphql-tools/schema';
import { UUIDResolver } from 'graphql-scalars';
import type { GraphQLContext } from './context';
import { adminResolvers } from './resolvers/adminResolvers';
import { announcementResolvers } from './resolvers/announcementResolvers';
import { pointsTransactionResolvers } from './resolvers/pointsTransactionResolvers';
import { rewardResolvers } from './resolvers/rewardResolvers';
import { sessionFeedbackResolvers } from './resolvers/sessionFeedbackResolvers';
import { homeworkResolvers } from './resolvers/homeworkResolvers';
import { sessionResolvers } from './resolvers/sessionResolvers';
import { userResolvers } from './resolvers/userResolvers';
import { adminTypeDefs } from './types/adminTypes';
import { announcementTypeDefs } from './types/announcementTypes';
import { fileTypeDefs } from './types/fileTypes';
import { homeworkTypeDefs } from './types/homeworkTypes';
import { pointsTypeDefs } from './types/pointsTypes';
import { rewardTypeDefs } from './types/rewardTypes';
import { sessionFeedbackTypeDefs } from './types/sessionFeedbackTypes';
import { sessionTypeDefs } from './types/sessionTypes';
import { userTypeDefs } from './types/userTypes';

const baseTypeDefs = `#graphql
  scalar UUID

  type HealthStatus {
    ok: Boolean!
    databaseConnected: Boolean!
    timestamp: String!
  }

  type Query {
    health: HealthStatus!
  }

  type Mutation
`;

const baseResolvers = {
  UUID: UUIDResolver,

  Query: {
    health: async (_parent: unknown, _args: unknown, ctx: GraphQLContext) => {
      let databaseConnected = false;

      try {
        await ctx.prisma.$queryRaw`SELECT 1`;
        databaseConnected = true;
      } catch (err) {
        console.error('[health] database check failed:', err);
        databaseConnected = false;
      }

      return {
        ok: true,
        databaseConnected,
        timestamp: new Date().toISOString(),
      };
    },
  },
};

export const schema = makeExecutableSchema<GraphQLContext>({
  typeDefs: [
    baseTypeDefs,
    userTypeDefs,
    sessionTypeDefs,
    announcementTypeDefs,
    fileTypeDefs,
    homeworkTypeDefs,
    sessionFeedbackTypeDefs,
    pointsTypeDefs,
    rewardTypeDefs,
    adminTypeDefs,
  ],
  resolvers: [
    baseResolvers,
    userResolvers,
    sessionResolvers,
    announcementResolvers,
    sessionFeedbackResolvers,
    homeworkResolvers,
    pointsTransactionResolvers,
    rewardResolvers,
    adminResolvers,
  ],
});
