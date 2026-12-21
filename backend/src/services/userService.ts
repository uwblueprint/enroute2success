import { randomUUID } from 'node:crypto';
import { Prisma, Role } from '../../generated/client';
import type {
  GolfHandedness,
  PrismaClient,
  SkillLevel,
  StaffUsers,
  Student,
  User,
} from '../../generated/client';
import { generateAccessToken } from '../utils/accessTokens';
import {
  generateAccountSetupToken,
  getAccountSetupTokenExpiry,
  getAccountSetupUrl,
  hashAccountSetupToken,
} from '../utils/accountSetupTokens';
import { hashPassword, verifyPassword } from '../utils/passwords';
import {
  generateRefreshToken,
  getRefreshTokenExpiry,
  hashRefreshToken,
} from '../utils/refreshTokens';
import { sendSetPasswordEmail } from './emailService';

// A database user with their staff relation loaded.
// The staff relation can be null.
export type UserWithStaff = User & {
  staff: StaffUsers | null;
};

export type AuthPayload = {
  accessToken: string;
  user: UserWithStaff;
  managedStudents: Student[];
  activeStudent: Student | null;
};

export type AuthSession = AuthPayload & {
  refreshToken: string;
  refreshTokenExpiresAt: Date;
};

export type LoginInput = {
  email?: string | null;
  membershipId?: number | null;
  password: string;
};

export type EmergencyContactInput = {
  name: string;
  relationship?: string | null;
  phoneNumber: string;
};

export type StudentInput = {
  firstName: string;
  lastName: string;
  preferredName?: string | null;
  birthDate: string; // YYYY-MM-DD
  allergies?: string[] | null;
  notes?: string | null;
  phoneNumber?: string | null;
  emergencyContact?: EmergencyContactInput | null;
  golfHandedness?: GolfHandedness | null;
  golfSkill?: SkillLevel | null;
  chessSkill?: SkillLevel | null;
};

// A validated partial update: an omitted field stays unchanged, null clears it.
export type StudentUpdate = Partial<
  Pick<
    StudentInput,
    | 'firstName'
    | 'lastName'
    | 'birthDate'
    | 'phoneNumber'
    | 'emergencyContact'
    | 'golfHandedness'
    | 'golfSkill'
    | 'chessSkill'
  >
>;

// GraphQL lets callers send null for any field, including the ones that can't be cleared.
export type UpdateActiveStudentInput = {
  [Field in keyof StudentUpdate]: StudentUpdate[Field] | null;
};

export type CompleteAccountSetupInput = {
  token: string;
  newPassword: string;
  firstName: string;
  lastName: string;
  phoneNumber: string;
  student: StudentInput;
};

export class InvalidAccountSetupTokenError extends Error {
  constructor() {
    super('Account setup link is invalid or expired');
    this.name = 'InvalidAccountSetupTokenError';
  }
}

export class EmailInUseError extends Error {
  constructor() {
    super('Email is already in use');
    this.name = 'EmailInUseError';
  }
}

export class InvalidLoginInputError extends Error {
  constructor() {
    super('Provide exactly one of email or membershipId');
    this.name = 'InvalidLoginInputError';
  }
}

export class AccountNotFoundError extends Error {
  constructor() {
    super('No account found with this email or membership ID');
    this.name = 'AccountNotFoundError';
  }
}

export class IncorrectPasswordError extends Error {
  constructor() {
    super('Password is incorrect');
    this.name = 'IncorrectPasswordError';
  }
}

export class AccountDeactivatedError extends Error {
  constructor() {
    super('This account has been deactivated');
    this.name = 'AccountDeactivatedError';
  }
}

export async function getUserWithStaff(
  prisma: PrismaClient,
  userId: string
): Promise<UserWithStaff | null> {
  return prisma.user.findUnique({
    where: { id: userId },
    include: { staff: true },
  });
}

export async function getManagedStudents(prisma: PrismaClient, userId: string): Promise<Student[]> {
  return prisma.student.findMany({
    where: { manager_id: userId },
    orderBy: { membership_id: 'asc' },
  });
}

export async function managesStudent(
  prisma: PrismaClient,
  userId: string,
  studentId: number
): Promise<boolean> {
  const count = await prisma.student.count({
    where: { membership_id: studentId, manager_id: userId },
  });

  return count > 0;
}

export async function getStudents(prisma: PrismaClient): Promise<Student[]> {
  return prisma.student.findMany({
    orderBy: { membership_id: 'asc' },
  });
}

type LoginPortal = 'staff' | 'student';

function matchesLoginPortal(user: UserWithStaff, portal: LoginPortal): boolean {
  return portal === 'staff'
    ? user.staff !== null && user.staff.role !== Role.STUDENT
    : user.staff === null;
}

function createAuthPayload(
  user: UserWithStaff,
  students: Student[],
  membershipId?: number
): AuthPayload | null {
  if (user.staff?.role === Role.STUDENT) {
    return null;
  }

  const managedStudents = user.staff ? [] : students;
  let activeStudent: Student | null = null;

  if (membershipId !== undefined) {
    activeStudent =
      managedStudents.find((student) => student.membership_id === membershipId) ?? null;

    if (activeStudent === null) {
      return null;
    }
  } else if (managedStudents.length === 1) {
    activeStudent = managedStudents[0];
  }

  return {
    accessToken: generateAccessToken({
      userId: user.id,
      role: user.staff?.role ?? Role.STUDENT,
      activeStudentId: activeStudent?.membership_id ?? null,
    }),
    user,
    managedStudents,
    activeStudent,
  };
}

function createSession(
  user: UserWithStaff,
  students: Student[],
  membershipId?: number
): AuthSession | null {
  const payload = createAuthPayload(user, students, membershipId);

  if (!payload) {
    return null;
  }

  return {
    ...payload,
    refreshToken: generateRefreshToken(),
    refreshTokenExpiresAt: getRefreshTokenExpiry(),
  };
}

async function loginAccount(
  prisma: PrismaClient,
  user: UserWithStaff | null,
  password: string,
  portal: LoginPortal,
  membershipId?: number
): Promise<AuthSession | null> {
  if (!user || !matchesLoginPortal(user, portal)) {
    throw new AccountNotFoundError();
  }

  if (!(await verifyPassword(user.password_hash, password))) {
    throw new IncorrectPasswordError();
  }

  if (user.deactivated_at) {
    throw new AccountDeactivatedError();
  }

  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "users"
        WHERE "id" = ${user.id}::uuid
        FOR UPDATE
      `;

      const currentUser = await tx.user.findUnique({
        where: { id: user.id },
        include: { staff: true, students: { orderBy: { membership_id: 'asc' } } },
      });

      if (
        !currentUser ||
        currentUser.password_hash !== user.password_hash ||
        currentUser.deactivated_at ||
        !matchesLoginPortal(currentUser, portal)
      ) {
        return null;
      }

      const session = createSession(currentUser, currentUser.students, membershipId);

      if (!session) {
        return null;
      }

      await tx.refresh_tokens.create({
        data: {
          id: randomUUID(),
          user_id: user.id,
          token_hash: hashRefreshToken(session.refreshToken),
          expires_at: session.refreshTokenExpiresAt,
          active_student_id: session.activeStudent?.membership_id ?? null,
        },
      });

      return session;
    },
    { isolationLevel: 'ReadCommitted' }
  );
}

export async function persistActiveStudent(
  prisma: Pick<PrismaClient, 'refresh_tokens'>,
  userId: string,
  rawRefreshToken: unknown,
  membershipId: number
): Promise<void> {
  if (typeof rawRefreshToken !== 'string' || rawRefreshToken === '') {
    return;
  }

  // updateMany (not update) because update requires a unique-only `where`. We also need to
  // filter on user_id and revoked_at, and a non-matching row (missing, revoked, or owned by
  // another user) should be a harmless no-op (count 0) instead of throwing.
  await prisma.refresh_tokens.updateMany({
    where: {
      token_hash: hashRefreshToken(rawRefreshToken),
      user_id: userId,
      revoked_at: null,
    },
    data: { active_student_id: membershipId },
  });
}

export async function loginStaff(
  prisma: PrismaClient,
  email: string,
  password: string
): Promise<AuthSession | null> {
  const user = await prisma.user.findUnique({
    where: { email },
    include: { staff: true },
  });

  return loginAccount(prisma, user, password, 'staff');
}

export async function loginStudent(
  prisma: PrismaClient,
  input: LoginInput
): Promise<AuthSession | null> {
  const { email, membershipId, password } = input;

  if ((email != null) === (membershipId != null)) {
    throw new InvalidLoginInputError();
  }

  let user: UserWithStaff | null;

  if (email != null) {
    user = await prisma.user.findUnique({
      where: { email },
      include: { staff: true },
    });
  } else {
    const student = await prisma.student.findUnique({
      where: { membership_id: membershipId! },
      include: { manager: { include: { staff: true } } },
    });
    user = student?.manager ?? null;
  }

  return loginAccount(prisma, user, password, 'student', membershipId ?? undefined);
}

export async function selectActiveStudent(
  prisma: PrismaClient,
  userId: string,
  membershipId: number
): Promise<AuthPayload | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { staff: true, students: { orderBy: { membership_id: 'asc' } } },
  });

  if (!user) {
    return null;
  }

  return createAuthPayload(user, user.students, membershipId);
}

// Input validation and trimming are the client's job; this only maps fields to DB columns.
function toStudentCreateData(input: StudentInput): Prisma.StudentUncheckedCreateInput {
  return {
    first_name: input.firstName,
    last_name: input.lastName,
    preferred_name: input.preferredName ?? null,
    birth_date: new Date(`${input.birthDate}T00:00:00.000Z`),
    allergies: input.allergies ?? [],
    notes: input.notes ?? null,
    phone_number: input.phoneNumber ?? null,
    emergency_contact_name: input.emergencyContact?.name ?? null,
    emergency_contact_relationship: input.emergencyContact?.relationship ?? null,
    emergency_contact_phone_number: input.emergencyContact?.phoneNumber ?? null,
    golf_handedness: input.golfHandedness ?? null,
    golf_skill: input.golfSkill ?? null,
    chess_skill: input.chessSkill ?? null,
  };
}

export async function requestAccountSetup(prisma: PrismaClient, email: string): Promise<boolean> {
  const setupEmail = email;

  const existing = await prisma.user.findUnique({
    where: { email: setupEmail },
    select: { id: true },
  });

  if (existing) {
    throw new EmailInUseError();
  }

  const rawToken = generateAccountSetupToken();
  const setupUrl = getAccountSetupUrl(rawToken);

  const token = await prisma.accountSetupToken.create({
    data: {
      email: setupEmail,
      token_hash: hashAccountSetupToken(rawToken),
      expires_at: getAccountSetupTokenExpiry(),
    },
  });

  try {
    await sendSetPasswordEmail(setupEmail, setupUrl);
  } catch (error) {
    console.error('[accountSetup] Failed to send setup email', error);
    await prisma.accountSetupToken.delete({ where: { id: token.id } }).catch(() => undefined);
    throw error;
  }

  return true;
}

export async function completeAccountSetup(
  prisma: PrismaClient,
  input: CompleteAccountSetupInput
): Promise<AuthSession> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(input.token)) {
    throw new InvalidAccountSetupTokenError();
  }

  const tokenHash = hashAccountSetupToken(input.token);
  const pending = await prisma.accountSetupToken.findUnique({
    where: { token_hash: tokenHash },
  });

  if (!pending || pending.used_at !== null || pending.expires_at.getTime() <= Date.now()) {
    throw new InvalidAccountSetupTokenError();
  }

  const studentData = toStudentCreateData(input.student);
  const passwordHash = await hashPassword(input.newPassword);

  return prisma.$transaction(
    async (tx) => {
      // Consume the token first so concurrent requests can't both succeed.
      const consumed = await tx.accountSetupToken.updateMany({
        where: { token_hash: tokenHash, used_at: null, expires_at: { gt: new Date() } },
        data: { used_at: new Date() },
      });

      if (consumed.count !== 1) {
        throw new InvalidAccountSetupTokenError();
      }

      let user: UserWithStaff;

      try {
        user = await tx.user.create({
          data: {
            id: randomUUID(),
            email: pending.email,
            first_name: input.firstName,
            last_name: input.lastName,
            phone_number: input.phoneNumber,
            password_hash: passwordHash,
          },
          include: { staff: true },
        });
      } catch (error) {
        // Throwing rolls back the token consumption above.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new EmailInUseError();
        }

        throw error;
      }

      // membership_id is generated by the database sequence.
      const student = await tx.student.create({
        data: { ...studentData, manager_id: user.id },
      });

      const session = createSession(user, [student], student.membership_id);

      if (!session) {
        throw new InvalidAccountSetupTokenError();
      }

      await tx.refresh_tokens.create({
        data: {
          id: randomUUID(),
          user_id: user.id,
          token_hash: hashRefreshToken(session.refreshToken),
          expires_at: session.refreshTokenExpiresAt,
          active_student_id: session.activeStudent?.membership_id ?? null,
        },
      });

      return session;
    },
    { isolationLevel: 'ReadCommitted' }
  );
}

export async function createManagedStudent(
  prisma: PrismaClient,
  userId: string,
  input: StudentInput
): Promise<AuthPayload | null> {
  const studentData = toStudentCreateData(input);

  return prisma.$transaction(
    async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        include: { staff: true },
      });

      if (!user || !matchesLoginPortal(user, 'student')) {
        return null;
      }

      const student = await tx.student.create({
        data: { ...studentData, manager_id: user.id },
      });
      const students = await tx.student.findMany({
        where: { manager_id: user.id },
        orderBy: { membership_id: 'asc' },
      });

      return createAuthPayload(user, students, student.membership_id);
    },
    { isolationLevel: 'ReadCommitted' }
  );
}

function toStudentUpdateData(update: StudentUpdate): Prisma.StudentUncheckedUpdateManyInput {
  const { birthDate, emergencyContact } = update;
  const data: Prisma.StudentUncheckedUpdateManyInput = {
    first_name: update.firstName,
    last_name: update.lastName,
    phone_number: update.phoneNumber,
    golf_handedness: update.golfHandedness,
    golf_skill: update.golfSkill,
    chess_skill: update.chessSkill,
  };

  if (birthDate !== undefined) {
    data.birth_date = new Date(`${birthDate}T00:00:00.000Z`);
  }

  if (emergencyContact !== undefined) {
    data.emergency_contact_name = emergencyContact?.name ?? null;
    data.emergency_contact_relationship = emergencyContact?.relationship ?? null;
    data.emergency_contact_phone_number = emergencyContact?.phoneNumber ?? null;
  }

  return data;
}

export async function updateActiveStudent(
  prisma: PrismaClient,
  userId: string,
  membershipId: number,
  update: StudentUpdate
): Promise<Student | null> {
  const where = { membership_id: membershipId, manager_id: userId };
  const data = toStudentUpdateData(update);

  return prisma.$transaction(
    async (tx) => {
      const updated = await tx.student.updateMany({ where, data });

      if (updated.count === 0) {
        return null;
      }

      return tx.student.findFirst({ where });
    },
    { isolationLevel: 'ReadCommitted' }
  );
}

export async function rotateRefreshToken(
  prisma: PrismaClient,
  rawToken: string
): Promise<AuthSession | null> {
  const tokenHash = hashRefreshToken(rawToken);

  return prisma.$transaction(
    async (tx) => {
      const tokenOwner = await tx.refresh_tokens.findUnique({
        where: { token_hash: tokenHash },
        select: { user_id: true },
      });

      if (!tokenOwner) {
        return null;
      }

      await tx.$queryRaw`
        SELECT "id" FROM "users"
        WHERE "id" = ${tokenOwner.user_id}::uuid
        FOR UPDATE
      `;

      const storedToken = await tx.refresh_tokens.findUnique({
        where: { token_hash: tokenHash },
        include: {
          user: { include: { staff: true, students: { orderBy: { membership_id: 'asc' } } } },
        },
      });

      if (!storedToken) {
        return null;
      }

      const now = new Date();

      // Reuse of a revoked token means it may have been stolen, so revoke every
      // active token for the user. Returning (not throwing) keeps this committed.
      if (storedToken.revoked_at !== null) {
        await tx.refresh_tokens.updateMany({
          where: { user_id: storedToken.user_id, revoked_at: null },
          data: { revoked_at: now },
        });

        return null;
      }

      if (storedToken.expires_at.getTime() <= now.getTime()) {
        return null;
      }

      const { user, active_student_id: activeStudentId } = storedToken;

      if (user.deactivated_at) {
        return null;
      }
      let session: AuthSession | null = null;

      if (activeStudentId !== null) {
        session = createSession(user, user.students, activeStudentId);
      }

      if (!session) {
        session = createSession(user, user.students);
      }

      if (!session) {
        return null;
      }

      await tx.refresh_tokens.update({
        where: { id: storedToken.id },
        data: { revoked_at: now },
      });
      await tx.refresh_tokens.create({
        data: {
          id: randomUUID(),
          user_id: storedToken.user_id,
          token_hash: hashRefreshToken(session.refreshToken),
          expires_at: session.refreshTokenExpiresAt,
          active_student_id: session.activeStudent?.membership_id ?? null,
        },
      });

      return session;
    },
    { isolationLevel: 'ReadCommitted' }
  );
}

export async function revokeRefreshToken(prisma: PrismaClient, rawToken: string): Promise<void> {
  const tokenHash = hashRefreshToken(rawToken);

  await prisma.$transaction(
    async (tx) => {
      const tokenOwner = await tx.refresh_tokens.findUnique({
        where: { token_hash: tokenHash },
        select: { user_id: true },
      });

      if (!tokenOwner) {
        return;
      }

      await tx.$queryRaw`
        SELECT "id" FROM "users"
        WHERE "id" = ${tokenOwner.user_id}::uuid
        FOR UPDATE
      `;

      await tx.refresh_tokens.updateMany({
        where: { token_hash: tokenHash, revoked_at: null },
        data: { revoked_at: new Date() },
      });
    },
    { isolationLevel: 'ReadCommitted' }
  );
}

// Returns false if the user doesn't exist.
export async function setUserPassword(
  prisma: PrismaClient,
  userId: string,
  newPassword: string
): Promise<boolean> {
  const passwordHash = await hashPassword(newPassword);

  return prisma.$transaction(
    async (tx) => {
      const updatedUser = await tx.user.updateMany({
        where: { id: userId },
        data: { password_hash: passwordHash },
      });

      if (updatedUser.count === 0) {
        return false;
      }

      await tx.refresh_tokens.updateMany({
        where: { user_id: userId, revoked_at: null },
        data: { revoked_at: new Date() },
      });

      return true;
    },
    { isolationLevel: 'ReadCommitted' }
  );
}
