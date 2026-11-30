export const homeworkTypeDefs = `#graphql
  type Homework {
    id: UUID!
    sessionId: UUID!
    studentId: Int!
    giverId: UUID!
    content: String!
    files: [File!]!
    links: [String!]!
    "ISO 8601. Null while the homework is a draft that students and parents can't see."
    sentAt: String
    createdAt: String!
    updatedAt: String!
  }

  input HomeworkAssignmentInput {
    studentIds: [Int!]!
    content: String!
    fileIds: [UUID!]!
    links: [String!]!
  }

  input UpdateHomeworkInput {
    content: String!
    fileIds: [UUID!]!
    links: [String!]!
  }

  extend type Query {
    "Staff only. Omit sent for all homework or filter by draft (false) or published (true)."
    sessionHomework(sessionId: UUID!, sent: Boolean): [Homework!]!

    "Parent/Student only. Published homework for the active student, newest session first."
    myHomework: [Homework!]!

    "Parent/Student only. Published homework for the active student, or null. Draft or missing sessions return NOT_FOUND."
    mySessionHomework(sessionId: UUID!): Homework
  }

  extend type Mutation {
    "Staff only. Save assignments as drafts or edit previously published homework in place."
    saveHomework(sessionId: UUID!, assignments: [HomeworkAssignmentInput!]!): [Homework!]!

    "Staff only. Edit one assignment while preserving its publication status."
    updateHomework(id: UUID!, input: UpdateHomeworkInput!): Homework!

    "Staff only. Publish homework for the selected students or edit their published assignments."
    sendHomework(sessionId: UUID!, assignments: [HomeworkAssignmentInput!]!): [Homework!]!
  }
`;
