# GraceLove Chapel Management System — Security & QA Walkthrough

## Security Summary

This security audit verified authentication, authorization, role-based access control (RBAC), branch and department data isolation, Firestore security rules, ImageKit signed upload controls, Brevo transactional email delivery, PostgreSQL/Drizzle persistence, and client bundle hygiene across the GraceLove Chapel Management System.

### Verified Security Fixes Applied

1. **Server-Side Account Approval, Role Allowlist & Branch/Department Isolation (`/src/lib/serverRbac.ts`, `/server.ts`)**
   - **Vulnerability Found**: Multiple Express/Vercel API routes called `requireFirebaseAuth` and `resolveCallerRole`, or allowed any Firebase-authenticated user (including `pending`, `rejected`, `suspended`, `general_member`, `financial_secretary`, or cross-branch staff) to execute privileged operations or supply arbitrary `branchId`/`departmentId` values.
   - **Fix Applied**: Implemented pure RBAC helpers in `/src/lib/serverRbac.ts` (`isCallerApprovedStatus`, `authorizeRoleAndBranch`, `authorizeDepartmentAccess`, `authorizeCommunicationDispatch`, `authorizeProfilePhotoMutation`) and enforced them across:
     - **Token Signing & Email Delivery**: `POST /api/tokens/sign`, `POST /api/email/verify-connection`, `POST /api/email/send-test`, `POST /api/email/send-campaign`, `POST /api/email/process-queue` (when invoked via Firebase ID token rather than `CRON_SECRET`), `POST /api/emails/send-department`.
     - **QR Registration & Member/Department Sync**: `POST /api/admin/qr/sync-branch`, `POST /api/admin/qr/batches`, `PATCH /api/admin/qr/batches/:token/close`, `GET /api/admin/qr/submissions`, `POST /api/admin/qr/submissions/:submissionId/status` (with SQL lookup via `getQrSubmissionByIdSql` in `/src/db/qrAndEmails.ts` before status mutation), `POST /api/admin/members/sync`, `POST /api/admin/departments/sync-membership`, `POST /api/admin/departments/attendance-records`, `POST /api/admin/members/mark-present`, `POST /api/admin/department-emails/sync`.
     - **Communications & Scheduled Jobs**: `GET /api/communications/jobs`, `POST /api/communications/dispatch`, `handleDepartmentEmailCron`, `handleAttendanceAutomationCron`, `GET /api/birthdays/logs`, `POST /api/birthdays/run`.
     - **ImageKit Failure Telemetry**: `POST /api/imagekit/record-failure` now enforces `authorizeProfilePhotoMutation` (owner or approved leadership within assigned branch).

2. **Firestore Security Rules Alignment for Profile Photo Cleanup (`/src/services/profilePhotoService.ts`)**
   - **Vulnerability / Bug Found**: `hasRemainingPhotoReference` queried the entire `/users` collection (`getDocs(collection(db, 'users'))`) and `/members` without `branchId` scoping. Because `firestore.rules` restricts `/users` list queries to `isSuperAdmin()` and requires branch-scoped queries for non-HQ accounts, non-HQ users/secretaries suffered silent permission denials and orphaned ImageKit assets on photo replacement/removal.
   - **Fix Applied**: Scoped member photo reference lookups by `where('branchId', '==', branchId)` (when known) and removed the disallowed `/users` collection `list` scan for non-HQ accounts, preserving least-privilege Firestore rules.

3. **Duplicate Visitor-to-Member Conversion Guard (`/src/services/phase3Service.ts`)**
   - **Bug Found**: `convertVisitorToMember` could re-create duplicate member records if invoked twice on an already-converted visitor.
   - **Fix Applied**: Added an explicit server/service guard checking `visitor.status === 'converted' || Boolean(visitor.convertedMemberId)` before creating a member document or committing updates.

4. **Frontend UI Access Gate & Duplicate Sync Cleanup (`/src/components/layout/AppShell.tsx`, `/src/components/departments/DepartmentEmailSchedulerView.tsx`, `/src/services/registrationService.ts`)**
   - Gated `"Users & Permissions"` in `AppShell.tsx` quick actions behind `canManageUsers(profile)` so non-HQ users are not presented with an unauthorized shortcut.
   - Removed duplicate `syncScheduledEmailToSql` invocation after `createScheduledEmail` in `DepartmentEmailSchedulerView.tsx`.
   - Passed `branchId` and `departmentId` in `dispatchDepartmentEmailNow` and `triggerDueDepartmentEmailsCron` so client calls match strict server-side authorization scopes.

5. **Client Bundle & Transitive Dependency Audit (`/package.json`, `/server.ts`)**
   - Migrated ImageKit server integration from legacy `imagekit@6.0.0` to official `@imagekit/nodejs@^7.15.0` and moved `drizzle-kit` into `devDependencies`. `bun audit` confirms the `uuid@8.3.2` vulnerability is eliminated (the sole remaining advisory is dev-only CLI `drizzle-kit > esbuild@0.18.20`, not bundled in client/server runtime).
   - Built production bundle (`npm run build`) and scanned `dist/assets/*.js`: zero server-side secret values (`BREVO_API_KEY`, `IMAGEKIT_PRIVATE_KEY`, `DATABASE_URL`, `AUTH_SECRET`, `CRON_SECRET`, `EMAIL_WEBHOOK_SECRET`, `FCM_SERVICE_ACCOUNT_JSON`) are present in client assets.

6. **Departmental Monthly Reports, Worker Commitment Evaluation, 7-Stage Pipeline & Follow-Up Logs (`/server.ts`, `/src/db/growthAndRetention.ts`, `/src/lib/growthPipelineUtils.ts`)**
   - Implemented authenticated, role- and branch-isolated PostgreSQL endpoints: `GET/POST /api/departments/reports`, `GET /api/members/growth`, `PUT /api/members/:memberId/growth`, `GET /api/members/followup-logs`, and `POST /api/members/:memberId/followup-logs`.
   - Enforced server-side `titheCommitmentStatus` privacy masking (visible only to `super_admin`, `branch_pastor`, `financial_secretary`; editable only by `super_admin` and `branch_pastor`), branch ownership checks (`getMemberBranchInSql`), and pastoral review restriction (`REVIEWED` / `reviewRemarks` restricted to `super_admin`, `branch_pastor`, `general_secretary`).
   - Wired UI workspaces (`DepartmentReportsPanel`, `SpiritualGrowthWorkspace`, `MemberGrowthDrawerModal`) into `DepartmentsView.tsx` and `MembersView.tsx` with role-aware tabs, actions, and formula-safe CSV exports.

---

## PoC Verification

### 1. Automated Unit, Rule Lint & Build Verification
- **Unit & HTTP Integration Tests**: `npx --yes tsx --test src/lib/*.test.ts` — **109 passed, 0 failed** across all suites, including `growthPipelineUtils.test.ts`, `apiRoutes.test.ts`, and `serverRbac.test.ts`.
- **Firestore Rules ESLint**: `npx eslint firestore.rules` — **0 errors, 0 warnings**.
- **TypeScript & Production Build**: `tsc --noEmit` (`lint_applet`), `compile_applet`, and `npm run build` all **passed cleanly**.

### 2. Unauthenticated Endpoint Isolation Probes (Live Express Server on Port 3000)
Every protected administrative, cron, email, QR admin, communications, growth, reports, follow-up, and ImageKit endpoint fails closed with `HTTP 401` when unauthenticated:
- `GET /api/departments/reports` → `HTTP 401`
- `POST /api/departments/reports` → `HTTP 401`
- `GET /api/members/growth` → `HTTP 401`
- `PUT /api/members/m1/growth` → `HTTP 401`
- `GET /api/members/followup-logs` → `HTTP 401`
- `POST /api/members/m1/followup-logs` → `HTTP 401`
- `POST /api/imagekit/auth` → `HTTP 401`
- `POST /api/imagekit/verify-upload`, `POST /api/imagekit/record-failure`, `POST /api/imagekit/delete`, `GET /api/imagekit/usage` → `HTTP 401`
- `POST /api/tokens/sign`, `POST /api/email/*`, `GET/POST/PATCH /api/admin/*`, `GET/POST /api/communications/*`, `POST /api/cron/*`, `GET/POST /api/birthdays/*` → `HTTP 401`

### 3. Public & Token-Verified Endpoints + Headless Browser Verification (Playwright Chromium)
- `GET /api/email/status` → `HTTP 200` (Brevo Free Plan 300/day configured for `gracelovechapelghana@gmail.com`).
- `GET /api/calendar/ics` → `HTTP 200` (Valid `text/calendar` `.ics` payload).
- `POST /api/tokens/verify` (`forged.signature`) → `HTTP 401`.
- `GET /api/public/register/single?branch=GLC-DUS` → `HTTP 200` (`Duase Branch` + 8 departments loaded from PostgreSQL).
- **Playwright Desktop (`1440x900`) and Mobile (`390x844`) Checks**:
  - `/` (Sign-in screen, `1440x900`): Rendered cleanly with zero console errors or warnings.
  - `/register/single?branch=GLC-DUS` (`390x844`): Rendered responsive self-registration modal with live branch departments and zero console errors or warnings.

### 4. Execution Boundaries (Headless Test Environment)
- Interactive Google OAuth sign-in against live Firebase Authentication requires user-interactive OAuth completion in a real browser session, so authenticated UI click-through inside `Members -> Spiritual Pipeline & Workers` and `Departments -> Monthly Reports` could not be executed automatically in headless Chromium; all underlying business logic, role masking, API fail-closed enforcement, TypeScript compilation, and production bundling were verified.
