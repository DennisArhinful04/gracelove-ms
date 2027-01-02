-- ============================================================================
-- GraceLove Chapel ChMS — Migration 0002: Domain Tables & RLS
-- Mirrors ONLY existing GraceLove Chapel modules from src/db/schema.ts
-- and firestore.rules (no invented tables).
-- Run AFTER 0001_supabase_auth_rbac_core.sql.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Departments & Memberships
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.departments (
  id text PRIMARY KEY,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  branch_id text NOT NULL REFERENCES public.branches(branch_id) ON DELETE RESTRICT,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'Ministry',
  description text NOT NULL DEFAULT '',
  leader_member_id text NOT NULL DEFAULT '',
  leader_name text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_by text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.members (
  id text PRIMARY KEY,
  legacy_firestore_id text UNIQUE,
  member_code text NOT NULL UNIQUE,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  branch_id text NOT NULL REFERENCES public.branches(branch_id) ON DELETE RESTRICT,
  first_name text NOT NULL,
  last_name text NOT NULL,
  gender text NOT NULL DEFAULT 'unspecified' CHECK (gender IN ('male', 'female', 'unspecified')),
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  date_of_birth text NOT NULL DEFAULT '',
  photo_url text NOT NULL DEFAULT '',
  photo_storage_path text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  occupation text NOT NULL DEFAULT '',
  family_group text NOT NULL DEFAULT '',
  emergency_contact text NOT NULL DEFAULT '',
  join_date text NOT NULL DEFAULT '',
  last_attended_at timestamptz,
  one_month_followup_sent_at timestamptz,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'transferred', 'archived')),
  notes text NOT NULL DEFAULT '',
  registration_source text NOT NULL DEFAULT 'MANUAL' CHECK (registration_source IN ('MANUAL', 'BATCH_QR', 'SINGLE_QR')),
  registration_batch_id text NOT NULL DEFAULT '',
  department_of_interest text NOT NULL DEFAULT '',
  -- Soul-winning, retention, worker commitment & 7-stage spiritual development pipeline
  entry_category text NOT NULL DEFAULT 'REGULAR_MEMBER',
  conversion_date text NOT NULL DEFAULT '',
  invited_by_member_id text NOT NULL DEFAULT '',
  invited_by_name text NOT NULL DEFAULT '',
  assigned_officer_id text NOT NULL DEFAULT '',
  discipleship_count integer NOT NULL DEFAULT 0,
  membership_stage text NOT NULL DEFAULT 'REGULAR_MEMBER',
  tithe_commitment_status text NOT NULL DEFAULT 'NO_RECORD',
  worker_evaluation_score integer NOT NULL DEFAULT 5 CHECK (worker_evaluation_score BETWEEN 1 AND 5),
  worker_evaluation_notes text NOT NULL DEFAULT '',
  training_sessions_count integer NOT NULL DEFAULT 0,
  spiritual_pipeline jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by text NOT NULL DEFAULT '',
  created_by_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.department_memberships (
  id text PRIMARY KEY,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  branch_id text NOT NULL REFERENCES public.branches(branch_id) ON DELETE RESTRICT,
  department_id text NOT NULL REFERENCES public.departments(id) ON DELETE CASCADE,
  member_id text NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  member_name text NOT NULL DEFAULT '',
  member_email text NOT NULL DEFAULT '',
  role_label text NOT NULL DEFAULT '',
  created_by text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (department_id, member_id)
);

CREATE TABLE IF NOT EXISTS public.member_transfers (
  id text PRIMARY KEY,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  member_id text NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  from_branch_id text NOT NULL REFERENCES public.branches(branch_id) ON DELETE RESTRICT,
  to_branch_id text NOT NULL REFERENCES public.branches(branch_id) ON DELETE RESTRICT,
  reason text NOT NULL DEFAULT '',
  created_by text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_branch_id <> to_branch_id)
);

CREATE TABLE IF NOT EXISTS public.visitors (
  id text PRIMARY KEY,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  branch_id text NOT NULL REFERENCES public.branches(branch_id) ON DELETE RESTRICT,
  full_name text NOT NULL,
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  visit_date text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'returning', 'converted', 'closed')),
  notes text NOT NULL DEFAULT '',
  created_by text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.follow_ups (
  id text PRIMARY KEY,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  branch_id text NOT NULL REFERENCES public.branches(branch_id) ON DELETE RESTRICT,
  target_type text NOT NULL DEFAULT 'member',
  target_id text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('call', 'visit', 'sms', 'whatsapp', 'email')),
  summary text NOT NULL DEFAULT '',
  created_by text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.follow_up_logs (
  id text PRIMARY KEY,
  member_id text NOT NULL,
  branch_id text NOT NULL,
  contact_date text NOT NULL DEFAULT '',
  channel text NOT NULL DEFAULT 'call',
  outcome text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  next_action_date text NOT NULL DEFAULT '',
  recorded_by_uid text NOT NULL DEFAULT '',
  recorded_by_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.followup_templates (
  id text PRIMARY KEY,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  branch_id text NOT NULL DEFAULT 'all',
  title text NOT NULL,
  channel text NOT NULL DEFAULT 'email',
  body text NOT NULL DEFAULT '',
  updated_by_uid text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.department_reports (
  id text PRIMARY KEY,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  branch_id text NOT NULL,
  department_id text NOT NULL,
  report_month text NOT NULL,
  activities_text text NOT NULL DEFAULT '',
  attendance_summary_text text NOT NULL DEFAULT '',
  evangelism_summary_text text NOT NULL DEFAULT '',
  financial_summary_text text NOT NULL DEFAULT '',
  challenges_text text NOT NULL DEFAULT '',
  next_month_plans_text text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'submitted',
  review_remarks text NOT NULL DEFAULT '',
  submitted_by_uid text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 2. Attendance
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance_sessions (
  id text PRIMARY KEY,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  branch_id text NOT NULL REFERENCES public.branches(branch_id) ON DELETE RESTRICT,
  service_date text NOT NULL DEFAULT '',
  service_title text NOT NULL DEFAULT '',
  men_count integer NOT NULL DEFAULT 0 CHECK (men_count >= 0),
  women_count integer NOT NULL DEFAULT 0 CHECK (women_count >= 0),
  children_count integer NOT NULL DEFAULT 0 CHECK (children_count >= 0),
  visitors_count integer NOT NULL DEFAULT 0 CHECK (visitors_count >= 0),
  total_count integer NOT NULL DEFAULT 0 CHECK (total_count >= 0),
  notes text NOT NULL DEFAULT '',
  created_by text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.attendance_records (
  id text PRIMARY KEY,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  branch_id text NOT NULL REFERENCES public.branches(branch_id) ON DELETE RESTRICT,
  department_id text NOT NULL DEFAULT '',
  session_date text NOT NULL,
  service_title text NOT NULL DEFAULT 'Department Meeting',
  member_id text NOT NULL,
  member_name text NOT NULL,
  status text NOT NULL CHECK (status IN ('present', 'absent', 'excused')),
  recorded_by_uid text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 3. Finance (Giving, Tithes, Pledges, Budgets & Payments)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.transactions (
  id text PRIMARY KEY,
  receipt_no text NOT NULL,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  branch_id text NOT NULL REFERENCES public.branches(branch_id) ON DELETE RESTRICT,
  type text NOT NULL CHECK (type IN ('income', 'expenditure')),
  category text NOT NULL,
  amount_ghs numeric(14,2) NOT NULL CHECK (amount_ghs > 0),
  payment_method text NOT NULL CHECK (payment_method IN ('cash', 'mobile_money', 'bank_transfer', 'cheque')),
  transaction_date text NOT NULL,
  donor_or_payee text NOT NULL DEFAULT '',
  reference text NOT NULL DEFAULT '',
  member_id text NOT NULL DEFAULT '',
  pledge_id text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'voided')),
  approved_by text NOT NULL DEFAULT '',
  approved_by_name text NOT NULL DEFAULT '',
  approval_note text NOT NULL DEFAULT '',
  created_by text NOT NULL DEFAULT '',
  created_by_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.pledges (
  id text PRIMARY KEY,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  branch_id text NOT NULL REFERENCES public.branches(branch_id) ON DELETE RESTRICT,
  member_id text NOT NULL DEFAULT '',
  pledger_name text NOT NULL,
  target_amount_ghs numeric(14,2) NOT NULL CHECK (target_amount_ghs > 0),
  paid_amount_ghs numeric(14,2) NOT NULL DEFAULT 0 CHECK (paid_amount_ghs >= 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'partially_paid', 'fulfilled', 'cancelled')),
  due_date text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  created_by text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.budgets (
  id text PRIMARY KEY,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  branch_id text NOT NULL REFERENCES public.branches(branch_id) ON DELETE RESTRICT,
  category text NOT NULL,
  period text NOT NULL,
  allocated_ghs numeric(14,2) NOT NULL DEFAULT 0 CHECK (allocated_ghs >= 0),
  notes text NOT NULL DEFAULT '',
  created_by text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id text PRIMARY KEY,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  branch_id text NOT NULL DEFAULT 'headquarters',
  reference text NOT NULL UNIQUE,
  provider text NOT NULL DEFAULT 'seevcash',
  amount_ghs numeric(14,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 4. Events, Registrations, Communications & Notifications
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.events (
  id text PRIMARY KEY,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  branch_id text NOT NULL DEFAULT 'all',
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  start_date text NOT NULL DEFAULT '',
  end_date text NOT NULL DEFAULT '',
  start_time text NOT NULL DEFAULT '',
  end_time text NOT NULL DEFAULT '',
  venue text NOT NULL DEFAULT '',
  poster_url text NOT NULL DEFAULT '',
  contact_email text NOT NULL DEFAULT '',
  contact_phone text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'ongoing', 'completed', 'cancelled')),
  publication_status text NOT NULL DEFAULT 'draft',
  audience_type text NOT NULL DEFAULT 'all_church',
  visibility text NOT NULL DEFAULT 'church_members',
  created_by text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.event_registrations (
  id text PRIMARY KEY,
  event_id text NOT NULL,
  branch_id text NOT NULL DEFAULT 'headquarters',
  source text NOT NULL DEFAULT 'manual',
  google_response_id text NOT NULL DEFAULT '',
  respondent_name text NOT NULL,
  respondent_email text NOT NULL DEFAULT '',
  respondent_phone text NOT NULL DEFAULT '',
  payment_status text NOT NULL DEFAULT 'unpaid',
  amount_paid_ghs numeric(14,2) NOT NULL DEFAULT 0,
  payment_method text NOT NULL DEFAULT '',
  payment_reference text NOT NULL DEFAULT '',
  verification_status text NOT NULL DEFAULT 'pending',
  verified_by_uid text NOT NULL DEFAULT '',
  verified_by_name text NOT NULL DEFAULT '',
  verified_at timestamptz,
  answers jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text NOT NULL DEFAULT '',
  submitted_at timestamptz,
  created_by_uid text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.event_notification_campaigns (
  id text PRIMARY KEY,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  branch_id text NOT NULL DEFAULT 'all',
  event_id text NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  recipient_count integer NOT NULL DEFAULT 0,
  created_by text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.event_invitations (
  id text PRIMARY KEY,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  branch_id text NOT NULL DEFAULT 'all',
  event_id text NOT NULL,
  member_id text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'queued',
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.event_rsvps (
  id text PRIMARY KEY,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  branch_id text NOT NULL DEFAULT 'all',
  event_id text NOT NULL,
  member_id text NOT NULL DEFAULT '',
  response text NOT NULL CHECK (response IN ('attending', 'maybe', 'declined')),
  responded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.announcements (
  id text PRIMARY KEY,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  branch_id text NOT NULL DEFAULT 'all',
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  pinned boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'archived')),
  expires_at timestamptz,
  created_by text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id text PRIMARY KEY,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  branch_id text NOT NULL DEFAULT 'all',
  title text NOT NULL,
  message text NOT NULL DEFAULT '',
  type text NOT NULL DEFAULT 'general',
  target_user_id text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.member_notification_preferences (
  member_id text PRIMARY KEY,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  email_opt_in boolean NOT NULL DEFAULT true,
  push_opt_in boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 5. Email Queues, Delivery Logs, QR Registration, Birthdays, Push & ImageKit
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.scheduled_emails (
  id text PRIMARY KEY,
  branch_id text NOT NULL,
  branch_name text NOT NULL DEFAULT 'GraceLove Chapel',
  department_id text NOT NULL DEFAULT '',
  department_name text NOT NULL DEFAULT '',
  audience_type text NOT NULL DEFAULT 'department',
  source_type text NOT NULL DEFAULT 'communication',
  subject text NOT NULL,
  message text NOT NULL DEFAULT '',
  recipient_emails jsonb NOT NULL DEFAULT '[]'::jsonb,
  scheduled_for timestamptz,
  status text NOT NULL DEFAULT 'pending',
  created_by_uid text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.email_queue (
  id text PRIMARY KEY,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  branch_id text NOT NULL DEFAULT 'all',
  recipient_email text NOT NULL,
  subject text NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  attempts integer NOT NULL DEFAULT 0,
  last_error text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.email_usage_daily (
  date_key text PRIMARY KEY,
  sent_count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.email_delivery_records (
  id text PRIMARY KEY,
  provider_message_id text NOT NULL DEFAULT '',
  recipient_email text NOT NULL,
  subject text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'accepted',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.email_webhook_events (
  event_key text PRIMARY KEY,
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  received_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.public_branch_codes (
  branch_code text PRIMARY KEY,
  branch_id text NOT NULL REFERENCES public.branches(branch_id) ON DELETE CASCADE,
  branch_name text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.registration_batches (
  token text PRIMARY KEY,
  branch_id text NOT NULL REFERENCES public.branches(branch_id) ON DELETE CASCADE,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
  expires_at timestamptz,
  created_by_uid text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.qr_submissions (
  id text PRIMARY KEY,
  reference_code text NOT NULL,
  branch_id text NOT NULL REFERENCES public.branches(branch_id) ON DELETE CASCADE,
  branch_code text NOT NULL,
  source text NOT NULL CHECK (source IN ('BATCH_QR', 'SINGLE_QR')),
  batch_token text,
  full_name text NOT NULL,
  phone text NOT NULL,
  email text NOT NULL DEFAULT '',
  gender text NOT NULL DEFAULT 'unspecified',
  department_of_interest text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'imported', 'duplicate_flagged', 'dismissed')),
  imported_member_id text,
  submitted_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.birthday_settings (
  church_id text PRIMARY KEY DEFAULT 'gracelove-chapel',
  enabled boolean NOT NULL DEFAULT true,
  send_hour_utc integer NOT NULL DEFAULT 6,
  template text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.birthday_notification_logs (
  id text PRIMARY KEY,
  member_id text NOT NULL,
  branch_id text NOT NULL DEFAULT 'headquarters',
  birthday_year integer NOT NULL,
  channel text NOT NULL DEFAULT 'push',
  status text NOT NULL DEFAULT 'sent',
  sent_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_notification_preferences (
  user_id text PRIMARY KEY,
  birthday_reminders_enabled boolean NOT NULL DEFAULT true,
  push_notifications_enabled boolean NOT NULL DEFAULT true,
  in_app_reminders_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.push_notification_logs (
  id text PRIMARY KEY,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'sent',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_device_tokens (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  token text NOT NULL UNIQUE,
  platform text NOT NULL DEFAULT 'web',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.imagekit_upload_logs (
  id text PRIMARY KEY,
  file_id text NOT NULL DEFAULT '',
  url text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'uploaded',
  error_message text NOT NULL DEFAULT '',
  uploaded_by_uid text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 6. Admin Access Panel (Password-protected elevated view for eligible roles)
-- Strictly server-controlled; NEVER expose password_hash or token hashes to clients.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_access_config (
  church_id text PRIMARY KEY DEFAULT 'gracelove-chapel',
  enabled boolean NOT NULL DEFAULT true,
  password_hash text NOT NULL DEFAULT '',
  session_duration_minutes integer NOT NULL DEFAULT 30,
  enabled_sections jsonb NOT NULL DEFAULT '["overview","directory","activity","audit"]'::jsonb,
  eligible_roles jsonb NOT NULL DEFAULT '["general_secretary","department_head","branch_pastor","financial_secretary","general_member"]'::jsonb,
  updated_by_uid text NOT NULL DEFAULT '',
  updated_by_name text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.admin_access_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_token_hash text NOT NULL UNIQUE,
  uid text NOT NULL,
  email text NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.admin_access_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  uid text NOT NULL,
  email text NOT NULL,
  display_name text NOT NULL DEFAULT '',
  original_role text NOT NULL DEFAULT '',
  elevated_status text NOT NULL DEFAULT '',
  success boolean NOT NULL,
  reason text NOT NULL DEFAULT '',
  ip_address text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Indexes for fast branch/member/report lookups
CREATE INDEX IF NOT EXISTS idx_members_branch_status ON public.members(branch_id, status);
CREATE INDEX IF NOT EXISTS idx_departments_branch ON public.departments(branch_id);
CREATE INDEX IF NOT EXISTS idx_attendance_records_branch_date ON public.attendance_records(branch_id, session_date DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_branch_status ON public.transactions(branch_id, status);
CREATE INDEX IF NOT EXISTS idx_events_branch_date ON public.events(branch_id, start_date DESC);
CREATE INDEX IF NOT EXISTS idx_announcements_branch ON public.announcements(branch_id, pinned DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_branch ON public.notifications(branch_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 7. Enable RLS on EVERY domain table (Default Deny unless policy grants)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'departments', 'members', 'department_memberships', 'member_transfers',
    'visitors', 'follow_ups', 'follow_up_logs', 'followup_templates',
    'department_reports', 'attendance_sessions', 'attendance_records',
    'transactions', 'pledges', 'budgets', 'payment_transactions',
    'events', 'event_registrations', 'event_notification_campaigns',
    'event_invitations', 'event_rsvps', 'announcements', 'notifications',
    'member_notification_preferences', 'scheduled_emails', 'email_queue',
    'email_usage_daily', 'email_delivery_records', 'email_webhook_events',
    'public_branch_codes', 'registration_batches', 'qr_submissions',
    'birthday_settings', 'birthday_notification_logs',
    'user_notification_preferences', 'push_notification_logs',
    'user_device_tokens', 'imagekit_upload_logs',
    'admin_access_config', 'admin_access_sessions', 'admin_access_audit_logs'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
END;
$$;

-- Key domain policies
DROP POLICY IF EXISTS departments_select ON public.departments;
CREATE POLICY departments_select ON public.departments FOR SELECT USING (public.is_department_viewer_for(branch_id));
DROP POLICY IF EXISTS departments_write ON public.departments;
CREATE POLICY departments_write ON public.departments FOR ALL USING (public.is_member_writer_for(branch_id)) WITH CHECK (public.is_member_writer_for(branch_id));

DROP POLICY IF EXISTS department_memberships_select ON public.department_memberships;
CREATE POLICY department_memberships_select ON public.department_memberships FOR SELECT USING (public.is_department_viewer_for(branch_id));
DROP POLICY IF EXISTS department_memberships_write ON public.department_memberships;
CREATE POLICY department_memberships_write ON public.department_memberships FOR ALL USING (public.is_member_writer_for(branch_id)) WITH CHECK (public.is_member_writer_for(branch_id));

DROP POLICY IF EXISTS members_select ON public.members;
CREATE POLICY members_select ON public.members FOR SELECT USING (public.can_read_branch(branch_id));
DROP POLICY IF EXISTS members_insert ON public.members;
CREATE POLICY members_insert ON public.members FOR INSERT WITH CHECK (public.is_member_writer_for(branch_id));
DROP POLICY IF EXISTS members_update ON public.members;
CREATE POLICY members_update ON public.members FOR UPDATE USING (public.is_member_writer_for(branch_id)) WITH CHECK (public.is_member_writer_for(branch_id));

DROP POLICY IF EXISTS member_transfers_select ON public.member_transfers;
CREATE POLICY member_transfers_select ON public.member_transfers FOR SELECT
  USING (public.is_hq_viewer() OR public.is_assigned_to_branch(from_branch_id) OR public.is_assigned_to_branch(to_branch_id));
DROP POLICY IF EXISTS member_transfers_insert ON public.member_transfers;
CREATE POLICY member_transfers_insert ON public.member_transfers FOR INSERT WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS attendance_sessions_select ON public.attendance_sessions;
CREATE POLICY attendance_sessions_select ON public.attendance_sessions FOR SELECT USING (public.can_read_branch(branch_id));
DROP POLICY IF EXISTS attendance_sessions_write ON public.attendance_sessions;
CREATE POLICY attendance_sessions_write ON public.attendance_sessions FOR ALL USING (public.is_attendance_writer_for(branch_id)) WITH CHECK (public.is_attendance_writer_for(branch_id));

DROP POLICY IF EXISTS attendance_records_select ON public.attendance_records;
CREATE POLICY attendance_records_select ON public.attendance_records FOR SELECT USING (public.can_read_branch(branch_id));
DROP POLICY IF EXISTS attendance_records_write ON public.attendance_records;
CREATE POLICY attendance_records_write ON public.attendance_records FOR INSERT WITH CHECK (public.is_attendance_writer_for(branch_id));

DROP POLICY IF EXISTS visitors_select ON public.visitors;
CREATE POLICY visitors_select ON public.visitors FOR SELECT USING (public.can_read_branch(branch_id));
DROP POLICY IF EXISTS visitors_write ON public.visitors;
CREATE POLICY visitors_write ON public.visitors FOR ALL USING (public.is_member_writer_for(branch_id) OR public.is_attendance_writer_for(branch_id)) WITH CHECK (public.is_member_writer_for(branch_id) OR public.is_attendance_writer_for(branch_id));

DROP POLICY IF EXISTS follow_ups_select ON public.follow_ups;
CREATE POLICY follow_ups_select ON public.follow_ups FOR SELECT USING (public.can_read_branch(branch_id));
DROP POLICY IF EXISTS follow_ups_insert ON public.follow_ups;
CREATE POLICY follow_ups_insert ON public.follow_ups FOR INSERT WITH CHECK (public.is_member_writer_for(branch_id) OR public.is_attendance_writer_for(branch_id));

DROP POLICY IF EXISTS transactions_select ON public.transactions;
CREATE POLICY transactions_select ON public.transactions FOR SELECT USING (public.is_finance_viewer_for(branch_id));
DROP POLICY IF EXISTS transactions_insert ON public.transactions;
CREATE POLICY transactions_insert ON public.transactions FOR INSERT WITH CHECK (public.is_finance_writer_for(branch_id));
DROP POLICY IF EXISTS transactions_update ON public.transactions;
CREATE POLICY transactions_update ON public.transactions FOR UPDATE USING (public.is_finance_approver_for(branch_id) OR public.is_super_admin()) WITH CHECK (public.is_finance_approver_for(branch_id) OR public.is_super_admin());

DROP POLICY IF EXISTS pledges_select ON public.pledges;
CREATE POLICY pledges_select ON public.pledges FOR SELECT USING (public.is_finance_viewer_for(branch_id));
DROP POLICY IF EXISTS pledges_write ON public.pledges;
CREATE POLICY pledges_write ON public.pledges FOR ALL USING (public.is_finance_writer_for(branch_id)) WITH CHECK (public.is_finance_writer_for(branch_id));

DROP POLICY IF EXISTS budgets_select ON public.budgets;
CREATE POLICY budgets_select ON public.budgets FOR SELECT USING (public.is_finance_viewer_for(branch_id));
DROP POLICY IF EXISTS budgets_write ON public.budgets;
CREATE POLICY budgets_write ON public.budgets FOR ALL USING (public.is_finance_approver_for(branch_id) OR public.is_super_admin()) WITH CHECK (public.is_finance_approver_for(branch_id) OR public.is_super_admin());

DROP POLICY IF EXISTS events_select ON public.events;
CREATE POLICY events_select ON public.events FOR SELECT USING (public.can_read_branch(branch_id));
DROP POLICY IF EXISTS events_write ON public.events;
CREATE POLICY events_write ON public.events FOR ALL USING (public.is_super_admin() OR public.is_member_writer_for(branch_id)) WITH CHECK (public.is_super_admin() OR public.is_member_writer_for(branch_id));

DROP POLICY IF EXISTS announcements_select ON public.announcements;
CREATE POLICY announcements_select ON public.announcements FOR SELECT USING (public.can_read_branch(branch_id));
DROP POLICY IF EXISTS announcements_write ON public.announcements;
CREATE POLICY announcements_write ON public.announcements FOR ALL USING (public.is_super_admin() OR public.is_member_writer_for(branch_id)) WITH CHECK (public.is_super_admin() OR public.is_member_writer_for(branch_id));

DROP POLICY IF EXISTS notifications_select ON public.notifications;
CREATE POLICY notifications_select ON public.notifications FOR SELECT USING (public.can_read_branch(branch_id) OR target_user_id = auth.uid()::text);

-- Self-managed notification preferences
DROP POLICY IF EXISTS user_notif_prefs_self ON public.user_notification_preferences;
CREATE POLICY user_notif_prefs_self ON public.user_notification_preferences FOR ALL
  USING (user_id = auth.uid()::text) WITH CHECK (user_id = auth.uid()::text);

-- Public branch code lookup for QR registration forms (read-only active codes)
DROP POLICY IF EXISTS public_branch_codes_select ON public.public_branch_codes;
CREATE POLICY public_branch_codes_select ON public.public_branch_codes FOR SELECT USING (active = true);

-- Admin Access Audit logs viewable strictly by Super Administrator; config & sessions accessed server-side via service_role only
DROP POLICY IF EXISTS admin_access_audit_super_admin ON public.admin_access_audit_logs;
CREATE POLICY admin_access_audit_super_admin ON public.admin_access_audit_logs FOR SELECT USING (public.is_super_admin());
