import React, { useMemo, useState } from 'react';
import { PrintJob } from '../types';
import {
  Clock,
  CheckCircle2,
  Files,
  IndianRupee,
  X,
  TrendingUp,
  BarChart3,
  MessageSquare,
  Globe,
  ArrowUpRight
} from 'lucide-react';

export type DashboardStatusFilter = 'all' | 'pending' | 'completed' | 'cancelled';

export interface ChannelSplit {
  total: number;
  whatsapp: number;
  web: number;
  revenue: number;
  revenueWhatsapp: number;
  revenueWeb: number;
}

export interface PeriodCounts {
  today: number;
  thisWeek: number;
  thisMonth: number;
  thisYear: number;
}

export interface DashboardSummaryStats {
  waitingNow: number;
  printingNow: number;
  printedToday: number;
  printedPagesToday: number;
  ordersTodaySplit: ChannelSplit;
  ordersToday: PeriodCounts;
  pendingJobs: PeriodCounts;
  completedJobs: PeriodCounts;
  revenue: PeriodCounts;
  revenueWeekSplit: ChannelSplit;
  revenueMonthSplit: ChannelSplit;
  revenueYearSplit: ChannelSplit;
  avgOrderValueToday: number;
}

export function isWhatsAppJob(job: PrintJob): boolean {
  const anyJob = job as any;
  const fileUrl = String(job.file_url || '');
  const id = String(job.id || '');
  return Boolean(
    anyJob.is_whatsapp ||
    id.startsWith('wa_') ||
    fileUrl.startsWith('local-pdf:') ||
    fileUrl.startsWith('__whatsapp') ||
    job.shop_id === 'whatsapp-local'
  );
}

function getJobCompletionDate(job: PrintJob): Date {
  return new Date(job.completed_at || job.updated_at || job.created_at);
}

function isCancelledOrFailed(job: PrintJob): boolean {
  const st = String(job.job_status || '').toLowerCase();
  return st === 'cancelled' || st === 'failed';
}

function computeSplit(jobsList: PrintJob[]): ChannelSplit {
  let whatsapp = 0;
  let web = 0;
  let revenue = 0;
  let revenueWhatsapp = 0;
  let revenueWeb = 0;

  for (const job of jobsList) {
    if (isCancelledOrFailed(job)) continue;
    const wa = isWhatsAppJob(job);
    const cost = job.payment_status === 'paid' ? Number(job.total_cost || 0) : 0;

    if (wa) {
      whatsapp += 1;
      revenueWhatsapp += cost;
    } else {
      web += 1;
      revenueWeb += cost;
    }
    revenue += cost;
  }

  return {
    total: whatsapp + web,
    whatsapp,
    web,
    revenue,
    revenueWhatsapp,
    revenueWeb
  };
}

export function computeDashboardStats(jobs: PrintJob[]): DashboardSummaryStats {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const weekAgo = new Date(todayStart);
  weekAgo.setDate(weekAgo.getDate() - 7);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const yearStart = new Date(now.getFullYear(), 0, 1);

  const createdInRange = (job: PrintJob, start: Date) => new Date(job.created_at) >= start;

  const todaysCreated = jobs.filter(j => createdInRange(j, todayStart));
  const weekCreated = jobs.filter(j => createdInRange(j, weekAgo));
  const monthCreated = jobs.filter(j => createdInRange(j, monthStart));
  const yearCreated = jobs.filter(j => createdInRange(j, yearStart));

  const waitingNow = jobs.filter(
    j => j.job_status === 'pending' || j.job_status === 'printing'
  ).length;
  const printingNow = jobs.filter(j => j.job_status === 'printing').length;

  const completedJobsList = jobs.filter(j => j.job_status === 'completed');
  const completedTodayList = completedJobsList.filter(j => getJobCompletionDate(j) >= todayStart);
  const printedPagesToday = completedTodayList.reduce((sum, j) => {
    const pages = Math.max(1, Number(j.total_pages || 1));
    const copies = Math.max(1, Number(j.copies || 1));
    return sum + pages * copies;
  }, 0);

  const ordersTodaySplit = computeSplit(todaysCreated);
  const revenueWeekSplit = computeSplit(weekCreated);
  const revenueMonthSplit = computeSplit(monthCreated);
  const revenueYearSplit = computeSplit(yearCreated);

  const avgOrderValueToday =
    ordersTodaySplit.total > 0
      ? Math.round(ordersTodaySplit.revenue / ordersTodaySplit.total)
      : 0;

  return {
    waitingNow,
    printingNow,
    printedToday: completedTodayList.length,
    printedPagesToday,
    ordersTodaySplit,
    ordersToday: {
      today: todaysCreated.filter(j => !isCancelledOrFailed(j)).length,
      thisWeek: weekCreated.filter(j => !isCancelledOrFailed(j)).length,
      thisMonth: monthCreated.filter(j => !isCancelledOrFailed(j)).length,
      thisYear: yearCreated.filter(j => !isCancelledOrFailed(j)).length
    },
    pendingJobs: {
      today: todaysCreated.filter(j => j.job_status === 'pending' || j.job_status === 'printing').length,
      thisWeek: weekCreated.filter(j => j.job_status === 'pending' || j.job_status === 'printing').length,
      thisMonth: monthCreated.filter(j => j.job_status === 'pending' || j.job_status === 'printing').length,
      thisYear: waitingNow
    },
    completedJobs: {
      today: completedTodayList.length,
      thisWeek: completedJobsList.filter(j => getJobCompletionDate(j) >= weekAgo).length,
      thisMonth: completedJobsList.filter(j => getJobCompletionDate(j) >= monthStart).length,
      thisYear: completedJobsList.filter(j => getJobCompletionDate(j) >= yearStart).length
    },
    revenue: {
      today: ordersTodaySplit.revenue,
      thisWeek: revenueWeekSplit.revenue,
      thisMonth: revenueMonthSplit.revenue,
      thisYear: revenueYearSplit.revenue
    },
    revenueWeekSplit,
    revenueMonthSplit,
    revenueYearSplit,
    avgOrderValueToday
  };
}

interface StatsCardsProps {
  jobs: PrintJob[];
  activeStatusFilter?: string;
  onSelectStatusFilter?: (status: DashboardStatusFilter) => void;
  isCollapsed?: boolean;
  showAnalyticsModal?: boolean;
  onAnalyticsModalChange?: (open: boolean) => void;
}

type ModalMetricId = 'waiting' | 'completed' | 'orders' | 'revenue';

const StatsCards: React.FC<StatsCardsProps> = ({
  jobs,
  activeStatusFilter = 'all',
  onSelectStatusFilter,
  isCollapsed = false,
  showAnalyticsModal = false,
  onAnalyticsModalChange
}) => {
  const [internalModalMetric, setInternalModalMetric] = useState<ModalMetricId | null>(null);

  const stats = useMemo(() => computeDashboardStats(jobs), [jobs]);

  const activeModalMetric: ModalMetricId | null = showAnalyticsModal
    ? (internalModalMetric || 'revenue')
    : internalModalMetric;

  const closeModal = () => {
    setInternalModalMetric(null);
    onAnalyticsModalChange?.(false);
  };

  const openModal = (metric: ModalMetricId) => {
    setInternalModalMetric(metric);
    onAnalyticsModalChange?.(true);
  };

  const handleCardClick = (id: ModalMetricId) => {
    if (id === 'waiting') {
      if (onSelectStatusFilter) {
        onSelectStatusFilter(activeStatusFilter === 'pending' ? 'all' : 'pending');
        return;
      }
    }
    if (id === 'completed') {
      if (onSelectStatusFilter) {
        onSelectStatusFilter(activeStatusFilter === 'completed' ? 'all' : 'completed');
        return;
      }
    }
    if (id === 'orders') {
      if (onSelectStatusFilter && activeStatusFilter !== 'all') {
        onSelectStatusFilter('all');
        return;
      }
    }
    openModal(id);
  };

  const cards = [
    {
      id: 'waiting' as ModalMetricId,
      title: 'Waiting to Print',
      value: stats.waitingNow.toLocaleString(),
      subtitle:
        stats.printingNow > 0
          ? `${stats.printingNow} printing now`
          : stats.waitingNow > 0
            ? 'Click to filter queue'
            : 'Queue is clear',
      icon: Clock,
      isActive: activeStatusFilter === 'pending',
      iconBg: 'bg-amber-50 dark:bg-amber-900/30',
      iconColor: 'text-amber-600 dark:text-amber-400',
      activeRing: 'border-amber-400 dark:border-amber-500 ring-2 ring-amber-500/20',
      hoverBorder: 'hover:border-amber-300 dark:hover:border-amber-700',
      valueColor: stats.waitingNow > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-gray-900 dark:text-white'
    },
    {
      id: 'completed' as ModalMetricId,
      title: 'Printed Today',
      value: stats.printedToday.toLocaleString(),
      subtitle:
        stats.printedPagesToday > 0
          ? `${stats.printedPagesToday} pages · Click to view`
          : 'Completed today',
      icon: CheckCircle2,
      isActive: activeStatusFilter === 'completed',
      iconBg: 'bg-emerald-50 dark:bg-emerald-900/30',
      iconColor: 'text-emerald-600 dark:text-emerald-400',
      activeRing: 'border-emerald-400 dark:border-emerald-500 ring-2 ring-emerald-500/20',
      hoverBorder: 'hover:border-emerald-300 dark:hover:border-emerald-700',
      valueColor: 'text-gray-900 dark:text-white'
    },
    {
      id: 'orders' as ModalMetricId,
      title: "Today's Orders",
      value: stats.ordersToday.today.toLocaleString(),
      subtitle:
        stats.ordersToday.today > 0
          ? `${stats.ordersTodaySplit.whatsapp} WhatsApp · ${stats.ordersTodaySplit.web} Web`
          : 'No orders yet today',
      icon: Files,
      isActive: false,
      iconBg: 'bg-blue-50 dark:bg-blue-900/30',
      iconColor: 'text-blue-600 dark:text-blue-400',
      activeRing: 'border-blue-400 dark:border-blue-500 ring-2 ring-blue-500/20',
      hoverBorder: 'hover:border-blue-300 dark:hover:border-blue-700',
      valueColor: 'text-gray-900 dark:text-white'
    },
    {
      id: 'revenue' as ModalMetricId,
      title: 'Revenue Today',
      value: `₹${stats.revenue.today.toLocaleString()}`,
      subtitle:
        stats.ordersToday.today > 0
          ? `${stats.ordersToday.today} paid · Full breakdown`
          : 'View weekly & monthly',
      icon: IndianRupee,
      isActive: false,
      iconBg: 'bg-green-50 dark:bg-green-900/30',
      iconColor: 'text-green-600 dark:text-green-400',
      activeRing: 'border-green-400 dark:border-green-500 ring-2 ring-green-500/20',
      hoverBorder: 'hover:border-green-300 dark:hover:border-green-700',
      valueColor: 'text-green-700 dark:text-green-400'
    }
  ];

  const renderModalContent = () => {
    if (!activeModalMetric) return null;

    const isRevenue = activeModalMetric === 'revenue';
    const metricTitleMap: Record<ModalMetricId, { title: string; subtitle: string; series: PeriodCounts }> = {
      waiting: {
        title: 'Queue & Pending Breakdown',
        subtitle: 'Active queue across recent periods',
        series: stats.pendingJobs
      },
      completed: {
        title: 'Completed Prints',
        subtitle: 'Finished customer orders over time',
        series: stats.completedJobs
      },
      orders: {
        title: 'Order Volume & Channel Split',
        subtitle: 'Paid orders received across WhatsApp and Web portal',
        series: stats.ordersToday
      },
      revenue: {
        title: 'Revenue & Earnings Breakdown',
        subtitle: 'Paid earnings across Today, Week, Month, and Year',
        series: stats.revenue
      }
    };

    const current = metricTitleMap[activeModalMetric];
    const periods = [
      { label: 'Today', sub: 'Since midnight', value: current.series.today, split: stats.ordersTodaySplit },
      { label: 'Last 7 Days', sub: 'Rolling 7-day window', value: current.series.thisWeek, split: stats.revenueWeekSplit },
      { label: 'This Month', sub: 'Current calendar month', value: current.series.thisMonth, split: stats.revenueMonthSplit },
      { label: 'This Year', sub: 'Year to date', value: current.series.thisYear, split: stats.revenueYearSplit }
    ];

    const waTotal = stats.revenueMonthSplit.whatsapp;
    const webTotal = stats.revenueMonthSplit.web;
    const monthOrdersTotal = waTotal + webTotal;
    const waPercent = monthOrdersTotal > 0 ? Math.round((waTotal / monthOrdersTotal) * 100) : 0;
    const webPercent = monthOrdersTotal > 0 ? 100 - waPercent : 0;

    return (
      <div
        className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in"
        onClick={closeModal}
      >
        <div
          className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-700 max-w-xl w-full overflow-hidden animate-scale-in"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="px-6 py-5 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between bg-gray-50/80 dark:bg-gray-900/40">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-900/30 flex items-center justify-center text-blue-600 dark:text-blue-400">
                <BarChart3 className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-gray-900 dark:text-white">{current.title}</h2>
                <p className="text-xs text-gray-500 dark:text-gray-400">{current.subtitle}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={closeModal}
              className="p-2 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-200/70 dark:hover:bg-gray-700 transition-colors"
              aria-label="Close breakdown"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Metric Switcher Tabs */}
          <div className="px-6 pt-4 flex flex-wrap gap-2">
            {([
              { id: 'revenue', label: 'Revenue' },
              { id: 'orders', label: 'Orders' },
              { id: 'completed', label: 'Printed' },
              { id: 'waiting', label: 'Queue' }
            ] as { id: ModalMetricId; label: string }[]).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setInternalModalMetric(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  activeModalMetric === tab.id
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Body */}
          <div className="p-6 space-y-5">
            {/* Period Cards */}
            <div className="grid grid-cols-2 gap-3">
              {periods.map((period) => (
                <div
                  key={period.label}
                  className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/60 dark:bg-gray-900/30 p-4"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-semibold text-gray-700 dark:text-gray-200">{period.label}</span>
                    <TrendingUp className="w-3.5 h-3.5 text-gray-400" />
                  </div>
                  <p className="text-2xl font-bold text-gray-900 dark:text-white tabular-nums">
                    {isRevenue ? `₹${period.value.toLocaleString()}` : period.value.toLocaleString()}
                  </p>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1">
                    {isRevenue
                      ? `${period.split.total} paid orders`
                      : period.sub}
                  </p>
                </div>
              ))}
            </div>

            {/* Channel Breakdown (This Month) */}
            <div className="rounded-xl border border-gray-200 dark:border-gray-700 p-4 bg-white dark:bg-gray-800/70">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                  Source Split · This Month
                </span>
                {stats.avgOrderValueToday > 0 && (
                  <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                    Avg today: ₹{stats.avgOrderValueToday}/order
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex items-center gap-3 p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-900/20 border border-emerald-200/70 dark:border-emerald-800/40">
                  <MessageSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs text-gray-600 dark:text-gray-300 font-medium">WhatsApp ({waPercent}%)</p>
                    <p className="text-sm font-bold text-gray-900 dark:text-white tabular-nums">
                      {waTotal} orders · ₹{stats.revenueMonthSplit.revenueWhatsapp.toLocaleString()}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 p-3 rounded-lg bg-blue-50/70 dark:bg-blue-900/20 border border-blue-200/70 dark:border-blue-800/40">
                  <Globe className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs text-gray-600 dark:text-gray-300 font-medium">Web / QR ({webPercent}%)</p>
                    <p className="text-sm font-bold text-gray-900 dark:text-white tabular-nums">
                      {webTotal} orders · ₹{stats.revenueMonthSplit.revenueWeb.toLocaleString()}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <div
        aria-hidden={isCollapsed}
        className={`transition-all duration-300 ease-out overflow-hidden ${
          isCollapsed
            ? 'max-h-0 opacity-0 -translate-y-2 pointer-events-none'
            : 'max-h-[260px] opacity-100 translate-y-0 mb-2'
        }`}
      >
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
          {cards.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => handleCardClick(card.id)}
                className={`group text-left bg-white dark:bg-gray-800 rounded-xl px-4 py-3 border transition-all duration-200 cursor-pointer flex items-center justify-between gap-3 ${
                  card.isActive
                    ? `${card.activeRing} shadow-sm`
                    : `border-gray-200 dark:border-gray-700 ${card.hoverBorder} shadow-sm hover:shadow`
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-medium text-gray-500 dark:text-gray-400 truncate">
                      {card.title}
                    </span>
                    <ArrowUpRight className="w-3 h-3 text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                  </div>
                  <p className={`text-xl font-bold mt-0.5 tabular-nums leading-tight ${card.valueColor}`}>
                    {card.value}
                  </p>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 truncate">
                    {card.subtitle}
                  </p>
                </div>

                <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${card.iconBg}`}>
                  <Icon className={`w-4 h-4 ${card.iconColor}`} />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {renderModalContent()}
    </>
  );
};

export default StatsCards;
