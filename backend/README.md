# Backend development fixtures and manual checks

The dev seed (`src/scripts/seed.ts`) creates synthetic staff accounts, parent and student accounts,
Student profiles, and development setup tokens for manual authentication checks. A full seed also
adds fixtures for sessions, announcements, session feedback (messages and points), homework, rewards, and file metadata.

## Run the seed

Start the local Docker backend and PostgreSQL services. The Compose backend generates the Prisma
client on startup. Apply migrations and seed the auth fixtures from the repository root.

```sh
docker compose exec backend npm run prisma:migrate:deploy
docker compose exec backend npm run db:seed -- --auth-only
```

`--auth-only` preserves homework, files and their grants, session feedback, existing student totals,
sessions, session series, announcements, and rewards.

For homework, calendar, announcement, feedback, points, or reward checks, run a full seed. It replaces **all
homework, session feedback, sessions, session series, announcements, and rewards** in the local development
database, including rows added during earlier manual checks. It subtracts points from the removed
sent feedback and sets membership `900001` to **11 points** from the new fixtures.

```sh
docker compose exec backend npm run db:seed
```

Review the existing staff-role migration before applying the migration history to a populated database.

To restore fixture passwords and repeat signup, run:

```sh
docker compose exec backend npm run db:seed -- --auth-only --reset-auth
```

`--reset-auth` restores all seven seeded account passwords to `DevOnly!12345`, reactivates them,
clears their refresh sessions, restores the four seeded student assignments and profiles, and replaces setup tokens for the three
setup fixture emails. It removes the completed `setup.new@e2s.test` signup and its student profiles,
including any points attached to those profiles. Pair `--reset-auth` with `--auth-only` to keep the
calendar fixtures, feedback, and points for the four seeded students. The reset rolls back if the
signup account has a staff role or announcements, or if a database constraint blocks deletion.

The seed requires `NODE_ENV=development` and a `DATABASE_URL` pointing to the `e2s_db` database on port
5432 via host `postgres`, `localhost`, or `127.0.0.1`, so it can also be run from `backend/` on the host
with `npm run db:seed`. It refuses other targets, including the `pern_db` configuration.

Compose defaults to `pern_db`. Set `POSTGRES_DB=e2s_db` in your local Compose configuration before
initializing the development database. Login requires the backend's `JWT_SECRET` configuration.

Prisma CLI commands preserve a nonempty runtime `DATABASE_URL`, including the URL supplied by
Docker Compose. `backend/.env` is a fallback for local CLI commands. Apply migrations to the same
database used by the backend and seed; migrations applied to another local database do not prepare
the Docker database.

### Local recovery when `students` is missing

The retained student migration drops and recreates the required staff role column, so it cannot be
applied directly to a database with existing staff rows. For a local `e2s_db` that still has
`staff_type` and no `role` enum or `students` table, this repair renames the enum without losing staff
values and creates the same Student table, index, and foreign key as the migration:

```sh
docker compose exec backend npx prisma db execute --file prisma/patches/20261027004131_preserve_staff_roles.sql && \
docker compose exec backend npx prisma migrate resolve --applied 20261027004131_student_tables_added && \
docker compose exec backend npm run prisma:migrate:deploy && \
docker compose exec backend npm run db:seed -- --auth-only --reset-auth
```

Run these commands in order and stop if one fails. `migrate resolve` records the student migration
as applied only after the equivalent repair succeeds. The remaining migrations, including setup
tokens, are then deployed normally. The original migration file and its checksum are unchanged.
The repair aborts on an unexpected database/schema state and is intended for this local recovery;
coordinate the migration-history fix before rolling the feature out to other environments.

### Migration follow-up for the merge reviewer

The local repair above is not run by `prisma migrate deploy`. The tracked
`20261027004131_student_tables_added` migration still drops and recreates the required
`staff_users.type` column and fails if staff rows already exist. This can happen even if Git merges
the branch without conflicts.

Before applying these migrations to a shared database, replace that conversion with one that preserves
the existing staff roles. Renaming `staff_type` to `role` and adding the `student` enum value preserves
the existing column and its values. Coordinate any change to this migration with databases that have
already recorded it as applied; do not delete the migration history or mark changes applied before
their equivalent schema changes are present. The tracked migration is left unchanged pending that
coordination.

## Session fixtures

A full seed inserts one weekly series and seven calendar sessions relative to the current month in
the org timezone. They include draft and cancelled sessions, several on the same day, one near
midnight on the last day of the month, and one in the previous month. The
[feedback fixtures](#feedback-fixtures) add five sessions, for 12 sessions in total.

## Announcement fixtures

A full seed inserts five announcements created by `admin@e2s.test` relative to today in the org
timezone. Two are live now (one single-day and one multi-day), one is upcoming, one is expired, and
one was soft-deleted while live. `currentAnnouncements` returns the two live ones,
`liveAndUpcomingAnnouncements` adds the upcoming one, and `pastAnnouncements` returns the expired and
soft-deleted ones.

## Sample credentials

All seven seeded login accounts initially use the development-only password `DevOnly!12345`.
The seed hashes each account's password separately with the application's Argon2id helper.

| Email                    | GraphQL role | Primary checks                                                            |
| ------------------------ | ------------ | ------------------------------------------------------------------------- |
| `admin@e2s.test`         | `ADMIN`      | Successful login; permitted account creation and password reset           |
| `coach@e2s.test`         | `COACH`      | Successful login; forbidden admin operations                              |
| `volunteer@e2s.test`     | `VOLUNTEER`  | Successful login; forbidden admin operations                              |
| `nonstaff@e2s.test`      | `STUDENT`    | Student login with zero profiles; staff login returns `ACCOUNT_NOT_FOUND` |
| `parent.multi@e2s.test`  | `STUDENT`    | Manages two students; email login returns a profile picker                |
| `parent.single@e2s.test` | `STUDENT`    | Manages one student; email login selects that student                     |
| `student@e2s.test`       | `STUDENT`    | Self-managed student; email and membership login select their profile     |

The profiles use first name `Dev`, the corresponding role label as the last name, and placeholder phone
number `0000000000`. These are synthetic accounts. Their UUIDs are fixed in the seed script.

The three family User IDs end in `0005` (multi-parent), `0006` (single-parent), and `0007`
(self-managed). The `nonstaff` User ID ends in `0004` and provides the empty-profile login fixture.

## Student fixtures

These are the initial assignments. Ordinary reruns preserve existing ownership. `--reset-auth`
restores the assignments below.

| Membership ID | Initial manager          | Purpose                                                    |
| ------------- | ------------------------ | ---------------------------------------------------------- |
| `900001`      | `parent.multi@e2s.test`  | First family profile, with 11 points after a full seed     |
| `900002`      | `parent.multi@e2s.test`  | Second family profile; preferred name `Dev Two`            |
| `900003`      | `parent.single@e2s.test` | Single-profile login; foreign profile for the multi-parent |
| `900004`      | `student@e2s.test`       | Self-managed student login                                 |

Each Student has a synthetic identity marker. If a reserved membership ID belongs to another
student, the script rolls back all auth fixtures rather than replacing or claiming that profile.

The seed also gives them these profile values. `900003` is the all-null case.

| Membership ID | Phone        | Emergency contact                                | Handedness | Golf           | Chess          |
| ------------- | ------------ | ------------------------------------------------ | ---------- | -------------- | -------------- |
| `900001`      | `0000000011` | `Dev Contact One`, `Guardian`, `0000000012`      | `LEFT`     | `BEGINNER`     | `INTERMEDIATE` |
| `900002`      | `0000000021` | `Dev Contact Two`, no relationship, `0000000022` | `RIGHT`    | `ADVANCED`     | null           |
| `900003`      | null         | null                                             | null       | null           | null           |
| `900004`      | `0000000041` | null                                             | `BOTH`     | `INTERMEDIATE` | `ADVANCED`     |

## Development setup tokens

The seed prints tokens and URLs for **new signup**, **expired setup**, and **already-used setup**.
Copy a token into `completeAccountSetup` to test completion locally. The seed stores token hashes,
and valid tokens expire in one hour. An ordinary rerun skips signup once the account exists.
`--reset-auth` restores the setup cases so you can repeat signup.

Complete setup for `setup.new@e2s.test` with the account owner's details and a student profile. A
successful signup creates both records and selects the student. Expired and already-used tokens
return `BAD_USER_INPUT` on `token`. To test delivery, call `requestAccountSetup` with an unused email
you control and SMTP configured.

## Rerunning and testing

The seed creates missing account/Student fixtures and setup tokens in one transaction. Existing
matching accounts are left unchanged, including passwords, contact details, and refresh sessions.
Existing Student profiles and their ownership are preserved. A conflicting account ID, email, role,
or Student identity rolls back all auth changes before touching sessions. Ordinary seeds skip setup
cases for emails that already have an account.

Ordinary reruns keep profile edits. The fixture check uses the membership ID and the `notes` marker,
so edited names and birth dates don't fail it. `--auth-only --reset-auth` restores the fixture names,
birth dates, and profile fields. Databases seeded before the profile values were added keep null
profile fields until you run that reset.

After checking the fixture IDs, a full seed replaces homework, session feedback, sessions,
session series, and announcements in a separate transaction. It adjusts student totals and deletes
homework and session feedback before deleting sessions. It removes grants sourced only
from the deleted homework and preserves independent file grants. A failure rolls back this transaction.

If a password-changing test changes a fixture password, an ordinary rerun preserves it. Use
`--auth-only --reset-auth` to restore the seeded passwords, or use the admin password-reset mutation
to change one account's password.

After seeding, send operations to `http://localhost:4000/graphql` using the sample credentials.
Use fresh logins to test refresh rotation, replay, expiry, logout, and session revocation. Reuse a
seeded email for duplicate-email checks.

These fixtures are for local development only. Production admin bootstrapping uses a separate process.

## Manual authentication checklist

Run the initial login and profile checks before creating new profiles. Use
`http://localhost:4000/graphql` and the fixture password above.

For `loginStudent`, provide variables such as:

```json
{ "input": { "email": "parent.multi@e2s.test", "password": "DevOnly!12345" } }
```

or:

```json
{ "input": { "membershipId": 900001, "password": "DevOnly!12345" } }
```

After login, set `Authorization: Bearer <accessToken>` for protected operations. Replace that token
after switching or creating a student. Retain the response's `refresh_token` cookie for refresh and
logout. If your client handles cookies manually, copy the cookie value from `Set-Cookie` into a
`Cookie` request header.

| Check                    | Operation and expected result                                                                                                                                                             |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Staff access             | `loginStaff` for admin/coach/volunteer returns the matching role, no managed students, and no active student.                                                                             |
| Portal restrictions      | Staff credentials through `loginStudent`, or nonstaff credentials through `loginStaff`, return `ACCOUNT_NOT_FOUND`.                                                                       |
| Password/input failures  | Wrong passwords return `INCORRECT_PASSWORD`. Both or neither login identifier returns `BAD_USER_INPUT`.                                                                                   |
| Zero profiles            | On a freshly seeded database, email login for `nonstaff@e2s.test` returns no students and a null active student.                                                                          |
| Multiple profiles        | Email login for the multi-parent returns `[900001, 900002]` and null active student. Membership login selects the requested sibling.                                                      |
| One/self-managed profile | Single-parent email login selects `900003`; self-managed email or membership login selects `900004`.                                                                                      |
| Account queries          | `me { students { membershipId } }` and `myStudents { membershipId }` return the caller's students in membership order. Both require authentication.                                       |
| Profile switching        | As multi-parent, `selectActiveStudent` with `900002` changes the active membership and preserves the User ID. `900003` returns `FORBIDDEN`.                                               |
| Add a profile            | As multi-parent, `createManagedStudent` creates a profile with a generated membership ID and selects it. Staff get `FORBIDDEN`.                                                           |
| Existing refresh session | Switch or create a profile while sending the refresh cookie. `refreshAccessToken` rotates the cookie and retains the selected student.                                                    |
| Logout/replay            | `logout` clears/revokes the refresh cookie; refreshing with the old cookie fails. Reusing an already-rotated refresh cookie also fails and revokes the account's active refresh sessions. |
| Setup request            | `requestAccountSetup` with an unused email returns `true`. A seeded email gives `BAD_USER_INPUT` on `email`.                                                                              |
| New account completion   | Use the printed new-signup token with valid owner details, password, and student profile. Expect a new account and a selected student with a generated ID.                                |
| Setup replay/expiry      | Reuse a successful token, or submit either printed expired/used token: expect `BAD_USER_INPUT` on `token`.                                                                                |
| Admin permissions        | `createUser`, `users`, `deactivateUser`, `reactivateUser` and `adminSetPassword` succeed only as admin. Coach/volunteer/student callers get `FORBIDDEN`.                                  |

For example, new-account completion variables are:

```json
{
  "token": "COPY_NEW_USER_TOKEN_FROM_SEED_OUTPUT",
  "newPassword": "DevOnly!12345",
  "student": { "firstName": "Dev", "lastName": "Student", "birthDate": "2015-06-07" }
}
```

Run password-changing checks last. `adminSetPassword` can target the nonstaff fixture User
`00000000-0000-4000-8000-000000000004`. Test `createUser` with a separate synthetic email, such as
`created.staff@e2s.test`. Repeating that email returns `BAD_USER_INPUT`. Creating profiles changes
the expected student counts. Use the `setup.new@e2s.test` account to test creating extra profiles if
you want `--reset-auth` to remove them on the next run.

## Admin user checks

Log in as admin. Deactivation changes who can log in, so use accounts you create here rather than the
seeded fixtures.

```graphql
query Users($role: Role, $includeDeactivated: Boolean) {
  users(role: $role, includeDeactivated: $includeDeactivated) {
    id
    firstName
    lastName
    role
    deactivatedAt
    students {
      membershipId
    }
  }
}

mutation CreateUser(
  $firstName: String!
  $lastName: String!
  $email: String!
  $phoneNumber: String!
  $password: String!
  $role: Role!
) {
  createUser(
    firstName: $firstName
    lastName: $lastName
    email: $email
    phoneNumber: $phoneNumber
    password: $password
    role: $role
  ) {
    id
    role
  }
}

mutation Deactivate($userId: UUID!) {
  deactivateUser(userId: $userId) {
    id
    deactivatedAt
  }
}

mutation Reactivate($userId: UUID!) {
  reactivateUser(userId: $userId) {
    id
    deactivatedAt
  }
}
```

1. `users` lists everyone sorted by last name. `role: STUDENT` returns only parent/student accounts,
   and `role: COACH` only coaches.
2. Create a volunteer (`created.volunteer@e2s.test`) and a parent/student account
   (`created.parent@e2s.test`, role `STUDENT`) with password `DevOnly!12345`. The volunteer can log
   in with `loginStaff`, and the parent with `loginStudent` and no students.
3. Log in as the new volunteer, keep its access token, then deactivate it as admin. The volunteer's
   saved access token now gets `UNAUTHENTICATED`, `loginStaff` returns `ACCOUNT_DEACTIVATED` (or
   `INCORRECT_PASSWORD` with a wrong password), and refreshing with its cookie fails. It's missing
   from `users` unless `includeDeactivated` is `true`. Deactivating it again returns the original
   `deactivatedAt`.
4. Reactivate it. `deactivatedAt` is `null` and the volunteer can log in again.
5. Deactivating your own account returns `CANNOT_DEACTIVATE_SELF`, even with the ID in uppercase.
   An unknown user ID returns `NOT_FOUND`. Since the caller is always an active admin, this check
   is what keeps at least one admin active. `LAST_ADMIN` is a backstop that a normal call can't
   reach.

## Student/parent account setup

Apply migrations and generate the Prisma client before using setup. The request step stores a
pending setup for an unused email.

```graphql
mutation {
  requestAccountSetup(email: "parent@example.com")
}
```

The setup email contains a random token. Its hash and email are stored in `account_setup_tokens`.
Tokens expire after one hour and can be redeemed once. Invalid or already registered emails return
`BAD_USER_INPUT`.

Set `ACCOUNT_SETUP_URL` in the backend environment to the frontend's password-setup page URL. The
backend appends the `token` query parameter. The setting is required unless `NODE_ENV=development`;
only development can fall back to `http://localhost:5173/complete-account-setup`. For another local
frontend port or path, set `ACCOUNT_SETUP_URL` explicitly. `CORS_ORIGIN` does not determine email links.

The backend validates the setup URL at startup and refuses to start if a required URL is missing,
relative, malformed, uses a protocol other than HTTP/HTTPS, or includes credentials. For example,
configure a deployed frontend's actual setup page as:

```dotenv
ACCOUNT_SETUP_URL=https://app.example.com/complete-account-setup
```

Email uses `SMTP_USER`, `SMTP_PASS`, and optional `EMAIL_FROM`. Without SMTP credentials, the email
service skips delivery. To exercise completion locally, use the seed's printed tokens.

Submit the token, account profile, password, and student profile together.

```graphql
mutation FinishSetup(
  $token: String!
  $newPassword: String!
  $phoneNumber: String!
  $student: StudentInput!
) {
  completeAccountSetup(
    token: $token
    newPassword: $newPassword
    firstName: "Dev"
    lastName: "SetupParent"
    phoneNumber: $phoneNumber
    student: $student
  ) {
    accessToken
    user {
      id
      firstName
      lastName
      email
      phoneNumber
      role
    }
    managedStudents {
      membershipId
      firstName
    }
    activeStudent {
      membershipId
      firstName
      phoneNumber
      emergencyContact {
        name
        relationship
        phoneNumber
      }
      golfHandedness
      golfSkill
      chessSkill
    }
  }
}
```

```json
{
  "token": "COPY_NEW_USER_TOKEN_FROM_SEED_OUTPUT",
  "newPassword": "DevOnly!12345",
  "phoneNumber": "0000000001",
  "student": {
    "firstName": "Dev",
    "lastName": "Student",
    "birthDate": "2015-06-07",
    "phoneNumber": "0000000002",
    "emergencyContact": {
      "name": "Dev Contact",
      "relationship": "Guardian",
      "phoneNumber": "0000000003"
    },
    "golfHandedness": "RIGHT",
    "golfSkill": "BEGINNER",
    "chessSkill": "ADVANCED"
  }
}
```

The top-level `phoneNumber` is stored on the account (`User`), `student.phoneNumber` on the
`Student`, and `emergencyContact.phoneNumber` in that student's emergency contact columns.
Use the printed setup token in the variables above. Success sets the refresh cookie and returns a
token for the newly created student. Try the printed expired and used tokens with the same valid
inputs to verify rejection.

## Create another managed student

Use a student or parent token to create an additional profile.

```graphql
mutation {
  createManagedStudent(
    student: {
      firstName: "Dev"
      lastName: "Sibling"
      birthDate: "2017-06-07"
      phoneNumber: "0000000004"
      golfSkill: BEGINNER
    }
  ) {
    accessToken
    managedStudents {
      membershipId
      firstName
    }
    activeStudent {
      membershipId
      firstName
      phoneNumber
      golfSkill
      chessSkill
    }
  }
}
```

The phone number, emergency contact, handedness, and skill levels are optional. Omitted ones are
stored as `null`, like `chessSkill` here.

The response lists all managed profiles and selects the new student. Use the returned token for
requests as the newly selected student. Send the refresh cookie if you also want to verify that
refresh restores the newly selected profile.

## Student profile

Read profiles with `myStudents`, and the login email with `me`:

```graphql
query StudentProfiles {
  me {
    email
  }
  myStudents {
    membershipId
    firstName
    lastName
    birthDate
    phoneNumber
    emergencyContact {
      name
      relationship
      phoneNumber
    }
    golfHandedness
    golfSkill
    chessSkill
  }
}
```

Only the managing account, admins, and coaches can read `phoneNumber` and `emergencyContact`. Any
other caller who can reach a `Student` gets `null` for both, with no error, as if they weren't set.
`allStudents` returns `FORBIDDEN` for volunteers and student accounts.

`updateActiveStudent` edits the access token's active student and changes only the fields you send:

```graphql
mutation UpdateProfile($input: UpdateActiveStudentInput!) {
  updateActiveStudent(input: $input) {
    membershipId
    phoneNumber
    emergencyContact {
      name
      relationship
      phoneNumber
    }
    golfSkill
    chessSkill
  }
}
```

| Change                   | Variables                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------- |
| Change two fields        | `{ "input": { "phoneNumber": "0000000051", "golfSkill": "ADVANCED" } }`                           |
| Replace the full contact | `{ "input": { "emergencyContact": { "name": "Dev New Contact", "phoneNumber": "0000000052" } } }` |
| Clear the contact        | `{ "input": { "emergencyContact": null } }`                                                       |
| Clear one skill          | `{ "input": { "chessSkill": null } }`                                                             |

A replacement contact without a `relationship` clears the old one. Names and birth dates can't be
null or blank. Before editing another child, a parent must call `selectActiveStudent` and use the
access token it returns. The old token still edits the previous child.

### Manual student profile checks

Start from `--auth-only --reset-auth`, and run it again to undo the edits. Email login as
`parent.multi@e2s.test` has no active student, so call `selectActiveStudent` first.

| Check                 | Steps and expected result                                                                                                                                                                                                                                                              |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Partial update        | As multi-parent with `900001` active, change `phoneNumber` and `golfSkill`. `myStudents` shows both changes. `900001`'s `chessSkill`, all of `900002`, and `me { phoneNumber }` (`0000000000`) stay the same.                                                                          |
| Switch students       | Call `selectActiveStudent` with `900002` and use the returned token. The next edit changes only `900002`.                                                                                                                                                                              |
| Names and birth date  | As `student@e2s.test`, change `firstName`, `lastName`, and `birthDate`. Log in again: `900004` returns the same date, and `me` still returns the original account name, phone, and email.                                                                                              |
| Enum options          | Save and read back `LEFT`, `RIGHT`, and `BOTH`, then each skill level for golf and chess. Set `chessSkill` to `null`: `golfSkill` stays.                                                                                                                                               |
| Emergency contact     | Save a contact with and without `relationship`. Leaving out `name` or `phoneNumber`, or sending either one blank, is rejected. Send `emergencyContact: null`: the next `myStudents` returns `null`.                                                                                    |
| Migration             | Apply the migrations to a database seeded before `20261221201402_add_student_profile_details`. Students keep their data and every new field is `null`, although the accounts have phone numbers. Without such a database, check `900003` as `parent.single@e2s.test`.                  |
| Setup with all fields | Run `FinishSetup` with the variables above and the new-signup token. `user { phoneNumber }`, the student, and the contact each return their own number, and `activeStudent` has the chosen handedness and skills.                                                                      |
| Add a second student  | As the new account, run `createManagedStudent` with different details. The new student is active, and `myStudents` shows each student's own details.                                                                                                                                   |
| Omitted fields        | Run both creation flows with only the required student fields (reset first to reuse the signup email). The new fields return `null`.                                                                                                                                                   |
| Failed creation       | Send a 3-character student phone, then a contact without a phone number, through both flows. Neither creates a student. The setup token still works afterwards, and `refreshAccessToken` still returns the previous active student.                                                    |
| Invalid updates       | `{}`, a blank name, a 3-character phone, `2015-02-30`, and a future birth date each return `BAD_USER_INPUT`. Send a valid `golfSkill` with a blank `firstName`: `golfSkill` doesn't change.                                                                                            |
| Unsupported input     | `golfSkill: EXPERT`, or `membershipId`, `managerId`, `email`, or `points` in the input, is rejected with HTTP 400: `GRAPHQL_VALIDATION_FAILED` when written inline, `BAD_USER_INPUT` when sent in variables.                                                                           |
| Update permissions    | `updateActiveStudent` returns `UNAUTHENTICATED` without a token, and `FORBIDDEN` for staff and for `nonstaff@e2s.test` (no active student). Keep a token for `900002`, set that student's `manager_id` to null in local PostgreSQL, then update: also `FORBIDDEN`. No student changes. |
| Staff reads           | As admin and coach, `allStudents` returns phone numbers and contacts, with `900003` all null. Volunteer and student tokens get `FORBIDDEN`.                                                                                                                                            |

## Feedback fixtures

Run a full seed to prepare the feedback fixtures. Students **A (`900001`)** and **B (`900002`)** are
the multi-parent account's students (`parent.multi@e2s.test`), created by the auth fixtures.

The feedback sessions use fixed UUIDs and dates relative to the day you seed in `ORG_TIMEZONE`,
including daylight saving. They start at local midnight and end at the next local midnight. Reseed if
the local calendar date changes before your timing checks.

| Session       | UUID                                   | Date at seeding              |
| ------------- | -------------------------------------- | ---------------------------- |
| Today         | `10000000-0000-4000-8000-000000000001` | Today                        |
| Day 7         | `10000000-0000-4000-8000-000000000002` | Seven calendar days ago      |
| Day 8         | `10000000-0000-4000-8000-000000000003` | Eight calendar days ago      |
| Future        | `10000000-0000-4000-8000-000000000004` | Tomorrow                     |
| Today (empty) | `10000000-0000-4000-8000-000000000005` | Today; initially no feedback |

| Feedback UUID                          | Student | Session | Original author | Points | Sent       |
| -------------------------------------- | ------- | ------- | --------------- | ------ | ---------- |
| `20000000-0000-4000-8000-000000000001` | A       | Today   | Coach           | 7      | Yes        |
| `20000000-0000-4000-8000-000000000002` | B       | Today   | Admin           | 3      | No (draft) |
| `20000000-0000-4000-8000-000000000003` | A       | Day 7   | Coach           | 4      | Yes        |
| `20000000-0000-4000-8000-000000000004` | A       | Day 8   | Admin           | 0      | Yes        |
| `20000000-0000-4000-8000-000000000005` | A       | Future  | Admin           | 0      | Yes        |

Every seeded entry initially has `updated_by = given_by` and `updated_at = created_at`. Sent entries
have `sent_at = created_at`. A's Today entry has one link, `https://example.com/putting-drill`. B's Today entry is an unsent draft: staff can see it, but the parent and
student can't until it's sent with `sendSessionFeedback`. The Today entry for
A has an earlier creation timestamp than B's entry, regardless of insertion ordering. Old and future
entries are inserted directly by the seed to make both permitted and forbidden update cases available.

## Authenticate feedback requests

Send the following operation to `http://localhost:4000/graphql` in a GraphQL client:

```graphql
mutation Login($email: String!, $password: String!) {
  loginStaff(email: $email, password: $password) {
    accessToken
    user {
      id
      role
    }
  }
}
```

Variables for a coach login (substitute the admin or volunteer email to switch roles):

```json
{
  "email": "coach@e2s.test",
  "password": "DevOnly!12345"
}
```

Use the returned access token in the request headers:

```json
{ "Authorization": "Bearer YOUR_ACCESS_TOKEN" }
```

Staff fixture IDs end in `0001` for admin, `0002` for coach, and `0003` for volunteer, with the full
form `00000000-0000-4000-8000-000000000001` for admin. Use these to verify author/editor fields.

### Student tokens

Use `loginStudent` to sign in as the multi-parent fixture with a selected profile.

```graphql
mutation LoginForFeedback($input: LoginInput!) {
  loginStudent(input: $input) {
    accessToken
    activeStudent {
      membershipId
    }
  }
}
```

```json
{ "input": { "membershipId": 900001, "password": "DevOnly!12345" } }
```

Use membership ID `900002` for B. To obtain a token with no active student, replace `membershipId`
with the `email` field set to `parent.multi@e2s.test`. Use the returned token in the Authorization header.

Access tokens expire after **15 minutes**. Log in again to refresh them. Reseed when you need to
restore the feedback fixtures or update the session dates.

## Feedback read checks

Run the baseline reads before mutations, since successful writes change the expected fixture results.

With any staff token:

```graphql
query StaffFeedback($sessionId: UUID!, $studentId: Int!) {
  sessionFeedback(sessionId: $sessionId) {
    id
    studentId
    sessionId
    givenById
    updatedById
    text
    createdAt
    updatedAt
  }
  studentSessionFeedback(studentId: $studentId, sessionId: $sessionId) {
    id
    studentId
    text
  }
}
```

```json
{
  "sessionId": "10000000-0000-4000-8000-000000000001",
  "studentId": 900001
}
```

Expect Today feedback for A then B, in ascending `createdAt` order. The single-student lookup returns
only A's entry. Check that IDs map correctly and timestamps are ISO strings. The empty session returns
`[]` and `null` respectively. With an absent session UUID, `sessionFeedback` returns `NOT_FOUND`;
the nullable `studentSessionFeedback` lookup returns `null` when queried on its own.

With a STUDENT token:

```graphql
query StudentFeedback($studentId: Int!, $sessionId: UUID!) {
  studentFeedback(studentId: $studentId) {
    id
    studentId
    sessionId
    text
  }
  studentSessionFeedback(studentId: $studentId, sessionId: $sessionId) {
    id
    studentId
    text
  }
}
```

```json
{ "studentId": 900001, "sessionId": "10000000-0000-4000-8000-000000000002" }
```

Staff can query any student; a student or parent can only query students they manage. With the
multi-parent token and `studentId` `900001`, expect only A's four entries, ordered Future, Today,
Day 7, Day 8 by session date. The detail lookup returns A's Day 7 entry. With `studentId` `900002`,
the list is empty and Today and Day 7 details are `null`. B's Today entry is still a draft. A
`studentId` the caller doesn't manage, such as `900003`, returns `FORBIDDEN`. An absent session UUID
makes `studentSessionFeedback` return `NOT_FOUND` for a student or parent, and `null` for staff.

## Session points fixtures

Points live on the same rows as the [feedback fixtures](#feedback-fixtures), in the Points column.
Each category is `0` or `1`. Only sent rows count toward a profile's total, so the full seed gives
`900001` a total of 11 (Today 7 + Day 7 4) and `900002` stays at 0 until B's draft is sent. Other
students keep any points that came from outside the removed rows. A fresh auth-only seed gives
`900001` the default of 0.

## Points read checks

Points come back on every `SessionFeedback` under `points`, so there are no separate points queries.
Add `points { total }` to the [feedback read queries](#feedback-read-checks) and run them before the
save and send checks.

- With a staff token, `sessionFeedback` for Today returns A (7) then B (3, draft).
- With the multi-parent token, `studentFeedback` for `900001` returns Future (0), Today (7), Day 7 (4),
  then Day 8 (0). For `900002`, it's empty until B's draft is sent.
- Students and parents also see sent feedback with an empty message, so points-only feedback reaches
  them. Step 3 of the [save and send checks](#save-and-send-checks) covers this.

## Save and send checks

Coaches save and send a student's feedback and points together. Run the read checks above first,
since these mutations change the fixtures.

```graphql
mutation SaveFeedback($input: SaveSessionFeedbackInput!) {
  saveSessionFeedback(input: $input) {
    id
    text
    sentAt
    givenById
    updatedById
    links
    points {
      teamwork
      total
    }
  }
}

mutation SendFeedback($sessionId: UUID!, $studentId: Int!) {
  sendSessionFeedback(sessionId: $sessionId, studentId: $studentId) {
    id
    sentAt
    points {
      total
    }
  }
}
```

As coach, run `SaveFeedback` for A in the empty Today session:

```json
{
  "input": {
    "sessionId": "10000000-0000-4000-8000-000000000005",
    "studentId": 900001,
    "text": "  Local report check  ",
    "points": {
      "attendance": 1,
      "punctuality": 1,
      "teamwork": 0,
      "focus": 0,
      "discipline": 0,
      "respect": 0,
      "sportsmanship": 0,
      "extraRecognition": 0,
      "attendedWorkshop": 0,
      "wonTournament": 0
    },
    "links": ["  https://example.com/drill  "]
  }
}
```

1. Expect text `Local report check`, links `["https://example.com/drill"]` (trimmed), a total of
   2, `sentAt: null`, and the coach as giver and updater. `allStudents { membershipId points }`
   still shows 11 for A, and A's parent doesn't see the session in `studentFeedback`.
2. As volunteer, save again with `text` set to `""`, `links` set to `[]` and teamwork set to `1`.
   Expect the same ID, empty text, no links, a total of 3, and the volunteer as updater.
3. Run `SendFeedback` for the same session and student. It gets a `sentAt`, and A's total rises to 14. The parent now sees it in `studentFeedback` with empty `text` and a total of 3. Clients hide
   the empty message.
4. Save again with text `Edited after sending` and teamwork `0`. `sentAt` doesn't change, A's total
   drops to 13 right away, and the parent sees the new text without another send. Sending again
   returns the original `sentAt` and leaves the total at 13.
5. Send B's seeded draft (Today, `900002`). It gets a `sentAt`, and B's total goes from 0 to 3.

Check `errors[].extensions.code` for failures:

| Request                                                   | Expected result                 |
| --------------------------------------------------------- | ------------------------------- |
| Either mutation without Authorization                     | `UNAUTHENTICATED`               |
| Either mutation with a STUDENT token                      | `FORBIDDEN`                     |
| `sendSessionFeedback` with nothing saved, e.g. B in Day 7 | `NOT_FOUND`                     |
| Absent session UUID or membership ID                      | `NOT_FOUND`                     |
| A point category set to `2`                               | `BAD_USER_INPUT`, that category |
| `text` longer than 5,000 characters                       | `BAD_USER_INPUT`, field `text`  |
| A link that isn't an http(s) URL, or more than 10 links   | `BAD_USER_INPUT`, field `links` |
| Coach or volunteer saves or sends for Today or Day 7      | Success                         |
| Coach or volunteer saves or sends for Day 8 or Future     | `FORBIDDEN`                     |
| Coach or volunteer sends A's already-sent Day 8 feedback  | Returned unchanged              |
| Admin saves or sends for Day 8 or Future                  | Success                         |

Enrollment and staff-to-session assignment are still TODOs, so any existing student and session pair
is accepted, subject to staff authorization and timing rules.

Run `--auth-only` and `--auth-only --reset-auth` and confirm the points and totals for the seeded
profiles persist. Run the full seed twice and confirm both runs restore the five baseline rows, the
11-point total for `900001`, and 0 for `900002`.

## Homework fixtures

Start with a fresh disposable local `e2s_db` and run the full seed. Use membership IDs **900001–900004 and 910005–910010**
as the manual roster. The first four have the [sample logins](#student-fixtures). The other six
start unclaimed and are created only by the full seed. Use the [feedback session IDs](#feedback-fixtures)
for Today, Today (empty), Day 7, and Day 8. Reseed if the local date in `ORG_TIMEZONE` changes.

| Session                                                 | Student    | Baseline homework                           | Attachments                   |
| ------------------------------------------------------- | ---------- | ------------------------------------------- | ----------------------------- |
| Today                                                   | 900001 (A) | Published by coach                          | Practice, Checklist, Handbook |
| Today                                                   | 900002 (B) | Blank draft by coach                        | Practice                      |
| Day 7                                                   | A          | Published by coach                          | Checklist                     |
| Draft workshop (`10000000-0000-4000-8000-000000000006`) | B          | Published by coach, hidden with its session | None                          |

Today (empty) and Day 8 start with no homework. Files are local metadata fixtures. Use the UUIDs
below in `fileIds`. A has an independent Handbook grant in addition to homework access.

| File      | UUID                                   | Status  |
| --------- | -------------------------------------- | ------- |
| Practice  | `40000000-0000-4000-8000-000000000001` | Ready   |
| Checklist | `40000000-0000-4000-8000-000000000002` | Ready   |
| Handbook  | `40000000-0000-4000-8000-000000000003` | Ready   |
| Pending   | `40000000-0000-4000-8000-000000000004` | Pending |

## Manual homework checks

Use the [staff and family login operations](#authenticate-feedback-requests). In a GraphQL client,
select the operation by name and use the same fragment for writes, staff reads, and family reads.

```graphql
fragment Assignment on Homework {
  id
  sessionId
  studentId
  giverId
  content
  links
  files {
    id
  }
  sentAt
  createdAt
  updatedAt
}
mutation Save($s: UUID!, $groups: [HomeworkAssignmentInput!]!) {
  saveHomework(sessionId: $s, assignments: $groups) {
    ...Assignment
  }
}
mutation Publish($id: UUID!) {
  sendHomework(id: $id) {
    ...Assignment
  }
}
mutation Edit($id: UUID!, $input: UpdateHomeworkInput!) {
  updateHomework(id: $id, input: $input) {
    ...Assignment
  }
}
query Staff($s: UUID!, $sent: Boolean) {
  sessionHomework(sessionId: $s, sent: $sent) {
    ...Assignment
  }
}
query Family($s: UUID!) {
  mySessionHomework(sessionId: $s) {
    ...Assignment
  }
}
query History {
  myHomework {
    ...Assignment
  }
}
```

For example, these `Save` variables start check 1. For `Edit`, supply the same content, fileIds,
and links fields in `input`, and use the homework UUID returned by a read or write.

```json
{
  "s": "10000000-0000-4000-8000-000000000001",
  "groups": [
    {
      "studentIds": [900002, 900003],
      "content": "",
      "fileIds": ["40000000-0000-4000-8000-000000000001"],
      "links": []
    }
  ]
}
```

Inspect file access in local PostgreSQL after each attachment change. Compare rows by file and
student, including the grant timestamp when checking retries.

```sql
SELECT student_id, file_id, independently_granted, created_at
FROM file_recipients
WHERE student_id BETWEEN 900001 AND 900004 OR student_id BETWEEN 910005 AND 910010
ORDER BY student_id, file_id;
```

Run these checks in order from a full seed. To publish homework for a group, call `Save` once
with the assignments, then call `Publish` separately for each returned homework UUID.

1. **Bulk draft.** As coach, save the example group. As volunteer, reopen Today with `sent: false`.
   Expect B and 900003, both with Practice and null `sentAt`. Sign in with each membership ID.
   Each `mySessionHomework` returns null and neither has a Practice grant.
2. **Count unpublished homework.** In Today (empty), read `sent: true`. Count the roster IDs absent
   from the returned `studentId` set. Publish nonblank instructions with empty files and links to
   900001–900004 and 910005–910009 in one group, then to 910010 separately. Repeat the read after each action.
   Expect **10 → 1 → 0** missing, ten distinct homework UUIDs, and a non-null `sentAt` on each row.
3. **Grouped save and rollback.** In Day 7, save assignments for 900003 with Practice and 900004
   with Checklist in one request, using different instructions. Publish each UUID and confirm each
   family sees the assigned instructions and file. Retry the save with different instructions for
   the first group and add 900003 to the second group. Expect
   `BAD_USER_INPUT`. Restore distinct IDs and give the second group Pending. Expect `BAD_USER_INPUT`.
   An absent file UUID gives `NOT_FOUND`. After each failure compare all staff rows and grants to
   their pre-request values, including timestamps.
4. **First publication.** Record B's Today draft UUID. As admin, try publishing the blank draft and
   expect `BAD_USER_INPUT`. Edit it to add nonblank content and keep Practice, then publish the same
   UUID. Expect the original coach as giver and a non-null `sentAt`. B sees it immediately. Staff
   find it under `sent: true` only.
5. **Published edits and grants.** Record A's Today UUID, coach giver, and first `sentAt`. As volunteer,
   edit by UUID with new text, an HTTPS link, and no files. A's family sees those exact fields.
   A loses Practice, keeps Checklist through Day 7, and keeps the independent Handbook grant.
   B keeps Practice. As admin, save A's Today group with different text, a different link, and
   Practice. A sees the new values and regains Practice. Compare UUID, giver, and `sentAt` after both writes.
6. **Retry.** Snapshot B's Today row and the grant query. Repeat check 4's identical publish.
   Compare the complete row, including all three timestamps, and every grant with the snapshots.
   Student 900003's Today draft must still appear under `sent: false`.
7. **Profile isolation.** Log in by multi-parent email. With no active profile both family queries
   return `FORBIDDEN`. Call `selectActiveStudent(membershipId: …) { accessToken }` for A, then B,
   using the returned token after each switch. Both reads show only that student's published work,
   newest session first in `myHomework`. B's workshop is absent and its single-session read returns
   `NOT_FOUND`. To check current ownership on the disposable DB, keep B's token, temporarily set
   `students.manager_id` to null for membership 900002, then repeat both reads. Expect `FORBIDDEN`.
   Restore its original manager (`00000000-0000-4000-8000-000000000005`).
8. **Roles.** Without a bearer token, call each read and mutation with valid variables and expect
   `UNAUTHENTICATED`. With both the self-managed student and a parent token, the staff query and
   all three mutations return `FORBIDDEN`. Staff tokens get `FORBIDDEN` on both family queries.
9. **Local edit window.** For each of coach and volunteer, save and publish for 910010 in Day 7,
   then edit the returned row. All succeed. As admin, save for 910010 in Day 8 to obtain an edit
   UUID. Repeat all three writes there as coach and volunteer and expect `FORBIDDEN` each time.
   As admin, publish and edit the Day 8 assignment successfully.

To verify a reseed, record the independent Handbook grant's `created_at`. Run `--auth-only`
and confirm the edited homework and grants persist. Run the full seed twice. Each run restores
the four baseline assignments and their attachments, clears grants that came only from removed
homework, and preserves the original timestamp on the independent grant.

## Reward fixtures and checks

A full seed replaces all rewards with these fixtures:

| Reward UUID                            | Title               | Cost | Limits            |
| -------------------------------------- | ------------------- | ---- | ----------------- |
| `40000000-0000-4000-8000-000000000002` | Sticker pack        | 5    | None              |
| `40000000-0000-4000-8000-000000000001` | E2S water bottle    | 10   | 1 per student     |
| `40000000-0000-4000-8000-000000000003` | E2S hoodie          | 60   | 2 in stock        |
| `40000000-0000-4000-8000-000000000004` | Private golf lesson | 120  | None              |
| `40000000-0000-4000-8000-000000000005` | Retired reward      | 15   | Archived (hidden) |

```graphql
query Rewards($includeArchived: Boolean) {
  rewards(includeArchived: $includeArchived) {
    id
    title
    description
    cost
    imageId
    redemptionLimit
    stockQuantity
    archivedAt
  }
}

mutation CreateReward($input: CreateRewardInput!) {
  createReward(input: $input) {
    id
    title
    cost
  }
}

mutation UpdateReward($id: UUID!, $input: UpdateRewardInput!) {
  updateReward(id: $id, input: $input) {
    title
    cost
    stockQuantity
    archivedAt
  }
}
```

- Any signed-in user sees the four active rewards, cheapest first. With an admin token,
  `includeArchived: true` adds the retired reward; any other role gets `FORBIDDEN`.
- As admin, create a reward with title `"  Golf cap  "`, cost 25 and `stockQuantity` 3. The title is
  trimmed, and an all-whitespace `description` is stored as null.
- `updateReward` changes only the fields you send. Sending `stockQuantity: null` makes stock unlimited, and
  `archived: true` hides the reward from students. Archiving again keeps the original `archivedAt`.

| Request                                                                 | Expected result                   |
| ----------------------------------------------------------------------- | --------------------------------- |
| `createReward` or `updateReward` as coach or student                    | `FORBIDDEN`                       |
| `cost` or `redemptionLimit` of 0 or less, or a negative `stockQuantity` | `BAD_USER_INPUT`, that field      |
| Empty `title`, or `title: null` in `updateReward`                       | `BAD_USER_INPUT`, field `title`   |
| `imageId` for a missing file or one still uploading                     | `BAD_USER_INPUT`, field `imageId` |
| `updateReward` with an unknown ID                                       | `NOT_FOUND`                       |

### Redeem checks

A full seed removes all redemptions and gives their points back to student totals before it replaces
the rewards. Run these after the reward checks.

```graphql
mutation Redeem($rewardId: UUID!, $studentId: Int!) {
  redeemReward(rewardId: $rewardId, studentId: $studentId) {
    transaction {
      kind
      amount
      rewardId
      createdById
    }
    student {
      membershipId
      points
    }
  }
}
```

1. With the multi-parent token, redeem the sticker pack for A (`900001`). Expect a `REDEMPTION` of
   `-5`, created by the parent, and A's points drop from 11 to 6.
2. Redeem the water bottle for A. It costs 10, so expect `INSUFFICIENT_POINTS`.
3. `rewards { title stockQuantity }` shows `stockQuantity: 2` for the hoodie and null for the
   rewards with unlimited stock. Redeeming the hoodie twice (with enough points) brings it to 0,
   and a third redemption gets `OUT_OF_STOCK`.
4. Redeeming the water bottle a second time for the same student gets `REDEMPTION_LIMIT_REACHED`.

| Request                                                   | Expected result       |
| --------------------------------------------------------- | --------------------- |
| Student or parent redeems for a student they don't manage | `FORBIDDEN`           |
| Staff (coach, volunteer or admin) redeems                 | `FORBIDDEN`           |
| Archived or unknown reward                                | `NOT_FOUND`           |
| Unknown membership ID                                     | `FORBIDDEN`           |
| Balance lower than the cost                               | `INSUFFICIENT_POINTS` |

Redemptions for one student run one at a time, and stock is decremented with a single conditional
update, so parallel requests can't overspend a balance or oversell stock.
