/**
 * Dev-only seed for authentication, sessions, announcements, feedback, points, and homework.
 *
 * ⚠️  NOT FOR PRODUCTION. It requires NODE_ENV=development and a DATABASE_URL
 * pointing at the local e2s_db database.
 *
 * Run with npm run db:seed for all fixtures or npm run db:seed -- --auth-only for auth fixtures.
 * Add --reset-auth to restore fixture passwords, student profiles, and initial student ownership.
 *
 * Auth fixtures: creates missing accounts and Student profiles. Existing
 * passwords, contact details, profiles, and student ownership are preserved. Conflicting
 * fixture identities or roles roll back all auth changes. Fresh development
 * setup tokens are printed only after their transaction commits. --reset-auth
 * clears fixture refresh/setup tokens and removes the completed new-User setup
 * account so that setup case can be repeated.
 *
 * Feedback fixtures attach to the multi-parent account's students (900001, 900002),
 * which the auth fixtures create.
 * A full seed replaces homework, session feedback, sessions, series, and announcements in one transaction.
 * Fixture coverage (maps to the testing checklist):
 *  - Sessions with AND without `max_attendees`.
 *  - One `draft` and one `cancelled` session.
 *  - Two sessions on the SAME local day.
 *  - One near midnight on the LAST day of a month (timezone edge case).
 *  - One in a PAST month.
 *  - One belonging to a `session_series`, and one one-off (null series).
 *  - Session feedback for the multi-parent account's two students (900001, 900002), with
 *    different staff authors.
 *  - Sessions today, 7 days ago, 8 days ago, tomorrow, and an empty session.
 *  - Points for 900001 in Today and Day 7, and for 900002's unsent Today draft, using 0 or 1 per
 *    category.
 *
 * Rewards: replaced on a full seed with five rewards (one archived, one with a per-student limit,
 * one with limited stock).
 *
 * Announcements: wipes existing announcements and inserts one fixture per
 * query bucket (live, upcoming, expired, soft-deleted), created by the seeded
 * admin account.
 */
import 'dotenv/config';
import { GolfHandedness, Role, SkillLevel } from '../../generated/client';
import type { Prisma, session_status, session_type } from '../../generated/client';
import { syncHomeworkFileRecipients } from '../services/homeworkService';
import { sumSessionPoints } from '../services/sessionFeedbackService';
import {
  ORG_TIMEZONE,
  zonedWallTimeToUtc,
  currentLocalMonthYear,
  currentLocalDate,
  localDayStartUtc,
  localDayEndUtc,
} from '../utils/datetime';
import { hashPassword } from '../utils/passwords';
import {
  generateAccountSetupToken,
  getAccountSetupTokenExpiry,
  getAccountSetupUrl,
  hashAccountSetupToken,
} from '../utils/accountSetupTokens';
import { prisma } from '../prisma';

const DEV_PASSWORD = 'DevOnly!12345';
const ADMIN_ID = '00000000-0000-4000-8000-000000000001';
const COACH_ID = '00000000-0000-4000-8000-000000000002';
const NONSTAFF_ID = '00000000-0000-4000-8000-000000000004';
const MULTI_PARENT_ID = '00000000-0000-4000-8000-000000000005';
const SINGLE_PARENT_ID = '00000000-0000-4000-8000-000000000006';
const SELF_MANAGED_ID = '00000000-0000-4000-8000-000000000007';
const STUDENT_FIXTURE_NOTE = 'Synthetic development auth fixture; not a real participant.';
const STUDENT_BIRTH_DATE = new Date('2015-06-07T00:00:00.000Z');
const FEEDBACK_SESSION_IDS = {
  today: '10000000-0000-4000-8000-000000000001',
  day7: '10000000-0000-4000-8000-000000000002',
  day8: '10000000-0000-4000-8000-000000000003',
  future: '10000000-0000-4000-8000-000000000004',
  empty: '10000000-0000-4000-8000-000000000005',
};
const POINTS_STUDENT_ID = 900001;
const DRAFT_SESSION_ID = '10000000-0000-4000-8000-000000000006';
const REWARD_IDS = {
  waterBottle: '40000000-0000-4000-8000-000000000001',
  stickers: '40000000-0000-4000-8000-000000000002',
  hoodie: '40000000-0000-4000-8000-000000000003',
  lesson: '40000000-0000-4000-8000-000000000004',
  retired: '40000000-0000-4000-8000-000000000005',
};

const accounts = [
  {
    id: ADMIN_ID,
    email: 'admin@e2s.test',
    lastName: 'Admin',
    role: Role.ADMIN,
  },
  {
    id: COACH_ID,
    email: 'coach@e2s.test',
    lastName: 'Coach',
    role: Role.COACH,
  },
  {
    id: '00000000-0000-4000-8000-000000000003',
    email: 'volunteer@e2s.test',
    lastName: 'Volunteer',
    role: Role.VOLUNTEER,
  },
  {
    id: NONSTAFF_ID,
    email: 'nonstaff@e2s.test',
    lastName: 'Nonstaff',
    role: null,
  },
  {
    id: MULTI_PARENT_ID,
    email: 'parent.multi@e2s.test',
    lastName: 'MultiParent',
    role: null,
  },
  {
    id: SINGLE_PARENT_ID,
    email: 'parent.single@e2s.test',
    lastName: 'SingleParent',
    role: null,
  },
  {
    id: SELF_MANAGED_ID,
    email: 'student@e2s.test',
    lastName: 'SelfManaged',
    role: null,
  },
];

const EMPTY_PROFILE = {
  phone_number: null,
  emergency_contact_name: null,
  emergency_contact_relationship: null,
  emergency_contact_phone_number: null,
  golf_handedness: null,
  golf_skill: null,
  chess_skill: null,
} satisfies Partial<Prisma.StudentUncheckedCreateInput>;

// No profile number matches the accounts' 0000000000, so checks can tell the phone fields apart.
const authStudents = [
  {
    membershipId: 900001,
    firstName: 'Dev Sibling One',
    managerId: MULTI_PARENT_ID,
    profile: {
      phone_number: '0000000011',
      emergency_contact_name: 'Dev Contact One',
      emergency_contact_relationship: 'Guardian',
      emergency_contact_phone_number: '0000000012',
      golf_handedness: GolfHandedness.LEFT,
      golf_skill: SkillLevel.BEGINNER,
      chess_skill: SkillLevel.INTERMEDIATE,
    },
  },
  {
    membershipId: 900002,
    firstName: 'Dev Sibling Two',
    managerId: MULTI_PARENT_ID,
    profile: {
      ...EMPTY_PROFILE,
      phone_number: '0000000021',
      emergency_contact_name: 'Dev Contact Two',
      emergency_contact_phone_number: '0000000022',
      golf_handedness: GolfHandedness.RIGHT,
      golf_skill: SkillLevel.ADVANCED,
    },
  },
  {
    membershipId: 900003,
    firstName: 'Dev Only Child',
    managerId: SINGLE_PARENT_ID,
    profile: EMPTY_PROFILE,
  },
  {
    membershipId: 900004,
    firstName: 'Dev Self Managed',
    managerId: SELF_MANAGED_ID,
    profile: {
      ...EMPTY_PROFILE,
      phone_number: '0000000041',
      golf_handedness: GolfHandedness.BOTH,
      golf_skill: SkillLevel.INTERMEDIATE,
      chess_skill: SkillLevel.ADVANCED,
    },
  },
];

// Unclaimed profiles used only by the full seed's ten-student homework roster.
const homeworkStudents = Array.from({ length: 6 }, (_, index) => ({
  membershipId: 910005 + index,
  firstName: `Dev Homework ${index + 5}`,
  managerId: null,
  profile: EMPTY_PROFILE,
}));

// Email-only signup links. Opening a valid one lands on the finish-setup page, where the
// student's details are collected and a membership ID is generated.
const setupCases = [
  { label: 'New signup', email: 'setup.new@e2s.test', state: 'valid' },
  { label: 'Expired setup token', email: 'setup.expired@e2s.test', state: 'expired' },
  { label: 'Already-used setup token', email: 'setup.used@e2s.test', state: 'used' },
];

const DEV_DATABASE_HOSTS = ['postgres', 'localhost', '127.0.0.1'];

class SeedError extends Error {}

function requireDevelopmentDatabase(): void {
  if (process.env.NODE_ENV !== 'development') {
    throw new SeedError('Dev seeding requires NODE_ENV=development.');
  }

  let target: URL;
  try {
    target = new URL(process.env.DATABASE_URL ?? '');
  } catch {
    throw new SeedError('Dev seeding requires a valid development DATABASE_URL.');
  }

  if (
    !['postgres:', 'postgresql:'].includes(target.protocol) ||
    !DEV_DATABASE_HOSTS.includes(target.hostname) ||
    (target.port || '5432') !== '5432' ||
    target.pathname !== '/e2s_db'
  ) {
    throw new SeedError(
      'Dev seeding only supports the local database e2s_db on port 5432 (host postgres, localhost, or 127.0.0.1).'
    );
  }
}

async function seedAuthFixtures(resetAuth: boolean, authOnly: boolean): Promise<void> {
  const students = authOnly ? authStudents : [...authStudents, ...homeworkStudents];
  const preparedAccounts = await Promise.all(
    accounts.map(async (account) => ({
      ...account,
      passwordHash: await hashPassword(DEV_PASSWORD),
    }))
  );

  const seeded = await prisma.$transaction(
    async (tx) => {
      let accountCount = 0;
      let studentCount = 0;
      let resetAccountCount = 0;
      let resetStudentCount = 0;
      let removedSetupUsers = 0;
      const setupLinks: {
        label: string;
        email: string;
        token: string;
        url: string;
      }[] = [];
      const skippedSetups: string[] = [];

      for (const account of preparedAccounts) {
        const existing = await tx.user.findFirst({
          where: { OR: [{ id: account.id }, { email: account.email }] },
          select: { id: true, email: true, staff: { select: { role: true } } },
        });

        if (existing) {
          if (existing.id !== account.id || existing.email !== account.email) {
            throw new SeedError(
              'A seed ID or email belongs to another account; account seeding was rolled back.'
            );
          }

          if ((existing.staff?.role ?? null) !== account.role) {
            throw new SeedError(
              'A fixture account has a different role; auth seeding was rolled back without changing roles.'
            );
          }

          if (resetAuth) {
            await tx.user.update({
              where: { id: account.id },
              data: { password_hash: account.passwordHash, deactivated_at: null },
            });
            await tx.refresh_tokens.deleteMany({ where: { user_id: account.id } });
            resetAccountCount += 1;
          }

          continue;
        }

        await tx.user.create({
          data: {
            id: account.id,
            first_name: 'Dev',
            last_name: account.lastName,
            email: account.email,
            phone_number: '0000000000',
            password_hash: account.passwordHash,
            ...(account.role === null ? {} : { staff: { create: { role: account.role } } }),
          },
        });
        accountCount += 1;
      }

      for (const student of students) {
        const existing = await tx.student.findUnique({
          where: { membership_id: student.membershipId },
        });
        // The fields --reset-auth restores.
        const fixtureData = {
          manager_id: student.managerId,
          first_name: student.firstName,
          last_name: 'Fixture',
          birth_date: STUDENT_BIRTH_DATE,
          ...student.profile,
        };

        if (existing) {
          // updateActiveStudent can change names and birth dates, but not notes.
          if (existing.notes !== STUDENT_FIXTURE_NOTE) {
            throw new SeedError(
              `Fixture membership ID ${student.membershipId} belongs to another student; auth seeding was rolled back.`
            );
          }

          if (resetAuth && student.managerId !== null) {
            await tx.student.update({
              where: { membership_id: student.membershipId },
              data: fixtureData,
            });
            resetStudentCount += 1;
          }

          continue;
        }

        await tx.student.create({
          data: {
            membership_id: student.membershipId,
            ...fixtureData,
            preferred_name: student.membershipId === 900002 ? 'Dev Two' : null,
            allergies: [],
            notes: STUDENT_FIXTURE_NOTE,
          },
        });
        studentCount += 1;
      }

      if (resetAuth) {
        await tx.accountSetupToken.deleteMany({
          where: { email: { in: setupCases.map((setup) => setup.email) } },
        });

        // Remove accounts created by completing a fixture signup, so it can be repeated.
        for (const setup of setupCases.filter((candidate) => candidate.state === 'valid')) {
          const owner = await tx.user.findUnique({
            where: { email: setup.email },
            include: { staff: true, announcements: { select: { id: true }, take: 1 } },
          });

          if (!owner) {
            continue;
          }

          if (owner.staff !== null || owner.announcements.length > 0) {
            throw new SeedError(
              'The new-signup fixture has unrelated data or a staff role; auth reset was rolled back.'
            );
          }

          await tx.refresh_tokens.deleteMany({ where: { user_id: owner.id } });
          await tx.student.deleteMany({ where: { manager_id: owner.id } });
          await tx.user.delete({ where: { id: owner.id } });
          removedSetupUsers += 1;
        }
      }

      for (const setup of setupCases) {
        const owner = await tx.user.findUnique({ where: { email: setup.email } });

        if (owner) {
          skippedSetups.push(`${setup.label}: ${setup.email} already has an account.`);
          continue;
        }

        const rawToken = generateAccountSetupToken();
        const url = getAccountSetupUrl(rawToken);

        await tx.accountSetupToken.create({
          data: {
            email: setup.email,
            token_hash: hashAccountSetupToken(rawToken),
            expires_at:
              setup.state === 'expired'
                ? new Date(Date.now() - 1000)
                : getAccountSetupTokenExpiry(),
            used_at: setup.state === 'used' ? new Date() : null,
          },
        });
        setupLinks.push({ label: setup.label, email: setup.email, token: rawToken, url });
      }

      return {
        accountCount,
        studentCount,
        resetAccountCount,
        resetStudentCount,
        removedSetupUsers,
        setupLinks,
        skippedSetups,
      };
    },
    { isolationLevel: 'ReadCommitted' }
  );

  console.log(
    `✅ Created ${seeded.accountCount} dev auth accounts and ${seeded.studentCount} students.`
  );

  if (resetAuth) {
    console.log(
      `Reset ${seeded.resetAccountCount} fixture passwords to ${DEV_PASSWORD} and restored ` +
        `${seeded.resetStudentCount} student assignments and profiles. Cleared fixture refresh/setup tokens ` +
        `and removed ${seeded.removedSetupUsers} completed new-User setup accounts.`
    );
  } else {
    console.log('Existing passwords, contact details, profiles, and claims were unchanged.');
  }
  console.table(
    accounts.map((account) => ({
      email: account.email,
      role: account.role ?? Role.STUDENT,
      initialPassword: DEV_PASSWORD,
    }))
  );
  console.table(
    students.map((student) => ({
      membershipId: student.membershipId,
      student: student.firstName,
      initialManager:
        accounts.find((account) => account.id === student.managerId)?.email ?? 'Unclaimed',
    }))
  );

  for (const setup of seeded.setupLinks) {
    console.log(`\n${setup.label} (${setup.email})`);
    console.log(`  Token: ${setup.token}`);
    console.log(`  URL: ${setup.url}`);
  }

  for (const skipped of seeded.skippedSetups) {
    console.log(`Skipped ${skipped}`);
  }

  console.log('\nValid development setup tokens expire after one hour. No emails were sent.');
}

/** Build a UTC Date from local wall-clock parts in the ORG timezone. */
function local(year: number, month: number, day: number, hour = 0, minute = 0): Date {
  // zonedWallTimeToUtc resolves local midnight; add the intra-day offset.
  const midnightUtc = zonedWallTimeToUtc(year, month, day);
  return new Date(midnightUtc.getTime() + (hour * 60 + minute) * 60000);
}

async function seedSessions(tx: Prisma.TransactionClient): Promise<void> {
  const { month, year } = currentLocalMonthYear();
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevMonthYear = month === 1 ? year - 1 : year;
  // Last day of the CURRENT local month (day 0 of next month = last day of this one).
  const lastDay = new Date(year, month, 0).getDate();

  console.log(
    `🌱 Seeding sessions for local timezone ${ORG_TIMEZONE}. ` +
      `Current local month: ${year}-${String(month).padStart(2, '0')}.`
  );

  // ---- A recurring series that one session will belong to ----
  const series = await tx.session_series.create({
    data: {
      recurrence: 'WEEKLY',
      name: 'Saturday Youth Golf Clinic',
      description: 'Recurring weekend golf clinic for members.',
      location: 'City Driving Range',
      max_attendees: 20,
      session_type: 'golf' as session_type,
      // DATE/TIME columns: date-only and time-only values are anchored to an
      // arbitrary epoch day (TIME) or midnight (DATE); Prisma maps them to the
      // bare DB DATE/TIME, discarding the placeholder parts.
      start_date: new Date(Date.UTC(year, month - 1, 1)),
      end_date: null,
      start_time: new Date(Date.UTC(1970, 0, 1, 14, 0, 0)),
      end_time: new Date(Date.UTC(1970, 0, 1, 16, 0, 0)),
      image_urls: [],
    },
  });

  const draft: session_status = 'draft';
  const scheduled: session_status = 'scheduled';
  const cancelled: session_status = 'cancelled';
  const golf: session_type = 'golf';
  const chess: session_type = 'chess';

  const sessions = [
    // 1) Belongs to a series, scheduled, WITH max_attendees. Current month, mid-month.
    {
      session_series_id: series.id,
      name: 'Saturday Youth Golf Clinic — Session 1',
      description: 'First clinic of the month.',
      location: 'City Driving Range',
      max_attendees: 20,
      status: scheduled,
      session_type: golf,
      start_datetime: local(year, month, 12, 10, 0),
      end_datetime: local(year, month, 12, 12, 0),
      notes: 'Bring your own clubs if you have them.',
      image_urls: [],
    },

    // 2) One-off (null series), scheduled, WITHOUT max_attendees (null stays null).
    {
      session_series_id: null,
      name: 'Open Chess Night',
      description: 'Casual drop-in chess, all skill levels.',
      location: null, // exercises the null-optional path the UI must hide
      max_attendees: null,
      status: scheduled,
      session_type: chess,
      start_datetime: local(year, month, 12, 18, 0),
      // Overnight session: ends next calendar day. Must still appear on the 12th.
      end_datetime: local(year, month, 13, 1, 0),
      notes: null,
      image_urls: [],
    },

    // 3) SAME local day as #1/#2 (two sessions on the same day — here a third
    //    on the 12th as well) to verify same-day grouping + ordering by start.
    {
      session_series_id: null,
      name: 'Beginner Golf Basics',
      description: 'Intro lesson for first-timers.',
      location: 'City Driving Range — Bay 3',
      max_attendees: 8,
      status: scheduled,
      session_type: golf,
      start_datetime: local(year, month, 12, 9, 0), // earlier than #1
      end_datetime: local(year, month, 12, 10, 0),
      notes: null,
      image_urls: [],
    },

    // 4) Current-month draft workshop. Its published homework stays hidden from families.
    {
      id: DRAFT_SESSION_ID,
      session_series_id: null,
      name: 'Draft: Advanced Tactics Workshop',
      description: 'Not yet published.',
      location: 'Community Center Room B',
      max_attendees: 15,
      status: draft,
      session_type: chess,
      start_datetime: local(year, month, 18, 17, 0),
      end_datetime: local(year, month, 18, 19, 0),
      notes: 'Pending coach confirmation.',
      image_urls: [],
    },

    // 5) CANCELLED session. Current month.
    {
      session_series_id: null,
      name: 'Cancelled: Rainy Day Golf',
      description: 'Called off due to weather.',
      location: 'City Driving Range',
      max_attendees: 20,
      status: cancelled,
      session_type: golf,
      start_datetime: local(year, month, 20, 10, 0),
      end_datetime: local(year, month, 20, 12, 0),
      notes: 'Rescheduling TBD.',
      image_urls: [],
    },

    // 6) NEAR MIDNIGHT on the LAST day of the current local month. Its UTC
    //    instant may spill into the next month, but it must still browse under
    //    the current month because month boundaries are computed in local tz.
    {
      session_series_id: null,
      name: 'Late Night Blitz',
      description: 'End-of-month midnight chess blitz.',
      location: 'Community Center',
      max_attendees: 12,
      status: scheduled,
      session_type: chess,
      start_datetime: local(year, month, lastDay, 23, 30),
      end_datetime: local(year, month + 1 > 12 ? 1 : month + 1, 1, 1, 0),
      notes: null,
      image_urls: [],
    },

    // 7) PAST month session (allowed — any month, including past, is browsable).
    {
      session_series_id: null,
      name: "Last Month's Championship",
      description: 'A session that already happened.',
      location: 'Grand Hall',
      max_attendees: 50,
      status: scheduled,
      session_type: chess,
      start_datetime: local(prevMonthYear, prevMonth, 15, 14, 0),
      end_datetime: local(prevMonthYear, prevMonth, 15, 18, 0),
      notes: null,
      image_urls: [],
    },
  ];

  await tx.session.createMany({ data: sessions });

  const total = await tx.session.count();
  console.log(`✅ Seeded ${total} calendar sessions (+1 session_series).`);
  console.log(
    `   • Current month (${year}-${String(month).padStart(2, '0')}): ` +
      `${sessions.filter((s) => s.start_datetime >= zonedWallTimeToUtc(year, month, 1) && s.start_datetime < zonedWallTimeToUtc(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1, 1)).length} sessions ` +
      `(incl. 1 draft, 1 cancelled, a near-midnight edge case, and same-day sessions).`
  );
  console.log(
    `   • Past month (${prevMonthYear}-${String(prevMonth).padStart(2, '0')}): 1 session.`
  );
}

type SeededAnnouncement = {
  message: string;
  start_date: Date;
  end_date: Date;
  created_by: string;
  deleted_at?: Date;
};

/** The org-local calendar day `deltaDays` from today, as 'YYYY-MM-DD'. */
function localDateOffset(deltaDays: number): string {
  const [year, month, day] = currentLocalDate().split('-').map(Number);
  // Calendar arithmetic in UTC, so daylight saving never shifts the result.
  return new Date(Date.UTC(year, month - 1, day + deltaDays)).toISOString().slice(0, 10);
}

/**
 * Seed announcement fixtures covering every query bucket:
 *  - currentAnnouncements:          live right now, not deleted
 *  - liveAndUpcomingAnnouncements:  not deleted, not yet ended
 *  - pastAnnouncements:             ended OR soft-deleted
 *
 * Dates follow the service's rules: start_date is 12:00 AM and end_date is
 * 11:59 PM org time on their calendar day.
 */
async function clearPointsTransactions(tx: Prisma.TransactionClient): Promise<void> {
  // Block redemptions and adjustments while accounting for the rows this transaction removes.
  await tx.$executeRaw`LOCK TABLE "points_transactions" IN EXCLUSIVE MODE`;

  const totals = await tx.pointsTransaction.groupBy({
    by: ['membership_id'],
    _sum: { amount: true },
  });

  for (const { membership_id, _sum } of totals) {
    const amount = _sum.amount ?? 0;

    if (amount !== 0) {
      await tx.student.update({
        where: { membership_id },
        data: { points: { decrement: amount } },
      });
    }
  }

  await tx.pointsTransaction.deleteMany({});
}

async function seedRewards(tx: Prisma.TransactionClient): Promise<number> {
  const { count } = await tx.reward.createMany({
    data: [
      { id: REWARD_IDS.stickers, title: 'Sticker pack', cost: 5 },
      {
        id: REWARD_IDS.waterBottle,
        title: 'E2S water bottle',
        description: 'Reusable 500 mL bottle with the EnRoute2Success logo.',
        cost: 10,
        redemption_limit: 1,
      },
      { id: REWARD_IDS.hoodie, title: 'E2S hoodie', cost: 60, stock_quantity: 2 },
      {
        id: REWARD_IDS.lesson,
        title: 'Private golf lesson',
        description: 'A 30-minute one-on-one lesson with a coach.',
        cost: 120,
      },
      {
        id: REWARD_IDS.retired,
        title: 'Retired reward',
        cost: 15,
        archived_at: new Date(),
      },
    ],
  });
  return count;
}

async function seedAnnouncements(tx: Prisma.TransactionClient): Promise<void> {
  console.log(`🌱 Seeding announcements for local timezone ${ORG_TIMEZONE}.`);

  const admin = accounts.find((account) => account.role === Role.ADMIN);
  if (!admin) {
    throw new SeedError('No admin fixture account is defined for announcement ownership.');
  }

  // The admin row is prepared by seedAuthFixtures before the full seed transaction.
  await tx.announcements.deleteMany({});

  const today = localDateOffset(0);

  const announcements: SeededAnnouncement[] = [
    // 1) LIVE now, single day. In current and live-and-upcoming.
    {
      message: 'Welcome back! The clubhouse is open all day today.',
      start_date: localDayStartUtc(today),
      end_date: localDayEndUtc(today),
      created_by: admin.id,
    },

    // 2) LIVE now, multi-day: started 3 days ago, ends in 3 days.
    //    In current and live-and-upcoming.
    {
      message: 'Spring registration is open this week — sign up at the front desk.',
      start_date: localDayStartUtc(localDateOffset(-3)),
      end_date: localDayEndUtc(localDateOffset(3)),
      created_by: admin.id,
    },

    // 3) UPCOMING: starts in 5 days, ends in 7. Not in current; in live-and-upcoming.
    {
      message: 'Youth golf tournament next week — registration closes Friday.',
      start_date: localDayStartUtc(localDateOffset(5)),
      end_date: localDayEndUtc(localDateOffset(7)),
      created_by: admin.id,
    },

    // 4) EXPIRED: started 10 days ago, ended 3 days ago. Only in past.
    {
      message: 'Thanks to everyone who attended last month’s chess open!',
      start_date: localDayStartUtc(localDateOffset(-10)),
      end_date: localDayEndUtc(localDateOffset(-3)),
      created_by: admin.id,
    },

    // 5) SOFT-DELETED while its window is live. Excluded from current and
    //    live-and-upcoming (exercises the deleted_at filter); shown in past.
    {
      message: 'Deleted: duplicate facilities-closure notice.',
      start_date: localDayStartUtc(localDateOffset(-1)),
      end_date: localDayEndUtc(localDateOffset(2)),
      created_by: admin.id,
      deleted_at: new Date(),
    },
  ];

  await tx.announcements.createMany({ data: announcements });

  const now = Date.now();
  const active = announcements.filter((a) => a.deleted_at == null);
  const liveNow = active.filter(
    (a) => a.start_date.getTime() <= now && a.end_date.getTime() >= now
  ).length;
  const upcoming = active.filter((a) => a.start_date.getTime() > now).length;
  const expired = active.filter((a) => a.end_date.getTime() < now).length;
  const deleted = announcements.length - active.length;

  console.log(`✅ Seeded ${announcements.length} announcements.`);
  console.log(
    `   • Live now: ${liveNow}  • Upcoming: ${upcoming}  • Expired: ${expired}  • Soft-deleted: ${deleted}.`
  );
}

async function seedFeedback(tx: Prisma.TransactionClient): Promise<number> {
  const sessionIds = FEEDBACK_SESSION_IDS;
  const now = new Date();
  const [year, month, day] = currentLocalDate(ORG_TIMEZONE, now).split('-').map(Number);
  const sessionFixtures = [
    { id: sessionIds.today, label: 'Today', daysAgo: 0 },
    { id: sessionIds.day7, label: 'Day 7', daysAgo: 7 },
    { id: sessionIds.day8, label: 'Day 8', daysAgo: 8 },
    { id: sessionIds.future, label: 'Future', daysAgo: -1 },
    { id: sessionIds.empty, label: 'Today (empty)', daysAgo: 0 },
  ];

  await tx.session.createMany({
    data: sessionFixtures.map<Prisma.sessionCreateManyInput>((fixture) => ({
      id: fixture.id,
      name: `[Feedback] ${fixture.label}`,
      status: 'scheduled',
      session_type: 'chess',
      start_datetime: zonedWallTimeToUtc(year, month, day - fixture.daysAgo, ORG_TIMEZONE),
      end_datetime: zonedWallTimeToUtc(year, month, day - fixture.daysAgo + 1, ORG_TIMEZONE),
      image_urls: [],
    })),
  });

  const DRAFT_FEEDBACK_ID = '20000000-0000-4000-8000-000000000002';
  const feedbackFixtures: Omit<
    Prisma.SessionFeedbackCreateManyInput,
    'updated_by' | 'sent_at' | 'created_at' | 'updated_at'
  >[] = [
    {
      id: '20000000-0000-4000-8000-000000000001',
      membership_id: POINTS_STUDENT_ID,
      session_id: sessionIds.today,
      given_by: COACH_ID,
      text: 'Great focus today! You stayed patient through every drill and asked thoughtful questions. Keep practicing your grip at home.',
      attendance: 1,
      punctuality: 1,
      teamwork: 1,
      focus: 1,
      respect: 1,
      sportsmanship: 1,
      attended_workshop: 1,
      links: ['https://example.com/putting-drill'],
    },
    {
      id: DRAFT_FEEDBACK_ID,
      membership_id: 900002,
      session_id: sessionIds.today,
      given_by: ADMIN_ID,
      text: 'Wonderful teamwork today. You encouraged your partner and showed real improvement in your follow-through.',
      attendance: 1,
      punctuality: 1,
      teamwork: 1,
    },
    {
      id: '20000000-0000-4000-8000-000000000003',
      membership_id: POINTS_STUDENT_ID,
      session_id: sessionIds.day7,
      given_by: COACH_ID,
      text: 'Nice progress this week. Your swing is smoother, and you were quick to help set up and put away equipment.',
      attendance: 1,
      discipline: 1,
      extra_recognition: 1,
      won_tournament: 1,
    },
    {
      id: '20000000-0000-4000-8000-000000000004',
      membership_id: POINTS_STUDENT_ID,
      session_id: sessionIds.day8,
      given_by: ADMIN_ID,
      text: 'Good effort in a tough session. Try to take a breath before each shot, and remember that mistakes are part of learning.',
    },
    {
      id: '20000000-0000-4000-8000-000000000005',
      membership_id: POINTS_STUDENT_ID,
      session_id: sessionIds.future,
      given_by: ADMIN_ID,
      text: 'Looking forward to seeing you again! Next time we will work on pacing and building on the skills you have developed so far.',
    },
  ];

  const rows = await tx.sessionFeedback.createManyAndReturn({
    data: feedbackFixtures.map((feedback, index) => {
      const createdAt = new Date(now.getTime() - (feedbackFixtures.length - index) * 60_000);
      return {
        ...feedback,
        updated_by: feedback.given_by,
        // Leave one entry as an unsent draft so draft visibility can be checked.
        sent_at: feedback.id === DRAFT_FEEDBACK_ID ? null : createdAt,
        created_at: createdAt,
        updated_at: createdAt,
      };
    }),
  });

  const points = rows
    .filter((row) => row.membership_id === POINTS_STUDENT_ID && row.sent_at)
    .reduce((total, row) => total + sumSessionPoints(row), 0);
  await tx.student.update({
    where: { membership_id: POINTS_STUDENT_ID },
    data: { points },
  });
  return points;
}

async function clearSessionFeedback(tx: Prisma.TransactionClient): Promise<void> {
  // Block feedback mutations while accounting for the rows this transaction removes.
  await tx.$executeRaw`LOCK TABLE "session_feedback" IN EXCLUSIVE MODE`;

  // Draft rows never counted toward Student.points, so only sent rows are subtracted.
  const contributions = new Map<number, number>();
  for (const row of await tx.sessionFeedback.findMany({ where: { sent_at: { not: null } } })) {
    const contribution = (contributions.get(row.membership_id) ?? 0) + sumSessionPoints(row);
    contributions.set(row.membership_id, contribution);
  }

  for (const [membershipId, contribution] of contributions) {
    if (contribution !== 0) {
      await tx.student.update({
        where: { membership_id: membershipId },
        data: { points: { decrement: contribution } },
      });
    }
  }

  await tx.sessionFeedback.deleteMany({});
}

async function clearHomework(tx: Prisma.TransactionClient): Promise<void> {
  const published = await tx.homework.findMany({
    where: { sent_at: { not: null }, files: { some: {} } },
    select: { receiver: true, sent_at: true, files: { select: { id: true } } },
  });
  await tx.homework.deleteMany({});
  for (const row of published) {
    await syncHomeworkFileRecipients(
      tx,
      row,
      row.files.map((file) => file.id),
      []
    );
  }
}

async function seedHomework(tx: Prisma.TransactionClient): Promise<void> {
  const solo = '40000000-0000-4000-8000-000000000001';
  const shared = '40000000-0000-4000-8000-000000000002';
  const independent = '40000000-0000-4000-8000-000000000003';
  const pending = '40000000-0000-4000-8000-000000000004';
  const files = [
    { id: solo, name: 'practice.txt', status: 'ready' },
    { id: shared, name: 'checklist.txt', status: 'ready' },
    { id: independent, name: 'handbook.txt', status: 'ready' },
    { id: pending, name: 'pending.txt', status: 'pending' },
  ] as const;
  for (const { id, name, status } of files) {
    const storage_key = `dev-seed/homework/${name}`;
    const metadata = { original_name: name, mime_type: 'text/plain', size_bytes: 128, status };
    await tx.file.upsert({
      where: { id, storage_key },
      create: { id, storage_key, uploader_id: ADMIN_ID, ...metadata },
      update: metadata,
    });
  }
  await tx.fileRecipient.upsert({
    where: { file_id_student_id: { file_id: independent, student_id: 900001 } },
    create: { file_id: independent, student_id: 900001, independently_granted: true },
    update: { independently_granted: true },
  });

  const { today, day7 } = FEEDBACK_SESSION_IDS;
  const sentAt = new Date();
  const rows = [
    {
      id: '50000000-0000-4000-8000-000000000001',
      session_id: today,
      receiver: 900001,
      content: 'Practice your opening.',
      sent_at: sentAt,
      fileIds: [solo, shared, independent],
    },
    {
      id: '50000000-0000-4000-8000-000000000002',
      session_id: today,
      receiver: 900002,
      content: '',
      sent_at: null,
      fileIds: [solo],
    },
    {
      id: '50000000-0000-4000-8000-000000000003',
      session_id: day7,
      receiver: 900001,
      content: 'Review the checklist.',
      sent_at: sentAt,
      fileIds: [shared],
    },
    {
      id: '50000000-0000-4000-8000-000000000004',
      session_id: DRAFT_SESSION_ID,
      receiver: 900002,
      content: 'Preview the workshop.',
      sent_at: sentAt,
      fileIds: [],
    },
  ];
  for (const { fileIds, ...row } of rows) {
    const homework = await tx.homework.create({
      data: {
        ...row,
        giver: COACH_ID,
        files: { connect: fileIds.map((id) => ({ id })) },
      },
    });
    await syncHomeworkFileRecipients(tx, homework, [], fileIds);
  }
}

async function main(): Promise<void> {
  requireDevelopmentDatabase();
  const args = process.argv.slice(2);

  if (args.some((arg) => !['--auth-only', '--reset-auth'].includes(arg))) {
    throw new SeedError('Supported seed options: --auth-only, --reset-auth.');
  }

  const authOnly = args.includes('--auth-only');
  await seedAuthFixtures(args.includes('--reset-auth'), authOnly);

  if (authOnly) {
    console.log('Auth-only seed complete.');
    return;
  }

  const { points, rewardCount } = await prisma.$transaction(
    async (tx) => {
      // Homework writers lock the session first. Keep them out during reset and grant cleanup.
      await tx.$executeRaw`LOCK TABLE "session" IN EXCLUSIVE MODE`;
      await clearHomework(tx);
      await clearSessionFeedback(tx);
      await tx.session.deleteMany({});
      await tx.session_series.deleteMany({});
      // Redemptions must be removed before rewards because their reward FK uses Restrict.
      await clearPointsTransactions(tx);
      await tx.reward.deleteMany({});
      await seedSessions(tx);
      const points = await seedFeedback(tx);
      await seedHomework(tx);
      await seedAnnouncements(tx);
      const rewardCount = await seedRewards(tx);
      return { points, rewardCount };
    },
    { isolationLevel: 'ReadCommitted', timeout: 15_000 }
  );
  console.log(
    `✅ Session feedback fixtures ready: multi-parent students 900001/900002, 5 sessions, 5 feedback entries (1 unsent draft), and ${points} points for ${POINTS_STUDENT_ID}.`
  );
  console.log(
    'Homework fixtures ready: roster 900001–900004 and 910005–910010, 4 assignments, and 4 local file records.'
  );
  console.log(`✅ Seeded ${rewardCount} rewards (1 archived).`);
}

main()
  .catch((error: unknown) => {
    if (error instanceof SeedError) {
      console.error(error.message);
    } else {
      console.error('Seed failed. Check migrations and database access.', error);
    }
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
