import type {
  AttendanceSessionFormValues,
  BudgetFormValues,
  DepartmentFormValues,
  EventFormValues,
  MemberFormValues,
  PledgeFormValues,
  TransactionFormValues,
  VisitorFormValues,
} from '../types/chms';
import { EMAIL_PATTERN, PHONE_PATTERN, type FieldErrors } from './validation';

function parsePositiveAmount(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0 || num > 100_000_000) return null;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

function parseNonNegativeInt(raw: string): number | null {
  const cleaned = raw.trim();
  if (!cleaned) return 0;
  if (!/^\d+$/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0 || num > 100_000) return null;
  return num;
}

export function validateMemberForm(values: MemberFormValues): FieldErrors<keyof MemberFormValues> {
  const errors: FieldErrors<keyof MemberFormValues> = {};
  if (!values.branchId.trim()) errors.branchId = 'Select a branch.';
  if (values.firstName.trim().length < 2 || values.firstName.trim().length > 80) {
    errors.firstName = 'First name must be 2–80 characters.';
  }
  if (values.lastName.trim().length < 2 || values.lastName.trim().length > 80) {
    errors.lastName = 'Last name must be 2–80 characters.';
  }
  if (values.phone.trim() && !PHONE_PATTERN.test(values.phone.trim())) {
    errors.phone = 'Enter a valid telephone number.';
  }
  if (values.email.trim() && !EMAIL_PATTERN.test(values.email.trim())) {
    errors.email = 'Enter a valid email address.';
  }
  if (values.dateOfBirth.trim()) {
    const dob = values.dateOfBirth.trim();
    const match = dob.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const parsed = match
      ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
      : null;
    const validCal =
      parsed &&
      match &&
      parsed.getUTCFullYear() === Number(match[1]) &&
      parsed.getUTCMonth() === Number(match[2]) - 1 &&
      parsed.getUTCDate() === Number(match[3]);
    if (!validCal) {
      errors.dateOfBirth = 'Enter a valid date of birth (YYYY-MM-DD).';
    } else if (dob > new Date().toISOString().slice(0, 10)) {
      errors.dateOfBirth = 'Date of birth cannot be in the future.';
    }
  }
  if (values.notes.trim().length > 500) {
    errors.notes = 'Notes must not exceed 500 characters.';
  }
  return errors;
}

export function validateDepartmentForm(
  values: DepartmentFormValues
): FieldErrors<keyof DepartmentFormValues> {
  const errors: FieldErrors<keyof DepartmentFormValues> = {};
  if (!values.branchId.trim()) errors.branchId = 'Select a branch.';
  if (values.name.trim().length < 2 || values.name.trim().length > 100) {
    errors.name = 'Department name must be 2–100 characters.';
  }
  if (!values.category.trim()) errors.category = 'Select a category.';
  if (values.description.trim().length > 400) {
    errors.description = 'Description must not exceed 400 characters.';
  }
  return errors;
}

export function validateVisitorForm(
  values: VisitorFormValues
): FieldErrors<keyof VisitorFormValues> {
  const errors: FieldErrors<keyof VisitorFormValues> = {};
  if (!values.branchId.trim()) errors.branchId = 'Select a branch.';
  if (values.fullName.trim().length < 2 || values.fullName.trim().length > 120) {
    errors.fullName = 'Full name must be 2–120 characters.';
  }
  if (!values.visitDate.trim()) errors.visitDate = 'Select the visit date.';
  if (values.phone.trim() && !PHONE_PATTERN.test(values.phone.trim())) {
    errors.phone = 'Enter a valid telephone number.';
  }
  if (values.email.trim() && !EMAIL_PATTERN.test(values.email.trim())) {
    errors.email = 'Enter a valid email address.';
  }
  return errors;
}

export function validateAttendanceForm(
  values: AttendanceSessionFormValues
): FieldErrors<keyof AttendanceSessionFormValues> {
  const errors: FieldErrors<keyof AttendanceSessionFormValues> = {};
  if (!values.branchId.trim()) errors.branchId = 'Select a branch.';
  if (values.title.trim().length < 2 || values.title.trim().length > 120) {
    errors.title = 'Service title must be 2–120 characters.';
  }
  if (!values.sessionDate.trim()) errors.sessionDate = 'Select a date.';
  if (parseNonNegativeInt(values.menCount) === null) errors.menCount = 'Enter a whole number ≥ 0.';
  if (parseNonNegativeInt(values.womenCount) === null) errors.womenCount = 'Enter a whole number ≥ 0.';
  if (parseNonNegativeInt(values.childrenCount) === null) errors.childrenCount = 'Enter a whole number ≥ 0.';
  if (parseNonNegativeInt(values.visitorsCount) === null) errors.visitorsCount = 'Enter a whole number ≥ 0.';
  return errors;
}

export function validateEventForm(values: EventFormValues): FieldErrors<keyof EventFormValues> {
  const errors: FieldErrors<keyof EventFormValues> = {};
  if (values.title.trim().length < 2 || values.title.trim().length > 120) {
    errors.title = 'Event title must be 2–120 characters.';
  }
  if (!values.branchId.trim()) errors.branchId = 'Select scope or branch.';
  if (!values.startDate.trim()) errors.startDate = 'Select a start date.';
  if (values.endDate.trim() && values.endDate < values.startDate) {
    errors.endDate = 'End date cannot be earlier than start date.';
  }
  if (
    values.startTime.trim() &&
    values.endTime.trim() &&
    (!values.endDate.trim() || values.endDate === values.startDate) &&
    values.endTime <= values.startTime
  ) {
    errors.endTime = 'End time must be after start time for single-day events.';
  }
  if (values.contactEmail.trim() && !EMAIL_PATTERN.test(values.contactEmail.trim())) {
    errors.contactEmail = 'Enter a valid organizer contact email.';
  }
  if (values.contactPhone.trim() && !PHONE_PATTERN.test(values.contactPhone.trim())) {
    errors.contactPhone = 'Enter a valid contact telephone number.';
  }
  if (values.posterUrl.trim()) {
    const url = values.posterUrl.trim();
    if (!/^https?:\/\/.+/i.test(url) && !/^\/assets\/.+/i.test(url)) {
      errors.posterUrl = 'Poster URL must start with https:// or /assets/.';
    }
  }
  if (values.maxAttendance.trim()) {
    const cap = Number(values.maxAttendance.trim());
    if (!Number.isInteger(cap) || cap < 1 || cap > 100_000) {
      errors.maxAttendance = 'Maximum attendance must be a whole number between 1 and 100,000.';
    }
  }
  if (values.audienceType === 'branch' && (!values.branchId || values.branchId === 'all')) {
    errors.branchId = 'Select a specific branch for branch-targeted events.';
  }
  if (values.audienceType === 'selected_branches' && values.audienceBranchIds.length === 0) {
    errors.audienceBranchIds = 'Select at least one target branch.';
  }
  if (values.audienceType === 'department' && values.audienceDepartmentIds.length === 0) {
    errors.audienceDepartmentIds = 'Select at least one target department.';
  }
  if (values.audienceType === 'selected_members' && values.audienceMemberIds.length === 0) {
    errors.audienceMemberIds = 'Select at least one member recipient.';
  }
  if (values.publicationStatus === 'scheduled' && !values.scheduledPublishAt.trim()) {
    errors.scheduledPublishAt = 'Select a scheduled publication date and time.';
  }
  if (values.googleFormUrl.trim()) {
    const formUrl = values.googleFormUrl.trim();
    if (!/^https?:\/\/.+/i.test(formUrl)) {
      errors.googleFormUrl = 'Google Form URL must start with https://.';
    }
  }
  if (values.googleFormId.trim() && !/^[a-zA-Z0-9_-]{10,120}$/.test(values.googleFormId.trim())) {
    errors.googleFormId = 'Enter a valid Google Form ID (letters, numbers, - or _).';
  }
  if (values.requiresPayment) {
    if (!values.registrationFeeGHS.trim()) {
      errors.registrationFeeGHS = 'Enter the registration fee amount in GH₵.';
    } else if (parsePositiveAmount(values.registrationFeeGHS) === null) {
      errors.registrationFeeGHS = 'Registration fee must be a valid positive amount in GH₵.';
    }
  }
  if (values.description.trim().length > 2000) {
    errors.description = 'Description must not exceed 2,000 characters.';
  }
  return errors;
}

export function validateTransactionForm(
  values: TransactionFormValues
): FieldErrors<keyof TransactionFormValues> {
  const errors: FieldErrors<keyof TransactionFormValues> = {};
  if (!values.branchId.trim()) errors.branchId = 'Select a branch.';
  if (parsePositiveAmount(values.amountGHS) === null) {
    errors.amountGHS = 'Enter a valid positive amount in GH₵.';
  }
  if (!values.transactionDate.trim()) errors.transactionDate = 'Select transaction date.';
  if (values.description.trim().length < 3 || values.description.trim().length > 260) {
    errors.description = 'Description must be 3–260 characters.';
  }
  return errors;
}

export function validatePledgeForm(values: PledgeFormValues): FieldErrors<keyof PledgeFormValues> {
  const errors: FieldErrors<keyof PledgeFormValues> = {};
  if (!values.branchId.trim()) errors.branchId = 'Select a branch.';
  if (values.donorName.trim().length < 2 || values.donorName.trim().length > 120) {
    errors.donorName = 'Enter donor or member name.';
  }
  if (values.campaign.trim().length < 2 || values.campaign.trim().length > 120) {
    errors.campaign = 'Enter campaign or purpose.';
  }
  if (parsePositiveAmount(values.pledgedAmountGHS) === null) {
    errors.pledgedAmountGHS = 'Enter a valid positive pledge amount in GH₵.';
  }
  return errors;
}

export function validateBudgetForm(values: BudgetFormValues): FieldErrors<keyof BudgetFormValues> {
  const errors: FieldErrors<keyof BudgetFormValues> = {};
  if (!values.branchId.trim()) errors.branchId = 'Select a branch.';
  const year = Number(values.fiscalYear);
  if (!Number.isInteger(year) || year < 2020 || year > 2100) {
    errors.fiscalYear = 'Enter a valid fiscal year (2020–2100).';
  }
  if (parsePositiveAmount(values.allocatedAmountGHS) === null) {
    errors.allocatedAmountGHS = 'Enter a valid positive budget allocation in GH₵.';
  }
  return errors;
}

export { parsePositiveAmount, parseNonNegativeInt };
