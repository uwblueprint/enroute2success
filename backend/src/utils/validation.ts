import { GraphQLError } from 'graphql';
import type { HomeworkAssignmentInput, UpdateHomeworkInput } from '../services/homeworkService';
import type { SessionPointsInput } from '../services/sessionFeedbackService';
import type {
  EmergencyContactInput,
  StudentInput,
  StudentUpdate,
  UpdateActiveStudentInput,
} from '../services/userService';
import { currentLocalDate, isValidLocalDate } from './datetime';

const EMAIL_MAX_LENGTH = 254;
const NAME_MAX_LENGTH = 100;
const NOTES_MAX_LENGTH = 2000;
const ALLERGY_MAX_LENGTH = 100;
const PASSWORD_MIN_LENGTH = 6;
const PASSWORD_MAX_LENGTH = 128;
const PHONE_MIN_LENGTH = 7;
const PHONE_MAX_LENGTH = 20;
const EARLIEST_BIRTH_DATE = '1900-01-01';
const CONTENT_MAX_LENGTH = 5000;
const LINK_MAX_LENGTH = 2048;
const LINKS_MAX_COUNT = 10;
const REWARD_TITLE_MAX_LENGTH = 100;
const REWARD_DESCRIPTION_MAX_LENGTH = 1000;

export function badUserInput(message: string, field: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT', field } });
}

export function validateText(value: string, field: string, max: number): string {
  const trimmed = value.trim();

  if (trimmed.length === 0) {
    throw badUserInput(`${field} cannot be empty`, field);
  }

  if (trimmed.length > max) {
    throw badUserInput(`${field} must be at most ${max} characters`, field);
  }

  return trimmed;
}

export function validateOptionalText(
  value: string | null | undefined,
  field: string,
  max: number
): string | null {
  if (value == null || value.trim().length === 0) {
    return null;
  }

  return validateText(value, field, max);
}

export function validateEmail(value: string, field = 'email'): string {
  const email = validateText(value, field, EMAIL_MAX_LENGTH).toLowerCase();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw badUserInput(`${field} must be a valid email address`, field);
  }

  return email;
}

export function validatePassword(value: string, field = 'password'): string {
  if (value.length < PASSWORD_MIN_LENGTH) {
    throw badUserInput(`${field} must be at least ${PASSWORD_MIN_LENGTH} characters`, field);
  }

  if (value.length > PASSWORD_MAX_LENGTH) {
    throw badUserInput(`${field} must be at most ${PASSWORD_MAX_LENGTH} characters`, field);
  }

  if (/\s/.test(value)) {
    throw badUserInput(`${field} cannot contain spaces`, field);
  }

  if (!/\p{Lu}/u.test(value)) {
    throw badUserInput(`${field} must contain at least one capital letter`, field);
  }

  // Anything that is not a letter or whitespace counts: digits, punctuation, symbols.
  if (!/[^\p{L}\s]/u.test(value)) {
    throw badUserInput(`${field} must contain at least one number or special character`, field);
  }

  return value;
}

export function validateLoginPassword(value: string, field = 'password'): string {
  if (value.length === 0) {
    throw badUserInput(`${field} cannot be empty`, field);
  }

  if (value.length > PASSWORD_MAX_LENGTH) {
    throw badUserInput(`${field} must be at most ${PASSWORD_MAX_LENGTH} characters`, field);
  }

  return value;
}

export function validatePhone(value: string, field = 'phoneNumber'): string {
  const phone = value.trim();

  if (phone.length < PHONE_MIN_LENGTH || phone.length > PHONE_MAX_LENGTH) {
    throw badUserInput(
      `${field} must be between ${PHONE_MIN_LENGTH} and ${PHONE_MAX_LENGTH} characters`,
      field
    );
  }

  return phone;
}

export function validatePositiveInt(value: number, field: string): number {
  if (!Number.isInteger(value) || value <= 0) {
    throw badUserInput(`${field} must be a positive integer`, field);
  }

  return value;
}

export function validateOptionalPositiveInt(value: number | null, field: string): number | null {
  return value === null ? null : validatePositiveInt(value, field);
}

export function validateOptionalNonNegativeInt(value: number | null, field: string): number | null {
  if (value === null) {
    return null;
  }

  if (!Number.isInteger(value) || value < 0) {
    throw badUserInput(`${field} must be a non-negative integer`, field);
  }

  return value;
}

export function validateCalendarDay(value: string, field: string): string {
  if (!isValidLocalDate(value)) {
    throw badUserInput(`${field} must be a valid date in YYYY-MM-DD format`, field);
  }

  return value;
}

export function validateDateRange(from: string, to: string): { from: string; to: string } {
  validateCalendarDay(from, 'from');
  validateCalendarDay(to, 'to');

  if (to < from) {
    throw badUserInput('to cannot be before from', 'to');
  }

  return { from, to };
}

export function validateBirthDate(value: string, field = 'birthDate'): string {
  const day = validateCalendarDay(value, field);

  if (day < EARLIEST_BIRTH_DATE) {
    throw badUserInput(`${field} cannot be before ${EARLIEST_BIRTH_DATE}`, field);
  }

  if (day > currentLocalDate()) {
    throw badUserInput(`${field} cannot be in the future`, field);
  }

  return day;
}

export function validateOptionalStudentPhone(value: string | null | undefined): string | null {
  return value == null ? null : validatePhone(value, 'phoneNumber');
}

export function validateEmergencyContact(
  contact: EmergencyContactInput | null | undefined
): EmergencyContactInput | null {
  if (contact == null) {
    return null;
  }

  return {
    name: validatePersonName(contact.name, 'emergencyContact.name'),
    relationship: validateOptionalText(
      contact.relationship,
      'emergencyContact.relationship',
      NAME_MAX_LENGTH
    ),
    phoneNumber: validatePhone(contact.phoneNumber, 'emergencyContact.phoneNumber'),
  };
}

export function validateStudentInput(input: StudentInput): StudentInput {
  const allergies = (input.allergies ?? []).map((allergy) =>
    validateText(allergy, 'allergies', ALLERGY_MAX_LENGTH)
  );

  return {
    firstName: validateText(input.firstName, 'firstName', NAME_MAX_LENGTH),
    lastName: validateText(input.lastName, 'lastName', NAME_MAX_LENGTH),
    preferredName: validateOptionalText(input.preferredName, 'preferredName', NAME_MAX_LENGTH),
    birthDate: validateBirthDate(input.birthDate),
    allergies: [...new Set(allergies)],
    notes: validateOptionalText(input.notes, 'notes', NOTES_MAX_LENGTH),
    phoneNumber: validateOptionalStudentPhone(input.phoneNumber),
    emergencyContact: validateEmergencyContact(input.emergencyContact),
    golfHandedness: input.golfHandedness ?? null,
    golfSkill: input.golfSkill ?? null,
    chessSkill: input.chessSkill ?? null,
  };
}

function rejectNull(value: string | null, field: string): string {
  if (value === null) {
    throw badUserInput(`${field} cannot be null`, field);
  }

  return value;
}

export function validateUpdateActiveStudentInput(input: UpdateActiveStudentInput): StudentUpdate {
  if (Object.values(input).every((value) => value === undefined)) {
    throw badUserInput('Provide at least one field to update', 'input');
  }

  const update: StudentUpdate = {};

  if (input.firstName !== undefined) {
    update.firstName = validatePersonName(rejectNull(input.firstName, 'firstName'), 'firstName');
  }

  if (input.lastName !== undefined) {
    update.lastName = validatePersonName(rejectNull(input.lastName, 'lastName'), 'lastName');
  }

  if (input.birthDate !== undefined) {
    update.birthDate = validateBirthDate(rejectNull(input.birthDate, 'birthDate'));
  }

  if (input.phoneNumber !== undefined) {
    update.phoneNumber = validateOptionalStudentPhone(input.phoneNumber);
  }

  if (input.emergencyContact !== undefined) {
    update.emergencyContact = validateEmergencyContact(input.emergencyContact);
  }

  if (input.golfHandedness !== undefined) {
    update.golfHandedness = input.golfHandedness;
  }

  if (input.golfSkill !== undefined) {
    update.golfSkill = input.golfSkill;
  }

  if (input.chessSkill !== undefined) {
    update.chessSkill = input.chessSkill;
  }

  return update;
}

export function validatePersonName(value: string, field: string): string {
  return validateText(value, field, NAME_MAX_LENGTH);
}

// Feedback can contain only points, and homework drafts can have blank instructions.
export function validateContent(value: string, field: string): string {
  return validateOptionalText(value, field, CONTENT_MAX_LENGTH) ?? '';
}

export function validateSessionPoints(points: SessionPointsInput): void {
  for (const [field, score] of Object.entries(points)) {
    if (!Number.isInteger(score) || score < 0 || score > 1) {
      throw badUserInput(`${field} must be an integer from 0 to 1`, field);
    }
  }
}

export function validateLinks(links: string[], { requireProtocolPrefix = false } = {}): string[] {
  if (links.length > LINKS_MAX_COUNT) {
    throw badUserInput(`links can have at most ${LINKS_MAX_COUNT} entries`, 'links');
  }

  return links.map((link) => {
    const trimmed = validateText(link, 'links', LINK_MAX_LENGTH);
    let url: URL;

    try {
      url = new URL(trimmed);
    } catch {
      throw badUserInput(`links must be valid URLs: ${trimmed}`, 'links');
    }

    if (
      (url.protocol !== 'http:' && url.protocol !== 'https:') ||
      (requireProtocolPrefix && !/^https?:\/\//i.test(trimmed))
    ) {
      throw badUserInput(`links must start with http:// or https://: ${trimmed}`, 'links');
    }

    return trimmed;
  });
}

export function validateHomeworkInput(input: UpdateHomeworkInput): UpdateHomeworkInput {
  return {
    content: validateContent(input.content, 'content'),
    links: validateLinks(input.links, { requireProtocolPrefix: true }),
    fileIds: [...new Set(input.fileIds.map((id) => id.toLowerCase()))],
  };
}

export function validateHomeworkAssignments(
  assignments: HomeworkAssignmentInput[]
): HomeworkAssignmentInput[] {
  if (!assignments.length) {
    throw badUserInput('Provide at least one assignment group', 'assignments');
  }
  const seen = new Set<number>();
  return assignments.map((group) => {
    if (!group.studentIds.length) {
      throw badUserInput('Select at least one student per group', 'studentIds');
    }
    for (const id of group.studentIds) {
      if (seen.has(id)) throw badUserInput('Select each student only once', 'studentIds');
      seen.add(id);
    }
    return { ...validateHomeworkInput(group), studentIds: group.studentIds };
  });
}

export function validateRewardTitle(value: string): string {
  return validateText(value, 'title', REWARD_TITLE_MAX_LENGTH);
}

export function validateRewardDescription(value: string | null): string | null {
  return validateOptionalText(value, 'description', REWARD_DESCRIPTION_MAX_LENGTH);
}
