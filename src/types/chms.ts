export type BranchStatus = 'active' | 'inactive' | 'archived';

export type UserRole =
  | 'super_admin'
  | 'head_office_admin'
  | 'general_overseer'
  | 'branch_pastor'
  | 'branch_admin'
  | 'financial_secretary'
  | 'treasurer'
  | 'general_secretary'
  | 'department_head'
  | 'attendance_officer'
  | 'general_member';

export type AccountStatus = 'active' | 'pending' | 'suspended';

export type PermissionKey =
  | 'canView'
  | 'canCreate'
  | 'canEdit'
  | 'canApprove'
  | 'canExport'
  | 'canArchive';

export type AuditAction =
  | 'organization_initialized'
  | 'organization_updated'
  | 'branch_created'
  | 'branch_updated'
  | 'branch_activated'
  | 'branch_deactivated'
  | 'branch_archived'
  | 'user_access_updated'
  | 'member_created'
  | 'member_updated'
  | 'member_transferred'
  | 'member_archived'
  | 'department_created'
  | 'department_updated'
  | 'visitor_created'
  | 'visitor_converted'
  | 'attendance_recorded'
  | 'event_created'
  | 'event_updated'
  | 'transaction_created'
  | 'transaction_approved'
  | 'transaction_rejected'
  | 'transaction_voided'
  | 'pledge_created'
  | 'pledge_payment_recorded'
  | 'budget_saved'
  | 'announcement_created'
  | 'announcement_updated'
  | 'announcement_archived'
  | 'report_exported'
  | 'event_published'
  | 'event_cancelled'
  | 'event_invitation_campaign_created'
  | 'event_reminder_sent'
  | 'event_rsvp_recorded'
  | 'event_preferences_updated'
  | 'registration_batch_started'
  | 'registration_batch_closed'
  | 'qr_member_imported'
  | 'scheduled_email_created'
  | 'scheduled_email_updated'
  | 'department_email_sent'
  | 'sample_data_seeded';

export type ActiveModuleId =
  | 'dashboard'
  | 'branches'
  | 'users'
  | 'audit'
  | 'settings'
  | 'members'
  | 'members-new'
  | 'qr-registration'
  | 'departments'
  | 'attendance'
  | 'visitors'
  | 'events'
  | 'finance'
  | 'finance-income'
  | 'finance-expenditure'
  | 'finance-tithes'
  | 'finance-pledges'
  | 'finance-reports'
  | 'announcements'
  | 'email-scheduler'
  | 'reports';

export type ModuleId = ActiveModuleId;

export interface Church {
  churchId: string;
  name: string;
  tagline: string;
  headquartersLocation?: string;
  contactEmail?: string;
  contactPhone?: string;
  website?: string;
  currency: 'GHS';
  currencySymbol: 'GH₵';
  primaryColor: '#06602B';
  accentColor: '#FEBF29';
  logoUrl?: string;
  initialized: boolean;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface Branch {
  branchId: string;
  churchId: string;
  name: string;
  code: string;
  location?: string;
  address?: string;
  contactNumber?: string;
  email?: string;
  pastorName?: string;
  adminName?: string;
  openingDate?: string;
  status: BranchStatus;
  logoUrl?: string;
  notes?: string;
  isInitialBranch?: boolean;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface UserProfile {
  uid: string;
  churchId: string;
  displayName: string;
  email: string;
  photoURL?: string;
  role: UserRole;
  accountStatus: AccountStatus;
  branchIds: string[];
  departmentIds?: string[];
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canApprove: boolean;
  canExport: boolean;
  canArchive: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export type AuditTargetType =
  | 'church'
  | 'branch'
  | 'user'
  | 'member'
  | 'department'
  | 'visitor'
  | 'attendance'
  | 'event'
  | 'transaction'
  | 'pledge'
  | 'budget'
  | 'announcement'
  | 'notification'
  | 'report'
  | 'event_campaign'
  | 'event_rsvp'
  | 'event_preferences'
  | 'registration_batch'
  | 'qr_registration'
  | 'scheduled_email';

export interface AuditLog {
  id: string;
  churchId: string;
  branchId: string;
  actorUid: string;
  actorEmail: string;
  actorName?: string;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string;
  summary: string;
  createdAt: unknown;
}

export interface BranchFormValues {
  name: string;
  code: string;
  location: string;
  address: string;
  contactNumber: string;
  email: string;
  pastorName: string;
  adminName: string;
  openingDate: string;
  status: BranchStatus;
  logoUrl: string;
  notes: string;
}

export interface ChurchFormValues {
  name: string;
  tagline: string;
  headquartersLocation: string;
  contactEmail: string;
  contactPhone: string;
  website: string;
  logoUrl: string;
}

export interface RoleDefinition {
  id: UserRole;
  label: string;
  scope: 'Headquarters' | 'Branch' | 'Member';
  description: string;
  defaultPermissions: Record<PermissionKey, boolean>;
}

// ------------------------------------------------------------------
// Phase 3: Church Management Domain Types
// ------------------------------------------------------------------

export type MemberGender = 'male' | 'female' | 'unspecified';
export type MemberStatus = 'active' | 'inactive' | 'transferred' | 'archived';

export interface Member {
  id: string;
  memberCode: string;
  churchId: string;
  branchId: string;
  firstName: string;
  lastName: string;
  gender: MemberGender;
  phone?: string;
  email?: string;
  dateOfBirth?: string;
  address?: string;
  occupation?: string;
  familyGroup?: string;
  emergencyContact?: string;
  joinDate?: string;
  status: MemberStatus;
  notes?: string;
  registrationSource?: RegistrationSource;
  registrationBatchId?: string;
  departmentOfInterest?: string;
  createdByName?: string;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface MemberFormValues {
  branchId: string;
  firstName: string;
  lastName: string;
  gender: MemberGender;
  phone: string;
  email: string;
  dateOfBirth: string;
  address: string;
  occupation: string;
  familyGroup: string;
  emergencyContact: string;
  joinDate: string;
  status: MemberStatus;
  notes: string;
}

export interface MemberTransfer {
  id: string;
  churchId: string;
  memberId: string;
  memberName: string;
  fromBranchId: string;
  toBranchId: string;
  reason?: string;
  transferDate: string;
  createdBy: string;
  createdAt: unknown;
}

export type DepartmentStatus = 'active' | 'inactive';

export interface Department {
  id: string;
  churchId: string;
  branchId: string;
  name: string;
  category: string;
  leaderName?: string;
  meetingSchedule?: string;
  description?: string;
  status: DepartmentStatus;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface DepartmentFormValues {
  branchId: string;
  name: string;
  category: string;
  leaderName: string;
  meetingSchedule: string;
  description: string;
  status: DepartmentStatus;
}

export interface DepartmentMembership {
  id: string;
  churchId: string;
  branchId: string;
  departmentId: string;
  memberId: string;
  memberName: string;
  roleLabel?: string;
  createdBy: string;
  createdAt: unknown;
}

export type ServiceType =
  | 'sunday_service'
  | 'midweek_service'
  | 'prayer_meeting'
  | 'youth_service'
  | 'conference'
  | 'department_meeting'
  | 'special_programme';

export interface AttendanceSession {
  id: string;
  churchId: string;
  branchId: string;
  title: string;
  serviceType: ServiceType;
  sessionDate: string;
  menCount: number;
  womenCount: number;
  childrenCount: number;
  visitorsCount: number;
  totalCount: number;
  departmentId?: string;
  departmentName?: string;
  notes?: string;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface AttendanceSessionFormValues {
  branchId: string;
  title: string;
  serviceType: ServiceType;
  sessionDate: string;
  menCount: string;
  womenCount: string;
  childrenCount: string;
  visitorsCount: string;
  departmentId?: string;
  departmentName?: string;
  notes: string;
}

export interface AttendanceRecord {
  id: string;
  churchId: string;
  branchId: string;
  sessionId: string;
  memberId: string;
  memberName: string;
  status: 'present' | 'absent' | 'excused';
  createdBy: string;
  createdAt: unknown;
}

export type VisitorStatus = 'new' | 'contacted' | 'returning' | 'converted' | 'closed';

export interface Visitor {
  id: string;
  churchId: string;
  branchId: string;
  fullName: string;
  phone?: string;
  email?: string;
  visitDate: string;
  serviceType: ServiceType;
  invitedBy?: string;
  assignedOfficer?: string;
  visitCount: number;
  status: VisitorStatus;
  convertedMemberId?: string;
  notes?: string;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface VisitorFormValues {
  branchId: string;
  fullName: string;
  phone: string;
  email: string;
  visitDate: string;
  serviceType: ServiceType;
  invitedBy: string;
  assignedOfficer: string;
  notes: string;
}

export type FollowUpChannel = 'call' | 'visit' | 'sms' | 'whatsapp' | 'email';

export interface FollowUp {
  id: string;
  churchId: string;
  branchId: string;
  visitorId: string;
  channel: FollowUpChannel;
  followUpDate: string;
  outcome: string;
  recordedByName: string;
  createdBy: string;
  createdAt: unknown;
}

export type EventStatus = 'upcoming' | 'ongoing' | 'completed' | 'cancelled';

export type EventPublicationStatus =
  | 'draft'
  | 'scheduled'
  | 'published'
  | 'cancelled'
  | 'completed';

export type EventAudienceType =
  | 'all_church'
  | 'branch'
  | 'selected_branches'
  | 'department'
  | 'selected_members';

export type EventVisibility =
  | 'church_members'
  | 'branch_only'
  | 'public'
  | 'leadership_only';

export interface EventNotificationSettings {
  sendOnPublish: boolean;
  send48hReminder: boolean;
  send24hReminder: boolean;
  notifyOnUpdate: boolean;
  rsvpRequired: boolean;
  rsvpDeadline?: string;
  replyToEmail?: string;
}

export interface ChurchEvent {
  id: string;
  churchId: string;
  branchId: string; // 'all' for church-wide events or specific branchId
  title: string;
  category: string;
  posterUrl?: string;
  startDate: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
  timezone?: string; // Default: 'Africa/Accra'
  venue?: string;
  organizer?: string;
  contactEmail?: string;
  contactPhone?: string;
  registrationRequired?: boolean;
  maxAttendance?: number;
  visibility?: EventVisibility;
  description?: string;
  status: EventStatus;
  publicationStatus?: EventPublicationStatus;
  audienceType?: EventAudienceType;
  audienceBranchIds?: string[];
  audienceDepartmentIds?: string[];
  audienceMemberIds?: string[];
  scheduledPublishAt?: string;
  publishedAt?: string;
  notificationSettings?: EventNotificationSettings;
  calendarSequence?: number;
  lastChangeSummary?: string[];
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface EventFormValues {
  branchId: string;
  title: string;
  category: string;
  posterUrl: string;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  timezone: string;
  venue: string;
  organizer: string;
  contactEmail: string;
  contactPhone: string;
  registrationRequired: boolean;
  maxAttendance: string;
  visibility: EventVisibility;
  description: string;
  status: EventStatus;
  publicationStatus: EventPublicationStatus;
  audienceType: EventAudienceType;
  audienceBranchIds: string[];
  audienceDepartmentIds: string[];
  audienceMemberIds: string[];
  scheduledPublishAt: string;
  notificationSettings: EventNotificationSettings;
}

export type RSVPResponse = 'attending' | 'not_attending' | 'maybe';

export type InvitationDeliveryStatus =
  | 'queued'
  | 'awaiting_provider'
  | 'accepted'
  | 'delivered'
  | 'bounced'
  | 'failed'
  | 'skipped';

export interface EventInvitation {
  invitationId: string;
  eventId: string;
  campaignId: string;
  churchId: string;
  memberId: string;
  memberName: string;
  recipientEmail: string;
  branchId: string;
  deliveryStatus: InvitationDeliveryStatus;
  providerMessageId?: string;
  errorMessage?: string;
  sentAt?: string;
  deliveredAt?: string;
  bouncedAt?: string;
  openedAt?: string;
  clickedAt?: string;
  createdBy: string;
  createdAt: unknown;
  updatedAt?: unknown;
}

export interface EventRSVP {
  id: string;
  eventId: string;
  churchId: string;
  branchId: string;
  memberId: string;
  memberName: string;
  response: RSVPResponse;
  guestCount?: number;
  note?: string;
  responseTimestamp: string;
  source: 'admin' | 'member_link' | 'authenticated_user';
  updatedAt: unknown;
}

export type CampaignType =
  | 'invitation'
  | 'reminder_48h'
  | 'reminder_24h'
  | 'update'
  | 'cancellation'
  | 'test';

export type CampaignStatus =
  | 'queued'
  | 'awaiting_provider'
  | 'processing'
  | 'accepted'
  | 'partial_queued'
  | 'completed'
  | 'partial_failure'
  | 'failed';

export type EmailQueuePriority = 'critical' | 'high' | 'normal' | 'low';

export type EmailQueueStatus =
  | 'queued'
  | 'deferred_quota'
  | 'awaiting_provider'
  | 'processing'
  | 'sent'
  | 'failed';

export interface EmailQueueItem {
  id: string;
  churchId: string;
  branchId: string;
  campaignId: string;
  eventId: string;
  eventTitle: string;
  campaignType: CampaignType;
  memberId: string;
  firstName: string;
  memberName: string;
  recipientEmail: string;
  priority: EmailQueuePriority;
  priorityRank: number;
  status: EmailQueueStatus;
  attempts: number;
  lastError?: string;
  providerMessageId?: string;
  changeSummary?: string[];
  scheduledAfter: string;
  queuedAt: string;
  processedAt?: string;
  createdBy: string;
  createdAt: unknown;
  updatedAt?: unknown;
}

export interface EmailUsageDaily {
  dateKey: string;
  churchId: string;
  provider: 'brevo';
  dailyLimit: number;
  sentCount: number;
  failedCount: number;
  queuedCount: number;
  lastSentAt?: string;
  lastDeliveredAt?: string;
  updatedAt: unknown;
}

export interface EmailQuotaSummary {
  dailyLimit: number;
  sentToday: number;
  remainingToday: number;
  queuedCount: number;
  failedToday: number;
  quotaExhausted: boolean;
  dateKey: string;
  nextResetAt: string;
}

export interface EventNotificationCampaign {
  campaignId: string;
  eventId: string;
  eventTitle: string;
  churchId: string;
  branchId: string;
  campaignType: CampaignType;
  audienceType: EventAudienceType;
  audienceLabel: string;
  idempotencyKey: string;
  status: CampaignStatus;
  provider?: 'brevo' | 'none';
  scheduledAt?: string;
  startedAt?: string;
  completedAt?: string;
  recipientCount: number;
  successCount: number;
  failureCount: number;
  queuedCount?: number;
  skippedCount?: number;
  notes?: string;
  createdBy: string;
  createdAt: unknown;
}

export interface MemberNotificationPreferences {
  memberId: string;
  churchId: string;
  branchId: string;
  email: string;
  eventNotifications: boolean;
  branchNotifications: boolean;
  departmentNotifications: boolean;
  reminderPreferences: boolean;
  unsubscribed: boolean;
  updatedAt: unknown;
}

export interface EmailProviderStatus {
  configured: boolean;
  provider: 'brevo' | null;
  planLabel: string;
  freePlanOnly: boolean;
  senderEmail: string | null;
  senderName: string | null;
  senderVerified: boolean | null;
  webhookConfigured: boolean;
  remindersConfigured: boolean;
  dailyLimit: number;
  sentToday: number;
  remainingToday: number;
  dateKey: string;
  nextResetAt: string;
  lastTestSentAt?: string | null;
  message: string;
}

// ------------------------------------------------------------------
// Phase 4: Financial Management (GH₵) Domain Types
// ------------------------------------------------------------------

export type TransactionType = 'income' | 'expenditure';

export type TransactionCategory =
  | 'tithe'
  | 'offering'
  | 'thanksgiving'
  | 'donation'
  | 'project_seed'
  | 'pledge_payment'
  | 'welfare'
  | 'utilities'
  | 'maintenance'
  | 'outreach'
  | 'equipment'
  | 'salaries'
  | 'administration'
  | 'other';

export type PaymentMethod = 'cash' | 'mobile_money' | 'bank_transfer' | 'cheque';
export type TransactionStatus = 'pending' | 'approved' | 'rejected' | 'voided';

export interface FinanceTransaction {
  id: string;
  receiptNo: string;
  churchId: string;
  branchId: string;
  type: TransactionType;
  category: TransactionCategory;
  amountGHS: number;
  paymentMethod: PaymentMethod;
  transactionDate: string;
  donorOrPayee?: string;
  reference?: string;
  memberId?: string;
  pledgeId?: string;
  description: string;
  status: TransactionStatus;
  approvedBy?: string;
  approvedByName?: string;
  approvalNote?: string;
  createdBy: string;
  createdByName: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface TransactionFormValues {
  branchId: string;
  type: TransactionType;
  category: TransactionCategory;
  amountGHS: string;
  paymentMethod: PaymentMethod;
  transactionDate: string;
  donorOrPayee: string;
  reference: string;
  description: string;
}

export type PledgeStatus = 'active' | 'partially_paid' | 'fulfilled' | 'cancelled';

export interface Pledge {
  id: string;
  churchId: string;
  branchId: string;
  donorName: string;
  campaign: string;
  pledgedAmountGHS: number;
  paidAmountGHS: number;
  dueDate?: string;
  status: PledgeStatus;
  notes?: string;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface PledgeFormValues {
  branchId: string;
  donorName: string;
  campaign: string;
  pledgedAmountGHS: string;
  dueDate: string;
  notes: string;
}

export interface Budget {
  id: string;
  churchId: string;
  branchId: string;
  fiscalYear: number;
  category: TransactionCategory;
  allocatedAmountGHS: number;
  notes?: string;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface BudgetFormValues {
  branchId: string;
  fiscalYear: string;
  category: TransactionCategory;
  allocatedAmountGHS: string;
  notes: string;
}

// ------------------------------------------------------------------
// Phase 5: Announcements, Notifications & Reporting Types
// ------------------------------------------------------------------

export type AnnouncementPriority = 'normal' | 'important' | 'urgent';
export type AnnouncementStatus = 'draft' | 'published' | 'archived';

export interface Announcement {
  id: string;
  churchId: string;
  branchId: string; // 'all' for church-wide or specific branchId
  departmentName?: string;
  title: string;
  body: string;
  category: string;
  priority: AnnouncementPriority;
  status: AnnouncementStatus;
  publishDate: string;
  expiresAt?: string;
  attachmentUrl?: string;
  pinned: boolean;
  createdBy: string;
  createdByName: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface AnnouncementFormValues {
  branchId: string;
  departmentName: string;
  title: string;
  body: string;
  category: string;
  priority: AnnouncementPriority;
  status: AnnouncementStatus;
  publishDate: string;
  expiresAt: string;
  attachmentUrl: string;
  pinned: boolean;
}

export type NotificationCategory =
  | 'announcement'
  | 'finance'
  | 'branch'
  | 'event'
  | 'system';

export interface AppNotification {
  id: string;
  churchId: string;
  branchId: string; // 'all' or specific branchId
  title: string;
  message: string;
  category: NotificationCategory;
  targetModule: ActiveModuleId;
  targetId?: string;
  createdBy: string;
  createdAt: unknown;
}

// ------------------------------------------------------------------
// Multi-Flow QR Member Registration & Scheduled Department Emails
// ------------------------------------------------------------------

export type RegistrationSource = 'MANUAL' | 'BATCH_QR' | 'SINGLE_QR';

export type RegistrationBatchStatus = 'active' | 'closed';

export interface RegistrationBatch {
  id: string; // Also serves as URL-safe token for /register/batch/[token]
  token: string;
  churchId: string;
  branchId: string;
  branchName: string;
  branchCode: string;
  title: string;
  status: RegistrationBatchStatus;
  expiresAt?: string;
  createdBy: string;
  createdByName: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export type QrSubmissionStatus = 'pending' | 'imported' | 'duplicate_flagged' | 'dismissed';

export interface QrRegistrationSubmission {
  id: string;
  churchId: string;
  branchId: string;
  branchCode: string;
  source: 'BATCH_QR' | 'SINGLE_QR';
  batchToken?: string;
  fullName: string;
  phone: string;
  email?: string;
  gender: MemberGender;
  departmentOfInterest?: string;
  status: QrSubmissionStatus;
  importedMemberId?: string;
  submittedAtIso: string;
  createdAt: unknown;
}

export interface PublicBranchCodeEntry {
  branchCode: string;
  branchId: string;
  branchName: string;
  churchId: string;
  status: BranchStatus;
  departmentNames: string[];
  updatedAt: unknown;
}

export type EmailRecurrence = 'once' | 'weekly' | 'monthly';

export type ScheduledEmailStatus = 'active' | 'paused' | 'completed';

export interface ScheduledDepartmentEmail {
  id: string;
  churchId: string;
  branchId: string;
  departmentId: string;
  departmentName: string;
  subject: string;
  message: string;
  meetingDate: string;
  meetingTime: string;
  venue?: string;
  recurrence: EmailRecurrence;
  nextRunAt: string;
  lastSentAt?: string;
  lastSentCount?: number;
  status: ScheduledEmailStatus;
  createdBy: string;
  createdByName: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface ScheduledEmailFormValues {
  branchId: string;
  departmentId: string;
  subject: string;
  message: string;
  meetingDate: string;
  meetingTime: string;
  venue: string;
  recurrence: EmailRecurrence;
  nextRunAt: string;
}

export interface DuplicateMatchResult {
  isDuplicate: boolean;
  reason?: 'phone' | 'email' | 'both';
  matchedMember?: Member;
}
