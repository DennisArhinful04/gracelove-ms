import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, Terminal } from 'lucide-react';
import { isSuperAdmin } from '../../lib/rbac';
import type { UserProfile } from '../../types/chms';

interface TechnicalDetailsAccordionProps {
  profile: UserProfile | null | undefined;
  title?: string;
  subtitle?: string;
  children: ReactNode;
}

/**
 * Secondary collapsed-by-default drawer strictly for `super_admin`.
 * Renders nothing for all other roles.
 */
export function TechnicalDetailsAccordion({
  profile,
  title = 'Technical / Automation Details',
  subtitle = 'Super Administrator diagnostics, cron endpoints, and environment references',
  children,
}: TechnicalDetailsAccordionProps) {
  const [open, setOpen] = useState(false);

  if (!isSuperAdmin(profile)) {
    return null;
  }

  return (
    <div className="rounded-2xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#FBFCFB] dark:bg-[#15241B] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F5F7F5] dark:hover:bg-[#192D21] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Terminal className="h-4 w-4 text-[#06602B] dark:text-[#FEBF29] shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1]">{title}</p>
            <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3] truncate">{subtitle}</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3] shrink-0">
          {open ? (
            <>
              <span>Hide</span>
              <ChevronDown className="h-4 w-4" />
            </>
          ) : (
            <>
              <span>Show</span>
              <ChevronRight className="h-4 w-4" />
            </>
          )}
        </span>
      </button>

      {open && (
        <div className="px-5 py-4 border-t border-[#E2E8E2] dark:border-[#20372A] bg-white dark:bg-[#101C15] space-y-4">
          {children}
        </div>
      )}
    </div>
  );
}
