import type { BranchFormValues, BranchStatus, ChurchFormValues } from '../types/chms';

// Exact patterns mirrored from firebase-blueprint.json
export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
export const BRANCH_CODE_PATTERN = /^[A-Z0-9-]+$/;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_PATTERN = /^[+0-9()\s-]{6,40}$/;

export const FIELD_LIMITS = {
  churchIdMax: 64,
  churchNameMin: 2,
  churchNameMax: 120,
  taglineMax: 160,
  hqLocationMax: 200,
  branchIdMax: 64,
  branchNameMin: 2,
  branchNameMax: 120,
  branchCodeMin: 2,
  branchCodeMax: 24,
  locationMax: 160,
  addressMax: 300,
  contactNumberMax: 40,
  emailMax: 160,
  personNameMax: 120,
  openingDateMax: 20,
  urlMax: 500,
  notesMax: 500,
  websiteMax: 200,
} as const;

export function isValidId(id: string): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && ID_PATTERN.test(id);
}

export function isSafeOptionalUrl(value: string, maxLen: number = FIELD_LIMITS.urlMax): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.length > maxLen) return false;
  if (trimmed.startsWith('/assets/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export type FieldErrors<T extends string> = Partial<Record<T, string>>;

export function validateBranchForm(values: BranchFormValues): FieldErrors<keyof BranchFormValues> {
  const errors: FieldErrors<keyof BranchFormValues> = {};
  const name = values.name.trim();
  const code = values.code.trim().toUpperCase();
  const email = values.email.trim();
  const phone = values.contactNumber.trim();
  const validStatuses: BranchStatus[] = ['active', 'inactive', 'archived'];

  if (name.length < FIELD_LIMITS.branchNameMin || name.length > FIELD_LIMITS.branchNameMax) {
    errors.name = `Branch name must be between ${FIELD_LIMITS.branchNameMin} and ${FIELD_LIMITS.branchNameMax} characters.`;
  }

  if (
    code.length < FIELD_LIMITS.branchCodeMin ||
    code.length > FIELD_LIMITS.branchCodeMax ||
    !BRANCH_CODE_PATTERN.test(code)
  ) {
    errors.code = 'Branch code must be 2–24 uppercase letters, numbers, or hyphens (e.g. GLC-DUS).';
  }

  if (values.location.trim().length > FIELD_LIMITS.locationMax) {
    errors.location = `Location must not exceed ${FIELD_LIMITS.locationMax} characters.`;
  }

  if (values.address.trim().length > FIELD_LIMITS.addressMax) {
    errors.address = `Physical address must not exceed ${FIELD_LIMITS.addressMax} characters.`;
  }

  if (phone && (phone.length > FIELD_LIMITS.contactNumberMax || !PHONE_PATTERN.test(phone))) {
    errors.contactNumber = 'Enter a valid contact telephone number.';
  }

  if (email && (email.length > FIELD_LIMITS.emailMax || !EMAIL_PATTERN.test(email))) {
    errors.email = 'Enter a valid branch email address.';
  }

  if (values.pastorName.trim().length > FIELD_LIMITS.personNameMax) {
    errors.pastorName = `Pastor name must not exceed ${FIELD_LIMITS.personNameMax} characters.`;
  }

  if (values.adminName.trim().length > FIELD_LIMITS.personNameMax) {
    errors.adminName = `Administrator name must not exceed ${FIELD_LIMITS.personNameMax} characters.`;
  }

  if (values.openingDate.trim().length > FIELD_LIMITS.openingDateMax) {
    errors.openingDate = 'Enter a valid opening date.';
  }

  if (!validStatuses.includes(values.status)) {
    errors.status = 'Select a valid branch status.';
  }

  if (!isSafeOptionalUrl(values.logoUrl, FIELD_LIMITS.urlMax)) {
    errors.logoUrl = 'Enter a valid http:// or https:// image URL (no base64 data URIs).';
  }

  if (values.notes.trim().length > FIELD_LIMITS.notesMax) {
    errors.notes = `Notes must not exceed ${FIELD_LIMITS.notesMax} characters.`;
  }

  return errors;
}

export function validateChurchForm(values: ChurchFormValues): FieldErrors<keyof ChurchFormValues> {
  const errors: FieldErrors<keyof ChurchFormValues> = {};
  const name = values.name.trim();
  const email = values.contactEmail.trim();
  const phone = values.contactPhone.trim();

  if (name.length < FIELD_LIMITS.churchNameMin || name.length > FIELD_LIMITS.churchNameMax) {
    errors.name = `Church name must be between ${FIELD_LIMITS.churchNameMin} and ${FIELD_LIMITS.churchNameMax} characters.`;
  }

  if (values.tagline.trim().length > FIELD_LIMITS.taglineMax) {
    errors.tagline = `Tagline must not exceed ${FIELD_LIMITS.taglineMax} characters.`;
  }

  if (values.headquartersLocation.trim().length > FIELD_LIMITS.hqLocationMax) {
    errors.headquartersLocation = `Location must not exceed ${FIELD_LIMITS.hqLocationMax} characters.`;
  }

  if (email && (email.length > FIELD_LIMITS.emailMax || !EMAIL_PATTERN.test(email))) {
    errors.contactEmail = 'Enter a valid organization email address.';
  }

  if (phone && (phone.length > FIELD_LIMITS.contactNumberMax || !PHONE_PATTERN.test(phone))) {
    errors.contactPhone = 'Enter a valid contact telephone number.';
  }

  if (!isSafeOptionalUrl(values.website, FIELD_LIMITS.websiteMax)) {
    errors.website = 'Enter a valid http:// or https:// website URL.';
  }

  if (!isSafeOptionalUrl(values.logoUrl, FIELD_LIMITS.urlMax)) {
    errors.logoUrl = 'Enter a valid logo URL.';
  }

  return errors;
}
