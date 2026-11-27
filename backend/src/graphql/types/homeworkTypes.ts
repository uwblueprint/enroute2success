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
    "Staff only. Omit sent for all assignments, use false for drafts or true for published homework."
    sessionHomework(sessionId: UUID!, sent: Boolean): [Homework!]!

    "Published homework for the active student in non-draft sessions, newest session first."
    myHomework: [Homework!]!
  }
`;
