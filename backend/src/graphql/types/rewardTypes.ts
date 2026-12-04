export const rewardTypeDefs = `#graphql
  "Something students can spend points on."
  type Reward {
    id: UUID!
    title: String!
    description: String
    "Points it costs to redeem. Always positive."
    cost: Int!
    "The uploaded image's file ID. Students can't download reward images until the files service supports them."
    imageId: UUID
    "Most times one student can redeem this reward, or null for no limit."
    redemptionLimit: Int
    "Most times this reward can be redeemed across all students, or null for no limit."
    stockLimit: Int
    "How many more can be redeemed across all students, or null if there's no stock limit."
    stockRemaining: Int
    "ISO 8601. Archived rewards are hidden from students."
    archivedAt: String
    "ISO 8601"
    createdAt: String!
    "ISO 8601"
    updatedAt: String!
  }

  input CreateRewardInput {
    "At most 100 characters."
    title: String!
    "At most 1,000 characters. Empty means no description."
    description: String
    cost: Int!
    "A file whose upload has finished."
    imageId: UUID
    redemptionLimit: Int
    stockLimit: Int
  }

  "Leave a field out to keep it. Set description, imageId, redemptionLimit or stockLimit to null to clear it."
  input UpdateRewardInput {
    title: String
    description: String
    cost: Int
    imageId: UUID
    redemptionLimit: Int
    stockLimit: Int
    "True hides the reward from students; false shows it again."
    archived: Boolean
  }

  extend type Query {
    "Rewards, cheapest first. Archived rewards are left out unless includeArchived is true, which is admin only."
    rewards(includeArchived: Boolean = false): [Reward!]!
  }

  type RedeemRewardPayload {
    transaction: PointsTransaction!
    "The student, with their new balance in points."
    student: Student!
  }

  extend type Mutation {
    "Spend a student's points on a reward right away. Students and parents can redeem for students they manage; staff can redeem for any student. Fails with INSUFFICIENT_POINTS, REDEMPTION_LIMIT_REACHED or OUT_OF_STOCK, or NOT_FOUND for a missing or archived reward or student."
    redeemReward(rewardId: UUID!, studentId: Int!): RedeemRewardPayload!

    "Admin only."
    createReward(input: CreateRewardInput!): Reward!

    "Admin only."
    updateReward(id: UUID!, input: UpdateRewardInput!): Reward!
  }
`;
