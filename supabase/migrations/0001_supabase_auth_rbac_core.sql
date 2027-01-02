-- ============================================================================
-- GraceLove Chapel ChMS — Migration 0001: Auth, Profiles, RBAC & Core Tables
-- Safe, idempotent PostgreSQL + Supabase Auth schema with strict RLS.
-- Run inside Supabase Dashboard -> SQL Editor.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Shared updated_at trigger helper
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. Organization & Branches
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.churches (
  church_id text PRIMARY KEY CHECK (church_id ~ '^[a-zA-Z0-9_\-]{2,64}$'),
  name text NOT NULL,
  tagline text NOT NULL DEFAULT '',
  headquarters_location text NOT NULL DEFAULT '',
  contact_email text NOT NULL DEFAULT '',
  contact_phone text NOT NULL DEFAULT '',
  website text NOT NULL DEFAULT '',
  logo_url text NOT NULL DEFAULT '',
  currency text NOT NULL DEFAULT 'GHS',
  currency_symbol text NOT NULL DEFAULT 'GH₵',
  primary_color text NOT NULL DEFAULT '#06602B',
  accent_color text NOT NULL DEFAULT '#FEBF29',
  initialized boolean NOT NULL DEFAULT false,
  created_by text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.branches (
  branch_id text PRIMARY KEY CHECK (branch_id ~ '^[a-zA-Z0-9_\-]{2,64}$'),
  church_id text NOT NULL REFERENCES public.churches(church_id) ON DELETE RESTRICT DEFAULT 'gracelove-chapel',
  name text NOT NULL,
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9\-]{2,24}$'),
  location text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  contact_number text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  pastor_name text NOT NULL DEFAULT '',
  admin_name text NOT NULL DEFAULT '',
  opening_date text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  logo_url text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  department_names_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_initial_branch boolean NOT NULL DEFAULT false,
  is_default boolean NOT NULL DEFAULT false,
  created_by text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.churches (church_id, name, tagline, initialized)
VALUES ('gracelove-chapel', 'GraceLove Chapel', 'Reaping Souls for Christ', true)
ON CONFLICT (church_id) DO NOTHING;

INSERT INTO public.branches (branch_id, church_id, name, code, status, is_initial_branch, is_default)
VALUES
  ('duase', 'gracelove-chapel', 'Duase Branch', 'GLC-DUS', 'active', true, true),
  ('knust', 'gracelove-chapel', 'KNUST Branch', 'GLC-KNS', 'active', true, true)
ON CONFLICT (branch_id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Normalized Roles & Permissions
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.roles (
  role_id text PRIMARY KEY CHECK (role_id IN (
    'super_admin', 'head_pastor', 'branch_pastor',
    'financial_secretary', 'general_secretary', 'department_head', 'general_member'
  )),
  label text NOT NULL,
  scope text NOT NULL CHECK (scope IN ('Headquarters', 'Branch', 'Member')),
  description text NOT NULL DEFAULT '',
  bypasses_admin_access_password boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.permissions (
  permission_id text PRIMARY KEY,
  label text NOT NULL,
  description text NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.role_permissions (
  role_id text NOT NULL REFERENCES public.roles(role_id) ON DELETE CASCADE,
  permission_id text NOT NULL REFERENCES public.permissions(permission_id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

INSERT INTO public.roles (role_id, label, scope, description, bypasses_admin_access_password)
VALUES
  ('super_admin', 'Super Administrator', 'Headquarters', 'Full system administration across all branches and settings.', true),
  ('head_pastor', 'Head Pastor', 'Headquarters', 'Church-wide pastoral oversight without system administration privileges.', true),
  ('branch_pastor', 'Branch Pastor', 'Branch', 'Local branch operations, departments, and local role assignments.', false),
  ('financial_secretary', 'Financial Secretary', 'Branch', 'Branch financial records only (excluded from departments/pipeline).', false),
  ('general_secretary', 'General Secretary', 'Branch', 'Branch members, departments, attendance, and communications.', false),
  ('department_head', 'Department Leader', 'Branch', 'Assigned department roster, attendance, and reminders.', false),
  ('general_member', 'Ordinary Member', 'Member', 'Standard member account with no administrative privileges.', false)
ON CONFLICT (role_id) DO NOTHING;

INSERT INTO public.permissions (permission_id, label)
VALUES
  ('can_view', 'View records'),
  ('can_create', 'Create records'),
  ('can_edit', 'Edit records'),
  ('can_approve', 'Approve records'),
  ('can_export', 'Export reports'),
  ('can_archive', 'Archive records'),
  ('manage_users', 'Manage users & approvals'),
  ('configure_admin_access', 'Configure Admin Access Panel'),
  ('manage_branches', 'Create, update, or delete branches')
ON CONFLICT (permission_id) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
VALUES
  ('super_admin', 'can_view'), ('super_admin', 'can_create'), ('super_admin', 'can_edit'),
  ('super_admin', 'can_approve'), ('super_admin', 'can_export'), ('super_admin', 'can_archive'),
  ('super_admin', 'manage_users'), ('super_admin', 'configure_admin_access'), ('super_admin', 'manage_branches'),
  ('head_pastor', 'can_view'), ('head_pastor', 'can_create'), ('head_pastor', 'can_edit'),
  ('head_pastor', 'can_approve'), ('head_pastor', 'can_export'),
  ('branch_pastor', 'can_view'), ('branch_pastor', 'can_create'), ('branch_pastor', 'can_edit'),
  ('branch_pastor', 'can_approve'), ('branch_pastor', 'can_export'), ('branch_pastor', 'manage_users'),
  ('financial_secretary', 'can_view'), ('financial_secretary', 'can_create'), ('financial_secretary', 'can_edit'),
  ('financial_secretary', 'can_export'),
  ('general_secretary', 'can_view'), ('general_secretary', 'can_create'), ('general_secretary', 'can_edit'),
  ('general_secretary', 'can_export'),
  ('department_head', 'can_view'), ('department_head', 'can_create'), ('department_head', 'can_edit')
ON CONFLICT DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. Profiles, Firebase UID Mapping & Role Assignments
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  legacy_firebase_uid text UNIQUE,
  church_id text NOT NULL REFERENCES public.churches(church_id) ON DELETE RESTRICT DEFAULT 'gracelove-chapel',
  display_name text NOT NULL DEFAULT '',
  email text NOT NULL UNIQUE,
  photo_url text NOT NULL DEFAULT '',
  photo_storage_path text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  requested_role text NOT NULL DEFAULT '',
  requested_branch_id text NOT NULL DEFAULT '',
  role text NOT NULL REFERENCES public.roles(role_id) DEFAULT 'general_member',
  account_status text NOT NULL DEFAULT 'pending' CHECK (account_status IN ('active', 'approved', 'pending', 'rejected', 'suspended')),
  branch_ids text[] NOT NULL DEFAULT ARRAY[]::text[],
  department_ids text[] NOT NULL DEFAULT ARRAY[]::text[],
  can_view boolean NOT NULL DEFAULT false,
  can_create boolean NOT NULL DEFAULT false,
  can_edit boolean NOT NULL DEFAULT false,
  can_approve boolean NOT NULL DEFAULT false,
  can_export boolean NOT NULL DEFAULT false,
  can_archive boolean NOT NULL DEFAULT false,
  notification_preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  approved_at timestamptz,
  approved_by_uid text NOT NULL DEFAULT '',
  approved_by_name text NOT NULL DEFAULT '',
  rejection_reason text NOT NULL DEFAULT '',
  suspended_reason text NOT NULL DEFAULT '',
  suspended_by_uid text NOT NULL DEFAULT '',
  suspended_by_name text NOT NULL DEFAULT '',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_role_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role_id text NOT NULL REFERENCES public.roles(role_id) ON DELETE RESTRICT,
  branch_id text REFERENCES public.branches(branch_id) ON DELETE CASCADE,
  assigned_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (user_id, role_id, branch_id)
);

-- Maps historical Firebase Auth UIDs to new Supabase Auth UUIDs (no duplicate accounts)
CREATE TABLE IF NOT EXISTS public.firebase_user_migration_map (
  firebase_uid text PRIMARY KEY,
  supabase_user_id uuid UNIQUE REFERENCES public.profiles(id) ON DELETE SET NULL,
  email text NOT NULL,
  original_role text NOT NULL DEFAULT 'general_member',
  original_account_status text NOT NULL DEFAULT 'pending',
  migration_status text NOT NULL DEFAULT 'pending' CHECK (migration_status IN ('pending', 'linked', 'reset_sent', 'verified', 'skipped')),
  original_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  migrated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id text PRIMARY KEY,
  church_id text NOT NULL DEFAULT 'gracelove-chapel',
  branch_id text NOT NULL DEFAULT 'headquarters',
  actor_uid text NOT NULL,
  actor_email text NOT NULL,
  actor_name text NOT NULL DEFAULT '',
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL,
  summary text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_legacy_fb ON public.profiles(legacy_firebase_uid);
CREATE INDEX IF NOT EXISTS idx_profiles_role_status ON public.profiles(role, account_status);
CREATE INDEX IF NOT EXISTS idx_audit_logs_branch_created ON public.audit_logs(branch_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_churches_updated_at ON public.churches;
CREATE TRIGGER trg_churches_updated_at BEFORE UPDATE ON public.churches FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_branches_updated_at ON public.branches;
CREATE TRIGGER trg_branches_updated_at BEFORE UPDATE ON public.branches FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. Security Definer RLS Helpers (Server-enforced Authorization)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_profile()
RETURNS public.profiles
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.* FROM public.profiles p WHERE p.id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.account_status IN ('active', 'approved')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.account_status IN ('active', 'approved')
      AND p.role = 'super_admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_head_pastor()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.account_status IN ('active', 'approved')
      AND p.role = 'head_pastor'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_hq_viewer()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_super_admin() OR public.is_head_pastor();
$$;

CREATE OR REPLACE FUNCTION public.is_assigned_to_branch(target_branch text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.account_status IN ('active', 'approved')
      AND target_branch = ANY(p.branch_ids)
  );
$$;

CREATE OR REPLACE FUNCTION public.can_read_branch(target_branch text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_hq_viewer() OR target_branch = 'all' OR public.is_assigned_to_branch(target_branch);
$$;

CREATE OR REPLACE FUNCTION public.is_branch_pastor_for(target_branch text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.account_status IN ('active', 'approved')
      AND p.role = 'branch_pastor'
      AND target_branch = ANY(p.branch_ids)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_member_writer_for(target_branch text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_super_admin() OR EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.account_status IN ('active', 'approved')
      AND p.role IN ('branch_pastor', 'general_secretary')
      AND (p.can_create OR p.can_edit)
      AND target_branch = ANY(p.branch_ids)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_department_viewer_for(target_branch text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_hq_viewer() OR EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.account_status IN ('active', 'approved')
      AND p.role NOT IN ('financial_secretary', 'general_member')
      AND target_branch = ANY(p.branch_ids)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_attendance_writer_for(target_branch text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_super_admin() OR EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.account_status IN ('active', 'approved')
      AND p.role IN ('branch_pastor', 'general_secretary', 'department_head')
      AND p.can_create
      AND target_branch = ANY(p.branch_ids)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_finance_viewer_for(target_branch text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_hq_viewer() OR EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.account_status IN ('active', 'approved')
      AND p.role IN ('financial_secretary', 'branch_pastor')
      AND p.can_view
      AND target_branch = ANY(p.branch_ids)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_finance_writer_for(target_branch text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_super_admin() OR EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.account_status IN ('active', 'approved')
      AND p.role IN ('financial_secretary', 'branch_pastor')
      AND p.can_create
      AND target_branch = ANY(p.branch_ids)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_finance_approver_for(target_branch text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_super_admin() OR EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.account_status IN ('active', 'approved')
      AND p.role IN ('financial_secretary', 'branch_pastor')
      AND p.can_approve
      AND target_branch = ANY(p.branch_ids)
  );
$$;

-- Prevent self-escalation of roles/status/permissions even if a profile UPDATE policy allows self display edits
CREATE OR REPLACE FUNCTION public.protect_profile_privileges()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  actor public.profiles;
BEGIN
  -- Trusted backend service role or SQL migrations bypass client guards
  IF jwt_role = 'service_role' OR auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  -- Never allow changing immutable identity columns from client
  IF NEW.id <> OLD.id OR NEW.email <> OLD.email OR NEW.church_id <> OLD.church_id THEN
    RAISE EXCEPTION 'Cannot modify immutable profile identity fields.';
  END IF;

  -- Super Admin updating another user
  IF public.is_super_admin() AND auth.uid() <> OLD.id THEN
    RETURN NEW;
  END IF;

  -- Branch Pastor updating local roles within their assigned branch (never self or HQ roles)
  SELECT * INTO actor FROM public.profiles WHERE id = auth.uid();
  IF actor.id IS NOT NULL
     AND actor.account_status IN ('active', 'approved')
     AND actor.role = 'branch_pastor'
     AND auth.uid() <> OLD.id
     AND OLD.role NOT IN ('super_admin', 'head_pastor', 'branch_pastor')
     AND (OLD.role = 'general_member' OR OLD.branch_ids && actor.branch_ids)
     AND NEW.role IN ('financial_secretary', 'general_secretary', 'department_head', 'general_member')
     AND (
       array_length(NEW.branch_ids, 1) IS NULL
       OR (array_length(NEW.branch_ids, 1) = 1 AND NEW.branch_ids[1] = ANY(actor.branch_ids))
     )
  THEN
    RETURN NEW;
  END IF;

  -- Self-update: strictly block privileged fields
  IF NEW.role IS DISTINCT FROM OLD.role
     OR NEW.account_status IS DISTINCT FROM OLD.account_status
     OR NEW.branch_ids IS DISTINCT FROM OLD.branch_ids
     OR NEW.department_ids IS DISTINCT FROM OLD.department_ids
     OR NEW.can_view IS DISTINCT FROM OLD.can_view
     OR NEW.can_create IS DISTINCT FROM OLD.can_create
     OR NEW.can_edit IS DISTINCT FROM OLD.can_edit
     OR NEW.can_approve IS DISTINCT FROM OLD.can_approve
     OR NEW.can_export IS DISTINCT FROM OLD.can_export
     OR NEW.can_archive IS DISTINCT FROM OLD.can_archive
     OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
     OR NEW.approved_by_uid IS DISTINCT FROM OLD.approved_by_uid
  THEN
    RAISE EXCEPTION 'Unauthorized attempt to modify role, status, or permission fields.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_privileges ON public.profiles;
CREATE TRIGGER trg_protect_profile_privileges
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.protect_profile_privileges();

-- Automatically provision a safe pending profile (or link migrated Firebase UID/role) on auth.users signup
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  lower_email text := lower(NEW.email);
  is_bootstrap boolean := (lower_email = 'dennisarhinful04@gmail.com' AND NEW.email_confirmed_at IS NOT NULL);
  migrated public.firebase_user_migration_map;
  initial_role text := CASE WHEN is_bootstrap THEN 'super_admin' ELSE 'general_member' END;
  initial_status text := CASE WHEN is_bootstrap THEN 'active' ELSE 'pending' END;
BEGIN
  -- If a pre-staged Firebase migration record matches this verified email, link it safely
  SELECT * INTO migrated
  FROM public.firebase_user_migration_map
  WHERE lower(email) = lower_email
    AND supabase_user_id IS NULL
  LIMIT 1;

  IF migrated.firebase_uid IS NOT NULL AND NEW.email_confirmed_at IS NOT NULL THEN
    initial_role := migrated.original_role;
    initial_status := migrated.original_account_status;
  END IF;

  INSERT INTO public.profiles (
    id, legacy_firebase_uid, church_id, display_name, email, photo_url, role, account_status,
    can_view, can_create, can_edit, can_approve, can_export, can_archive
  )
  VALUES (
    NEW.id,
    migrated.firebase_uid,
    'gracelove-chapel',
    coalesce(nullif(NEW.raw_user_meta_data->>'full_name', ''), split_part(NEW.email, '@', 1)),
    NEW.email,
    coalesce(NEW.raw_user_meta_data->>'avatar_url', ''),
    initial_role,
    initial_status,
    is_bootstrap, is_bootstrap, is_bootstrap, is_bootstrap, is_bootstrap, is_bootstrap
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_role_assignments (user_id, role_id)
  VALUES (NEW.id, initial_role)
  ON CONFLICT DO NOTHING;

  IF migrated.firebase_uid IS NOT NULL AND NEW.email_confirmed_at IS NOT NULL THEN
    UPDATE public.firebase_user_migration_map
    SET supabase_user_id = NEW.id, migration_status = 'linked', migrated_at = now()
    WHERE firebase_uid = migrated.firebase_uid;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- ----------------------------------------------------------------------------
-- 5. Enable Row Level Security (RLS) on Core Tables
-- ----------------------------------------------------------------------------
ALTER TABLE public.churches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_role_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.firebase_user_migration_map ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Churches
DROP POLICY IF EXISTS churches_select ON public.churches;
CREATE POLICY churches_select ON public.churches FOR SELECT USING (public.is_hq_viewer() OR public.is_active_user());
DROP POLICY IF EXISTS churches_modify ON public.churches;
CREATE POLICY churches_modify ON public.churches FOR ALL USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Branches
DROP POLICY IF EXISTS branches_select ON public.branches;
CREATE POLICY branches_select ON public.branches FOR SELECT USING (public.can_read_branch(branch_id));
DROP POLICY IF EXISTS branches_insert ON public.branches;
CREATE POLICY branches_insert ON public.branches FOR INSERT WITH CHECK (public.is_super_admin());
DROP POLICY IF EXISTS branches_update ON public.branches;
CREATE POLICY branches_update ON public.branches FOR UPDATE
  USING (public.is_super_admin() OR public.is_branch_pastor_for(branch_id))
  WITH CHECK (public.is_super_admin() OR public.is_branch_pastor_for(branch_id));
DROP POLICY IF EXISTS branches_delete ON public.branches;
CREATE POLICY branches_delete ON public.branches FOR DELETE
  USING (public.is_super_admin() AND NOT is_initial_branch AND branch_id NOT IN ('duase', 'knust'));

-- Roles & Permissions (read-only reference for signed-in users; super_admin writes)
DROP POLICY IF EXISTS roles_read ON public.roles;
CREATE POLICY roles_read ON public.roles FOR SELECT USING (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS roles_admin ON public.roles;
CREATE POLICY roles_admin ON public.roles FOR ALL USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS permissions_read ON public.permissions;
CREATE POLICY permissions_read ON public.permissions FOR SELECT USING (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS role_permissions_read ON public.role_permissions;
CREATE POLICY role_permissions_read ON public.role_permissions FOR SELECT USING (auth.uid() IS NOT NULL);

-- Profiles
DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select ON public.profiles FOR SELECT USING (
  id = auth.uid()
  OR public.is_hq_viewer()
  OR (
    public.is_active_user()
    AND (SELECT role FROM public.profiles WHERE id = auth.uid()) = 'branch_pastor'
    AND (role = 'general_member' OR branch_ids && (SELECT branch_ids FROM public.profiles WHERE id = auth.uid()))
  )
);
DROP POLICY IF EXISTS profiles_update ON public.profiles;
CREATE POLICY profiles_update ON public.profiles FOR UPDATE USING (
  id = auth.uid()
  OR public.is_super_admin()
  OR (
    public.is_active_user()
    AND (SELECT role FROM public.profiles WHERE id = auth.uid()) = 'branch_pastor'
    AND role NOT IN ('super_admin', 'head_pastor', 'branch_pastor')
    AND (role = 'general_member' OR branch_ids && (SELECT branch_ids FROM public.profiles WHERE id = auth.uid()))
  )
);

-- Role assignments (never self-editable)
DROP POLICY IF EXISTS user_role_assignments_select ON public.user_role_assignments;
CREATE POLICY user_role_assignments_select ON public.user_role_assignments FOR SELECT
  USING (user_id = auth.uid() OR public.is_hq_viewer());
DROP POLICY IF EXISTS user_role_assignments_admin ON public.user_role_assignments;
CREATE POLICY user_role_assignments_admin ON public.user_role_assignments FOR ALL
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Firebase migration map: super_admin / service_role only
DROP POLICY IF EXISTS fb_migration_map_admin ON public.firebase_user_migration_map;
CREATE POLICY fb_migration_map_admin ON public.firebase_user_migration_map FOR ALL
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Audit logs (immutable append-only)
DROP POLICY IF EXISTS audit_logs_select ON public.audit_logs;
CREATE POLICY audit_logs_select ON public.audit_logs FOR SELECT USING (public.can_read_branch(branch_id));
DROP POLICY IF EXISTS audit_logs_insert ON public.audit_logs;
CREATE POLICY audit_logs_insert ON public.audit_logs FOR INSERT WITH CHECK (public.is_active_user() AND actor_uid = auth.uid()::text);
