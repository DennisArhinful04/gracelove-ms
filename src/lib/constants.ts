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
  },
  {
    branchId: 'knust',
    name: 'KNUST Branch',
    code: 'GLC-KNS',
    isInitialBranch: true,
  },
] as const;

export const ALL_BRANCHES_ID = 'all';

export const ROLE_DEFINITIONS: RoleDefinition[] = [
  {
    id: 'super_admin',
    label: 'Head Pastor (Global Admin)',
    scope: 'Headquarters',
    description: 'Full read/write visibility across all branches and modules, including creating branches and assigning Branch Pastors.',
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
    id: 'head_office_admin',
    label: 'Head Office Administrator',
    scope: 'Headquarters',
    description: 'Central administration across all branches including branch registration and user setup.',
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
    id: 'general_overseer',
    label: 'General Overseer',
    scope: 'Headquarters',
    description: 'Consolidated oversight and read-only executive reporting across every branch.',
    defaultPermissions: {
      canView: true,
      canCreate: false,
      canEdit: false,
      canApprove: true,
      canExport: true,
      canArchive: false,
    },
  },
  {
    id: 'branch_pastor',
    label: 'Branch Pastor (Branch Admin)',
    scope: 'Branch',
    description: 'Full access strictly scoped to their branch. Can manage departments, launch QR sessions, and assign local branch roles.',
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
    id: 'branch_admin',
    label: 'Branch Administrator',
    scope: 'Branch',
    description: 'Day-to-day operational administration strictly within assigned branch or branches.',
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
    id: 'financial_secretary',
    label: 'Financial Secretary',
    scope: 'Branch',
    description: 'Branch-scoped read/write access to Financial Records (tithes, offerings, pledges, expenses). Blocked from pastoral notes & departments.',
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
    id: 'treasurer',
    label: 'Treasurer',
    scope: 'Branch',
    description: 'Financial recording and reporting in Ghana Cedi (GH₵) for assigned branches.',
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
    description: 'Full branch access to members, QR registration, department rosters, attendance, and meeting email scheduling. Blocked from finances.',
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
    description: 'Scoped to assigned branch and department(s). View roster, record department attendance, and send department meeting reminders.',
    defaultPermissions: {
      canView: true,
      canCreate: true,
      canEdit: true,
      canApprove: false,
      canExport: false,
      canArchive: false,
    },
  },
  {
    id: 'attendance_officer',
    label: 'Attendance Officer',
    scope: 'Branch',
    description: 'Records service attendance and visitor check-ins for assigned branches.',
    defaultPermissions: {
      canView: true,
      canCreate: true,
      canEdit: false,
      canApprove: false,
      canExport: false,
      canArchive: false,
    },
  },
  {
    id: 'general_member',
    label: 'General Member',
    scope: 'Member',
    description: 'Basic authenticated member account awaiting branch role assignment.',
    defaultPermissions: {
      canView: false,
      canCreate: false,
      canEdit: false,
      canApprove: false,
      canExport: false,
      canArchive: false,
    },
  },
];

export const ROLE_MAP: Record<UserRole, RoleDefinition> = ROLE_DEFINITIONS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<UserRole, RoleDefinition>
);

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
