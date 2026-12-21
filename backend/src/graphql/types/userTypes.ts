export const userTypeDefs = `#graphql
  enum Role {
    COACH
    VOLUNTEER
    ADMIN
    STUDENT
  }

  enum GolfHandedness {
    LEFT
    RIGHT
    BOTH
  }

  enum SkillLevel {
    BEGINNER
    INTERMEDIATE
    ADVANCED
  }

  type EmergencyContact {
    name: String!
    relationship: String
    phoneNumber: String!
  }

  type Student {
    membershipId: Int!
    firstName: String!
    lastName: String
    preferredName: String
    points: Int!
    notes: String
    allergies: [String!]!
    birthDate: String!
    "Null unless the caller is an admin, a coach, or the managing account."
    phoneNumber: String
    "Null when missing, or unless the caller is an admin, a coach, or the managing account."
    emergencyContact: EmergencyContact
    golfHandedness: GolfHandedness
    golfSkill: SkillLevel
    chessSkill: SkillLevel
  }

  type User {
    id: UUID!
    firstName: String!
    lastName: String!
    preferredName: String
    email: String!
    phoneNumber: String!
    role: Role!
    students: [Student!]!
    "ISO 8601. Null unless an admin has deactivated the account."
    deactivatedAt: String
    "ISO 8601"
    createdAt: String!
  }

  input EmergencyContactInput {
    name: String!
    relationship: String
    phoneNumber: String!
  }

  input StudentInput {
    firstName: String!
    lastName: String!
    preferredName: String
    birthDate: String!
    allergies: [String!]
    notes: String
    phoneNumber: String
    emergencyContact: EmergencyContactInput
    golfHandedness: GolfHandedness
    golfSkill: SkillLevel
    chessSkill: SkillLevel
  }

  input UpdateActiveStudentInput {
    firstName: String
    lastName: String
    birthDate: String
    phoneNumber: String
    emergencyContact: EmergencyContactInput
    golfHandedness: GolfHandedness
    golfSkill: SkillLevel
    chessSkill: SkillLevel
  }

  input LoginInput {
    email: String
    membershipId: Int
    password: String!
  }

  type AuthPayload {
    accessToken: String!
    user: User!
    managedStudents: [Student!]!
    activeStudent: Student
  }

  extend type Query {
    me: User
    allStudents: [Student!]!
    myStudents: [Student!]!
  }

  extend type Mutation {
    loginStaff(
      email: String!
      password: String!
    ): AuthPayload!

    loginStudent(input: LoginInput!): AuthPayload!

    selectActiveStudent(membershipId: Int!): AuthPayload!

    createManagedStudent(student: StudentInput!): AuthPayload!

    updateActiveStudent(input: UpdateActiveStudentInput!): Student!

    requestAccountSetup(email: String!): Boolean!

    completeAccountSetup(
      token: String!
      newPassword: String!
      firstName: String!
      lastName: String!
      phoneNumber: String!
      student: StudentInput!
    ): AuthPayload!

    refreshAccessToken: AuthPayload!

    logout: Boolean!

    adminSetPassword(
      userId: UUID!
      newPassword: String!
    ): Boolean!
  }
`;
