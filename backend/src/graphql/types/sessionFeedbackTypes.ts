export const sessionFeedbackTypeDefs = `#graphql
  "A coach's message and points for one student in one session, saved and sent together."
  type SessionFeedback {
    id: ID!
    sessionId: UUID!
    studentId: Int!
    givenById: UUID!
    updatedById: UUID!
    "Can be empty when a coach only awards points. Students and parents don't see feedback with an empty message through the feedback queries."
    text: String!
    points: SessionPoints!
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
  }

  extend type Query {
    "All feedback for a session in creation order, including drafts. Staff only."
    sessionFeedback(sessionId: UUID!): [SessionFeedback!]!

    "Feedback for one student in a session, or null if none exists. Staff can view any student, including drafts; students and parents can only view sent, non-empty feedback for students they manage, and get NOT_FOUND for draft sessions."
    studentSessionFeedback(studentId: Int!, sessionId: UUID!): SessionFeedback

    "All feedback for a student, newest session first. Staff can view any student, including drafts; students and parents can only view sent, non-empty feedback for students they manage."
    studentFeedback(studentId: Int!): [SessionFeedback!]!

    "Same rows as sessionFeedback. Staff only."
    sessionPointsForSession(sessionId: UUID!): [SessionFeedback!]!

    "Feedback for one student in a session, including drafts, or null if none exists. Returns NOT_FOUND if the session or student does not exist. Staff only."
    studentSessionPoints(studentId: Int!, sessionId: UUID!): SessionFeedback

    "Sent feedback for the active student, newest session first, including feedback with an empty message. Students and parents only."
    myPoints: [SessionFeedback!]!

    "Sent feedback for the active student in a session, including feedback with an empty message, or null if there is none. Returns NOT_FOUND for draft sessions. Students and parents only."
    mySessionPoints(sessionId: UUID!): SessionFeedback
  }

  extend type Mutation {
    "Create or update a student's feedback for a session. Unsent feedback stays a draft; edits to sent feedback are visible right away and update the student's points total. Staff only."
    saveSessionFeedback(input: SaveSessionFeedbackInput!): SessionFeedback!

    "Send saved feedback so the student and their parents can see it, and add its points to the student's total. Sending again returns it unchanged. Returns NOT_FOUND if nothing has been saved yet. Staff only."
    sendSessionFeedback(sessionId: UUID!, studentId: Int!): SessionFeedback!
  }
`;
