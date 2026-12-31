import type { RoleDefinition, UserRole } from '../types/chms';

export const CHURCH_ID = 'gracelove-chapel';
export const CHURCH_NAME = 'GraceLove Chapel';
export const CHURCH_TAGLINE = 'Reaping Souls for Christ';
export const OFFICIAL_LOGO_PATH = '/assets/aistudio/glc_logo_with_stroke_fbdd524a.png';
export const BOOTSTRAPPED_ADMIN_EMAIL = 'dennisarhinful04@gmail.com';

export const BRAND_COLORS = {
  green: '#06602B',
  greenHover: '#054E23',
  greenSoft: '#ECF4EF',
  gold: '#FEBF29',
  goldHover: '#E5AA1E',
  goldSoft: '#FFF8E3',
  white: '#FFFFFF',
  bg: '#F5F7F5',
  text: '#172B18',
  secondaryText: '#64748B',
  border: '#E2E8E2',
} as const;

export const INITIAL_BRANCH_SEEDS = [
  {
    branchId: 'duase',
    name: 'Duase Branch',
    code: 'GLC-DUS',
    isInitialBranch: true,
    isDefault: true,
  },
  {
    branchId: 'knust',
    name: 'KNUST Branch',
    code: 'GLC-KNS',
    isInitialBranch: true,
    isDefault: true,
  },
] as const;

export const ALL_BRANCHES_ID = 'all';

/**
 * Canonical 5 leadership roles for GraceLove Chapel ChMS.
 * Legacy role identifiers (head_office_admin, general_overseer, branch_admin,
 * treasurer, attendance_officer) are mapped cleanly to these 5 roles via normalizeUserRole.
 */
export const ROLE_DEFINITIONS: RoleDefinition[] = [
  {
    id: 'super_admin',
    label: 'Head Pastor (Global Admin)',
    scope: 'Headquarters',
    description:
      'Full access across all branches and all modules. Can create/manage branches and assign or revoke Branch Pastors.',
    defaultPermissions: {
      canView: true,
      canCreate: true,
      canEdit: true,
      canApprove: true,
      canExport: true,
      canArchive: true,
    },
  },
  {
    id: 'branch_pastor',
    label: 'Branch Pastor (Branch Admin)',
    scope: 'Branch',
    description:
      'Full access strictly scoped to their branch. Manages local departments, QR/manual member registration, communications, and local branch roles.',
    defaultPermissions: {
      canView: true,
      canCreate: true,
      canEdit: true,
      canApprove: true,
      canExport: true,
      canArchive: false,
    },
  },
  {
    id: 'financial_secretary',
    label: 'Financial Secretary',
    scope: 'Branch',
    description:
      'Scoped strictly to their branch. Read/write access to Financial Records (tithes, offerings, pledges, expenses, reports). No access to member pastoral details, communications, or departments.',
    defaultPermissions: {
      canView: true,
      canCreate: true,
      canEdit: true,
      canApprove: false,
      canExport: true,
      canArchive: false,
    },
  },
  {
    id: 'general_secretary',
    label: 'General Secretary',
    scope: 'Branch',
    description:
      'Scoped strictly to their branch. Manages the member directory, department rosters, attendance across all branch departments, and church-wide/department communications. No access to finances.',
    defaultPermissions: {
      canView: true,
      canCreate: true,
      canEdit: true,
      canApprove: false,
      canExport: true,
      canArchive: false,
    },
  },
  {
    id: 'department_head',
    label: 'Department Leader',
    scope: 'Branch',
    description:
      'Scoped strictly to their branch and assigned department(s). Views department members, records department attendance, and sends/schedules announcements and meeting reminders for their department.',
    defaultPermissions: {
      canView: true,
      canCreate: true,
      canEdit: true,
      canApprove: false,
      canExport: false,
      canArchive: false,
    },
  },
];

export const PENDING_MEMBER_ROLE_DEFINITION: RoleDefinition = {
  id: 'general_member',
  label: 'Unassigned / Revoked (No Admin Access)',
  scope: 'Member',
  description: 'Signed-in account without an active leadership role assignment.',
  defaultPermissions: {
    canView: false,
    canCreate: false,
    canEdit: false,
    canApprove: false,
    canExport: false,
    canArchive: false,
  },
};

export const ROLE_MAP: Record<UserRole, RoleDefinition> = {
  ...(ROLE_DEFINITIONS.reduce((acc, item) => {
    acc[item.id] = item;
    return acc;
  }, {} as Record<UserRole, RoleDefinition>)),
  general_member: PENDING_MEMBER_ROLE_DEFINITION,
};

export interface UpcomingModuleMeta {
  id: string;
  title: string;
  phase: string;
  description: string;
  collections: string[];
  plannedCapabilities: string[];
}

// All Phase 1–5 ChMS modules are now live and connected to Cloud Firestore.
export const UPCOMING_MODULES: UpcomingModuleMeta[] = [];
