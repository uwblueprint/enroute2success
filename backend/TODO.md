# Backend to-do

Backend fixes and additions needed before frontend work starts (January 2027), found by comparing
the Figma designs against the GraphQL API. Organized by design flow. Move items to **Done** when
they merge.

## Sign in / create account / forgot password

- [ ] **Unify login into one mutation.** _Blocked: waiting on PM sign-off._
      The design has one "Membership ID or Email" form for students, parents and staff, but the API has
      `loginStaff` and `loginStudent`, which each reject the other kind of account. Replace both with
      `login(identifier: String!, password: String!): AuthPayload!`: an all-digit identifier is a
      membership ID, anything else is an email. The frontend routes on `AuthPayload.user.role`.
      Keep the `ACCOUNT_NOT_FOUND` / `INCORRECT_PASSWORD` errors.
      _Until then:_ the frontend can call `loginStudent` and, if it returns `ACCOUNT_NOT_FOUND` for an
      email, retry with `loginStaff`.
- [ ] **Split `completeAccountSetup`.** _Waiting on review of the onboarding flow designs._
      The design logs the user in right after "Create password" and collects student info in a later
      onboarding flow, but the mutation requires the parent's name, phone and student details up front.
      Proposed: `completeAccountSetup(token, newPassword)` creates and logs in the user; onboarding
      uses a new `updateMe(...)` plus the existing `createManagedStudent`. Also expose some way to tell
      that onboarding isn't finished (e.g. a `needsOnboarding` field, or empty `managedStudents`).
- [ ] **Check setup/reset links before showing the form.** Add a query like
      `verifyAccountSetupToken(token: String!): { email }` so the page can show an
      expired-link state instead of failing on submit (setup tokens last 1 hour). The design also needs
      an expired-link screen.
- [ ] **Give "email already in use" its own error code.** `requestAccountSetup` and
      `completeAccountSetup` return `BAD_USER_INPUT` + `field: 'email'`. Switch to a
      dedicated code (e.g. `EMAIL_IN_USE`) to drive the "already created an account" screen.
- [ ] **Forgot / reset / change password.** _Has its own ticket._ The design needs:
  - `requestPasswordReset(identifier: String!)`, which takes an email or membership ID, returns the
    address the email went to (the "We sent an email to …" screen) and returns `ACCOUNT_NOT_FOUND`
    when no account matches (the "Looks like you don't have an account" screen).
  - `resetPassword(token: String!, newPassword: String!): AuthPayload!`, which logs the user in
    afterwards.
  - `changePassword(currentPassword: String!, newPassword: String!)` for logged-in users.

## Feedback & points (coach portal)

Design: one page per session where a coach goes student by student, writes a message, adds
attachments, ticks point criteria, then either **Save changes** (draft) or **Send Points & Feedback**
(visible to the student and parents).

- [ ] **Session roster with attendance.** The page lists the session's students (sorted by last name,
      with previous/next navigation) with Present/Absent status and counts, plus a "Feedback not sent"
      count. There is no enrollment or attendance table yet (see the `TODO`s in `sessionFeedbackService`). Needs something like
      `sessionRoster(sessionId): [{ student, attendance, feedbackSentAt }]`. Depends on the Attendance
      flow design.
- [ ] **`editableUntil` on `Session`.** Header shows "Editable until Nov 5". Expose the end of the
      7-day window from `isWithinSessionEditWindow` so the frontend doesn't redo the
      timezone math.
- [ ] **"Live" session status.** Header shows a Live badge; `SessionStatus` only has
      draft/scheduled/cancelled. Either derive it on the frontend from start/end times or add a
      computed field.
- [ ] **Feedback file attachments (files team).** Coaches attach uploaded files (e.g. a 112 MB
      `.mp4`) to a student's feedback. The schema has `session_feedback_attachments` (a join table to
      `files`), but it isn't in the API yet. (Web links are done: `links` on `SessionFeedback` and
      `SaveSessionFeedbackInput`.) Still needed: `attachmentIds` on `SaveSessionFeedbackInput` (check the
      files exist and are ready, and replace the whole set on each save) and `attachments` on
      `SessionFeedback`, saved in the same `saveSessionFeedback` transaction. The join table's file FK
      is `Restrict`, so also count `session_feedback_attachments` in the files service's
      `isFileAttached`. Then deleting an attached file returns `FileInUseError` instead of a database
      error, and students and parents can download files attached to feedback they can see.
- [ ] **Student avatar.** Design shows a profile picture per student; `Student` has no image field.
      Low priority (placeholder works).

## Session history (student / parent side)

Design: a list of the student's past sessions with attendance status and an "Unread updates" badge,
and a detail page per session showing feedback, homework, attendance and points. Homework stays
separate from session feedback (its own reads and writes).

- [ ] **Session history list.** Needs the sessions a student registered for, which depends on the
      registration/attendance table (same blocker as the coach roster). Also needs the
      "Only show sessions attended" filter.
- [ ] **Attendance states.** Present, Absent, Cancelled and "Attendance not recorded". Here
      "Cancelled" means the student cancelled their registration, which is different from
      `session_status: cancelled`.
- [ ] **"Unread updates" badge.** Needs per-user read tracking (e.g. a `seen_at` per feedback), which
      doesn't exist.
- [ ] **Feedback author name.** The detail page shows "From [Coach name]", but `SessionFeedback` only
      exposes `givenById` and students can't look up staff. Add a `givenBy { firstName lastName }` field.
- [ ] **Session type.** The list shows a golf/chess/workshop icon, but `session_type` isn't exposed
      on `Session` and the enum has no workshop value.
- [ ] **Homework.** Doesn't exist yet. Separate reads and writes from session feedback.
- [ ] **Design copy bugs (tell the designer).** On the "Absent" screen the points card says "No
      points were awarded" but shows "Total 7 of 10 points", and the attendance text says "Staff
      marked Jordan as present."

## Points & rewards

Design: students see the reward catalog, their available balance, and a history of points earned
and spent. Students redeem instantly; staff hand over the item in person.

- [ ] **Reward images (files team).** `rewards.image_id` is an FK to `files` (`Restrict`), and
      `createReward` / `updateReward` accept an `imageId` for a finished upload. Students can't
      download it yet: the files service only lets staff, the uploader, or a recipient's manager
      read a file. Reward images need to be readable by every signed-in user, and the files
      service's `isFileAttached` should count `rewards.image_id` so attached images can't be deleted.
- [ ] **Per-student redemption count.** `Reward.stockRemaining` covers stock, but there's no field
      for how many times a student has redeemed a reward, so the frontend can't grey out rewards
      that hit their per-student limit before the student tries. `redeemReward` still enforces it.
- [ ] **Points history paging.** `studentPointsHistory` returns everything at once, which is fine for
      a season of sessions. Add cursor paging if lists get long.
- [ ] **Don't let a session with sent feedback go back to draft.** Decided rule for whoever adds
      session editing (there's no `updateSession` mutation yet): reject changing `status` to draft if
      the session has any `session_feedback` with `sent_at` set, with a clear error code. Sent points
      count toward `Student.points`, but `studentPointsHistory` and the feedback reads hide draft
      sessions, so drafting one would make the history stop adding up to the balance.
- [ ] **Admin reward screens.** Not designed yet. `createReward` / `updateReward` cover add, edit
      and archive.

## Admin

- [ ] **Send invite emails instead of admin-set passwords.** `createUser` has the admin type the
      first password. Once the reset-password ticket lands, send new accounts a set-password link
      instead (an invite is a reset link for a new account), and make `password` optional or remove it.
- [ ] **Admin screens aren't designed yet.** The Admin page in Figma is empty. Revisit these
      endpoints once it's designed, e.g. editing users and roles, or moving students between accounts.

## Done

- [x] **Admin user management.** `users` (filter by role, hides deactivated users by default),
      `createUser` (any role; replaces `createStaffAccount`), and `deactivateUser` / `reactivateUser`.
      Users are deactivated instead of deleted, because their feedback, points and files keep
      pointing at them. Deactivated users can't log in (`ACCOUNT_DEACTIVATED`), their sessions end
      right away, and their students stay linked. Admins can't deactivate themselves or the last
      active admin.

- [x] **One table for feedback and points.** `feedback_log` and `session_points` are merged into
      `session_feedback`: one row per student per session with the message, the point categories and
      a single `sent_at`. `saveSessionFeedback` / `sendSessionFeedback` replace `saveSessionReport` /
      `sendSessionReport`, and every read returns `SessionFeedback`, with points under `points`.
- [x] **One set of feedback reads.** `sessionFeedback`, `studentSessionFeedback` and `studentFeedback`
      return points too, so `sessionPointsForSession`, `studentSessionPoints`, `myPoints` and
      `mySessionPoints` are gone. Students and parents read any student they manage (`studentId` +
      manages check) instead of only the active student, and they see sent feedback even when the
      message is empty.
- [x] **Save and send feedback and points together.** One save writes the message and points, and one
      send sends both. Coaches can send with an empty message; clients hide empty messages.
- [x] **Draft vs. sent feedback and points.** `SessionFeedback` has a nullable `sent_at`
      (exposed as `sentAt`). Students and parents only see sent rows, and only sent points count toward
      `Student.points`. Edits after sending are visible right away and keep the original `sent_at`.

- [x] **Field-specific login errors.** `loginStaff` and `loginStudent` now return
      `ACCOUNT_NOT_FOUND` (`field`: `email` or `membershipId`) or `INCORRECT_PASSWORD`
      (`field`: `password`) instead of one generic error.
