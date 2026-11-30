export const pointsTypeDefs = `#graphql
  enum PointsTransactionKind {
    REDEMPTION
    ADJUSTMENT
  }

  "A points change that didn't come from session feedback: a reward redemption or a staff adjustment."
  type PointsTransaction {
    id: UUID!
    studentId: Int!
    kind: PointsTransactionKind!
    "Negative for redemptions. Never 0."
    amount: Int!
    "Set for redemptions only."
    rewardId: UUID
    note: String
    "The student or parent who redeemed, or the staff member who made the adjustment."
    createdById: UUID!
    "ISO 8601"
    createdAt: String!
  }
`;
