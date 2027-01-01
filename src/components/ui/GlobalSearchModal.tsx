import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Building2,
  Calendar,
  ClipboardCheck,
  Coins,
  Compass,
  FileBarChart2,
  HandCoins,
  History,
  KeyRound,
  LayoutDashboard,
  Megaphone,
  Receipt,
  Search,
  Settings,
  TrendingDown,
  TrendingUp,
  UserPlus,
  Users,
  UsersRound,
  Wallet,
  X,
} from 'lucide-react';
import { UPCOMING_MODULES } from '../../lib/constants';
import { formatTimestamp } from '../../lib/utils';
import type { AuditLog, Branch, ModuleId } from '../../types/chms';
import { GLC_EASE } from './MotionPrimitives';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  branches: Branch[];
  auditLogs: AuditLog[];
  onNavigateModule: (moduleId: ModuleId) => void;
  onSelectBranchAndView: (branchId: string) => void;
}

const CORE_ROUTES: Array<{ id: ModuleId; label: string; group: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard Overview', group: 'Overview', icon: LayoutDashboard },
  { id: 'members', label: 'Members Directory', group: 'Church Management', icon: UsersRound },
  { id: 'spiritual-pipeline', label: 'Spiritual Development Pipeline', group: 'Church Management', icon: Compass },
  { id: 'visitors', label: 'Visitors & Follow-Ups', group: 'Church Management', icon: UserPlus },
  { id: 'departments', label: 'Departments & Ministries', group: 'Church Management', icon: Building2 },
  { id: 'attendance', label: 'Service Attendance', group: 'Church Management', icon: ClipboardCheck },
  { id: 'events', label: 'Events & Programmes', group: 'Church Management', icon: Calendar },
  { id: 'announcements', label: 'Announcements & Notices', group: 'Church Management', icon: Megaphone },
  { id: 'finance', label: 'Financial Overview (GH₵)', group: 'Finance', icon: Wallet },
  { id: 'finance-income', label: 'Income Ledger', group: 'Finance', icon: TrendingUp },
  { id: 'finance-expenditure', label: 'Expenditure Ledger', group: 'Finance', icon: TrendingDown },
  { id: 'finance-tithes', label: 'Tithes & Offerings', group: 'Finance', icon: Coins },
  { id: 'finance-pledges', label: 'Pledges & Campaigns', group: 'Finance', icon: HandCoins },
  { id: 'finance-reports', label: 'Budgets & Financial Reports', group: 'Finance', icon: Receipt },
  { id: 'branches', label: 'Branch Directory & Comparison', group: 'Administration', icon: Building2 },
  { id: 'admin-access', label: 'Admin Access', group: 'Quick Access', icon: KeyRound },
  { id: 'users', label: 'Users & Permissions', group: 'Administration', icon: Users },
  { id: 'reports', label: 'Executive Reporting Centre', group: 'Administration', icon: FileBarChart2 },
  { id: 'audit', label: 'Administrative Audit Log', group: 'Administration', icon: History },
  { id: 'settings', label: 'Organization & Brand Settings', group: 'Administration', icon: Settings },
];

export function GlobalSearchModal({
  open,
  onClose,
  branches,
  auditLogs,
  onNavigateModule,
  onSelectBranchAndView,
}: GlobalSearchModalProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const onCloseRef = useRef(onClose);
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const timer = setTimeout(() => inputRef.current?.focus(), 40);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const q = query.trim().toLowerCase();

  const matchingRoutes = useMemo(() => {
    const all = [
      ...CORE_ROUTES,
      ...UPCOMING_MODULES.map((m) => ({
        id: m.id as ModuleId,
        label: m.title,
        group: `${m.phase} (Planned)`,
        icon: LayoutDashboard,
      })),
    ];
    if (!q) return all.slice(0, 5);
    return all.filter(
      (r) => r.label.toLowerCase().includes(q) || r.group.toLowerCase().includes(q)
    );
  }, [q]);

  const matchingBranches = useMemo(() => {
    if (!q) return branches.slice(0, 4);
    return branches.filter((b) =>
      [b.name, b.code, b.location || '', b.pastorName || ''].join(' ').toLowerCase().includes(q)
    );
  }, [branches, q]);

  const matchingLogs = useMemo(() => {
    if (!q) return [];
    return auditLogs
      .filter((l) =>
        [l.summary, l.actorName || '', l.actorEmail, l.action].join(' ').toLowerCase().includes(q)
      )
      .slice(0, 4);
  }, [auditLogs, q]);

  const totalMatches = matchingRoutes.length + matchingBranches.length + matchingLogs.length;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="search-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReduced ? 0 : 0.16, ease: GLC_EASE }}
          className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-[#172B18]/45 dark:bg-black/70 backdrop-blur-[3px] no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Global workspace search"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            key="search-panel"
            initial={prefersReduced ? false : { opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: prefersReduced ? 0 : 0.2, ease: GLC_EASE }}
            className="w-full max-w-xl bg-white dark:bg-[#101C15] rounded-2xl border border-[#E2E8E2] dark:border-[#20372A] overflow-hidden"
            style={{ boxShadow: 'var(--glc-shadow-modal)' }}
          >
            <div className="flex items-center gap-3 px-4 h-14 border-b border-[#E2E8E2] dark:border-[#20372A]">
              <Search className="h-4 w-4 text-[#06602B] dark:text-[#FEBF29] shrink-0" aria-hidden="true" />
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search branches, pages, or activity logs…"
                aria-label="Search GraceLove Chapel portal"
                className="flex-1 bg-transparent text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] dark:placeholder:text-[#789082] focus:outline-none"
              />
              <button
                type="button"
                onClick={onClose}
                aria-label="Close search"
                className="h-8 w-8 rounded-lg flex items-center justify-center text-[#64748B] dark:text-[#9BB0A3] hover:bg-[#F5F7F5] dark:hover:bg-[#182B20] hover:text-[#172B18] dark:hover:text-[#EFF6F1] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[58vh] overflow-y-auto p-2 space-y-3">
              {totalMatches === 0 ? (
                <div className="py-10 text-center">
                  <p className="text-sm font-medium text-[#172B18] dark:text-[#EFF6F1]">No matching results</p>
                  <p className="mt-1 text-xs text-[#64748B] dark:text-[#9BB0A3]">
                    Try searching for “Duase”, “KNUST”, “Branches”, or “Settings”.
                  </p>
                </div>
              ) : (
                <>
                  {matchingBranches.length > 0 && (
                    <div>
                      <p className="px-3 py-1.5 text-[11px] font-semibold text-[#64748B] dark:text-[#9BB0A3]">
                        Branches
                      </p>
                      <div className="space-y-0.5">
                        {matchingBranches.map((branch) => (
                          <button
                            key={branch.branchId}
                            type="button"
                            onClick={() => {
                              onSelectBranchAndView(branch.branchId);
                              onClose();
                            }}
                            className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-left hover:bg-[#ECF4EF] dark:hover:bg-[#183022] transition-colors cursor-pointer group"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="h-8 w-8 rounded-lg bg-[#ECF4EF] dark:bg-[#06602B]/35 text-[#06602B] dark:text-[#FEBF29] font-semibold text-xs flex items-center justify-center shrink-0">
                                {branch.name.slice(0, 2).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-[#172B18] dark:text-[#EFF6F1] truncate">
                                  {branch.name}
                                </p>
                                <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] truncate tabular-nums">
                                  {branch.code} · {branch.location || 'Location pending'}
                                </p>
                              </div>
                            </div>
                            <ArrowRight className="h-4 w-4 text-[#64748B] dark:text-[#9BB0A3] opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {matchingRoutes.length > 0 && (
                    <div>
                      <p className="px-3 py-1.5 text-[11px] font-semibold text-[#64748B] dark:text-[#9BB0A3]">
                        Navigation
                      </p>
                      <div className="space-y-0.5">
                        {matchingRoutes.map((route) => {
                          const Icon = route.icon;
                          return (
                            <button
                              key={route.id}
                              type="button"
                              onClick={() => {
                                onNavigateModule(route.id);
                                onClose();
                              }}
                              className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-left hover:bg-[#F5F7F5] dark:hover:bg-[#15241B] transition-colors cursor-pointer group"
                            >
                              <span className="flex items-center gap-3 min-w-0">
                                <Icon className="h-4 w-4 text-[#06602B] dark:text-[#5EE094] shrink-0" />
                                <span className="text-sm text-[#172B18] dark:text-[#EFF6F1] truncate">
                                  {route.label}
                                </span>
                              </span>
                              <span className="text-[11px] text-[#64748B] dark:text-[#9BB0A3] shrink-0">
                                {route.group}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {matchingLogs.length > 0 && (
                    <div>
                      <p className="px-3 py-1.5 text-[11px] font-semibold text-[#64748B] dark:text-[#9BB0A3]">
                        Audit Activity
                      </p>
                      <div className="space-y-0.5">
                        {matchingLogs.map((log) => (
                          <button
                            key={log.id}
                            type="button"
                            onClick={() => {
                              onNavigateModule('audit');
                              onClose();
                            }}
                            className="w-full flex items-start justify-between gap-3 px-3 py-2 rounded-lg text-left hover:bg-[#F5F7F5] dark:hover:bg-[#15241B] transition-colors cursor-pointer"
                          >
                            <div className="min-w-0">
                              <p className="text-sm text-[#172B18] dark:text-[#EFF6F1] truncate">{log.summary}</p>
                              <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
                                {log.actorName || log.actorEmail} · {formatTimestamp(log.createdAt)}
                              </p>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="px-4 py-2.5 border-t border-[#E2E8E2] dark:border-[#20372A] bg-[#F9FAF9] dark:bg-[#15241B] flex items-center justify-between text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
              <span>GraceLove Chapel Quick Jump</span>
              <span>Press Esc to close</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
