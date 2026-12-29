# GraceLove Chapel ChMS — Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: No collection or document is readable or writable unless explicitly matched and authorized.
2. **Email Verification Mandate**: Privileged operations and bootstrapped Super Admin checks MUST require `request.auth.token.email_verified == true`.
3. **No Self-Assigned Roles**: On `users/{userId}` creation, non-bootstrapped users can ONLY create their own profile with `role: 'general_member'`, `accountStatus: 'pending'`, empty `branchIds: []`, and all mutation permissions `false`. Users cannot modify their own `role`, `accountStatus`, `branchIds`, or permission flags.
4. **Bootstrapped Super Administrator**: `dennisarhinful04@gmail.com` (with `email_verified == true`) is the sole bootstrapped Super Admin email and can initialize `churches/gracelove-chapel`, `branches/duase`, and `branches/knust`.
5. **Organization & Branch Integrity**:
   - Every branch MUST belong to an existing `churchId` (`exists(/databases/$(database)/documents/churches/$(incoming().churchId))`) or be created atomically alongside initialization (`existsAfter`).
   - Branches cannot be permanently deleted (`allow delete: if false;`) to preserve historical financial and membership records. They may only be deactivated or archived.
   - Branch codes must match `^[A-Z0-9\-]+$` and be 2–24 chars.
6. **Branch Isolation**:
   - Headquarters roles (`super_admin`, `head_office_admin`, `general_overseer`) with `accountStatus == 'active'` may read all branches.
   - Branch-scoped active users may ONLY read branches listed in their own `users/{uid}.branchIds` array.
   - `allow list` rules strictly enforce `resource.data` boundaries—never trusting client-side filtering alone.
7. **Immutable Audit Logs**: `auditLogs` are append-only (`allow update, delete: if false;`), require `actorUid == request.auth.uid`, `actorEmail == request.auth.token.email`, and `createdAt == request.time`.
8. **Temporal Integrity**: `createdAt` and `updatedAt` MUST match `request.time`. `createdAt` and `createdBy` / `churchId` / `branchId` / `uid` are immutable on update.
9. **Path ID Poisoning Guard**: Every single-doc path variable uses `isValidId(id)` (`<= 128` chars, `^[a-zA-Z0-9_\-]+$`).
10. **Ghana Data Protection Act, 2012 (Act 843)**: User PII (`email`, `displayName`, `photoURL`) is isolated so regular users can only read their own `users/{uid}` document; only active HQ admins can list/read all user profiles.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unverified Admin Email Spoof**: `{ auth: { email: "dennisarhinful04@gmail.com", email_verified: false } }` reading `/users`.
2. **Self-Role Escalation on Create**: Non-admin user creating `/users/{uid}` with `role: "super_admin"` or `accountStatus: "active"`.
3. **Self-Permission Escalation on Update**: Regular user updating `/users/{uid}` with `branchIds: ["duase", "knust"]` or `canApprove: true`.
4. **Shadow Field Injection (Branch Create)**: Admin creating `/branches/test` with extra field `isVerified: true`.
5. **Cross-Branch Unauthorized Read**: `branch_admin` assigned only to `["duase"]` attempting `get /branches/knust`.
6. **Branch Hard Delete Attempt**: Even Super Admin attempting `delete /branches/duase`.
7. **ID Poisoning Attack**: Creating `/branches/` with document ID `a`.repeat(200) or `"bad/id$name"`.
8. **Fake Timestamp Injection**: Creating `/branches/accra` with `createdAt: "2020-01-01T00:00:00Z"` instead of `serverTimestamp()`.
9. **Immutable Field Overwrite**: Updating `/branches/duase` to change `createdBy` or `churchId` or `branchId`.
10. **Audit Log Forgery**: Creating `/auditLogs/log1` with `actorUid` set to another user's UID.
11. **Audit Log Tampering**: Even Super Admin attempting `update` or `delete` on `/auditLogs/log1`.
12. **PII Blanket Read**: Non-admin authenticated user executing `list /users` or `get /users/anotherUid`.
