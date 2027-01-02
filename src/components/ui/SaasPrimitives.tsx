import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, Download, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import {
  Area,
  AreaChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import { cn } from '../../lib/utils';
import type { SemicircleSegment, SparkPoint } from '../../lib/dashboardCharts';
import { AnimatedNumber } from './MotionPrimitives';

interface BreadcrumbItem {
  label: string;
  onClick?: () => void;
}

interface SaasPageHeaderProps {
  breadcrumbs: BreadcrumbItem[];
  title: string;
  description: string;
  actions?: ReactNode;
  className?: string;
}

/**
 * Screenshot-inspired page header rendered beneath the pill top navigation:
 * crisp breadcrumbs, bold title + concise description on the left, primary CTA on the right.
 */
export function SaasPageHeader({
  breadcrumbs,
  title,
  description,
  actions,
  className,
}: SaasPageHeaderProps) {
  return (
    <header className={cn('space-y-3', className)}>
      {breadcrumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-[#64748B] dark:text-[#9BB0A3]">
          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            return (
              <span key={`${crumb.label}-${idx}`} className="inline-flex items-center gap-1.5 min-w-0">
                {idx > 0 && <ChevronRight className="h-3.5 w-3.5 text-[#94A3B8] dark:text-[#6E8477] shrink-0" aria-hidden="true" />}
                {crumb.onClick && !isLast ? (
                  <button
                    type="button"
                    onClick={crumb.onClick}
                    className="hover:text-[#06602B] dark:hover:text-[#FEBF29] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {crumb.label}
                  </button>
                ) : (
                  <span
                    className={cn(
                      'truncate',
                      isLast ? 'font-medium text-[#172B18] dark:text-[#EFF6F1]' : 'text-[#64748B] dark:text-[#9BB0A3]'
                    )}
                  >
                    {crumb.label}
                  </span>
                )}
              </span>
            );
          })}
        </nav>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 mb-2" aria-hidden="true">
            <span className="h-1 w-7 rounded-full bg-[#06602B] dark:bg-[#199E4E]" />
            <span className="h-1 w-2.5 rounded-full bg-[#FEBF29]" />
          </div>
          <h1 className="text-[22px] sm:text-[26px] font-semibold tracking-[-0.025em] leading-tight text-[#172B18] dark:text-[#EFF6F1] break-words">
            {title}
          </h1>
          <p className="mt-1 text-sm text-[#64748B] dark:text-[#9BB0A3] max-w-2xl leading-relaxed">{description}</p>
        </div>

        {actions && <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 shrink-0">{actions}</div>}
      </div>
    </header>
  );
}

interface CollapsibleOverviewCardProps {
  title: string;
  filterSlot?: ReactNode;
  updatedLabel?: string;
  onExport?: () => void;
  exportLabel?: string;
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
}

/**
 * Airy collapsible Overview container matching the screenshot's rounded shell,
 * toolbar row (period/scope filter pill, updated timestamp, tinted Export button), and bento content.
 */
export function CollapsibleOverviewCard({
  title,
  filterSlot,
  updatedLabel,
  onExport,
  exportLabel = 'Export',
  defaultOpen = true,
  children,
  className,
}: CollapsibleOverviewCardProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section
      className={cn(
        'bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl shadow-[0_1px_3px_rgba(23,43,24,0.03)] overflow-hidden',
        className
      )}
    >
      <div className="px-4 sm:px-6 py-4 flex items-center justify-between gap-4 border-b border-[#F1F5F2] dark:border-[#20372A]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="h-2 w-2 rounded-full bg-[#FEBF29] ring-2 ring-[#06602B]/20 dark:ring-[#FEBF29]/25 shrink-0" aria-hidden="true" />
          <h2 className="text-[15px] font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate">{title}</h2>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={open ? `Collapse ${title}` : `Expand ${title}`}
          className="h-9 w-9 rounded-full flex items-center justify-center shrink-0 text-[#64748B] dark:text-[#9BB0A3] hover:bg-[#F5F7F5] dark:hover:bg-[#182B20] hover:text-[#172B18] dark:hover:text-[#EFF6F1] transition-colors cursor-pointer"
        >
          <ChevronDown
            className={cn('h-4 w-4 transition-transform duration-200', open && 'rotate-180')}
          />
        </button>
      </div>

      {open && (
        <div className="px-4 sm:px-6 pb-4 sm:pb-6 pt-3 sm:pt-4 space-y-4">
          {(filterSlot || updatedLabel || onExport) && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">{filterSlot}</div>
              <div className="flex flex-wrap items-center gap-2.5">
                {updatedLabel && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-[#64748B] dark:text-[#9BB0A3] whitespace-nowrap">
                    <RefreshCw className="h-3 w-3 text-[#94A3B8] dark:text-[#6E8477]" aria-hidden="true" />
                    {updatedLabel}
                  </span>
                )}
                {onExport && (
                  <button
                    type="button"
                    onClick={onExport}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#ECF4EF] dark:bg-[#06602B]/30 hover:bg-[#DFECE4] dark:hover:bg-[#06602B]/45 text-[#06602B] dark:text-[#5EE094] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    {exportLabel}
                  </button>
                )}
              </div>
            </div>
          )}

          {children}
        </div>
      )}
    </section>
  );
}

interface SparklineStatCardProps {
  kicker?: string;
  label: string;
  value: number;
  formatter?: (val: number) => string;
  deltaPct?: number | null;
  subtitle?: string;
  data: SparkPoint[];
  strokeColor?: string;
  fillId: string;
  reducedMotion?: boolean;
  onClick?: () => void;
}

/**
 * Clean inner statistic card featuring a bold tabular value, optional trend percentage,
 * and a subtle Recharts sparkline curve on the right.
 */
export function SparklineStatCard({
  kicker = 'Statistics',
  label,
  value,
  formatter,
  deltaPct,
  subtitle,
  data,
  strokeColor = '#06602B',
  fillId,
  reducedMotion = false,
  onClick,
}: SparklineStatCardProps) {
  const isPositive = typeof deltaPct === 'number' && deltaPct >= 0;

  const inner = (
    <>
      <div className="flex items-start justify-between gap-2 min-w-0">
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3]">{kicker}</p>
          <p className="mt-0.5 text-[13px] font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate">{label}</p>
        </div>
      </div>

      <div className="mt-3 flex items-end justify-between gap-2 sm:gap-2.5 2xl:gap-3 min-w-0">
        <div className="min-w-0 flex-1">
          <p className="text-[21px] sm:text-[23px] 2xl:text-[26px] font-bold tracking-[-0.03em] leading-none text-[#172B18] dark:text-[#EFF6F1] tabular-nums truncate">
            <AnimatedNumber value={value} formatter={formatter} />
          </p>

          <div className="mt-2 flex items-center gap-1.5 text-xs min-w-0">
            {typeof deltaPct === 'number' ? (
              <span
                className={cn(
                  'inline-flex items-center gap-0.5 font-semibold tabular-nums whitespace-nowrap',
                  isPositive ? 'text-[#06602B] dark:text-[#4ADE80]' : 'text-[#B91C1C] dark:text-[#FCA5A5]'
                )}
              >
                {isPositive ? '+' : ''}
                {deltaPct}%
                {isPositive ? (
                  <TrendingUp className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <TrendingDown className="h-3 w-3" aria-hidden="true" />
                )}
              </span>
            ) : subtitle ? (
              <span className="text-[#64748B] dark:text-[#9BB0A3] truncate">{subtitle}</span>
            ) : null}
          </div>
        </div>

        <div className="w-[72px] min-[380px]:w-[88px] xl:w-[68px] 2xl:w-[100px] h-[52px] shrink-0">
          <ResponsiveContainer width="100%" height={54}>
            <AreaChart data={data} margin={{ top: 4, right: 2, left: 2, bottom: 2 }}>
              <defs>
                <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={strokeColor} stopOpacity={0.28} />
                  <stop offset="95%" stopColor={strokeColor} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <Tooltip
                cursor={false}
                contentStyle={{
                  fontFamily: '"Plus Jakarta Sans", sans-serif',
                  fontSize: '11px',
                  borderRadius: '8px',
                  border: '1px solid var(--glc-border)',
                  backgroundColor: 'var(--glc-white)',
                  padding: '4px 8px',
                  color: 'var(--glc-text)',
                }}
                formatter={(v) => [
                  formatter ? formatter(Number(v)) : String(v),
                  label,
                ]}
              />
              <Area
                type="monotone"
                dataKey="value"
                stroke={strokeColor}
                strokeWidth={2}
                fillOpacity={1}
                fill={`url(#${fillId})`}
                dot={false}
                isAnimationActive={!reducedMotion}
                animationDuration={450}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </>
  );

  const baseClass =
    'w-full text-left bg-[#FBFCFB] dark:bg-[#15241B] hover:bg-white dark:hover:bg-[#192C21] border border-[#E2E8E2] dark:border-[#20372A] hover:border-[#FEBF29]/75 dark:hover:border-[#FEBF29]/60 rounded-xl p-4 sm:p-5 flex flex-col justify-between transition-colors';

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={cn(baseClass, 'cursor-pointer')}>
        {inner}
      </button>
    );
  }

  return <div className={baseClass}>{inner}</div>;
}

interface SemicircleBreakdownChartProps {
  title?: string;
  total: number;
  totalLabel: string;
  deltaPct?: number;
  comparisonLabel?: string;
  segments: SemicircleSegment[];
  reducedMotion?: boolean;
  emptyLabel?: string;
}

/**
 * Screenshot-inspired segmented semicircle donut chart rendered in GraceLove Chapel's
 * green and gold palette with a floating dark callout tooltip and dot-key legend.
 */
export function SemicircleBreakdownChart({
  title = 'Total',
  total,
  totalLabel,
  deltaPct,
  comparisonLabel,
  segments,
  reducedMotion = false,
  emptyLabel = 'No records available yet.',
}: SemicircleBreakdownChartProps) {
  const hasData = segments.some((s) => s.value > 0);
  const displaySegments = hasData
    ? segments
    : [{ name: 'No data', value: 1, color: '#274232' }];

  return (
    <div className="bg-[#FBFCFB] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A] rounded-xl p-4 sm:p-5 flex flex-col justify-between h-full">
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#E2E8E2] dark:border-[#20372A]">
        <div>
          <p className="text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3]">{title}</p>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-[-0.025em] text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
              <AnimatedNumber value={total} />
            </span>
            <span className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">{totalLabel}</span>
          </div>
        </div>

        {typeof deltaPct === 'number' && (
          <div className="text-right shrink-0">
            <span
              className={cn(
                'inline-flex items-center gap-1 text-xs font-semibold tabular-nums',
                deltaPct >= 0 ? 'text-[#06602B] dark:text-[#4ADE80]' : 'text-[#B91C1C] dark:text-[#FCA5A5]'
              )}
            >
              {deltaPct >= 0 ? '+' : ''}
              {deltaPct}%
              <span
                className={cn(
                  'inline-flex h-4 w-4 items-center justify-center rounded-full text-white',
                  deltaPct >= 0 ? 'bg-[#06602B]' : 'bg-[#B91C1C]'
                )}
              >
                {deltaPct >= 0 ? (
                  <TrendingUp className="h-2.5 w-2.5" aria-hidden="true" />
                ) : (
                  <TrendingDown className="h-2.5 w-2.5" aria-hidden="true" />
                )}
              </span>
            </span>
            {comparisonLabel && (
              <p className="mt-0.5 text-[10px] text-[#64748B] dark:text-[#9BB0A3]">{comparisonLabel}</p>
            )}
          </div>
        )}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-3 text-xs text-[#64748B] dark:text-[#9BB0A3]">
        {segments.map((seg) => (
          <span key={seg.name} className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span
              className="h-2.5 w-2.5 rounded-full shrink-0"
              style={{ backgroundColor: seg.color }}
              aria-hidden="true"
            />
            <span>{seg.name}</span>
          </span>
        ))}
      </div>

      {/* Semicircle Chart */}
      <div className="relative h-[168px] w-full mt-auto overflow-hidden">
        {!hasData ? (
          <div className="h-full flex items-center justify-center text-xs text-[#64748B] dark:text-[#9BB0A3]">
            {emptyLabel}
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={240}>
            <PieChart>
              <Pie
                data={displaySegments}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="66%"
                startAngle={180}
                endAngle={0}
                innerRadius={70}
                outerRadius={112}
                paddingAngle={2}
                strokeWidth={2}
                stroke="var(--glc-surface-subtle)"
                isAnimationActive={!reducedMotion}
                animationDuration={500}
              >
                {displaySegments.map((entry) => (
                  <Cell key={entry.name} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{
                  backgroundColor: '#172B18',
                  color: '#FFFFFF',
                  border: '1px solid rgba(254, 191, 41, 0.35)',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontWeight: 600,
                  fontFamily: '"Plus Jakarta Sans", sans-serif',
                  padding: '6px 12px',
                  boxShadow: '0 8px 20px rgba(0,0,0,0.35)',
                }}
                itemStyle={{ color: '#FFFFFF' }}
              />
            </PieChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

interface SemicircleGaugeChartProps {
  kicker?: string;
  title: string;
  centerLabel?: string;
  centerValue: number;
  centerFormatter?: (val: number) => string;
  segments: SemicircleSegment[];
  footerItems: Array<{ label: string; value: number | string; color: string }>;
  reducedMotion?: boolean;
}

/**
 * Screenshot-inspired rounded semicircle gauge card with a prominent center count
 * and a 3-item status legend strip along the bottom.
 */
export function SemicircleGaugeChart({
  kicker = 'Statistics',
  title,
  centerLabel = 'Total Count',
  centerValue,
  centerFormatter,
  segments,
  footerItems,
  reducedMotion = false,
}: SemicircleGaugeChartProps) {
  const hasData = segments.some((s) => s.value > 0);
  const displaySegments = hasData
    ? segments
    : [{ name: 'No records', value: 1, color: '#274232' }];

  return (
    <div className="bg-[#FBFCFB] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A] rounded-xl p-4 sm:p-5 flex flex-col justify-between h-full">
      <div className="pb-3 border-b border-[#E2E8E2] dark:border-[#20372A]">
        <p className="text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3]">{kicker}</p>
        <p className="mt-0.5 text-[14px] font-semibold text-[#172B18] dark:text-[#EFF6F1]">{title}</p>
      </div>

      <div className="relative h-[168px] w-full my-2 flex items-center justify-center">
        <ResponsiveContainer width="100%" height={200}>
          <PieChart>
            <Pie
              data={displaySegments}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="70%"
              startAngle={200}
              endAngle={-20}
              innerRadius={64}
              outerRadius={84}
              cornerRadius={6}
              paddingAngle={hasData ? 2 : 0}
              strokeWidth={0}
              isAnimationActive={!reducedMotion}
              animationDuration={520}
            >
              {displaySegments.map((entry) => (
                <Cell key={entry.name} fill={entry.color} />
              ))}
            </Pie>
            {hasData && (
              <Tooltip
                contentStyle={{
                  backgroundColor: '#172B18',
                  color: '#FFFFFF',
                  border: '1px solid rgba(254, 191, 41, 0.35)',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontFamily: '"Plus Jakarta Sans", sans-serif',
                  padding: '6px 10px',
                }}
                itemStyle={{ color: '#FFFFFF' }}
              />
            )}
          </PieChart>
        </ResponsiveContainer>

        <div className="pointer-events-none absolute inset-x-0 bottom-5 flex flex-col items-center justify-center text-center">
          <span className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">{centerLabel}</span>
          <span className="mt-0.5 text-[28px] font-bold tracking-[-0.03em] leading-none text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
            <AnimatedNumber value={centerValue} formatter={centerFormatter} />
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E2E8E2] dark:border-[#20372A] text-xs">
        {footerItems.map((item) => (
          <div key={item.label} className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span
              className="h-2 w-2 rounded-full shrink-0"
              style={{ backgroundColor: item.color }}
              aria-hidden="true"
            />
            <span className="text-[#64748B] dark:text-[#9BB0A3]">{item.label}</span>
            <span className="font-semibold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">{item.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

type StatusTone = 'green' | 'gold' | 'red' | 'slate';

const STATUS_TONE_CLASSES: Record<StatusTone, string> = {
  green: 'bg-[#ECF4EF] text-[#06602B] border-[#C9E2D2] dark:bg-[#06602B]/30 dark:text-[#5EE094] dark:border-[#199E4E]/45',
  gold: 'bg-[#FFF8E3] text-[#8A6100] border-[#F5DF9A] dark:bg-[#FEBF29]/15 dark:text-[#FEBF29] dark:border-[#FEBF29]/40',
  red: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA] dark:bg-[#991B1B]/25 dark:text-[#FCA5A5] dark:border-[#F87171]/40',
  slate: 'bg-[#F1F5F3] text-[#475569] border-[#E2E8E2] dark:bg-[#15241B] dark:text-[#B4C6BB] dark:border-[#20372A]',
};

export function SoftStatusLabel({
  tone,
  children,
  className,
}: {
  tone: StatusTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center justify-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize whitespace-nowrap',
        STATUS_TONE_CLASSES[tone],
        className
      )}
    >
      {children}
    </span>
  );
}
