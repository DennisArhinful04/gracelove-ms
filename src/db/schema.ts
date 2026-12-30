import { relations } from 'drizzle-orm';
import { pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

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
  memberCode: text('member_code').notNull().unique(),
  branchId: text('branch_id')
    .references(() => branches.branchId)
    .notNull(),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull(),
  gender: text('gender').notNull().default('unspecified'),
  phone: text('phone').notNull().default(''),
  email: text('email').notNull().default(''),
  registrationSource: text('registration_source').notNull().default('MANUAL'),
  departmentOfInterest: text('department_of_interest').notNull().default(''),
  status: text('status').notNull().default('active'),
  createdByUid: text('created_by_uid').references(() => users.uid),
  createdAt: timestamp('created_at').defaultNow().notNull(),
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
  departmentId: text('department_id')
    .references(() => departments.departmentId)
    .notNull(),
  sessionDate: text('session_date').notNull(),
  serviceTitle: text('service_title').notNull().default('Department Meeting'),
  memberId: text('member_id').notNull(),
  memberName: text('member_name').notNull(),
  status: text('status').notNull(), // 'present' | 'absent' | 'excused'
  recordedByUid: text('recorded_by_uid').references(() => users.uid),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const scheduledEmails = pgTable('scheduled_emails', {
  id: serial('id').primaryKey(),
  scheduleKey: text('schedule_key').unique(),
  branchId: text('branch_id')
    .references(() => branches.branchId)
    .notNull(),
  branchName: text('branch_name').notNull().default('GraceLove Chapel'),
  departmentId: text('department_id')
    .references(() => departments.departmentId)
    .notNull(),
  departmentName: text('department_name').notNull().default('Department'),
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
  status: text('status').notNull().default('active'), // 'active' | 'paused' | 'SENT' | 'FAILED' | 'completed'
  createdByUid: text('created_by_uid').references(() => users.uid),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const branchesRelations = relations(branches, ({ many }) => ({
  departments: many(departments),
  members: many(members),
  registrationBatches: many(registrationBatches),
  qrSubmissions: many(qrSubmissions),
  scheduledEmails: many(scheduledEmails),
}));

export const departmentsRelations = relations(departments, ({ one, many }) => ({
  branch: one(branches, {
    fields: [departments.branchId],
    references: [branches.branchId],
  }),
  memberships: many(departmentMemberships),
  scheduledEmails: many(scheduledEmails),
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
  branch: one(branches, {
    fields: [scheduledEmails.branchId],
    references: [branches.branchId],
  }),
  department: one(departments, {
    fields: [scheduledEmails.departmentId],
    references: [departments.departmentId],
  }),
  createdBy: one(users, {
    fields: [scheduledEmails.createdByUid],
    references: [users.uid],
  }),
}));
