-- ============================================================================
-- GraceLove Chapel ChMS — Migration 0003: Safe Firebase User Staging Template
-- Non-destructive helper for importing exported Firebase users WITHOUT
-- duplicating accounts or deleting existing Firebase records.
-- ============================================================================
-- Password note:
-- Firebase Auth uses modified scrypt hashes whose signer key/salt parameters
-- are restricted on Starter Tier projects. Do NOT copy password hashes blindly.
-- Strategy:
--   1. Stage each exported Firebase user into public.firebase_user_migration_map
--      using the template query below (idempotent ON CONFLICT DO NOTHING).
--   2. Google OAuth users auto-link on first verified Google Sign-In via
--      public.handle_new_auth_user() matching lower(email).
--   3. Email/Password users either click "Forgot password?" to set a fresh
--      Supabase password or receive a bulk password-reset link from Supabase.
--   4. Their original role, account status, branchIds, departmentIds, phone,
--      and photoURL are preserved in original_payload for reconciliation.

/* Example staging statement (replace values with your real export rows):

INSERT INTO public.firebase_user_migration_map (
  firebase_uid,
  email,
  original_role,
  original_account_status,
  migration_status,
  original_payload
)
VALUES (
  'OLD_FIREBASE_UID',
  'member@example.com',
  'general_member',
  'active',
  'pending',
  jsonb_build_object(
    'displayName', 'Member Name',
    'phone', '+233...',
    'photoURL', 'https://ik.imagekit.io/...',
    'branchIds', jsonb_build_array('duase'),
    'departmentIds', jsonb_build_array()
  )
)
ON CONFLICT (firebase_uid) DO NOTHING;

*/

-- After a user signs in and verifies their email in Supabase, sync their
-- saved branch_ids, department_ids, phone, and photo_url from the staging map:
CREATE OR REPLACE FUNCTION public.reconcile_migrated_firebase_profile(target_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  m public.firebase_user_migration_map;
  b_ids text[];
  d_ids text[];
BEGIN
  SELECT * INTO m FROM public.firebase_user_migration_map WHERE supabase_user_id = target_user_id LIMIT 1;
  IF m.firebase_uid IS NULL THEN
    RETURN;
  END IF;

  SELECT coalesce(array_agg(v), ARRAY[]::text[]) INTO b_ids
  FROM jsonb_array_elements_text(coalesce(m.original_payload->'branchIds', '[]'::jsonb)) AS v;

  SELECT coalesce(array_agg(v), ARRAY[]::text[]) INTO d_ids
  FROM jsonb_array_elements_text(coalesce(m.original_payload->'departmentIds', '[]'::jsonb)) AS v;

  UPDATE public.profiles
  SET
    legacy_firebase_uid = coalesce(legacy_firebase_uid, m.firebase_uid),
    phone = CASE WHEN phone = '' THEN coalesce(m.original_payload->>'phone', '') ELSE phone END,
    photo_url = CASE WHEN photo_url = '' THEN coalesce(m.original_payload->>'photoURL', '') ELSE photo_url END,
    branch_ids = CASE WHEN array_length(branch_ids, 1) IS NULL THEN b_ids ELSE branch_ids END,
    department_ids = CASE WHEN array_length(department_ids, 1) IS NULL THEN d_ids ELSE department_ids END,
    metadata = metadata || jsonb_build_object('migratedFromFirebaseAt', now())
  WHERE id = target_user_id;
END;
$$;
