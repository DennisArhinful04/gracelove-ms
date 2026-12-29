# Security Summary

**Reviewed Files**: 26
**Issues Resolved**: 5

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Dynamic URL & Email Validation | `firestore.rules` | 37–170 | URL and email fields were constrained by length in Firestore rules, allowing a direct API write to store unsafe URL schemes (such as `javascript:` or `data:`). | Medium | Fixed | Added server-side `isSafeOptionalUrl` (allowing only empty, `http://`, `https://`, or `/assets/`) and `isValidOptionalEmail` helpers across church, branch, and user profile validators. |
| Branch Admin Audit Log Scope | `firestore.rules` | 370–378 | A branch administrator could write an audit log entry under their assigned branch using a headquarters-level action type or target. | High | Fixed | Restricted branch-level audit log creation strictly to `action == 'branch_updated'`, `targetType == 'branch'`, and `targetId == incoming().branchId`. |
| Reserved Branch Identifier | `firestore.rules` | 253–257 | A branch document could be created with the ID `headquarters` or spoof `isInitialBranch: true` on non-initial branches. | Low | Fixed | Explicitly blocked `branchId == 'headquarters'` and restricted `isInitialBranch: true` strictly to `duase` and `knust`. |
| CSV Export Formula Handling | `src/lib/utils.ts` | 40–49 | Exported CSV cells beginning with `=`, `+`, `-`, `@`, tab, or carriage return were written raw and could execute as spreadsheet formulas when opened in Excel or Google Sheets. | Medium | Fixed | Prefixed cells beginning with formula-trigger characters with a single quote (`'`) before RFC-4180 quoting. |
| Cloud Functions & File Storage Readiness | Project-wide | — | Direct Cloud Functions, Phase 4 financial ledger mutations, and Firebase Storage uploads are not yet active in Phases 1–2. | Informational | Needs Follow-Up | Reserved collections (`transactions`, `pledges`, `budgets`, `members`, etc.) remain completely denied in `firestore.rules`, and no direct file uploads or payment claims are exposed until Phases 3–4. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Firebase Authentication | `src/lib/firebase.ts`, `firestore.rules` | Uses Google Sign-In (`signInWithPopup`) and requires `email_verified == true` for every privileged read and write. New accounts default to `general_member` / `pending` with zero branch access. |
| Cross-Branch Isolation | `firestore.rules` | Both `get` and `list` rules on `branches` and `auditLogs` verify headquarters role or membership in the user's own `branchIds` server-side—never delegating filtering to the browser. |
| Role Escalation Guard | `firestore.rules`, `src/lib/rbac.ts` | Users cannot modify their own `role`, `accountStatus`, `branchIds`, or permission flags on create or update; headquarters roles are verified against the user's database record. |
| Immutable Records | `firestore.rules` | Branches cannot be permanently deleted (`allow delete: if false`), and audit logs are strictly append-only (`allow update, delete: if false`). |
| Financial Controls | `firestore.rules` | `transactions`, `pledges`, and `budgets` are locked (`allow read, write: if false`) until Phase 4 launches with approval workflows and server-side validation. |
| Secret & Dependency Hygiene | `package.json`, `bun.lock` | No private API keys or admin credentials appear in frontend code; `bun audit` checked 482 packages with 0 vulnerabilities. |

## PoC Verification

### 1. Unsafe URL Injection via Direct Firestore Write

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing server-side URL scheme check |
| Impact | Medium |
| Affected File | `firestore.rules:37-170` |
| Test Scenario | Direct Firestore write to `/branches/duase` with `logoUrl: "javascript:alert(1)"` or `"data:image/svg+xml,<svg/>"` bypassing the browser form. |

#### How It Was Fixed
Added `isSafeOptionalUrl()` inside `firestore.rules` and applied it to `website`, `logoUrl`, and `photoURL`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Direct client SDK write submits `logoUrl: "javascript:alert(1)"` | Reaches `match /branches/{branchId}` |
| 2 | `isValidBranch(incoming())` calls `isSafeOptionalUrl(data, 'logoUrl', 500)` | Regex `^https?://.+` and `^/assets/.+` both return `false` |
| 3 | Firestore rejects the write | **Handled Safely (`PERMISSION_DENIED`)** |

#### Conclusion
**Fix Verified** - Unsafe URL schemes are rejected by Firestore even when client-side validation is bypassed.

---

### 2. Branch Admin Forging Headquarters Audit Entries

#### Summary
| Field | Value |
|---|---|
| Issue Type | Over-broad audit log write scope for branch administrators |
| Impact | High |
| Affected File | `firestore.rules:370-378` |
| Test Scenario | Active `branch_admin` assigned only to `['duase']` attempts to create an audit log in `branchId: 'duase'` with `action: 'user_access_updated'`, `targetType: 'user'`, `targetId: 'other-uid'`. |

#### How It Was Fixed
Tightened the Tier 2 branch-admin branch in `match /auditLogs/{logId}` `allow create` so it only accepts `action == 'branch_updated'`, `targetType == 'branch'`, and `targetId == incoming().branchId`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Branch admin sends forged audit log document | Reaches `match /auditLogs/{logId}` `allow create` |
| 2 | `isHQAdmin()` evaluates `false`; falls through to Tier 2 check | `action == 'branch_updated'` and `targetType == 'branch'` return `false` |
| 3 | Firestore rejects the write | **Handled Safely (`PERMISSION_DENIED`)** |

#### Conclusion
**Fix Verified** - Branch administrators can only record legitimate update events targeting their own assigned branch.

---

### 3. Spreadsheet Formula Injection in Branch CSV Export

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unescaped spreadsheet formula prefix in CSV export |
| Impact | Medium |
| Affected File | `src/lib/utils.ts:40-49` |
| Test Scenario | Exporting a branch row containing `=CMD|' /C calc'!A0` or `@SUM(A1:A2)` inside the branch notes or location field. |

#### How It Was Fixed
Updated `escapeCsvCell()` to prefix any cell beginning with `=`, `+`, `-`, `@`, tab, or carriage return with a single quote (`'`) prior to CSV quoting.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Export passes `=CMD\|' /C calc'!A0` to `escapeCsvCell()` | Matches `/^[=+\-@\t\r]/` |
| 2 | Cell is rewritten to `'=CMD\|' /C calc'!A0` | Spreadsheet treats it as plain text |
| 3 | Verified by automated test in `src/lib/multiBranchAudit.test.ts` | **Handled Safely** |

#### Conclusion
**Fix Verified** - Exported CSV files safely neutralize formula prefixes before download.
