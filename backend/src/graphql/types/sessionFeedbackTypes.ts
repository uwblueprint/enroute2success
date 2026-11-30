export const sessionFeedbackTypeDefs = `#graphql
  "A coach's message and points for one student in one session, saved and sent together."
  type SessionFeedback {
    id: ID!
    sessionId: UUID!
    studentId: Int!
    givenById: UUID!
    updatedById: UUID!
    "Can be empty when a coach only awards points. Clients should hide an empty message."
    text: String!
    points: SessionPoints!
    "Web links the coach attached, in the order they were added."
    links: [String!]!
    "ISO 8601. Null while the feedback is a draft that students and parents can't see, and whose points don't count toward the student's total."
    sentAt: String
    "ISO 8601"
    createdAt: String!
    "ISO 8601"
    updatedAt: String!
  }

  "Each category is 0 or 1."
  type SessionPoints {
    attendance: Int!
    punctuality: Int!
    teamwork: Int!
    focus: Int!
    discipline: Int!
    respect: Int!
    sportsmanship: Int!
    extraRecognition: Int!
    attendedWorkshop: Int!
    wonTournament: Int!
    total: Int!
  }

  input SessionPointsInput {
    attendance: Int!
    punctuality: Int!
    teamwork: Int!
    focus: Int!
    discipline: Int!
    respect: Int!
    sportsmanship: Int!
    extraRecognition: Int!
    attendedWorkshop: Int!
    wonTournament: Int!
  }

  input SaveSessionFeedbackInput {
    sessionId: UUID!
    studentId: Int!
    "Can be empty."
    text: String!
    points: SessionPointsInput!
    "Replaces the saved links. Up to 10 http(s) URLs, each at most 2,048 characters. Pass [] for none."
    links: [String!]!
  }

  extend type Query {
    "All feedback for a session in creation order, including drafts. Staff only."
    sessionFeedback(sessionId: UUID!): [SessionFeedback!]!

    "Feedback for one student in a session, or null if none exists. Staff can view any student, including drafts; students and parents can only view sent feedback for students they manage, and get NOT_FOUND for draft sessions."
    studentSessionFeedback(studentId: Int!, sessionId: UUID!): SessionFeedback

    "All feedback for a student, newest session first. Staff can view any student, including drafts; students and parents can only view sent feedback for students they manage."
    studentFeedback(studentId: Int!): [SessionFeedback!]!
  }

  extend type Mutation {
    "Create or update a student's feedback for a session. Unsent feedback stays a draft; edits to sent feedback are visible right away and update the student's points total. Staff only."
    saveSessionFeedback(input: SaveSessionFeedbackInput!): SessionFeedback!

    "Send saved feedback so the student and their parents can see it, and add its points to the student's total. Sending again returns it unchanged. Returns NOT_FOUND if nothing has been saved yet. Staff only."
    sendSessionFeedback(sessionId: UUID!, studentId: Int!): SessionFeedback!
  }
`;
