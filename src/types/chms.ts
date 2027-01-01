export type BranchStatus = 'active' | 'inactive' | 'archived';

export type UserRole =
  | 'super_admin'
  | 'head_pastor'
  | 'branch_pastor'
  | 'financial_secretary'
  | 'general_secretary'
  | 'department_head'
  | 'general_member';

export type AccountStatus = 'active' | 'approved' | 'pending' | 'rejected' | 'suspended';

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
  | 'branch_deleted'
  | 'user_access_updated'
  | 'user_approved'
  | 'user_rejected'
  | 'user_suspended'
  | 'user_role_changed'
  | 'member_created'
  | 'member_updated'
  | 'member_transferred'
  | 'member_archived'
  | 'member_auto_inactivated'
  | 'attendance_followup_sent'
  | 'attendance_automation_run'
  | 'department_created'
  | 'department_updated'
  | 'department_deleted'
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
  | 'communication_scheduled'
  | 'communication_sent'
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
  | 'profile_photo_updated'
  | 'profile_photo_removed'
  | 'birthday_reminder_sent'
  | 'birthday_settings_updated'
  | 'notification_preferences_updated'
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
  | 'birthdays'
  | 'events'
  | 'finance'
  | 'finance-income'
  | 'finance-expenditure'
  | 'finance-tithes'
  | 'finance-pledges'
  | 'finance-reports'
  | 'announcements'
  | 'email-scheduler'
  | 'reports'
  | 'admin-access'
  | 'spiritual-pipeline';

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
  isDefault?: boolean;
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
  photoStoragePath?: string;
  phone?: string;
  requestedRole?: UserRole;
  requestedBranchId?: string;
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
  notificationPreferences?: UserNotificationPreferences;
  approvedAt?: string;
  approvedByUid?: string;
  approvedByName?: string;
  rejectionReason?: string;
  suspendedReason?: string;
  suspendedByUid?: string;
  suspendedByName?: string;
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
  | 'scheduled_email'
  | 'birthday_settings'
  | 'birthday_notification';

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
  photoURL?: string;
  photoStoragePath?: string;
  address?: string;
  occupation?: string;
  familyGroup?: string;
  emergencyContact?: string;
  joinDate?: string;
  lastAttendedAt?: string | null;
  oneMonthFollowupSentAt?: string | null;
  status: MemberStatus;
  notes?: string;
  registrationSource?: RegistrationSource;
  registrationBatchId?: string;
  departmentOfInterest?: string;
  // Module A: Soul-Winning & Retention
  entryCategory?: 'VISITOR' | 'NEW_CONVERT' | 'REGULAR_MEMBER';
  conversionDate?: string;
  invitedByMemberId?: string;
  invitedByName?: string;
  assignedOfficerId?: string;
  discipleshipCount?: number;
  // Module B: Workers Commitment & Financial Commitment Indicator
  membershipStage?: 'VISITOR' | 'NEW_CONVERT' | 'REGULAR_MEMBER' | 'WORKER' | 'LEADER';
  titheCommitmentStatus?: 'CONSISTENT' | 'IRREGULAR' | 'NO_RECORD';
  workerEvaluationScore?: number;
  workerEvaluationNotes?: string;
  trainingSessionsCount?: number;
  // Module D: 7-Stage Spiritual Growth Pipeline
  spiritualPipeline?: Record<
    string,
    {
      status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
      completedDate?: string;
      notes?: string;
    }
  >;
  createdByName?: string;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}


export type FollowUpOutcome =
  | 'REACHED_POSITIVE'
  | 'NEEDS_PRAYER'
  | 'PROMISED_TO_COME'
  | 'NO_ANSWER'
  | 'RELOCATED';

export interface FollowUpLog {
  id: string;
  logId: string;
  branchId: string;
  memberId: string;
  officerId: string;
  officerName: string;
  contactDate: string;
  channel: FollowUpChannel;
  outcome: FollowUpOutcome;
  notes: string;
  nextActionDate: string;
  createdByUid: string;
  createdAt: unknown;
}

export type DepartmentReportStatus = 'DRAFT' | 'SUBMITTED' | 'REVIEWED';

export interface DepartmentReport {
  id: string;
  reportId: string;
  branchId: string;
  departmentId: string;
  monthYear: string; // '2026-12'
  activitiesText: string;
  attendanceSummaryText: string;
  evangelismSummaryText: string;
  financialSummaryText: string;
  challengesText: string;
  nextMonthPlansText: string;
  status: DepartmentReportStatus;
  reviewRemarks: string;
  submittedByUid?: string;
  submittedByName?: string;
  reviewedByUid?: string;
  reviewedByName?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export const SPIRITUAL_PIPELINE_STAGES = [
  { id: 'new_converts_classes', label: "New Converts' Classes" },
  { id: 'membership_orientation', label: 'Membership Orientation' },
  { id: 'water_baptism', label: 'Water Baptism' },
  { id: 'discipleship', label: 'Discipleship' },
  { id: 'workers_training', label: "Workers' Training" },
  { id: 'leadership_development', label: 'Leadership Development' },
  { id: 'ministry_placement', label: 'Ministry Placement' },
] as const;

export interface MemberFormValues {
  branchId: string;
  firstName: string;
  lastName: string;
  gender: MemberGender;
  phone: string;
  email: string;
  dateOfBirth: string;
  photoURL?: string;
  photoStoragePath?: string;
  address: string;
  occupation: string;
  familyGroup: string;
  emergencyContact: string;
  joinDate: string;
  lastAttendedAt?: string;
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

export type FollowUpChannel = 'CALL' | 'WHATSAPP' | 'VISIT' | 'EMAIL' | 'call' | 'visit' | 'sms' | 'whatsapp' | 'email';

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
  googleFormUrl?: string;
  googleFormId?: string;
  googleFormTitle?: string;
  requiresPayment?: boolean;
  registrationFeeGHS?: number;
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
  googleFormUrl: string;
  googleFormId: string;
  requiresPayment: boolean;
  registrationFeeGHS: string;
}

export type RSVPResponse = 'attending' | 'not_attending' | 'maybe';

export type InvitationDeliveryStatus =
  | 'queued'
  | 'processing'
  | 'awaiting_provider'
  | 'accepted'
  | 'sent'
  | 'delivered'
  | 'deferred'
  | 'bounced'
  | 'blocked'
  | 'failed'
  | 'complaint'
  | 'cancelled'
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
  provider: 'brevo' | 'console' | null;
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
  | 'birthday'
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
  memberId?: string;
  recipientUid?: string;
  imageUrl?: string;
  createdBy: string;
  createdAt: unknown;
}

export type BirthdayNotificationType =
  | 'upcoming_7d'
  | 'upcoming_3d'
  | 'birthday_today'
  | `upcoming_${number}d`;

export type BirthdayDeliveryStatus =
  | 'pending'
  | 'submitted'
  | 'accepted'
  | 'in_app_only'
  | 'failed'
  | 'skipped';

export interface BirthdaySettings {
  churchId: string;
  enabled: boolean;
  reminderDaysBefore: number[];
  sendHourAccra: number; // 0..23 in Africa/Accra
  includeAge: boolean;
  updatedByUid?: string;
  updatedByName?: string;
  updatedAt: string;
}

export interface BirthdayNotificationLog {
  id: string;
  idempotencyKey: string;
  memberId: string;
  memberName: string;
  memberPhotoUrl?: string;
  branchId: string;
  branchName: string;
  departmentNames: string[];
  birthdayDate: string; // YYYY-MM-DD
  birthdayYear: number;
  notificationType: string;
  recipientUid: string;
  recipientName: string;
  recipientRole: string;
  scheduledDate: string; // YYYY-MM-DD
  sentAt?: string;
  deliveryStatus: BirthdayDeliveryStatus;
  channel: 'in_app' | 'fcm' | 'in_app+fcm' | 'email' | 'onesignal' | 'in_app+onesignal' | 'in_app+onesignal+email';
  errorDetails?: string;
  attemptCount: number;
}

export interface UserNotificationPreferences {
  birthdayRemindersEnabled: boolean;
  pushNotificationsEnabled: boolean;
  inAppRemindersEnabled: boolean;
  churchAnnouncementsEnabled?: boolean;
  departmentAnnouncementsEnabled?: boolean;
  meetingRemindersEnabled?: boolean;
  eventRemindersEnabled?: boolean;
  adminAlertsEnabled?: boolean;
  memberAdminAlertsEnabled?: boolean;
  updatedAt?: string;
}

export interface UserDeviceToken {
  id: string;
  uid: string;
  token: string;
  deviceLabel?: string;
  platform?: string;
  active: boolean;
  lastSeenAt: string;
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

export type ScheduledEmailStatus =
  | 'active'
  | 'paused'
  | 'completed'
  | 'SCHEDULED'
  | 'QUEUED'
  | 'SENT'
  | 'FAILED';

export type CommunicationAudienceType =
  | 'all_active'
  | 'department'
  | 'leadership'
  | 'attendance_followup';

export type ScheduledEmailSourceType =
  | 'communication'
  | 'department_reminder'
  | 'attendance_followup';

export interface ScheduledDepartmentEmail {
  id: string;
  churchId: string;
  branchId: string;
  branchName?: string;
  departmentId: string;
  departmentName: string;
  audienceType?: CommunicationAudienceType;
  includeInactive?: boolean;
  sourceType?: ScheduledEmailSourceType;
  recipientCount?: number;
  subject: string;
  message: string;
  meetingDate: string;
  meetingTime: string;
  venue?: string;
  recurrence: EmailRecurrence;
  nextRunAt: string;
  lastSentAt?: string;
  lastSentCount?: number;
  lastError?: string;
  status: ScheduledEmailStatus;
  createdBy: string;
  createdByName: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface ScheduledEmailFormValues {
  branchId: string;
  departmentId: string;
  audienceType?: CommunicationAudienceType;
  includeInactive?: boolean;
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

export interface FollowUpEmailTemplate {
  id: string;
  churchId: string;
  subject: string;
  body: string;
  sendInactiveCareEmail: boolean;
  inactiveCareSubject?: string;
  inactiveCareBody?: string;
  updatedBy?: string;
  updatedByName?: string;
  updatedAt?: unknown;
}

export type AdminAccessSectionId = 'overview' | 'directory' | 'activity' | 'audit';

export type AdminAccessElevatedStatus =
  | 'granted'
  | 'denied'
  | 'locked'
  | 'expired'
  | 'revoked'
  | 'bypassed'
  | 'config_updated'
  | '';

export interface AdminAccessConfigRecord {
  churchId: string;
  enabled: boolean;
  hasPassword: boolean;
  hasDbPassword?: boolean;
  usesEnvPassword?: boolean;
  sessionDurationMinutes: number;
  enabledSections: AdminAccessSectionId[];
  eligibleRoles: UserRole[];
  activeSessionCount?: number;
  updatedByName?: string;
  updatedAt?: string;
}

export interface AdminAccessAuditLog {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  originalRole: string;
  elevatedStatus: string;
  success: boolean;
  reason: string;
  ipAddress: string;
  createdAt: string;
}

export interface AdminAccessSessionState {
  sessionToken: string;
  expiresAt: string;
  durationMinutes: number;
  enabledSections: AdminAccessSectionId[];
  preservedRole: UserRole;
  unlockedAt: string;
}

export interface AdminAccessPanelData {
  enabledSections: AdminAccessSectionId[];
  expiresAt: string;
  overview?: {
    totalBranches: number;
    activeBranches: number;
    totalDepartments: number;
    totalMembers: number;
    activeMembers: number;
    totalStaffAccounts: number;
    branches: Array<{
      branchId: string;
      name: string;
      code: string;
      status: string;
      departmentCount: number;
      memberCount: number;
    }>;
  };
  directory?: Array<{
    uid: string;
    email: string;
    displayName: string;
    role: string;
    updatedAt: string;
  }>;
  activity?: {
    activityLogs: Array<{
      id: number;
      branchId: string;
      action: string;
      summary: string;
      actorEmail: string;
      createdAt: string;
    }>;
    emailDeliveries: Array<{
      id: number;
      recipientEmail: string;
      subject: string;
      status: string;
      provider: string;
      createdAt: string;
    }>;
  };
  audit?: AdminAccessAuditLog[];
}

export type EventPaymentStatus = 'paid' | 'unpaid' | 'waived' | 'not_required';
export type EventVerificationStatus = 'pending' | 'verified' | 'rejected';
export type EventRegistrationSource = 'google_form' | 'csv_import' | 'manual';

export interface EventRegistrationAnswer {
  question: string;
  answer: string;
}

export interface EventRegistrationRecord {
  id: number;
  registrationId: string;
  eventId: string;
  branchId: string;
  source: EventRegistrationSource;
  googleResponseId: string;
  respondentName: string;
  respondentEmail: string;
  respondentPhone: string;
  paymentStatus: EventPaymentStatus;
  amountPaidGHS: number;
  paymentMethod: string;
  paymentReference: string;
  verificationStatus: EventVerificationStatus;
  verifiedByUid: string;
  verifiedByName: string;
  verifiedAt: string;
  answers: EventRegistrationAnswer[];
  notes: string;
  submittedAt: string;
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface EventRegistrationSummary {
  eventId: string;
  totalCount: number;
  paidCount: number;
  unpaidCount: number;
  waivedCount: number;
  verifiedCount: number;
  pendingVerificationCount: number;
  totalCollectedGHS: number;
}

