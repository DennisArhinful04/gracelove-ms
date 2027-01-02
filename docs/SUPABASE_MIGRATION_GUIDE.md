# GraceLove Chapel ChMS — Supabase Migration & Setup Guide

Your **existing Firebase setup remains active and untouched** as your rollback option while you configure and test Supabase.

## Exact URLs for Your Project (`bhhxeereugstifjmfzry`)

| Setting | Exact Value |
| --- | --- |
| **Supabase Project URL** | `https://bhhxeereugstifjmfzry.supabase.co` |
| **Google OAuth Authorized Redirect URI** (paste into Google Cloud Console) | `https://bhhxeereugstifjmfzry.supabase.co/auth/v1/callback` |
| **App Preview Redirect URL** (paste into Supabase Redirect URLs) | `https://ais-dev-vxeysrupfdkym6tklax7s5-969393156038.europe-west2.run.app` |
| **Shared App Redirect URL** (paste into Supabase Redirect URLs) | `https://ais-pre-vxeysrupfdkym6tklax7s5-969393156038.europe-west2.run.app` |

---

## Step-by-Step Setup Checklist

### Step 1: Create Supabase Project
- [x] Created: `https://bhhxeereugstifjmfzry.supabase.co`

### Step 2: Configure Environment Variables (Safe Placement)
Find your keys in **Supabase Dashboard → Project Settings → API Keys**:
- **Browser / Public values** (safe for frontend):
  - `VITE_SUPABASE_URL=https://bhhxeereugstifjmfzry.supabase.co`
  - `VITE_SUPABASE_ANON_KEY=<your publishable / anon key>`
  - `VITE_AUTH_PROVIDER=firebase` *(keep `firebase` until Step 7 tests pass!)*
- **Private Server-Side Secrets** (set in **Vercel → Project → Settings → Environment Variables** and local `.env` ONLY — **never** prefix with `VITE_`, **never** paste into chat):
  - `SUPABASE_URL=https://bhhxeereugstifjmfzry.supabase.co`
  - `SUPABASE_SERVICE_ROLE_KEY=<your service_role / secret key>`
  - `DATABASE_URL=<Supabase pooled PostgreSQL connection string with ?sslmode=require>`

> **Note:** Google AI Studio chat does not provide a secret vault input for your private `SUPABASE_SERVICE_ROLE_KEY`. Configure server secrets only in your hosting environment (e.g., Vercel Environment Variables) or local `.env`.

### Step 3: Run Database Schema & RLS Migrations
In **Supabase Dashboard → SQL Editor → New query**, paste and run in order:
1. `supabase/migrations/0001_supabase_auth_rbac_core.sql`
2. `supabase/migrations/0002_chms_domain_tables_and_rls.sql`
3. *(Optional, when ready to import exported Firebase users)* `supabase/migrations/0003_firebase_migration_template.sql`

### Step 4: Configure Supabase Auth URLs & Email
In **Supabase Dashboard → Authentication → URL Configuration**:
- **Site URL:** Your production Vercel URL (or `https://ais-pre-vxeysrupfdkym6tklax7s5-969393156038.europe-west2.run.app` while testing).
- **Redirect URLs:** Add your Vercel domain, `http://localhost:3000`, and both preview URLs listed above.
In **Authentication → Sign In / Providers → Email**:
- Confirm **Email** is enabled and **Confirm email** is turned ON.

### Step 5: Configure Google OAuth (Removes the 100-User Cap Forever)
Because this uses **your own Google Cloud project** (not the AI Studio Starter Tier project), you can publish the OAuth app to **Production** with no 100-user cap:
1. Open [Google Cloud Console](https://console.cloud.google.com/) and create/select a project you own.
2. Open **Google Auth Platform → Audience**:
   - Select **External**, fill in app name (`GraceLove Chapel ChMS`), support email, and developer contact email.
   - Click **Publish app** (removes the 100-user Testing cap).
3. Open **Google Auth Platform → Clients → Create Client → Web application**:
   - Under **Authorized redirect URIs**, add this **exact URL**:
     `https://bhhxeereugstifjmfzry.supabase.co/auth/v1/callback`
   - Copy the generated **Client ID** and **Client Secret** (keep the secret private).
4. In **Supabase Dashboard → Authentication → Sign In / Providers → Google**:
   - Toggle **Enable Google** ON.
   - Paste your **Client ID** and **Client Secret** directly into Supabase (never into chat).
   - Click **Save**.

### Step 6: Migrating Existing Firebase Users
- **Google users:** Automatically match and link by verified email once staged in `firebase_user_migration_map`.
- **Email/Password users:** Firebase password hashes are restricted on Starter Tier projects, so have existing Email/Password members use **Forgot password?** after cutover (zero duplicate accounts, full preservation of `legacy_firebase_uid`, phone, photo URL, branches, departments, role, and status).
- Do **not** delete Firebase Auth users or Firestore records until after final approval.

### Step 7: Verification & Rollback Checklist
Before changing `VITE_AUTH_PROVIDER` from `firebase` to `supabase` in production:
- [ ] Email & password sign-up + verification email delivered
- [ ] Email & password sign-in succeeds
- [ ] Google OAuth sign-in & sign-out succeed
- [ ] Password reset link updates password
- [ ] Session persists across page refresh and refreshes automatically
- [ ] `super_admin` (`dennisarhinful04@gmail.com`) sees full system dashboard without Admin Access password
- [ ] `head_pastor` sees separate pastoral dashboard without Admin Access password and cannot alter system settings
- [ ] Eligible roles (`branch_pastor`, `general_secretary`, `department_head`, `financial_secretary`, `general_member`) retain the Admin Access Panel password workflow
- [ ] Ordinary members cannot modify their own role, status, branches, or permissions
- [ ] Rollback check: setting `VITE_AUTH_PROVIDER=firebase` immediately restores Firebase Auth
