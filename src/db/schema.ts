import { relations } from 'drizzle-orm';
import { boolean, integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(), // Firebase Auth UID
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  role: text('role').notNull().default('general_member'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const branches = pgTable('branches', {
  id: serial('id').primaryKey(),
  branchId: text('branch_id').notNull().unique(),
  name: text('name').notNull(),
  code: text('code').notNull().unique(),
  status: text('status').notNull().default('active'),
  departmentNamesJson: text('department_names_json').notNull().default('[]'),
  isDefault: boolean('is_default').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const departments = pgTable('departments', {
  id: serial('id').primaryKey(),
  departmentId: text('department_id').notNull().unique(),
  branchId: text('branch_id')
    .references(() => branches.branchId)
    .notNull(),
  name: text('name').notNull(),
  category: text('category').notNull().default('Ministry'),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const departmentMemberships = pgTable('department_memberships', {
  id: serial('id').primaryKey(),
  membershipId: text('membership_id').notNull().unique(),
  branchId: text('branch_id')
    .references(() => branches.branchId)
    .notNull(),
  departmentId: text('department_id')
    .references(() => departments.departmentId)
    .notNull(),
  memberId: text('member_id').notNull(),
  memberName: text('member_name').notNull(),
  memberEmail: text('member_email').notNull().default(''),
  roleLabel: text('role_label').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const members = pgTable('members', {
  id: serial('id').primaryKey(),
  firestoreId: text('firestore_id').unique(),
  memberCode: text('member_code').notNull().unique(),
  branchId: text('branch_id')
    .references(() => branches.branchId)
    .notNull(),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull(),
  gender: text('gender').notNull().default('unspecified'),
  phone: text('phone').notNull().default(''),
  email: text('email').notNull().default(''),
  dateOfBirth: text('date_of_birth').notNull().default(''),
  photoUrl: text('photo_url').notNull().default(''),
  photoStoragePath: text('photo_storage_path').notNull().default(''),
  registrationSource: text('registration_source').notNull().default('MANUAL'),
  departmentOfInterest: text('department_of_interest').notNull().default(''),
  status: text('status').notNull().default('active'), // active | inactive | archived
  lastAttendedAt: timestamp('last_attended_at'),
  oneMonthFollowupSentAt: timestamp('one_month_followup_sent_at'),
  // Module A: Soul-Winning & Retention
  entryCategory: text('entry_category').notNull().default('VISITOR'), // VISITOR | NEW_CONVERT | REGULAR_MEMBER
  conversionDate: text('conversion_date').notNull().default(''),
  invitedByMemberId: text('invited_by_member_id').notNull().default(''),
  invitedByName: text('invited_by_name').notNull().default(''),
  assignedOfficerId: text('assigned_officer_id').notNull().default(''),
  discipleshipCount: integer('discipleship_count').notNull().default(0),
  // Module B: Workers Commitment & Financial Commitment Indicator
  membershipStage: text('membership_stage').notNull().default('REGULAR_MEMBER'), // VISITOR | NEW_CONVERT | REGULAR_MEMBER | WORKER | LEADER
  titheCommitmentStatus: text('tithe_commitment_status').notNull().default('NO_RECORD'), // CONSISTENT | IRREGULAR | NO_RECORD
  workerEvaluationScore: integer('worker_evaluation_score').notNull().default(5), // 1 - 5 rating
  workerEvaluationNotes: text('worker_evaluation_notes').notNull().default(''),
  trainingSessionsCount: integer('training_sessions_count').notNull().default(0),
  // Module D: 7-Stage Spiritual Growth Pipeline (JSON object or stringified map of 7 stages)
  spiritualPipelineJson: text('spiritual_pipeline_json').notNull().default('{}'),
  createdByUid: text('created_by_uid').references(() => users.uid),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const registrationBatches = pgTable('registration_batches', {
  id: serial('id').primaryKey(),
  token: text('token').notNull().unique(),
  branchId: text('branch_id')
    .references(() => branches.branchId)
    .notNull(),
  title: text('title').notNull(),
  status: text('status').notNull().default('OPEN'),
  expiresAt: timestamp('expires_at'),
  createdByUid: text('created_by_uid').references(() => users.uid),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const qrSubmissions = pgTable('qr_submissions', {
  id: serial('id').primaryKey(),
  submissionId: text('submission_id').notNull().unique(),
  referenceCode: text('reference_code').notNull(),
  branchId: text('branch_id')
    .references(() => branches.branchId)
    .notNull(),
  branchCode: text('branch_code').notNull(),
  source: text('source').notNull(), // 'BATCH_QR' | 'SINGLE_QR'
  batchToken: text('batch_token'),
  fullName: text('full_name').notNull(),
  phone: text('phone').notNull(),
  normalizedPhone: text('normalized_phone').notNull().default(''),
  email: text('email').notNull().default(''),
  normalizedEmail: text('normalized_email').notNull().default(''),
  gender: text('gender').notNull().default('unspecified'),
  departmentOfInterest: text('department_of_interest').notNull().default(''),
  status: text('status').notNull().default('pending'), // 'pending' | 'imported' | 'duplicate_flagged' | 'dismissed'
  importedMemberId: text('imported_member_id'),
  submittedAt: timestamp('submitted_at').defaultNow().notNull(),
});

export const attendanceRecords = pgTable('attendance_records', {
  id: serial('id').primaryKey(),
  recordId: text('record_id').notNull().unique(),
  branchId: text('branch_id')
    .references(() => branches.branchId)
    .notNull(),
  departmentId: text('department_id').notNull().default(''),
  sessionDate: text('session_date').notNull(),
  serviceTitle: text('service_title').notNull().default('Department Meeting'),
  memberId: text('member_id').notNull(),
  memberName: text('member_name').notNull(),
  status: text('status').notNull(), // 'present' | 'absent' | 'excused'
  recordedByUid: text('recorded_by_uid').references(() => users.uid),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const financialRecords = pgTable('financial_records', {
  id: serial('id').primaryKey(),
  recordId: text('record_id').notNull().unique(),
  branchId: text('branch_id')
    .references(() => branches.branchId)
    .notNull(),
  transactionType: text('transaction_type').notNull(), // 'tithe' | 'offering' | 'pledge' | 'expense'
  amount: text('amount').notNull().default('0'),
  description: text('description').notNull().default(''),
  recordedByUid: text('recorded_by_uid').references(() => users.uid),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const scheduledEmails = pgTable('scheduled_emails', {
  id: serial('id').primaryKey(),
  scheduleKey: text('schedule_key').unique(),
  branchId: text('branch_id').notNull(), // 'all' for church-wide or specific branchId
  branchName: text('branch_name').notNull().default('GraceLove Chapel'),
  departmentId: text('department_id').notNull().default(''),
  departmentName: text('department_name').notNull().default(''),
  audienceType: text('audience_type').notNull().default('department'), // 'all_active' | 'department' | 'leadership' | 'attendance_followup'
  includeInactive: boolean('include_inactive').notNull().default(false),
  sourceType: text('source_type').notNull().default('department_reminder'), // 'communication' | 'department_reminder' | 'attendance_followup'
  recipientCount: text('recipient_count').notNull().default('0'),
  recipientEmailsJson: text('recipient_emails_json').notNull().default('[]'),
  subject: text('subject').notNull(),
  message: text('message').notNull().default(''),
  meetingDate: text('meeting_date').notNull().default(''),
  meetingTime: text('meeting_time').notNull().default(''),
  venue: text('venue').notNull().default(''),
  recurrence: text('recurrence').notNull().default('once'),
  nextRunAt: timestamp('next_run_at').notNull(),
  lastSentAt: timestamp('last_sent_at'),
  lastSentCount: text('last_sent_count').notNull().default('0'),
  lastError: text('last_error').notNull().default(''),
  status: text('status').notNull().default('active'), // 'active' | 'paused' | 'completed' | 'SCHEDULED' | 'QUEUED' | 'SENT' | 'FAILED'
  createdByUid: text('created_by_uid').references(() => users.uid),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const followUpLogs = pgTable('follow_up_logs', {
  id: serial('id').primaryKey(),
  logId: text('log_id').notNull().unique(),
  branchId: text('branch_id').notNull(),
  memberId: text('member_id').notNull(),
  officerId: text('officer_id').notNull().default(''),
  officerName: text('officer_name').notNull().default(''),
  contactDate: text('contact_date').notNull(),
  channel: text('channel').notNull().default('WHATSAPP'), // CALL | WHATSAPP | VISIT | EMAIL
  outcome: text('outcome').notNull().default('REACHED_POSITIVE'), // REACHED_POSITIVE | NEEDS_PRAYER | PROMISED_TO_COME | NO_ANSWER | RELOCATED
  notes: text('notes').notNull().default(''),
  nextActionDate: text('next_action_date').notNull().default(''),
  createdByUid: text('created_by_uid').references(() => users.uid),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const departmentReports = pgTable('department_reports', {
  id: serial('id').primaryKey(),
  reportId: text('report_id').notNull().unique(),
  branchId: text('branch_id').notNull(),
  departmentId: text('department_id').notNull(),
  monthYear: text('month_year').notNull(), // e.g. '2026-12'
  activitiesText: text('activities_text').notNull().default(''),
  attendanceSummaryText: text('attendance_summary_text').notNull().default(''),
  evangelismSummaryText: text('evangelism_summary_text').notNull().default(''),
  financialSummaryText: text('financial_summary_text').notNull().default(''),
  challengesText: text('challenges_text').notNull().default(''),
  nextMonthPlansText: text('next_month_plans_text').notNull().default(''),
  status: text('status').notNull().default('DRAFT'), // DRAFT | SUBMITTED | REVIEWED
  reviewRemarks: text('review_remarks').notNull().default(''),
  submittedByUid: text('submitted_by_uid').references(() => users.uid),
  submittedByName: text('submitted_by_name').notNull().default(''),
  reviewedByUid: text('reviewed_by_uid').references(() => users.uid),
  reviewedByName: text('reviewed_by_name').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const paymentTransactions = pgTable('payment_transactions', {
  id: serial('id').primaryKey(),
  reference: text('reference').notNull().unique(),
  branchId: text('branch_id').notNull(),
  givingCategory: text('giving_category').notNull(), // TITHE | OFFERING | SEED_FAITH | WELFARE | BUILDING_PROJECT
  amount: text('amount').notNull(),
  payerName: text('payer_name').notNull().default(''),
  payerPhone: text('payer_phone').notNull().default(''),
  matchedMemberId: text('matched_member_id'),
  status: text('status').notNull().default('PENDING'), // PENDING | SUCCESS | FAILED
  providerResponseJson: text('provider_response_json').notNull().default('{}'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const followupTemplates = pgTable('followup_templates', {
  id: serial('id').primaryKey(),
  templateKey: text('template_key').notNull().unique(),
  churchId: text('church_id').notNull().default('gracelove-chapel'),
  subject: text('subject').notNull(),
  body: text('body').notNull(),
  sendInactiveCareEmail: boolean('send_inactive_care_email').notNull().default(false),
  inactiveCareSubject: text('inactive_care_subject').notNull().default(''),
  inactiveCareBody: text('inactive_care_body').notNull().default(''),
  updatedByUid: text('updated_by_uid'),
  updatedByName: text('updated_by_name').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const activityLogs = pgTable('activity_logs', {
  id: serial('id').primaryKey(),
  logId: text('log_id').notNull().unique(),
  branchId: text('branch_id').notNull(),
  actorUid: text('actor_uid').notNull().default('system-cron'),
  actorEmail: text('actor_email').notNull().default('automation@gracelove.local'),
  action: text('action').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id').notNull(),
  summary: text('summary').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const emailDeliveryRecords = pgTable('email_delivery_records', {
  id: serial('id').primaryKey(),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  providerMessageId: text('provider_message_id').notNull().default(''),
  campaignId: text('campaign_id').notNull().default(''),
  eventId: text('event_id').notNull().default(''),
  branchId: text('branch_id').notNull().default('headquarters'),
  memberId: text('member_id').notNull().default(''),
  memberName: text('member_name').notNull().default(''),
  recipientEmail: text('recipient_email').notNull(),
  notificationType: text('notification_type').notNull().default('invitation'),
  provider: text('provider').notNull().default('brevo'),
  status: text('status').notNull().default('queued'),
  submissionOutcome: text('submission_outcome').notNull().default(''),
  failureReason: text('failure_reason').notNull().default(''),
  attemptCount: integer('attempt_count').notNull().default(0),
  lastWebhookEvent: text('last_webhook_event').notNull().default(''),
  sentAt: text('sent_at').notNull().default(''),
  deliveredAt: text('delivered_at').notNull().default(''),
  bouncedAt: text('bounced_at').notNull().default(''),
  openedAt: text('opened_at').notNull().default(''),
  clickedAt: text('clicked_at').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const emailWebhookEvents = pgTable('email_webhook_events', {
  id: serial('id').primaryKey(),
  dedupKey: text('dedup_key').notNull().unique(),
  provider: text('provider').notNull().default('brevo'),
  eventName: text('event_name').notNull(),
  providerMessageId: text('provider_message_id').notNull().default(''),
  recipientEmail: text('recipient_email').notNull().default(''),
  reason: text('reason').notNull().default(''),
  eventTimestamp: text('event_timestamp').notNull().default(''),
  matchedRecordId: text('matched_record_id').notNull().default(''),
  payloadJson: text('payload_json').notNull().default('{}'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const birthdaySettings = pgTable('birthday_settings', {
  id: serial('id').primaryKey(),
  churchId: text('church_id').notNull().unique().default('gracelove-chapel'),
  enabled: boolean('enabled').notNull().default(true),
  reminderDaysJson: text('reminder_days_json').notNull().default('[7,3,0]'),
  sendHourAccra: integer('send_hour_accra').notNull().default(6),
  includeAge: boolean('include_age').notNull().default(false),
  updatedByUid: text('updated_by_uid').notNull().default(''),
  updatedByName: text('updated_by_name').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const birthdayNotificationLogs = pgTable('birthday_notification_logs', {
  id: serial('id').primaryKey(),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  memberId: text('member_id').notNull(),
  memberName: text('member_name').notNull(),
  memberPhotoUrl: text('member_photo_url').notNull().default(''),
  branchId: text('branch_id').notNull(),
  branchName: text('branch_name').notNull().default(''),
  departmentNamesJson: text('department_names_json').notNull().default('[]'),
  birthdayDate: text('birthday_date').notNull(),
  birthdayYear: integer('birthday_year').notNull(),
  notificationType: text('notification_type').notNull(),
  recipientUid: text('recipient_uid').notNull(),
  recipientName: text('recipient_name').notNull().default(''),
  recipientRole: text('recipient_role').notNull().default(''),
  scheduledDate: text('scheduled_date').notNull(),
  sentAt: text('sent_at').notNull().default(''),
  deliveryStatus: text('delivery_status').notNull().default('pending'),
  channel: text('channel').notNull().default('in_app'),
  errorDetails: text('error_details').notNull().default(''),
  attemptCount: integer('attempt_count').notNull().default(1),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const userNotificationPreferences = pgTable('user_notification_preferences', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  birthdayRemindersEnabled: boolean('birthday_reminders_enabled').notNull().default(true),
  pushNotificationsEnabled: boolean('push_notifications_enabled').notNull().default(true),
  inAppRemindersEnabled: boolean('in_app_reminders_enabled').notNull().default(true),
  churchAnnouncementsEnabled: boolean('church_announcements_enabled').notNull().default(true),
  departmentAnnouncementsEnabled: boolean('department_announcements_enabled').notNull().default(true),
  meetingRemindersEnabled: boolean('meeting_reminders_enabled').notNull().default(true),
  eventRemindersEnabled: boolean('event_reminders_enabled').notNull().default(true),
  adminAlertsEnabled: boolean('admin_alerts_enabled').notNull().default(true),
  memberAdminAlertsEnabled: boolean('member_admin_alerts_enabled').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const pushNotificationLogs = pgTable('push_notification_logs', {
  id: serial('id').primaryKey(),
  category: text('category').notNull().default('birthday'),
  title: text('title').notNull(),
  message: text('message').notNull(),
  recipientUid: text('recipient_uid').notNull().default(''),
  recipientRole: text('recipient_role').notNull().default(''),
  branchId: text('branch_id').notNull().default('headquarters'),
  departmentId: text('department_id').notNull().default(''),
  provider: text('provider').notNull().default('onesignal'),
  providerMessageId: text('provider_message_id').notNull().default(''),
  status: text('status').notNull().default('pending'), // 'sent' | 'failed' | 'not_configured' | 'skipped'
  errorMessage: text('error_message').notNull().default(''),
  createdByUid: text('created_by_uid').notNull().default('system'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const userDeviceTokens = pgTable('user_device_tokens', {
  id: serial('id').primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  uid: text('uid').notNull(),
  token: text('token').notNull(),
  deviceLabel: text('device_label').notNull().default('Web Browser'),
  platform: text('platform').notNull().default('web'),
  active: boolean('active').notNull().default(true),
  lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const imagekitUploadLogs = pgTable('imagekit_upload_logs', {
  id: serial('id').primaryKey(),
  fileId: text('file_id').notNull().default(''),
  ownerType: text('owner_type').notNull(),
  ownerId: text('owner_id').notNull(),
  branchId: text('branch_id').notNull().default('headquarters'),
  fileName: text('file_name').notNull().default(''),
  mimeType: text('mime_type').notNull().default(''),
  sizeBytes: integer('size_bytes').notNull().default(0),
  url: text('url').notNull().default(''),
  status: text('status').notNull().default('uploaded'), // 'uploaded' | 'failed' | 'deleted'
  errorMessage: text('error_message').notNull().default(''),
  uploadedByUid: text('uploaded_by_uid').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const adminAccessConfig = pgTable('admin_access_config', {
  id: serial('id').primaryKey(),
  churchId: text('church_id').notNull().unique().default('gracelove-chapel'),
  enabled: boolean('enabled').notNull().default(true),
  passwordHash: text('password_hash').notNull().default(''),
  sessionDurationMinutes: integer('session_duration_minutes').notNull().default(30),
  enabledSectionsJson: text('enabled_sections_json')
    .notNull()
    .default('["overview","directory","activity","audit"]'),
  eligibleRolesJson: text('eligible_roles_json')
    .notNull()
    .default('["general_secretary","department_head","branch_pastor","financial_secretary","general_member"]'),
  updatedByUid: text('updated_by_uid').notNull().default(''),
  updatedByName: text('updated_name').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const adminAccessSessions = pgTable('admin_access_sessions', {
  id: serial('id').primaryKey(),
  sessionTokenHash: text('session_token_hash').notNull().unique(),
  uid: text('uid').notNull(),
  email: text('email').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  revoked: boolean('revoked').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const adminAccessAuditLogs = pgTable('admin_access_audit_logs', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  originalRole: text('original_role').notNull().default(''),
  elevatedStatus: text('elevated_status').notNull().default(''),
  success: boolean('success').notNull(),
  reason: text('reason').notNull().default(''),
  ipAddress: text('ip_address').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const eventRegistrations = pgTable('event_registrations', {
  id: serial('id').primaryKey(),
  registrationId: text('registration_id').notNull().unique(),
  eventId: text('event_id').notNull(),
  branchId: text('branch_id').notNull().default('headquarters'),
  source: text('source').notNull().default('manual'), // 'google_form' | 'csv_import' | 'manual'
  googleResponseId: text('google_response_id').notNull().default(''),
  respondentName: text('respondent_name').notNull(),
  respondentEmail: text('respondent_email').notNull().default(''),
  respondentPhone: text('respondent_phone').notNull().default(''),
  paymentStatus: text('payment_status').notNull().default('unpaid'), // 'paid' | 'unpaid' | 'waived' | 'not_required'
  amountPaidGHS: text('amount_paid_ghs').notNull().default('0'),
  paymentMethod: text('payment_method').notNull().default(''),
  paymentReference: text('payment_reference').notNull().default(''),
  verificationStatus: text('verification_status').notNull().default('pending'), // 'pending' | 'verified' | 'rejected'
  verifiedByUid: text('verified_by_uid').notNull().default(''),
  verifiedByName: text('verified_by_name').notNull().default(''),
  verifiedAt: text('verified_at').notNull().default(''),
  answersJson: text('answers_json').notNull().default('[]'),
  notes: text('notes').notNull().default(''),
  submittedAt: text('submitted_at').notNull().default(''),
  createdByUid: text('created_by_uid').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});


export const branchesRelations = relations(branches, ({ many }) => ({
  departments: many(departments),
  members: many(members),
  registrationBatches: many(registrationBatches),
  qrSubmissions: many(qrSubmissions),
}));

export const departmentsRelations = relations(departments, ({ one, many }) => ({
  branch: one(branches, {
    fields: [departments.branchId],
    references: [branches.branchId],
  }),
  memberships: many(departmentMemberships),
}));

export const membersRelations = relations(members, ({ one }) => ({
  branch: one(branches, {
    fields: [members.branchId],
    references: [branches.branchId],
  }),
  createdBy: one(users, {
    fields: [members.createdByUid],
    references: [users.uid],
  }),
}));

export const registrationBatchesRelations = relations(registrationBatches, ({ one }) => ({
  branch: one(branches, {
    fields: [registrationBatches.branchId],
    references: [branches.branchId],
  }),
  createdBy: one(users, {
    fields: [registrationBatches.createdByUid],
    references: [users.uid],
  }),
}));

export const scheduledEmailsRelations = relations(scheduledEmails, ({ one }) => ({
  createdBy: one(users, {
    fields: [scheduledEmails.createdByUid],
    references: [users.uid],
  }),
}));
