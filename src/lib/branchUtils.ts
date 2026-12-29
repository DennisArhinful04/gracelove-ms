import type { Branch, BranchStatus } from '../types/chms';

/**
 * Generates a clean Firestore-safe document ID slug from a branch name.
 */
export function slugifyBranchId(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/\bbranch\b/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'branch';
}

/**
 * Produces a unique branchId that does not collide with existing IDs.
 */
export function createUniqueBranchId(name: string, existingIds: string[]): string {
  const base = slugifyBranchId(name);
  const set = new Set(existingIds.map((id) => id.toLowerCase()));
  if (!set.has(base)) return base;
  let counter = 2;
  while (set.has(`${base}-${counter}`)) {
    counter += 1;
  }
  return `${base}-${counter}`;
}

/**
 * Auto-generates an uppercase GraceLove Chapel branch code (e.g., "Accra Central" -> "GLC-ACC").
 * Avoids collisions against existing codes.
 */
export function generateBranchCode(name: string, existingCodes: string[]): string {
  const words = name
    .toUpperCase()
    .replace(/\bBRANCH\b/g, '')
    .replace(/[^A-Z0-9\s]/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  let stem = 'BRN';
  if (words.length === 1) {
    const consonants = words[0].replace(/[AEIOU]/g, '');
    stem = (words[0].length <= 4 ? words[0] : (consonants.length >= 3 ? consonants.slice(0, 3) : words[0].slice(0, 3)));
  } else if (words.length >= 2) {
    stem = `${words[0].slice(0, 2)}${words[1].slice(0, 1)}`;
  }

  stem = stem.slice(0, 4) || 'BRN';
  const base = `GLC-${stem}`;
  const codeSet = new Set(existingCodes.map((c) => c.toUpperCase().trim()));
  if (!codeSet.has(base)) return base;

  let suffix = 2;
  while (codeSet.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
}

export function filterBranches(
  branches: Branch[],
  searchQuery: string,
  statusFilter: 'all' | BranchStatus
): Branch[] {
  const q = searchQuery.trim().toLowerCase();
  return branches.filter((branch) => {
    if (statusFilter !== 'all' && branch.status !== statusFilter) return false;
    if (!q) return true;
    const haystack = [
      branch.name,
      branch.code,
      branch.location || '',
      branch.pastorName || '',
      branch.adminName || '',
      branch.email || '',
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
}

export function findDuplicateBranch(
  branches: Branch[],
  candidateName: string,
  candidateCode: string,
  excludeBranchId?: string
): { field: 'name' | 'code'; existingName: string } | null {
  const normName = candidateName.trim().toLowerCase();
  const normCode = candidateCode.trim().toUpperCase();
  for (const b of branches) {
    if (excludeBranchId && b.branchId === excludeBranchId) continue;
    if (b.name.trim().toLowerCase() === normName) {
      return { field: 'name', existingName: b.name };
    }
    if (b.code.trim().toUpperCase() === normCode) {
      return { field: 'code', existingName: b.name };
    }
  }
  return null;
}

export interface BranchSummaryStats {
  total: number;
  active: number;
  inactive: number;
  archived: number;
  withPastorAssigned: number;
  withContactConfigured: number;
  initialCount: number;
  addedCount: number;
}

export function computeBranchSummary(branches: Branch[]): BranchSummaryStats {
  return branches.reduce<BranchSummaryStats>(
    (acc, branch) => {
      acc.total += 1;
      if (branch.status === 'active') acc.active += 1;
      else if (branch.status === 'inactive') acc.inactive += 1;
      else if (branch.status === 'archived') acc.archived += 1;
      if (branch.pastorName?.trim()) acc.withPastorAssigned += 1;
      if (branch.contactNumber?.trim() || branch.email?.trim()) acc.withContactConfigured += 1;
      if (branch.isInitialBranch) acc.initialCount += 1;
      else acc.addedCount += 1;
      return acc;
    },
    {
      total: 0,
      active: 0,
      inactive: 0,
      archived: 0,
      withPastorAssigned: 0,
      withContactConfigured: 0,
      initialCount: 0,
      addedCount: 0,
    }
  );
}

export function sortBranches(branches: Branch[]): Branch[] {
  const statusWeight: Record<BranchStatus, number> = {
    active: 0,
    inactive: 1,
    archived: 2,
  };
  return [...branches].sort((a, b) => {
    const sw = statusWeight[a.status] - statusWeight[b.status];
    if (sw !== 0) return sw;
    if (Boolean(a.isInitialBranch) !== Boolean(b.isInitialBranch)) {
      return a.isInitialBranch ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });
}
