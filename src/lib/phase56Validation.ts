import type { AnnouncementFormValues } from '../types/chms';
import { isSafeOptionalUrl, type FieldErrors } from './validation';

export function validateAnnouncementForm(
  values: AnnouncementFormValues
): FieldErrors<keyof AnnouncementFormValues> {
  const errors: FieldErrors<keyof AnnouncementFormValues> = {};
  if (!values.branchId.trim()) {
    errors.branchId = 'Select church-wide or branch target scope.';
  }
  if (values.title.trim().length < 3 || values.title.trim().length > 140) {
    errors.title = 'Title must be 3–140 characters.';
  }
  if (values.body.trim().length < 10 || values.body.trim().length > 2000) {
    errors.body = 'Message body must be 10–2000 characters.';
  }
  if (!values.publishDate.trim()) {
    errors.publishDate = 'Select a publish date.';
  }
  if (values.expiresAt.trim() && values.expiresAt < values.publishDate) {
    errors.expiresAt = 'Expiry date cannot be earlier than publish date.';
  }
  if (values.attachmentUrl.trim() && !isSafeOptionalUrl(values.attachmentUrl.trim())) {
    errors.attachmentUrl = 'Enter a valid http(s) link without unsafe protocols.';
  }
  return errors;
}
