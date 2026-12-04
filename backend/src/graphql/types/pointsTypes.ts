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

  enum PointsHistoryKind {
    SESSION
    REDEMPTION
    ADJUSTMENT
  }

  enum PointsHistoryFilter {
    ALL
    "Entries that added points."
    EARNED
    "Entries that took points away."
    SPENT
  }

  "One change to a student's balance."
  type PointsHistoryEntry {
    "The session feedback ID for SESSION entries, otherwise the points transaction ID."
    id: UUID!
    kind: PointsHistoryKind!
    "Positive for points earned, negative for points spent or taken away."
    amount: Int!
    "ISO 8601. The session's start for SESSION entries, otherwise when the redemption or adjustment happened."
    occurredAt: String!
    "SESSION entries only."
    sessionId: UUID
    "SESSION entries only."
    sessionName: String
    "REDEMPTION entries only."
    rewardId: UUID
    "REDEMPTION entries only."
    rewardTitle: String
    "ADJUSTMENT entries only, and only if staff left one."
    note: String
  }

  extend type Query {
    "Everything that changed a student's balance, newest first: points from sent session feedback, reward redemptions, and staff adjustments. Session feedback worth 0 points and feedback for draft sessions are left out. Staff can view any student; students and parents can only view students they manage."
    studentPointsHistory(studentId: Int!, filter: PointsHistoryFilter = ALL): [PointsHistoryEntry!]!
  }

  type AdjustStudentPointsPayload {
    transaction: PointsTransaction!
    "The student, with their new balance in points."
    student: Student!
  }

  extend type Mutation {
    "Add points to a student (positive amount) or take them away (negative), with an optional note of at most 500 characters. The balance can go below 0. Admins and coaches only."
    adjustStudentPoints(studentId: Int!, amount: Int!, note: String): AdjustStudentPointsPayload!
  }
`;
