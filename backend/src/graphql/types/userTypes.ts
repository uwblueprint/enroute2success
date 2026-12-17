export const userTypeDefs = `#graphql
  enum Role {
    COACH
    VOLUNTEER
    ADMIN
    STUDENT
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

  input StudentInput {
    firstName: String!
    lastName: String!
    preferredName: String
    birthDate: String!
    allergies: [String!]
    notes: String
  }

  input LoginInput {
    email: String
    membershipId: Int
    password: String!
  }

  input RequestPasswordResetInput {
    email: String
    membershipId: Int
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
    validateAuthToken(token: String!): Boolean!
  }

  extend type Mutation {
    loginStaff(
      email: String!
      password: String!
    ): AuthPayload!

    loginStudent(input: LoginInput!): AuthPayload!

    selectActiveStudent(membershipId: Int!): AuthPayload!

    createManagedStudent(student: StudentInput!): AuthPayload!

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

    requestPasswordReset(input: RequestPasswordResetInput!): Boolean!

    resetPassword(token: String!, newPassword: String!): Boolean!

    changePassword(currentPassword: String!, newPassword: String!): Boolean!

    adminSetPassword(
      userId: UUID!
      newPassword: String!
    ): Boolean!
  }
`;
