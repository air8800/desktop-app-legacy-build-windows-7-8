import React, { useMemo, useState } from 'react';
import { PrintJob } from '../types';
import {
  X,
  TrendingUp,
  BarChart3,
  MessageSquare,
  Globe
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
  showAnalyticsModal?: boolean;
  onAnalyticsModalChange?: (open: boolean) => void;
}

type ModalMetricId = 'waiting' | 'completed' | 'orders' | 'revenue';

const StatsCards: React.FC<StatsCardsProps> = ({
  jobs,
  showAnalyticsModal = false,
  onAnalyticsModalChange
}) => {
  const [activeMetric, setActiveMetric] = useState<ModalMetricId>('revenue');
  const stats = useMemo(() => computeDashboardStats(jobs), [jobs]);

  if (!showAnalyticsModal) return null;

  const closeModal = () => {
    onAnalyticsModalChange?.(false);
  };

  const isRevenue = activeMetric === 'revenue';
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

  const current = metricTitleMap[activeMetric];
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
              onClick={() => setActiveMetric(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                activeMetric === tab.id
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="p-6 space-y-5">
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

export default StatsCards;
