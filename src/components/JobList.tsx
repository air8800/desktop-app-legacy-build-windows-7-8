import React, { useState, useEffect, useMemo, useRef } from 'react';
import { PrintJob, JobFilters, RecipePage, Printer as SystemPrinter } from '../types';
import { Clock, Check, AlertTriangle, Search, Download, User, FileText, Calendar, Printer, ExternalLink, Trash2, RefreshCw, CheckCircle, X, Hash, Banknote, Phone, Pencil, Info } from 'lucide-react';
import { formatPickupOrderLabel, getJobDisplayLabel, jobMatchesSearch, buildOrderMarkPayload } from '../utils/orderIdentification';
import {
  PRINTER_ROUTING_UPDATED_EVENT,
  computeMultiPrinterQueue,
  loadPrinterColorProfiles,
  loadPrinterConfigs,
  resolveBestPrinterForJob,
} from '../utils/printerRouting';
import PdfPreview from './PdfPreview';
import Modal from './Modal';
import ConfirmationModal from './ConfirmationModal';
import { PdfThumbnail } from './PdfThumbnail';
import ActionMenu, {
  createViewDetailsAction,
  createDeleteAction,
  createDownloadAction,
  createPreviewAction,
  createOpenFileAction,
  createCancelAction,
  createMarkCompletedAction,
  createPrintAction
} from './ActionMenu';
import { updatePrintJob } from '../utils/supabase';
import { applyScanCleanToPdfBytes } from '../utils/pdfTransformations';
import { truncateFilename, isPdfFile } from '../utils/fileUtils';
import DownloadManager from './DownloadManager';
import DownloadIndicator from './DownloadIndicator';
import {
  MARGIN_SETTING_UPDATED_EVENT,
  loadUniversalMargin,
  type MarginSetting,
} from '../utils/printPreferences';


interface JobListProps {
  jobs: PrintJob[];
  onMarkPrinted: (jobId: string, details?: { processingTime?: number }) => void;
  onPrintStarted?: (jobId: string, printerName: string, settings: any) => void;
  /** Called after a successful Supabase update so the dashboard list stays in sync (realtime is INSERT-only today). */
  onJobUpdated?: (jobId: string, updates: Partial<PrintJob>) => void;
  downloadedFilePaths?: Map<string, string>;
  externalStatusFilter?: string;
  onStatusFilterChange?: (status: string) => void;
}

// Elapsed Timer component - shows counting up from a start time
const ElapsedTimer: React.FC<{ startTime: number }> = ({ startTime }) => {
  const [elapsed, setElapsed] = useState(() => Math.max(0, Math.floor((Date.now() - startTime) / 1000)));

  useEffect(() => {
    setElapsed(Math.max(0, Math.floor((Date.now() - startTime) / 1000)));
    const interval = setInterval(() => {
      setElapsed(Math.max(0, Math.floor((Date.now() - startTime) / 1000)));
    }, 1000);
    return () => clearInterval(interval);
  }, [startTime]);

  const mins = Math.floor(elapsed / 60);
  const secs = elapsed % 60;
  return <span>{mins}:{secs.toString().padStart(2, '0')}</span>;
};

const JobList: React.FC<JobListProps> = ({ jobs, onMarkPrinted, onPrintStarted, onJobUpdated, downloadedFilePaths, externalStatusFilter, onStatusFilterChange }) => {
  const [filters, setFilters] = useState<JobFilters>({
    status: externalStatusFilter || 'all',
    paymentStatus: 'all',
    searchQuery: '',
  });

  useEffect(() => {
    if (externalStatusFilter !== undefined) {
      setFilters(prev => (prev.status === externalStatusFilter ? prev : { ...prev, status: externalStatusFilter }));
    }
  }, [externalStatusFilter]);

  const updateStatusFilter = (nextStatus: string) => {
    setFilters(prev => ({ ...prev, status: nextStatus }));
    onStatusFilterChange?.(nextStatus);
  };
  const [marginSetting, setMarginSetting] = useState<MarginSetting>(() => loadUniversalMargin());

  useEffect(() => {
    const syncMargin = () => setMarginSetting(loadUniversalMargin());
    window.addEventListener(MARGIN_SETTING_UPDATED_EVENT, syncMargin);
    window.addEventListener('storage', syncMargin);
    return () => {
      window.removeEventListener(MARGIN_SETTING_UPDATED_EVENT, syncMargin);
      window.removeEventListener('storage', syncMargin);
    };
  }, []);
  const [printingJobs, setPrintingJobs] = useState<Set<string>>(new Set());
  const [showPrinterSelection, setShowPrinterSelection] = useState<string | null>(null);
  const [availablePrinters] = useState<any[]>([]);
  const [testingPrinter, setTestingPrinter] = useState<string | null>(null);
  const [printResults, setPrintResults] = useState<{ [key: string]: { success: boolean, message?: string, error?: string } }>({});
  const [selectedPaperSize, setSelectedPaperSize] = useState<string>('');
  const [selectedCopies, setSelectedCopies] = useState<number>(1);
  const [selectedColorMode, setSelectedColorMode] = useState<'BW' | 'Color'>('BW');
  const [selectedPrintType, setSelectedPrintType] = useState<'Single' | 'Double'>('Single');
  const [selectedNupPages] = useState<number>(1);
  const [selectedNupOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [availablePaperSizes, setAvailablePaperSizes] = useState<any[]>([]);
  const [downloadedFilePath, setDownloadedFilePath] = useState<string | null>(null);
  const [showPrintOutput, setShowPrintOutput] = useState(false);
  const [printOutput, setPrintOutput] = useState<string>('');
  const [showPdfPreview, setShowPdfPreview] = useState<string | null>(null);
  const [previewJobId, setPreviewJobId] = useState<string | null>(null);
  const [printEngineLabel, setPrintEngineLabel] = useState<string>('PDFtoPrinter (Vector) + SumatraPDF');

  const [selectedJob, setSelectedJob] = useState<PrintJob | null>(null);
  const [recordingPaymentJobId, setRecordingPaymentJobId] = useState<string | null>(null);
  const [showJobDetails, setShowJobDetails] = useState(false);
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false);
  const [showCancelConfirmation, setShowCancelConfirmation] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [deletedJobIds, setDeletedJobIds] = useState<Set<string>>(new Set());
  const [cancelledJobIds, setCancelledJobIds] = useState<Set<string>>(new Set());
  // Ref to access current cancelled state inside async functions
  const cancelledJobIdsRef = useRef(cancelledJobIds);
  useEffect(() => {
    cancelledJobIdsRef.current = cancelledJobIds;
  }, [cancelledJobIds]);

  const [cancellingJobs, setCancellingJobs] = useState<Set<string>>(new Set());
  const [processingJobs, setProcessingJobs] = useState<Set<string>>(new Set());
  const [jobPrintErrors, setJobPrintErrors] = useState<Map<string, {
    message: string;
    isAntivirusBlocked?: boolean;
    allowManualOverride?: boolean;
    onRetryRaw?: () => void;
  }>>(new Map());
  const [openBundleInfoJobId, setOpenBundleInfoJobId] = useState<string | null>(null);

  const clearJobPrintError = (jobId: string) => {
    setJobPrintErrors(prev => {
      if (!prev.has(jobId)) return prev;
      const next = new Map(prev);
      next.delete(jobId);
      return next;
    });
  };

  const recordJobPrintError = (jobId: string, errInfo: {
    message: string;
    isAntivirusBlocked?: boolean;
    allowManualOverride?: boolean;
    onRetryRaw?: () => void;
  }) => {
    setJobPrintErrors(prev => {
      const next = new Map(prev);
      next.set(jobId, errInfo);
      return next;
    });
  };

  const getBundledFiles = (job: PrintJob): Array<{ fileName: string; filePath: string; totalPages?: number; fileSizeMB?: string }> => {
    const raw = (job.recipe as any)?.bundledFiles;
    return Array.isArray(raw) ? raw.filter((f: any) => f && f.filePath) : [];
  };

  const resolveJobLocalFilePath = (job: PrintJob): string | undefined => {
    const dlState = downloadStates.get(job.id);
    let localPath =
      downloadedFilePaths?.get(job.id) ||
      (dlState?.status === 'completed' ? dlState.filePath : undefined) ||
      dlState?.filePath ||
      (job as any).file_path ||
      (job as any).filePath;
    if (!localPath && job.file_url?.startsWith('local-pdf:')) {
      try {
        const parsed = new URL(job.file_url);
        const p = parsed.searchParams.get('path');
        if (p) localPath = p;
      } catch {}
    }
    return localPath;
  };
  // Single-click "Print Now" phase tracking. Drives the button label so the
  // user sees Downloading -> Applying edits -> Printing without any popup.
  type PrintPhase = 'downloading' | 'applying_edits' | 'printing';
  const [printPhases, setPrintPhases] = useState<Map<string, PrintPhase>>(new Map());
  const setPhase = (jobId: string, phase: PrintPhase | null) => {
    setPrintPhases(prev => {
      if (!phase && !prev.has(jobId)) return prev;
      const next = new Map(prev);
      if (phase) next.set(jobId, phase);
      else next.delete(jobId);
      return next;
    });
  };

  // Clears all local active-printing state safely (avoids stale-closure skips inside finally/cancel)
  const clearLocalPrintTracking = (jobId: string) => {
    setPhase(jobId, null);
    setPrintingJobs(prev => {
      if (!prev.has(jobId)) return prev;
      const next = new Set(prev);
      next.delete(jobId);
      return next;
    });
    setPrintingStartTimes(prev => {
      if (!prev.has(jobId)) return prev;
      const next = new Map(prev);
      next.delete(jobId);
      return next;
    });
    setActivePrinterByJobId(prev => {
      if (!prev.has(jobId)) return prev;
      const next = new Map(prev);
      next.delete(jobId);
      return next;
    });
  };
  const [isPdfPreviewProcessing, setIsPdfPreviewProcessing] = useState(false);
  const [showDownloadManager, setShowDownloadManager] = useState(false);
  const [downloadStates, setDownloadStates] = useState<Map<string, { status: string; progress: number; filePath?: string }>>(new Map());

  // Print queue & multi-printer active assignment tracking
  const [printingStartTimes, setPrintingStartTimes] = useState<Map<string, number>>(new Map());
  const [printDurations, setPrintDurations] = useState<Map<string, number>>(new Map());
  const [activePrinterByJobId, setActivePrinterByJobId] = useState<Map<string, string>>(new Map());
  const [spoolerQueues, setSpoolerQueues] = useState<Record<string, { activeJobs: number; hasError: boolean; errorText: string | null }>>({});
  const [spoolPollUntilMs, setSpoolPollUntilMs] = useState<number>(0);
  const [systemPrinters, setSystemPrinters] = useState<SystemPrinter[]>([]);
  const [routingConfigRevision, setRoutingConfigRevision] = useState(0);
  const [showFullQueue, setShowFullQueue] = useState(false);

  const refreshPrinterQueues = React.useCallback(async () => {
    try {
      if (window.electron?.getPrinterQueues) {
        const res = await window.electron.getPrinterQueues();
        if (res?.success && res.queues) {
          setSpoolerQueues(res.queues);
        }
      }
    } catch {
      // ignore transient WMI queue query issues
    }
  }, []);

  const hasSpoolerActivity = useMemo(() => {
    return (
      activePrinterByJobId.size > 0 ||
      printingJobs.size > 0 ||
      Object.values(spoolerQueues).some((q) => q.activeJobs > 0) ||
      spoolPollUntilMs > Date.now()
    );
  }, [activePrinterByJobId, printingJobs, spoolerQueues, spoolPollUntilMs]);

  const isJobAwaitingDownload = (targetJob: PrintJob): boolean => {
    const hasLocalPath = Boolean(
      downloadedFilePaths?.get(targetJob.id) ||
      downloadStates.get(targetJob.id)?.filePath ||
      (targetJob as any).file_path ||
      (targetJob as any).filePath ||
      (targetJob.file_url && targetJob.file_url.startsWith('local-pdf:'))
    );
    return Boolean((targetJob as any).is_downloading) && !hasLocalPath;
  };

  useEffect(() => {
    if (!hasSpoolerActivity) return;
    refreshPrinterQueues();
    const timer = setInterval(() => {
      if (!document.hidden) refreshPrinterQueues();
    }, 5000);
    return () => clearInterval(timer);
  }, [hasSpoolerActivity, refreshPrinterQueues]);

  const { spoolerBusyPrinters, erroredPrinterNames } = useMemo(() => {
    const busy = new Set<string>();
    const errored = new Set<string>();
    for (const [name, q] of Object.entries(spoolerQueues)) {
      if (q.activeJobs > 0) busy.add(name);
      if (q.hasError) errored.add(name);
    }
    return { spoolerBusyPrinters: busy, erroredPrinterNames: errored };
  }, [spoolerQueues]);

  useEffect(() => {
    let mounted = true;
    const loadSystemPrinters = async () => {
      try {
        if (window.electron?.getPrinters) {
          const res = await window.electron.getPrinters();
          if (mounted && res.success && Array.isArray(res.printers)) {
            setSystemPrinters(res.printers);
          }
        }
      } catch (err) {
        console.warn('Could not fetch system printers for queue routing:', err);
      }
    };
    loadSystemPrinters();

    const handleRoutingChange = () => setRoutingConfigRevision((v) => v + 1);
    window.addEventListener(PRINTER_ROUTING_UPDATED_EVENT, handleRoutingChange);
    window.addEventListener('storage', handleRoutingChange);
    return () => {
      mounted = false;
      window.removeEventListener(PRINTER_ROUTING_UPDATED_EVENT, handleRoutingChange);
      window.removeEventListener('storage', handleRoutingChange);
    };
  }, []);

  // Helper to render job card
  const renderJobCard = (job: PrintJob, index: number, isQueueItem: boolean = false) => {
    const isCancelled = (job.job_status === 'cancelled' || cancelledJobIds.has(job.id)) && job.job_status !== 'completed';
    const isFailed = job.payment_status === 'failed' && job.job_status !== 'completed';
    const phase = printPhases.get(job.id);
    const isThisJobPrinting = !!phase || printingStartTimes.has(job.id) || printingJobs.has(job.id);
    const isThisJobCancelling = cancellingJobs.has(job.id);
    const isJobDownloading = isJobAwaitingDownload(job);
    const phaseLabel = phase === 'downloading'
      ? 'Downloading...'
      : phase === 'applying_edits'
        ? 'Applying edits...'
        : phase === 'printing'
          ? 'Printing...'
          : 'Printing...';
    const phaseEmoji = phase === 'downloading' ? '📥' : phase === 'applying_edits' ? '✏️' : '🖨️';
    const phaseStatusText = phase === 'downloading'
      ? 'Downloading'
      : phase === 'applying_edits'
        ? 'Applying edits'
        : 'Printing';

    // Create action menu items
    const actionItems = [];
    actionItems.push(createViewDetailsAction(() => handleViewJobDetails(job)));
    if (isPdfFile(job.filename)) {
      actionItems.push(createPreviewAction(() => handlePreviewPdf(job), true, isJobDownloading));
    }
    if (job.job_status !== 'completed' && !isCancelled) {
      actionItems.push(createPrintAction(() => handleQuickPrint(job), isJobDownloading));
      actionItems.push(createMarkCompletedAction(() => onMarkPrinted(job.id)));
      actionItems.push(createCancelAction(() => handleCancelJob(job)));
    } else if (job.job_status === 'completed' && !isCancelled) {
      actionItems.push(createPrintAction(() => handleQuickPrint(job), isJobDownloading));
    }
    actionItems.push(createOpenFileAction(() => handleOpenForPrinting(job), isJobDownloading));
    actionItems.push(createDownloadAction(() => downloadFile(job.file_url, job.filename), isJobDownloading));
    if (job.job_status === 'completed') {
      actionItems.push(createDeleteAction(() => handleDeleteJob(job)));
    }

    return (
      <div
        key={job.id}
        className={`card px-7 py-6 hover:shadow-medium border border-gray-200/90 dark:border-gray-700/80 transition-all duration-200 animate-scale-in ${isThisJobPrinting ? 'ring-2 ring-green-500 dark:ring-green-400 shadow-lg shadow-green-500/10' : ''}`}
        style={{ animationDelay: `${index * 40}ms` }}
      >
        <div className="flex flex-col gap-5">
          {/* Zone 1: Full-Width Top Header Strip (Edit Needed -> Date & Time -> Order No. | Payment Paid & Cost) */}
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-gray-100 dark:border-gray-700/80">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] tracking-[0.015em]">
              {job.has_edits && !job.processed_file_url && job.job_status !== 'completed' && !isCancelled && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!(job as any).is_downloading && isPdfFile(job.filename)) {
                      handlePreviewPdf(job);
                    }
                  }}
                  title="Customer requested edits — click to open PDF editor"
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium tracking-[0.015em] bg-amber-50 hover:bg-amber-100 dark:bg-amber-900/40 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-200 border border-amber-200/90 dark:border-amber-700/60 transition-colors cursor-pointer shrink-0"
                >
                  <Pencil className="h-3 w-3 text-amber-700 dark:text-amber-300 shrink-0" />
                  <span>Edit Needed</span>
                </button>
              )}

              <span className="inline-flex items-center gap-2 text-gray-500 dark:text-gray-400">
                <Calendar className="h-3.5 w-3.5 shrink-0" />
                <span>{formatDate(job.created_at)}</span>
              </span>

              <span className="text-gray-300 dark:text-gray-600">•</span>

              <span className="inline-flex items-center font-medium text-blue-600 dark:text-blue-400 tracking-[0.02em]">
                Order No. {getJobDisplayLabel(job).replace(/\s*-\s*/, '-')}
              </span>
            </div>

            <div className="flex items-center justify-end gap-2 shrink-0 sm:w-[184px]">
              {job.payment_status === 'paid' && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11.5px] font-medium tracking-[0.015em] bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/50 mr-auto whitespace-nowrap">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                  Payment Paid
                </span>
              )}
              <span className="text-lg font-semibold text-gray-900 dark:text-white tabular-nums tracking-[0.01em] whitespace-nowrap">
                ₹{job.total_cost}
              </span>
            </div>
          </div>

          {/* Zone 2: Spacious File & Phone Identity on Left + Completed/Printed Status Stacked Cleanly Under Payment on Right */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-5 py-1">
            <div className="flex items-center gap-5 min-w-0 flex-1">
              {isThisJobPrinting ? (
                <div className="w-16 h-16 rounded-xl flex items-center justify-center flex-shrink-0 bg-green-100 dark:bg-green-900/30 border border-green-200 dark:border-green-700">
                  <Printer className="h-7 w-7 text-green-600 dark:text-green-400 animate-pulse" />
                </div>
              ) : (
                <div className="w-16 h-16 rounded-xl flex items-center justify-center flex-shrink-0 bg-gradient-to-br from-blue-50 to-indigo-100 dark:from-blue-900/60 dark:to-indigo-900/60 border border-blue-100 dark:border-blue-800/50 cursor-pointer overflow-hidden shadow-xs" onClick={() => !(job as any).is_downloading && isPdfFile(job.filename) && handlePreviewPdf(job)}>
                  {(job as any).is_downloading ? (() => {
                    const pct = Math.max(0, Math.min(100, Math.round((job as any).download_progress || 0)));
                    const ringRadius = 19;
                    const ringCircumference = 2 * Math.PI * ringRadius;
                    const ringOffset = ringCircumference - (Math.max(4, pct) / 100) * ringCircumference;
                    return (
                      <div className="relative w-full h-full flex items-center justify-center bg-blue-50 dark:bg-blue-950/60">
                        <svg className="w-12 h-12 -rotate-90" viewBox="0 0 48 48">
                          <circle
                            cx="24"
                            cy="24"
                            r={ringRadius}
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="3.2"
                            className="text-blue-200 dark:text-blue-900"
                          />
                          <circle
                            cx="24"
                            cy="24"
                            r={ringRadius}
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="3.2"
                            strokeDasharray={ringCircumference}
                            strokeDashoffset={ringOffset}
                            strokeLinecap="round"
                            className="text-blue-600 dark:text-blue-400 transition-all duration-300"
                          />
                        </svg>
                        <span className="absolute text-[10px] font-semibold text-blue-700 dark:text-blue-200 tabular-nums">
                          {pct}%
                        </span>
                      </div>
                    );
                  })() : isPdfFile(job.filename) && (job.file_url?.startsWith('local-pdf:') || downloadedFilePaths?.get(job.id) || (job as any).file_path || (job.file_url && !job.file_url.startsWith('__whatsapp'))) ? (
                    <PdfThumbnail 
                      fileUrl={
                        job.file_url?.startsWith('local-pdf:')
                          ? job.file_url
                          : (downloadedFilePaths?.get(job.id) || (job as any).file_path || job.file_url || '')
                      } 
                      className="w-full h-full bg-white dark:bg-gray-800"
                      canvasClassName={`w-full h-full ${(job.shop_id === 'whatsapp-local' || job.file_url?.startsWith('local-pdf:')) ? 'object-contain p-0.5' : 'object-cover'}`}
                    />
                  ) : (
                    <FileText className="h-7 w-7 text-blue-600 dark:text-blue-400" />
                  )}
                </div>
              )}

              <div className="flex-1 min-w-0 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h3 className="font-medium text-[15.5px] leading-relaxed tracking-[0.015em] text-gray-900 dark:text-white truncate">
                    {truncateFilename(job.filename, 46)}
                  </h3>
                  {(() => {
                    const bundledFiles = getBundledFiles(job);
                    if (bundledFiles.length <= 1) return null;
                    const infoOpen = openBundleInfoJobId === job.id;
                    return (
                      <div className="relative inline-flex items-center">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-900/40 dark:text-indigo-300 dark:border-indigo-700">
                          {bundledFiles.length} PDFs Combined
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenBundleInfoJobId(prev => prev === job.id ? null : job.id);
                            }}
                            className="inline-flex items-center justify-center rounded-full hover:bg-indigo-100 dark:hover:bg-indigo-800 p-0.5 transition-colors"
                            title="Why are these PDFs kept separate?"
                            aria-label="Combined PDF bundle info"
                          >
                            <Info className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-300" />
                          </button>
                        </span>
                        {infoOpen && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="absolute left-0 top-full mt-2 z-50 w-72 rounded-xl bg-white dark:bg-gray-800 border border-indigo-200 dark:border-indigo-700 shadow-xl p-3 text-left"
                          >
                            <div className="flex items-start justify-between gap-2 mb-1">
                              <p className="text-xs font-bold text-indigo-700 dark:text-indigo-300">
                                Combined Order (RAM-Safe Mode)
                              </p>
                              <button
                                type="button"
                                onClick={() => setOpenBundleInfoJobId(null)}
                                className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            <p className="text-[11px] leading-relaxed text-gray-600 dark:text-gray-300">
                              These PDFs were not merged into one giant file because merging large PDFs requires heavy RAM. Shared &quot;Apply to All Pages&quot; edits will apply to every file, and clicking Print sends all PDFs in this order together to the same printer.
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                  {!(job.shop_id === 'whatsapp-local' || job.file_url?.startsWith('local-pdf:') || job.file_url?.startsWith('__whatsapp') || (job as any).is_downloading) && (
                    <DownloadIndicator
                      status={(downloadStates.get(job.id)?.status as any || 'idle')}
                      progress={(downloadStates.get(job.id)?.progress || 0)}
                      onClick={(e) => handleIndicatorClick(e, job)}
                    />
                  )}
                </div>

                {/* Customer Phone Number & Matched Target Printer */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  {job.customer_phone && (
                    <div className="flex items-center gap-2 text-sm font-medium tracking-[0.025em] text-gray-700 dark:text-gray-300">
                      <Phone className="h-3.5 w-3.5 text-gray-900 dark:text-gray-100 shrink-0" />
                      <span>{job.customer_phone}</span>
                    </div>
                  )}
                  {(() => {
                    const matched = assignmentsByJobId.get(job.id);
                    if (!matched || job.job_status === 'completed' || isCancelled) return null;
                    const roleHeading =
                      matched.printerRole === 'hybrid'
                        ? `Hybrid Printer${matched.hybridDecision ? ` · ${matched.hybridDecision === 'Color' ? 'Color' : 'B&W'}` : ''}`
                        : matched.printerRole === 'color'
                          ? 'Dedicated Color Printer'
                          : 'Dedicated B&W Printer';
                    return (
                      <div
                        className="relative inline-flex items-center group/printer select-none cursor-default"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                        }}
                      >
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border cursor-default ${
                            matched.printerRole === 'hybrid'
                              ? 'bg-indigo-50 text-indigo-700 border-indigo-200/80 dark:bg-indigo-900/30 dark:text-indigo-300 dark:border-indigo-800/50'
                              : matched.printerRole === 'color'
                                ? 'bg-purple-50 text-purple-700 border-purple-200/80 dark:bg-purple-900/30 dark:text-purple-300 dark:border-purple-800/50'
                                : 'bg-slate-100 text-slate-700 border-slate-200/80 dark:bg-gray-700/70 dark:text-gray-300 dark:border-gray-600'
                          }`}
                        >
                          <Printer className="h-3 w-3 shrink-0" />
                          <span className="truncate max-w-[160px]">{matched.printerName}</span>
                          <Info className="h-3 w-3 shrink-0 opacity-70 group-hover/printer:opacity-100 transition-opacity" />
                        </span>

                        {/* Side Hover Popover with Detailed Routing Reason */}
                        <div className="pointer-events-none opacity-0 scale-95 group-hover/printer:opacity-100 group-hover/printer:scale-100 transition-all duration-150 absolute left-0 top-full mt-2 sm:left-full sm:top-1/2 sm:-translate-y-1/2 sm:mt-0 sm:ml-2.5 z-50 w-64 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-xl p-3 text-left">
                          <div className="flex items-center gap-1.5 mb-1">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                matched.printerRole === 'hybrid'
                                  ? 'bg-indigo-500'
                                  : matched.printerRole === 'color'
                                    ? 'bg-purple-500'
                                    : 'bg-gray-500'
                              }`}
                            />
                            <p className="text-xs font-semibold text-gray-900 dark:text-white">
                              {roleHeading}
                            </p>
                          </div>
                          <p className="text-[11px] font-medium text-blue-600 dark:text-blue-400 mb-1">
                            {matched.reason}
                          </p>
                          <p className="text-[11px] leading-relaxed text-gray-600 dark:text-gray-300">
                            {matched.detailReason || matched.reason}
                          </p>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>

            {/* Right Side of Zone 2: Balanced Medium Vertical Rail Aligned with Payment Paid & Preview/Menu */}
            <div className="flex flex-col items-stretch sm:items-end gap-2 shrink-0 sm:w-[184px]">
              {(isCancelled || isFailed || job.job_status === 'completed') && !isThisJobPrinting && !isThisJobCancelling && (
                <div className="flex flex-col items-start sm:items-end gap-1.5 w-full">
                  <span className={`status-indicator tracking-[0.015em] ${getStatusColor(isCancelled || isFailed ? 'cancelled' : job.job_status)}`}>
                    {getStatusIcon(isCancelled || isFailed ? 'cancelled' : job.job_status)}
                    {isCancelled ? 'Cancelled' : isFailed ? 'Payment Failed' : job.job_status.charAt(0).toUpperCase() + job.job_status.slice(1)}
                  </span>
                  {job.job_status === 'completed' && (job.completed_at || job.updated_at || printDurations.has(job.id)) && (
                    <span className="status-indicator bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-300 text-xs tracking-[0.015em] whitespace-nowrap">
                      {(job.completed_at || job.updated_at) && (
                        <>Printed at: {new Date(job.completed_at || job.updated_at).toLocaleDateString([], { day: 'numeric', month: 'short' })},{' '}
                          {new Date(job.completed_at || job.updated_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </>
                      )}
                      {(job.processing_time_seconds || printDurations.get(job.id)) && (
                        <> · ⏱ {(job.processing_time_seconds || printDurations.get(job.id))?.toFixed(1)}s taken</>
                      )}
                    </span>
                  )}
                  {isCancelled && job.updated_at && (
                    <span className="status-indicator bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 text-xs tracking-[0.015em]">
                      {new Date(job.updated_at).toLocaleDateString([], { day: 'numeric', month: 'short' })},{' '}
                      {new Date(job.updated_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  )}
                </div>
              )}

              {isThisJobPrinting && !isThisJobCancelling && printingStartTimes.has(job.id) && (
                <div className="flex items-center justify-end text-xs font-medium text-gray-500 dark:text-gray-400 tabular-nums w-full">
                  <ElapsedTimer startTime={printingStartTimes.get(job.id)!} />
                </div>
              )}

              {isThisJobCancelling ? (
                <button
                  disabled
                  className="btn-danger w-full justify-center opacity-90 cursor-default"
                >
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin mr-2"></div>
                  Cancelling...
                </button>
              ) : isThisJobPrinting ? (
                <div className="flex items-center justify-end gap-2 w-max min-w-full sm:self-end">
                  <button
                    disabled
                    className="btn-primary flex-1 justify-center px-3 py-2 opacity-90 cursor-default whitespace-nowrap"
                  >
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin mr-1.5 shrink-0"></div>
                    {phaseLabel}
                  </button>
                  <button
                    onClick={() => handleCancelJob(job)}
                    className="btn-danger shrink-0 px-3 py-2"
                  >
                    <X className="h-4 w-4 mr-1.5 shrink-0" />
                    Cancel
                  </button>
                </div>
              ) : (job.job_status === 'pending' || job.job_status === 'printing') && !isCancelled ? (
                <button
                  onClick={() => handleQuickPrint(job, assignmentsByJobId.get(job.id)?.printerName)}
                  disabled={printingJobs.has(job.id) || isJobDownloading}
                  title={isJobDownloading ? 'Waiting for WhatsApp file download to complete' : undefined}
                  className={`btn-primary w-full justify-center py-2 ${isJobDownloading ? 'opacity-60 cursor-not-allowed' : ''}`}
                >
                  {isJobDownloading ? (
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin mr-2" />
                  ) : (
                    <Printer className="h-4 w-4 mr-2" />
                  )}
                  {getBundledFiles(job).length > 1 ? `Print All (${getBundledFiles(job).length})` : isJobDownloading ? 'Waiting for File...' : 'Print Now'}
                </button>
              ) : job.job_status === 'completed' && !isCancelled ? (
                <button
                  onClick={() => handleQuickPrint(job)}
                  disabled={printingJobs.has(job.id) || isJobDownloading}
                  className="btn-secondary w-full justify-center py-2 text-xs"
                  title="Reprint this order"
                >
                  <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                  Reprint
                </button>
              ) : null}
            </div>
          </div>

          {isJobDownloading && (() => {
            const pct = Math.max(0, Math.min(100, Math.round((job as any).download_progress || 0)));
            const downloadedMb = (((job as any).download_bytes || 0) / (1024 * 1024)).toFixed(1);
            const totalMb = (((job as any).total_bytes || 0) / (1024 * 1024)).toFixed(1);
            return (
              <div className="bg-blue-50/80 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 rounded-xl px-4 py-3">
                <div className="flex items-center justify-between text-xs font-medium text-blue-700 dark:text-blue-300 mb-1.5 tabular-nums">
                  <span className="inline-flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
                    Downloading WhatsApp file...
                  </span>
                  <span>
                    {(job as any).total_bytes ? `${downloadedMb} / ${totalMb} MB · ` : ''}
                    {pct}%
                  </span>
                </div>
                <div className="w-full h-2 bg-blue-100 dark:bg-blue-900/60 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-blue-500 to-indigo-600 rounded-full transition-all duration-300 ease-out"
                    style={{ width: `${Math.max(4, pct)}%` }}
                  />
                </div>
              </div>
            );
          })()}

          {(() => {
            const bundledFiles = getBundledFiles(job);
            if (bundledFiles.length <= 1) return null;
            return (
              <div className="bg-indigo-50/60 dark:bg-indigo-950/25 border border-indigo-100 dark:border-indigo-900/40 rounded-xl px-3.5 py-2.5 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                  Files included in this combined order ({bundledFiles.length})
                </p>
                <div className="space-y-1">
                  {bundledFiles.map((bf, idx) => (
                    <div key={`${job.id}-bf-${idx}`} className="flex items-center justify-between gap-2 text-xs text-gray-700 dark:text-gray-200 bg-white/80 dark:bg-gray-800/70 px-2.5 py-1.5 rounded-lg border border-indigo-100/70 dark:border-gray-700">
                      <span className="truncate font-medium">
                        {idx + 1}. {bf.fileName}
                        {bf.totalPages ? ` (${bf.totalPages}p)` : ''}
                        {bf.fileSizeMB ? ` · ${bf.fileSizeMB} MB` : ''}
                      </span>
                      {bf.filePath && bf.fileName?.toLowerCase().endsWith('.pdf') && (
                        <button
                          type="button"
                          onClick={() => handlePreviewPdf(job, bf.filePath)}
                          className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-300 hover:underline shrink-0"
                        >
                          Preview
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {(() => {
            const errInfo = jobPrintErrors.get(job.id);
            if (!errInfo) return null;
            return (
              <div className="bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-800/60 rounded-xl px-4 py-3 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertTriangle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                    <div className="text-xs text-red-800 dark:text-red-200 space-y-1">
                      <p className="font-bold">
                        {errInfo.isAntivirusBlocked ? 'Print Helper Blocked by Antivirus / Windows Security' : 'Print Halted to Prevent Misprint'}
                      </p>
                      <p className="leading-relaxed">{errInfo.message}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => clearJobPrintError(job.id)}
                    className="text-red-400 hover:text-red-600 shrink-0"
                    aria-label="Dismiss print error"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                {errInfo.allowManualOverride && errInfo.onRetryRaw && (
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        clearJobPrintError(job.id);
                        errInfo.onRetryRaw?.();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold transition-colors"
                    >
                      Print Original Anyway
                    </button>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Zone 3: Non-Wrapping 4-Column Print Specs on Left + Labeled Preview & More Menu on Right */}
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-5 pt-4 border-t border-gray-100 dark:border-gray-700/80">
            <div className="grid grid-cols-4 gap-6 sm:gap-9 shrink-0">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-gray-400 dark:text-gray-500">Copies</p>
                <p className="text-[14.5px] font-medium tracking-[0.015em] text-gray-800 dark:text-gray-100 mt-1.5 tabular-nums whitespace-nowrap">
                  {job.copies} {job.copies === 1 ? 'Copy' : 'Copies'}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-gray-400 dark:text-gray-500">Sides</p>
                <p className="text-[14.5px] font-medium tracking-[0.015em] text-gray-800 dark:text-gray-100 mt-1.5 whitespace-nowrap">
                  {job.print_type}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-gray-400 dark:text-gray-500">Color</p>
                <p className={`text-[14.5px] font-medium tracking-[0.015em] mt-1.5 whitespace-nowrap ${
                  String(job.color_mode).toLowerCase() === 'color'
                    ? 'text-purple-600 dark:text-purple-400'
                    : 'text-gray-800 dark:text-gray-100'
                }`}>
                  {job.color_mode}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-gray-400 dark:text-gray-500">Paper</p>
                <p className="text-[14.5px] font-medium tracking-[0.015em] text-gray-800 dark:text-gray-100 mt-1.5 whitespace-nowrap">
                  {(/single\s*sided|double\s*sided/i.test(String(job.paper_size || '')) ? 'A4' : (job.paper_size || 'A4'))} · {job.pages_per_sheet === 1 ? '1-up' : `${job.pages_per_sheet || 1}-up`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 shrink-0 sm:w-[184px]">
              {isPdfFile(job.filename) && (
                <button
                  disabled={isJobDownloading}
                  className={`btn-secondary flex-1 justify-center px-3.5 py-2 gap-2 text-sm font-medium ${isJobDownloading ? 'opacity-50 cursor-not-allowed' : ''}`}
                  title={isJobDownloading ? 'Waiting for WhatsApp file download to complete' : 'Preview & Edit PDF'}
                  onClick={() => handlePreviewPdf(job)}
                >
                  <FileText className="h-4 w-4 shrink-0" />
                  <span>Preview</span>
                </button>
              )}

              <ActionMenu items={actionItems} buttonClassName="btn-secondary p-2.5 shrink-0" />
            </div>
          </div>
        </div>
      </div>
    );
  };

  // Load available paper sizes
  useEffect(() => {
    const loadPaperSizes = async () => {
      if (window.electron) {
        try {
          const result = await window.electron.getAvailablePaperSizes();
          if (result.success && result.paperSizes) {
            setAvailablePaperSizes(result.paperSizes);
          }
        } catch (error) {
          console.error('Failed to load paper sizes:', error);
        }
      }
    };

    loadPaperSizes();
  }, []);

  // Listen for download updates and fetching initial state
  useEffect(() => {
    if (!window.electron?.onDownloadUpdate || !window.electron?.downloadStatus) return;

    // Fetch initial status
    window.electron.downloadStatus().then((data) => {
      console.log('📦 [JOBLIST] Initial download status:', data);
      const newStates = new Map<string, { status: string; progress: number; filePath?: string }>();
      for (const item of data.downloading || []) {
        newStates.set(item.jobId, { status: item.status, progress: item.progress });
      }
      for (const item of data.downloaded || []) {
        newStates.set(item.jobId, { status: 'completed', progress: 100, filePath: item.filePath });
      }
      setDownloadStates(newStates);
    }).catch(err => console.error('Failed to fetch download status:', err));

    // Listen for updates
    const unsubscribe = window.electron.onDownloadUpdate((data) => {
      const newStates = new Map<string, { status: string; progress: number; filePath?: string }>();
      for (const item of data.downloading || []) {
        newStates.set(item.jobId, { status: item.status, progress: item.progress });
      }
      for (const item of data.downloaded || []) {
        newStates.set(item.jobId, { status: 'completed', progress: 100, filePath: item.filePath });
      }
      setDownloadStates(newStates);
    });

    return () => unsubscribe?.();
  }, []);


  // Safety: If any locally tracked job becomes 'completed' or 'cancelled' after finishing externally, clear its timer
  useEffect(() => {
    printingStartTimes.forEach((_, jobId) => {
      const job = jobs.find(j => j.id === jobId);
      if (job && (job.job_status === 'completed' || job.job_status === 'cancelled') && !printingJobs.has(jobId)) {
        clearLocalPrintTracking(jobId);
      }
    });
  }, [jobs, printingStartTimes, printingJobs]);

  // Check active Native Print Engine capabilities once on mount
  useEffect(() => {
    const checkPdfTools = async () => {
      if (window.electron?.checkNativePrintEngine) {
        try {
          const res = await window.electron.checkNativePrintEngine();
          if (res?.success) {
            if (res.pdfToPrinterAvailable && res.sumatraAvailable) {
              setPrintEngineLabel('PDFtoPrinter (Vector) + SumatraPDF');
            } else if (res.pdfToPrinterAvailable) {
              setPrintEngineLabel('PDFtoPrinter (Vector)');
            } else if (res.sumatraAvailable) {
              setPrintEngineLabel('SumatraPDF');
            }
          }
        } catch (error) {
          console.error('Failed to check print engine status:', error);
        }
      }
      refreshPrinterQueues();
    };

    checkPdfTools();
  }, [refreshPrinterQueues]);

  const filteredJobs = jobs
    .filter(job => !deletedJobIds.has(job.id))
    .filter(job => {
      // CRITICAL: Ignore orders that are still uploading.
      if (job.file_url === '__uploading__') {
        return false;
      }

      // Determine effective status (priority: completed > cancelled > failed payment > original status)
      const isFailed = job.payment_status === 'failed';
      let effectiveStatus = job.job_status;
      
      if (job.job_status === 'completed') {
        effectiveStatus = 'completed';
      } else if (cancelledJobIds.has(job.id) || isFailed || job.job_status === 'cancelled') {
        effectiveStatus = 'cancelled';
      }
      
      if (filters.status === 'pending') {
        if (effectiveStatus !== 'pending' && effectiveStatus !== 'printing') {
          return false;
        }
      } else if (filters.status !== 'all' && effectiveStatus !== filters.status) {
        return false;
      }

      if (filters.paymentStatus !== 'all' && job.payment_status !== filters.paymentStatus) {
        return false;
      }

      if (filters.searchQuery && !jobMatchesSearch(job, filters.searchQuery)) {
        return false;
      }

      return true;
    })
    .sort((a, b) => {
      // 1. Sort by Status Priority
      // Priority: Printing (0) > Pending (1) > Others (2)
      const getStatusPriority = (status: string) => {
        if (status === 'printing') return 0;
        if (status === 'pending') return 1;
        if (status === 'completed') return 2;
        return 3; // cancelled, failed
      };

      const priorityA = getStatusPriority(a.job_status);
      const priorityB = getStatusPriority(b.job_status);

      if (priorityA !== priorityB) {
        return priorityA - priorityB;
      }

      if (priorityA >= 2) {
        // For completed/cancelled jobs, sort by updated_at (newest first)
        const dateA = new Date(a.updated_at || a.created_at).getTime();
        const dateB = new Date(b.updated_at || b.created_at).getTime();
        return dateB - dateA;
      }

      // 2. Secondary Sort: Date (Newest First) for printing/pending
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });

  const handleFilterChange = (e: React.ChangeEvent<HTMLSelectElement | HTMLInputElement>) => {
    const { name, value } = e.target;
    setFilters(prevFilters => ({
      ...prevFilters,
      [name]: value,
    }));
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'pending':
        return <Clock className="h-4 w-4" />;
      case 'printing':
        return <Printer className="h-4 w-4" />;
      case 'completed':
        return <Check className="h-4 w-4" />;
      case 'cancelled':
        return <AlertTriangle className="h-4 w-4" />;
      default:
        return <AlertTriangle className="h-4 w-4" />;
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'pending':
        return 'status-pending';
      case 'printing':
        return 'status-pending';
      case 'completed':
        return 'status-completed';
      case 'cancelled':
        return 'status-cancelled';
      default:
        return 'status-cancelled';
    }
  };

  const getPaymentStatusColor = (status: string) => {
    switch (status) {
      case 'paid':
        return 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300';
      case 'pending':
        return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-300';
      case 'failed':
        return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-300';
      default:
        return 'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-300';
    }
  };

  const formatDate = (dateString: string) => {
    try {
      return new Date(dateString).toLocaleString();
    } catch {
      return 'Invalid date';
    }
  };

  const downloadFile = async (fileUrl: string, filename: string) => {
    try {
      const response = await fetch(fileUrl);
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (error) {
      console.error('Error downloading file:', error);
      alert('Failed to download file');
    }
  };

  // Get configured printer for paper size
  const getConfiguredPrinter = (paperSize: string) => {
    try {
      const printerConfigs = JSON.parse(localStorage.getItem('printer-configs') || '[]');
      const config = printerConfigs.find((c: any) => c.paperSize === paperSize);

      if (config && config.printers && config.printers.length > 0) {
        // Return the first configured printer for this paper size
        return config.printers[0];
      }

      return null;
    } catch (error) {
      console.error('Error getting printer config:', error);
      return null;
    }
  };

  // Test printer function with paper size
  const testPrinter = async (printerName: string) => {
    if (!window.electron) {
      alert('Print functionality is only available in the desktop app');
      return;
    }

    setTestingPrinter(printerName);

    try {
      console.log('🧪 Testing printer with paper size:', { printerName, paperSize: selectedPaperSize });
      const result = await window.electron.testPrint(printerName, selectedPaperSize);
      console.log('🧪 Test result:', result);

      if (result.success) {
        // Show success notification
        const event = new CustomEvent('show-notification', {
          detail: {
            type: 'success',
            message: `Test print sent to ${printerName} with ${selectedPaperSize} paper successfully!`
          }
        });
        window.dispatchEvent(event);
      } else {
        // Show error notification
        const event = new CustomEvent('show-notification', {
          detail: {
            type: 'error',
            message: `Test print failed: ${result.error}`
          }
        });
        window.dispatchEvent(event);
      }

      setPrintResults(prev => ({
        ...prev,
        [printerName]: {
          success: result.success,
          message: result.success ? `Test print successful with ${selectedPaperSize}!` : undefined,
          error: result.error
        }
      }));
    } catch (error) {
      console.error('❌ Test print error:', error);

      setPrintResults(prev => ({
        ...prev,
        [printerName]: {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        }
      }));

      // Show error notification
      const event = new CustomEvent('show-notification', {
        detail: {
          type: 'error',
          message: `Test print error: ${error instanceof Error ? error.message : 'Unknown error'}`
        }
      });
      window.dispatchEvent(event);
    } finally {
      setTestingPrinter(null);
    }
  };

  // Download file for direct printing
  const downloadFileForDirectPrinting = async (job: PrintJob) => {
    if (!window.electron) {
      alert('Print functionality is only available in the desktop app');
      return null;
    }

    try {
      // First download the file
      const result = await window.electron.openFileForPrinting(job.file_url, job.filename);

      if (!result.success) {
        throw new Error(result.error || 'Failed to download file');
      }

      console.log('✅ File downloaded for direct printing:', result.filePath);
      setDownloadedFilePath(result.filePath);

      return result.filePath;
    } catch (error) {
      console.error('❌ Failed to download file for direct printing:', error);
      return null;
    }
  };

  // Direct Windows printing
  const handleDirectWindowsPrint = async (job: PrintJob, printerName: string, paperSize: string, copies: number, colorMode: string, printType: string) => {
    if (!window.electron) {
      alert('Print functionality is only available in the desktop app');
      return;
    }

    setPrintingJobs(prev => new Set(prev).add(job.id));
    clearJobPrintError(job.id);
    setPrintOutput('');
    setShowPrintOutput(true);

    try {
      // First download the file
      const filePath = await downloadFileForDirectPrinting(job);

      if (!filePath) {
        throw new Error('Failed to download file for printing');
      }

      // Check if it's a PDF file
      const isPdf = job.filename.toLowerCase().endsWith('.pdf');

      if (isPdf) {
        // Always route PDFs through the native pipeline so slip/on-page ID is embedded
        // into a processed PDF file before printer command is sent.
        const result = await window.electron.downloadAndPrintFile(
          filePath,
          job.filename,
          printerName,
          copies,
          paperSize,
          colorMode,
          printType,
          1,
          'portrait',
          buildOrderMarkPayload(job),
          {
            margin: marginSetting,
            selectedPages: !job.processed_file_path && job.selected_pages?.length ? job.selected_pages : null,
            fallbackFileUrl: filePath || job.file_url
          }
        );

        if (!result.success) {
          throw new Error(result.error || 'PDF printing failed');
        }

        setSpoolPollUntilMs(Date.now() + 45000);
        refreshPrinterQueues();
        console.log('✅ PDF printing completed:', result);

        const usedEngine = result.engine || printEngineLabel;
        setPrintOutput(prev => prev + `PDF print job sent successfully to ${printerName}!\n\nEngine: ${usedEngine}\n`);
      } else {
        // Use direct Windows printing for non-PDFs
        const result = await window.electron.directPrintWindows(
          filePath,
          printerName,
          paperSize,
          copies,
          colorMode,
          printType
        );

        if (!result.success) {
          throw new Error(result.error || 'Direct printing failed');
        }

        console.log('✅ Direct Windows printing completed:', result);

        setPrintOutput(prev => prev + `Print job sent successfully!\nA command window should have opened to execute the print.\n\nIf you don't see any printing activity, please check the command window for details.\n`);
      }

      // Show success notification
      const event = new CustomEvent('show-notification', {
        detail: {
          type: 'success',
          message: `Print job sent to ${printerName} on ${paperSize} paper.`
        }
      });
      window.dispatchEvent(event);

      // Mark job as completed
      onMarkPrinted(job.id);

    } catch (error) {
      console.error('❌ Direct Windows printing failed:', error);

      setPrintOutput(prev => prev + `ERROR: ${error instanceof Error ? error.message : 'Unknown error'}\n\nPlease try again or use a different printer.`);

      // Show error notification
      const event = new CustomEvent('show-notification', {
        detail: {
          type: 'error',
          message: `Direct printing failed: ${error instanceof Error ? error.message : 'Unknown error'}`
        }
      });
      window.dispatchEvent(event);
    } finally {
      clearLocalPrintTracking(job.id);
    }
  };

  // Print job with selected printer and paper size
  const handlePrintJob = async (job: PrintJob, printOptions?: any) => {
    console.log('🔍🔍🔍 JOBLIST: nupOrientation received:', printOptions?.nupOrientation);
    console.log('🔍🔍🔍 JOBLIST: typeof printOptions?.nupOrientation:', typeof printOptions?.nupOrientation);
    if (!window.electron) {
      alert('Print functionality is only available in the desktop app');
      return;
    }

    // Capture printer name for stats & active printer tracking
    const printerToUse = printOptions?.printerName || resolveBestPrinterForJob(
      job,
      loadPrinterConfigs(),
      loadPrinterColorProfiles(),
      systemPrinters,
      new Set(activePrinterByJobId.values()),
      assignmentsByJobId.get(job.id)
    ) || (availablePrinters.find(p => p.default)?.name) || availablePrinters[0]?.name;

    if (printerToUse) {
      setActivePrinterByJobId(prev => new Map(prev).set(job.id, printerToUse));
    }

    // NOTIFY PARENT COMPONENT THAT PRINTING STARTED
    if (onPrintStarted && printerToUse) {
      onPrintStarted(job.id, printerToUse, {
        paper_size: selectedPaperSize || job.paper_size,
        color_mode: selectedColorMode || job.color_mode,
        print_type: selectedPrintType || job.print_type,
        copies: selectedCopies || job.copies,
        total_pages: job.total_pages || (job as any).recipe?.source?.totalPages || 1
      });
    }

    setPrintingJobs(prev => new Set(prev).add(job.id));
    clearJobPrintError(job.id);
    setPrintOutput('');
    setShowPrintOutput(true);

    // Clear old completion data when re-printing a job
    setPrintDurations(prev => {
      const newMap = new Map(prev);
      newMap.delete(job.id);
      return newMap;
    });
    // Remove from cancelled if it was previously cancelled
    setCancelledJobIds(prev => {
      if (prev.has(job.id)) {
        const newSet = new Set(prev);
        newSet.delete(job.id);
        return newSet;
      }
      return prev;
    });

    // Track print start for queue UI
    const wasCompleted = job.job_status === 'completed';
    const printStartTime = Date.now();
    setPrintingStartTimes(prev => new Map(prev).set(job.id, printStartTime));

    // Optimistically update local printing state to prevent race conditions
    setPrintingJobs(prev => new Set(prev).add(job.id));

    // Update Supabase & WhatsApp bot to 'printing' for first-time jobs only (keep completed status intact on reprints)
    if (!wasCompleted) {
      try {
        (window.electron as any)?.markJobPrinting?.(job.id).catch(() => {});
        await updatePrintJob(job.id, { job_status: 'printing', updated_at: new Date().toISOString() });
      } catch (e) {
        console.warn('Failed to update job status to printing:', e);
      }
    }

    try {
      console.log('🖨️ Starting print job for:', job.filename);

      // 🔥 CRITICAL: Build final parameters with explicit orientation handling
      const finalNupOrientation = printOptions?.nupOrientation || 'landscape';
      console.log('🔍🔍🔍 JOBLIST: Final nupOrientation being sent to Electron:', finalNupOrientation);
      console.log('🔍🔍🔍 JOBLIST: typeof finalNupOrientation:', typeof finalNupOrientation);
      console.log('🔍🔍🔍 JOBLIST: JSON.stringify(finalNupOrientation):', JSON.stringify(finalNupOrientation));
      console.log('🔍🔍🔍 JOBLIST: About to call window.electron.downloadAndPrintFile...');

      let printerName = printOptions?.printerName;

      // If no printer selected, try to get configured printer for paper size
      if (!printerName) {
        printerName = getConfiguredPrinter(selectedPaperSize || job.paper_size);
      }

      // If still no printer, get available printers and use default
      if (!printerName) {
        const printersResult = await window.electron.getPrinters();
        if (!printersResult.success || !printersResult.printers.length) {
          throw new Error('No printers available');
        }

        const defaultPrinter = printersResult.printers.find(p => p.default) || printersResult.printers[0];
        printerName = defaultPrinter.name;
      }

      console.log('🖨️ Using printer:', printerName);
      console.log('📄 Paper size:', selectedPaperSize || job.paper_size);
      console.log('🎨 Color mode:', selectedColorMode || job.color_mode);
      console.log('📄 Print type:', selectedPrintType || job.print_type);
      console.log('🔢 Copies:', selectedCopies || job.copies);

      setPrintOutput(prev => prev + `Starting print job...\nFile: ${job.filename}\nPrinter: ${printerName}\nPaper Size: ${selectedPaperSize || job.paper_size}\nCopies: ${selectedCopies || job.copies}\nColor Mode: ${selectedColorMode || job.color_mode}\nPrint Type: ${selectedPrintType || job.print_type}\n\n`);

      // Check if it's a PDF file
      const isPdf = job.filename.toLowerCase().endsWith('.pdf');

      // Resolve locally cached or already processed file path consistently
      let localFilePath = resolveJobLocalFilePath(job);
      if (!localFilePath && window.electron?.downloadGetPath) {
        try {
          const r = await window.electron.downloadGetPath(job.id);
          if (r.success && r.filePath) localFilePath = r.filePath;
        } catch {}
      }
      const fileToUse = printOptions?.allowRawFallback
        ? (localFilePath || job.file_url)
        : (job.processed_file_path || localFilePath || job.file_url);

      if (localFilePath) {
        console.log('📁 Using cached local file for print:', localFilePath);
      }

      if (isPdf) {
        const effNupPages = selectedNupPages || job.pages_per_sheet || 1;
        const effNupOrientation = effNupPages > 1
          ? (job.nup_orientation || 'landscape')
          : (selectedNupOrientation || job.nup_orientation || 'portrait');

        const bundledFiles = getBundledFiles(job);
        const dispatchTargets = bundledFiles.length > 1
          ? bundledFiles.map(bf => ({ filePath: bf.filePath, fileName: bf.fileName }))
          : [{ filePath: fileToUse, fileName: job.filename }];

        let lastResult: any = null;
        for (let bIdx = 0; bIdx < dispatchTargets.length; bIdx++) {
          const target = dispatchTargets[bIdx];
          const baseMark = buildOrderMarkPayload(job);
          const effectiveMark = bIdx > 0 && baseMark?.orderIdentification === 'SEPARATE_SLIP'
            ? { ...baseMark, orderIdentification: 'ON_PAGE' as const }
            : baseMark;

          const result = await window.electron.downloadAndPrintFile(
            target.filePath,
            target.fileName,
            printerName,
            selectedCopies || job.copies,
            selectedPaperSize || job.paper_size,
            selectedColorMode || job.color_mode,
            selectedPrintType || job.print_type,
            effNupPages,
            effNupOrientation,
            effectiveMark,
            {
              margin: marginSetting,
              selectedPages: dispatchTargets.length === 1 && !job.processed_file_path && job.selected_pages?.length ? job.selected_pages : null,
              fallbackFileUrl: bIdx === 0 ? (localFilePath || job.file_url) : target.filePath,
              allowRawFallback: Boolean(printOptions?.allowRawFallback)
            }
          );

          if (!result.success) {
            const err: any = new Error(result.error || `PDF printing failed (${target.fileName})`);
            err.isAntivirusBlocked = Boolean((result as any).isAntivirusBlocked);
            err.allowManualOverride = Boolean((result as any).allowManualOverride);
            throw err;
          }
          lastResult = result;
        }
        const result = lastResult || { success: true, engine: printEngineLabel };

        setSpoolPollUntilMs(Date.now() + 45000);
        refreshPrinterQueues();
        console.log('✅ PDF printing completed:', result);

        const usedEngine = result.engine || printEngineLabel;
        setPrintOutput(prev => prev + `PDF print job sent successfully to ${printerName}!\n\nEngine: ${usedEngine}\n`);

        // Show success notification
        const event = new CustomEvent('show-notification', {
          detail: {
            type: 'success',
            message: `Print job sent to ${printerName} on ${selectedPaperSize || job.paper_size} paper.`
          }
        });
        window.dispatchEvent(event);

        // Wait 3 seconds to ensure printer has processed the job (simulating "last page out")
        // User requested: "after spoof complete the last printe page take about 2-3 sec"
        await new Promise(resolve => setTimeout(resolve, 3000));

        // Record duration using local startTime (avoids stale closure on currentlyPrinting)
        const duration = (Date.now() - printStartTime) / 1000; // in seconds
        setPrintDurations(prev => new Map(prev).set(job.id, duration));

        // Mark job as completed with duration IF not cancelled
        if (!cancelledJobIdsRef.current.has(job.id)) {
          onMarkPrinted(job.id, { processingTime: duration });
        }
      } else {
        // For non-PDFs, use direct Windows printing
        await handleDirectWindowsPrint(
          job,
          printerName,
          selectedPaperSize || job.paper_size,
          selectedCopies || job.copies,
          selectedColorMode || job.color_mode,
          selectedPrintType || job.print_type
        );

        // Also mark non-PDFs as printed IF not cancelled
        const duration = (Date.now() - printStartTime) / 1000;
        setPrintDurations(prev => new Map(prev).set(job.id, duration));
        if (!cancelledJobIdsRef.current.has(job.id)) {
          onMarkPrinted(job.id, { processingTime: duration });
        }
      }

    } catch (error) {
      console.error('❌ Print job failed:', error);

      // Revert status back to pending if not cancelled so a failed first print doesn't stay stuck in 'printing'
      if (!wasCompleted && !cancelledJobIdsRef.current.has(job.id)) {
        (window.electron as any)?.markJobPending?.(job.id).catch(() => {});
        updatePrintJob(job.id, { job_status: 'pending', updated_at: new Date().toISOString() }).catch(() => {});
      }

      const msg = error instanceof Error ? error.message : 'Unknown error';
      recordJobPrintError(job.id, {
        message: msg,
        isAntivirusBlocked: Boolean((error as any)?.isAntivirusBlocked),
        allowManualOverride: Boolean((error as any)?.allowManualOverride),
        onRetryRaw: (error as any)?.allowManualOverride
          ? () => handlePrintJob(job, { ...printOptions, allowRawFallback: true })
          : undefined
      });
      setPrintOutput(prev => prev + `ERROR: ${msg}\n\nPlease inspect alert on the order card.`);

      // Show error notification
      const event = new CustomEvent('show-notification', {
        detail: {
          type: 'error',
          message: `Print failed: ${msg}`
        }
      });
      window.dispatchEvent(event);
    } finally {
      clearLocalPrintTracking(job.id);
      setShowPrinterSelection(null);
    }
  };

  // Open file for manual printing
  const handleOpenForPrinting = async (job: PrintJob) => {
    if (!window.electron) {
      alert('File opening functionality is only available in the desktop app');
      return;
    }

    try {
      console.log('📂 Opening file for manual printing:', job.filename);

      const result = await window.electron.openFileForPrinting(job.file_url, job.filename);

      if (!result.success) {
        throw new Error(result.error || 'Failed to open file');
      }

      console.log('✅ File opened successfully:', result.message);

      // Show success notification
      const event = new CustomEvent('show-notification', {
        detail: {
          type: 'success',
          message: `Opened ${job.filename} for manual printing`
        }
      });
      window.dispatchEvent(event);

    } catch (error) {
      console.error('❌ Failed to open file:', error);

      // Show error notification
      const event = new CustomEvent('show-notification', {
        detail: {
          type: 'error',
          message: `Failed to open file: ${error instanceof Error ? error.message : 'Unknown error'}`
        }
      });
      window.dispatchEvent(event);
    }
  };

  // NEW: Watch for download completion of the currently previewed job
  // If the file finishes downloading while preview is open, switch to the local file
  useEffect(() => {
    if (!showPdfPreview || !previewJobId) return;

    // Check if it's currently a remote URL (http/https)
    if (showPdfPreview.startsWith('http')) {
      const downloadState = downloadStates.get(previewJobId);

      // If download just finished and we have a path
      if (downloadState?.status === 'completed' && downloadState.filePath) {
        console.log('⚡ [PREVIEW] Download finished while open! Switching to local file:', downloadState.filePath);

        // Use local-pdf:// protocol
        const localUrl = `local-pdf://read?path=${encodeURIComponent(downloadState.filePath)}`;
        setShowPdfPreview(localUrl);

        // Show notification
        const event = new CustomEvent('show-notification', {
          detail: { type: 'success', message: 'Download complete! Opening local file...' }
        });
        window.dispatchEvent(event);
      }
    }
  }, [downloadStates, previewJobId, showPdfPreview]);

  // Handle PDF preview - Optimized for INSTANT response using local cache
  const handlePreviewPdf = async (job: PrintJob, overrideLocalPath?: string) => {
    const clickTime = performance.now();
    console.log(`⚡ [PERF] Button Clicked at ${clickTime.toFixed(2)}ms`);

    // 1. Basic Validation (Sync, Fast)
    if (!job.filename.toLowerCase().endsWith('.pdf') && !overrideLocalPath) {
      const event = new CustomEvent('show-notification', {
        detail: {
          type: 'error',
          message: 'This file is not a PDF. Only PDF files can be previewed.'
        }
      });
      window.dispatchEvent(event);
      return;
    }

    // Track the job ID for the preview
    setPreviewJobId(job.id);

    // 2. Determine State (Sync, Fast)
    const hasProcessed = !!(job.has_edits && job.recipe && job.processed_file_url);
    const needsProcessing = !hasProcessed && !!(job.has_edits && job.recipe && window.electron?.processPdfWithRecipe);

    // Check if file is already downloaded locally (or explicit bundled sub-file override)
    if (overrideLocalPath) {
      setShowPdfPreview(`local-pdf://read?path=${encodeURIComponent(overrideLocalPath)}`);
      return;
    }
    const downloadState = downloadStates.get(job.id);
    const localFilePath = resolveJobLocalFilePath(job);
    const isDownloading = downloadState?.status === 'downloading';

    // Trigger download if file isn't downloaded yet (skip for whatsapp files as they are handled locally)
    const isLocalPdf = job.file_url?.startsWith('local-pdf:');
    if ((job as any).is_downloading || job.file_url === '__whatsapp_downloading__') {
      window.dispatchEvent(new CustomEvent('show-notification', {
        detail: {
          type: 'info',
          message: `File is still downloading from WhatsApp (${Math.round((job as any).download_progress || 0)}%). Preview will open once download finishes.`
        }
      }));
      return;
    }
    if (!localFilePath && !isDownloading && job.file_url && job.file_url !== '__whatsapp__' && !isLocalPdf) {
      console.log('📥 [PREVIEW] Triggering download for on-demand preview:', job.filename);
      window.electron.downloadStart(job.id, job.file_url, job.filename);
    }

    console.log('📋 [PREVIEW] Job state:', {
      jobId: job.id,
      filename: job.filename,
      hasProcessed,
      needsProcessing,
      hasLocalFile: !!localFilePath,
      isDownloading,
      localFilePath: localFilePath || 'N/A',
      processedFilePath: job.processed_file_path || 'N/A'
    });

    // 3. Determine target URL - Priority: Local processed file > Remote URL (wait for processing)
    // Use local-pdf:// protocol for local files (avoids slow base64 encoding)
    let targetUrl: string;

    // First priority: Use local PROCESSED file if available (for jobs with edits)
    if (hasProcessed && job.processed_file_path) {
      // Use query param for robust path handling (avoids colon stripping issues)
      // Format: local-pdf://read?path=C%3A%2F...
      targetUrl = `local-pdf://read?path=${encodeURIComponent(job.processed_file_path)}`;
      console.log('⚡ [PREVIEW] Using LOCAL-PDF protocol for processed file:', targetUrl);
    }
    // Second priority: Use local ORIGINAL file ONLY if NO processing needed
    else if (!needsProcessing && localFilePath) {
      targetUrl = `local-pdf://read?path=${encodeURIComponent(localFilePath)}`;
      console.log('⚡ [PREVIEW] Using LOCAL-PDF protocol for original file (no edits):', targetUrl);
    }
    // Third priority: Use processed data URL if no local processed file
    else if (hasProcessed && job.processed_file_url) {
      console.log('🔄 [PREVIEW] Using processed data URL (no local processed file)');
      targetUrl = job.processed_file_url;
    }
    // For files that need processing: show remote URL, processing will update it
    else if (needsProcessing) {
      console.log('⏳ [PREVIEW] Needs processing - showing remote URL, will update after recipe applied');
      targetUrl = job.file_url || '';
    }
    // Last resort: Download from remote URL
    else {
      console.log('🌐 [PREVIEW] No local file available, will download from URL');
      targetUrl = job.file_url || '';
    }

    const isWaOrLocal = targetUrl === '__whatsapp__';
    if (isWaOrLocal) {
      console.warn('Cannot explicitly download a local WhatsApp file. It should already be available locally.');
      const event = new CustomEvent('show-notification', {
        detail: {
          type: 'error',
          message: 'WhatsApp file is still downloading or not available yet. Please try again in a moment.'
        }
      });
      window.dispatchEvent(event);
      return;
    }

    // 4. Set states and open modal
    const renderStart = performance.now();
    console.log('⚡ [UI] Opening Preview Modal (Delay: ' + (renderStart - clickTime).toFixed(2) + 'ms)');

    // Set states in batch
    if (hasProcessed) {
      setIsPdfPreviewProcessing(false);
    } else {
      setIsPdfPreviewProcessing(needsProcessing);
      if (needsProcessing) {
        setProcessingJobs(prev => new Set(prev).add(job.id));
      }
    }

    // Open Modal
    setShowPdfPreview(targetUrl);

    // 5. Trigger Background Work (Async, Non-blocking)
    if (needsProcessing) {
      setTimeout(() => runBackgroundRecipe(job, clickTime), 0);
    }
  };

  // Separated background processing logic
  const runBackgroundRecipe = async (job: PrintJob, clickTime: number) => {
    const procStart = performance.now();
    console.log('🔄 [BG] Background processing started at +', (procStart - clickTime).toFixed(2), 'ms');

    try {
      if (!window.electron?.processPdfWithRecipe) throw new Error('Electron API missing');

      // Wait for file to be downloaded (up to 2 minutes)
      const maxWaitTime = 3600000; // 1 hour (effectively no limit)
      const startTime = Date.now();
      let localFilePath: string | undefined;

      while (Date.now() - startTime < maxWaitTime) {
        const downloadState = downloadStates.get(job.id);

        if (downloadState?.status === 'completed' && downloadState.filePath) {
          let path = downloadedFilePaths?.get(job.id) || downloadState?.filePath;
          const isWaOrLocal = job.file_url === '__whatsapp__' || job.file_url?.startsWith('local-pdf:');
          if (!path && isWaOrLocal) {
            console.error('WhatsApp file path missing from downloadedFilePaths.');
            return;
          }
          if (!path) {
            // Wait 500ms before checking again
            await new Promise(resolve => setTimeout(resolve, 500));
            continue;
          }
          localFilePath = path;
          console.log('📁 [BG] File download completed:', localFilePath);
          break;
        }

        if (downloadState?.status === 'error') {
          throw new Error('Download failed');
        }

        // FALLBACK: Check if file is already downloaded (for cached files that don't emit events)
        if (!localFilePath && window.electron.downloadGetPath) {
          try {
            const result = await window.electron.downloadGetPath(job.id);
            if (result.success && result.filePath) {
              localFilePath = result.filePath;
              console.log('📁 [BG] Found cached file via direct query:', localFilePath);
              break;
            }
          } catch (e) {
            // Ignore errors from downloadGetPath
          }
        }

        // Wait 500ms before checking again
        await new Promise(resolve => setTimeout(resolve, 500));
      }

      if (!localFilePath) {
        throw new Error('Download timeout after 1 hour');
      }

      // Show notification that we're processing
      window.dispatchEvent(new CustomEvent('show-notification', {
        detail: { type: 'info', message: 'Applying edits to preview...' }
      }));

      console.log('🔄 [BG] Processing with local file:', localFilePath);
      const result = await window.electron.processPdfWithRecipe(localFilePath, job.recipe);

      if (result.success && (result.processedUrl || result.processedPath)) {
        console.log('✅ [BG] Processing success:', result.processedUrl || result.processedPath);

        // Update job data locally
        job.processed_file_url = result.processedUrl;
        job.processed_file_path = result.processedPath;

        // Clear processing state & Update Preview with local-pdf protocol
        setPreviewJobId(job.id);

        // Use local-pdf:// protocol for processed file (faster than data URL)
        if (job.processed_file_path) {
          const processedUrl = `local-pdf://read?path=${encodeURIComponent(job.processed_file_path)}`;
          console.log('⚡ [UI] Switching to processed file via local-pdf protocol:', processedUrl);
          setShowPdfPreview(processedUrl);
        }
        setIsPdfPreviewProcessing(false); // Clear processing state
        window.dispatchEvent(new CustomEvent('show-notification', {
          detail: { type: 'success', message: 'Edits applied to preview!' }
        }));
      } else {
        console.warn('⚠️ [BG] Processing failed:', result.error);
        setIsPdfPreviewProcessing(false);
      }
    } catch (error) {
      console.error('❌ [BG] Processing error:', error);
      setIsPdfPreviewProcessing(false);
    } finally {
      setProcessingJobs(prev => {
        const newSet = new Set(prev);
        newSet.delete(job.id);
        return newSet;
      });
    }
  };

  // Handle print from preview
  const handlePrintFromPreview = (job: PrintJob) => {
    return async (printOptions: {
      printerName: string;
      paperSize: string;
      copies: number;
      colorMode: string;
      printType: string;
      nupPages: number;
      nupOrientation: string;
      excludedPages?: number[];
      contentScale?: any;
      contentRotation?: any;
      contentOffsetX?: any;
      contentOffsetY?: any;
      contentCrop?: any;
      margin?: 'off' | 'low' | 'normal';
      preProcessedPath?: string;
      scanClean?: any;
      printOrderId?: boolean;
    }) => {
      // Remove from cancelled if it was previously cancelled
      setCancelledJobIds(prev => {
        if (prev.has(job.id)) {
          const newSet = new Set(prev);
          newSet.delete(job.id);
          return newSet;
        }
        return prev;
      });

      // Clear old completion data when re-printing a job
      setPrintDurations(prev => {
        const newMap = new Map(prev);
        newMap.delete(job.id);
        return newMap;
      });

      // Track print start & active printer for queue UI
      const wasCompleted = job.job_status === 'completed';
      const startTime = Date.now();
      clearJobPrintError(job.id);
      setPrintingStartTimes(prev => new Map(prev).set(job.id, startTime));
      setPrintingJobs(prev => new Set(prev).add(job.id));
      if (printOptions.printerName) {
        setActivePrinterByJobId(prev => new Map(prev).set(job.id, printOptions.printerName));
      }
      setPhase(job.id, 'printing');

      // Close preview modal immediately so the user sees the job move into the upper Printing Now queue right away
      setShowPdfPreview(null);
      setPreviewJobId(null);
      setIsPdfPreviewProcessing(false);

      // Notify parent for stats tracking
      if (onPrintStarted) {
        onPrintStarted(job.id, printOptions.printerName, {
          paper_size: printOptions.paperSize,
          color_mode: printOptions.colorMode,
          print_type: printOptions.printType,
          copies: printOptions.copies
        });
      }

      // Only mark DB/bot as 'printing' on first-time prints (reprints stay completed in DB while local UI tracks them in queue)
      if (!wasCompleted) {
        (window.electron as any)?.markJobPrinting?.(job.id).catch(() => {});
        void updatePrintJob(job.id, { job_status: 'printing', updated_at: new Date().toISOString() }).catch((e) => {
          console.warn('Failed to update job status to printing:', e);
        });
      }

      try {
        console.log('🖨️ JobList handlePrintFromPreview called with print options:', printOptions);

        // Show loading notification
        window.dispatchEvent(new CustomEvent('show-notification', {
          detail: {
            type: 'info',
            message: `Sending print job to ${printOptions.printerName}...`
          }
        }));

        // USE PROCESSED/LOCAL FILE PATH IF AVAILABLE (also unwrap local-pdf:// protocol for WhatsApp files)
        const downloadState = downloadStates.get(job.id);
        let localFilePath =
          downloadedFilePaths?.get(job.id) ||
          (downloadState?.status === 'completed' ? downloadState.filePath : undefined) ||
          downloadState?.filePath ||
          (job as any).file_path ||
          (job as any).filePath;
        if (!localFilePath && job.file_url?.startsWith('local-pdf:')) {
          try {
            const parsed = new URL(job.file_url);
            const p = parsed.searchParams.get('path');
            if (p) localFilePath = p;
          } catch {}
        }
        if (!localFilePath && window.electron?.downloadGetPath) {
          try {
            const r = await window.electron.downloadGetPath(job.id);
            if (r.success && r.filePath) localFilePath = r.filePath;
          } catch {}
        }

        let scanCleanPath = printOptions.preProcessedPath;
        const hasScanClean = Boolean(
          !scanCleanPath &&
          printOptions.scanClean &&
          (printOptions.scanClean.global > 0 || Object.values(printOptions.scanClean.overrides || {}).some((v: any) => Number(v) > 0))
        );
        if (hasScanClean && window.electron?.saveTempProcessedPdf) {
          setPhase(job.id, 'applying_edits');
          const sourceForClean = localFilePath
            ? `local-pdf://read?path=${encodeURIComponent(localFilePath)}`
            : (job.processed_file_url || job.file_url);
          const cleanedBytes = await applyScanCleanToPdfBytes(sourceForClean, printOptions.scanClean, printOptions.colorMode !== 'BW');
          const saved = await window.electron.saveTempProcessedPdf(cleanedBytes);
          if (saved?.success && saved.processedPath) {
            scanCleanPath = saved.processedPath;
          }
        }

        let fileToPrint = scanCleanPath || job.processed_file_path || localFilePath || job.file_url;

        // Handle excluded pages and custom transformations by generating a temporary processed PDF
        const hasExclusions = printOptions.excludedPages && printOptions.excludedPages.length > 0;
        const checkTransform = (setting: any, defaultValue: any) => {
          if (!setting) return false;
          if (typeof setting === 'object' && 'global' in setting) {
            if (setting.global !== defaultValue) return true;
            if (setting.overrides && Object.keys(setting.overrides).length > 0) return true;
            return false;
          }
          return setting !== defaultValue;
        };

        const hasTransformations =
          checkTransform(printOptions.contentScale, 1.0) ||
          checkTransform(printOptions.contentRotation, 0) ||
          checkTransform(printOptions.contentOffsetX, 0) ||
          checkTransform(printOptions.contentOffsetY, 0) ||
          checkTransform(printOptions.contentCrop, null);

        const bundledFiles = getBundledFiles(job);
        const isBundledOrder = bundledFiles.length > 1;
        const targets = isBundledOrder
          ? bundledFiles.map(bf => ({ filePath: bf.filePath, fileName: bf.fileName }))
          : [{ filePath: fileToPrint, fileName: job.filename }];

        let lastResult: any = null;
        for (let tIdx = 0; tIdx < targets.length; tIdx++) {
          const t = targets[tIdx];
          let currentTargetPath = t.filePath;
          const shouldApplyRecipe =
            tIdx === 0 ? (hasExclusions || hasTransformations) : hasTransformations;

          if (shouldApplyRecipe) {
            setPhase(job.id, 'applying_edits');
            const recipeSource = isBundledOrder
              ? t.filePath
              : (scanCleanPath || localFilePath || job.processed_file_path);
            if (!window.electron?.processPdfWithRecipe || !recipeSource) {
              const err: any = new Error('Could not access source PDF to apply edits safely. Halted before printing.');
              err.allowManualOverride = true;
              throw err;
            }
            const recipe = {
              excludedPages: tIdx === 0 ? printOptions.excludedPages : undefined,
              contentScale: printOptions.contentScale,
              contentRotation: printOptions.contentRotation,
              contentOffsetX: printOptions.contentOffsetX,
              contentOffsetY: printOptions.contentOffsetY,
              contentCrop: printOptions.contentCrop
            };
            const processResult = await window.electron.processPdfWithRecipe(recipeSource, recipe);
            if (processResult && processResult.success && processResult.processedPath) {
              currentTargetPath = processResult.processedPath;
            } else {
              const err: any = new Error(
                processResult?.error || `Failed to apply edits to ${t.fileName}. Halted to prevent misprint.`
              );
              err.allowManualOverride = true;
              throw err;
            }
          }

          setPhase(job.id, 'printing');
          const baseMark = buildOrderMarkPayload(job, printOptions.printOrderId);
          const effectiveMark = tIdx > 0 && baseMark?.orderIdentification === 'SEPARATE_SLIP'
            ? { ...baseMark, orderIdentification: 'ON_PAGE' as const }
            : baseMark;

          const result = await window.electron.downloadAndPrintFile(
            currentTargetPath,
            t.fileName,
            printOptions.printerName,
            printOptions.copies,
            printOptions.paperSize,
            printOptions.colorMode,
            printOptions.printType,
            printOptions.nupPages,
            printOptions.nupOrientation,
            effectiveMark,
            {
              margin: printOptions.margin || marginSetting,
              selectedPages: !isBundledOrder && !job.processed_file_path && !hasExclusions && job.selected_pages?.length ? job.selected_pages : null,
              fallbackFileUrl: tIdx === 0 ? (localFilePath || job.file_url) : t.filePath,
              allowRawFallback: Boolean((printOptions as any).allowRawFallback)
            }
          );

          if (!result.success) {
            const err: any = new Error(result.error || `Print failed on ${printOptions.printerName} (${t.fileName})`);
            err.isAntivirusBlocked = Boolean((result as any).isAntivirusBlocked);
            err.allowManualOverride = Boolean((result as any).allowManualOverride);
            throw err;
          }
          lastResult = result;
        }
        const result = lastResult || { success: true };

        setSpoolPollUntilMs(Date.now() + 45000);
        refreshPrinterQueues();
        console.log('🖨️ Print result from Electron:', result);

        if (result.success) {
          console.log('✅ Print job completed successfully:', result.message);

          // Mark job as completed
          const duration = (Date.now() - startTime) / 1000;
          if (!cancelledJobIdsRef.current.has(job.id)) {
            onMarkPrinted(job.id, { processingTime: duration });
          }

          window.dispatchEvent(new CustomEvent('show-notification', {
            detail: {
              type: 'success',
              message: `Print job sent to ${printOptions.printerName} successfully! ${printOptions.nupPages > 1 ? `${printOptions.nupPages} pages per sheet (${printOptions.nupOrientation})` : ''}`
            }
          }));
        } else {
          console.error('❌ Print job failed:', result.error);
          if (!wasCompleted && !cancelledJobIdsRef.current.has(job.id)) {
            (window.electron as any)?.markJobPending?.(job.id).catch(() => {});
            updatePrintJob(job.id, { job_status: 'pending', updated_at: new Date().toISOString() }).catch(() => {});
          }
          window.dispatchEvent(new CustomEvent('show-notification', {
            detail: {
              type: 'error',
              message: `Print failed on ${printOptions.printerName}: ${result.error || 'Unknown error'}`
            }
          }));
        }
      } catch (error) {
        console.error('❌ Print error in handlePrintFromPreview:', error);
        if (!wasCompleted && !cancelledJobIdsRef.current.has(job.id)) {
          (window.electron as any)?.markJobPending?.(job.id).catch(() => {});
          updatePrintJob(job.id, { job_status: 'pending', updated_at: new Date().toISOString() }).catch(() => {});
        }
        const errMsg = error instanceof Error ? error.message : 'Unknown error';
        recordJobPrintError(job.id, {
          message: errMsg,
          isAntivirusBlocked: Boolean((error as any)?.isAntivirusBlocked),
          allowManualOverride: Boolean((error as any)?.allowManualOverride),
          onRetryRaw: (error as any)?.allowManualOverride
            ? () => handlePrintFromPreview(job)({ ...printOptions, allowRawFallback: true } as any)
            : undefined
        });
        window.dispatchEvent(new CustomEvent('show-notification', {
          detail: {
            type: 'error',
            message: `Print error on ${printOptions.printerName}: ${errMsg}`
          }
        }));
      } finally {
        clearLocalPrintTracking(job.id);
      }
    };
  };

  // Single-click "Print Now". Mirrors the preview pipeline (download -> apply
  // recipe -> downloadAndPrintFile) but without opening any popup. Honors the
  // Dashboard's pre-fetch and recipe queues: any phase whose output is already
  // ready is skipped entirely.
  const handleQuickPrint = async (originalJob: PrintJob, preferredPrinterName?: string) => {
    if (!window.electron) {
      alert('Print functionality is only available in the desktop app');
      return;
    }
    if ((originalJob as any).is_downloading || originalJob.file_url === '__whatsapp_downloading__') {
      window.dispatchEvent(new CustomEvent('show-notification', {
        detail: { type: 'info', message: `Please wait — file is still downloading from WhatsApp (${Math.round((originalJob as any).download_progress || 0)}%).` }
      }));
      return;
    }

    // Phase 0a - Resolve best idle printer (explicit match -> smart size+color+hybrid router -> system default)
    let printerName: string | null = preferredPrinterName || null;
    try {
      const configs = loadPrinterConfigs();
      const profiles = loadPrinterColorProfiles();
      const busySet = new Set([
        ...Array.from(activePrinterByJobId.values()),
        ...Array.from(spoolerBusyPrinters)
      ]);

      if (!printerName) {
        printerName = resolveBestPrinterForJob(
          originalJob,
          configs,
          profiles,
          systemPrinters,
          busySet,
          assignmentsByJobId.get(originalJob.id),
          erroredPrinterNames
        );
      }

      if (!printerName) {
        const printersResult = await window.electron.getPrinters();
        if (printersResult.success && printersResult.printers?.length) {
          setSystemPrinters(printersResult.printers);
          const def = printersResult.printers.find(p => p.default) || printersResult.printers[0];
          printerName = def?.name || null;
        }
      }
    } catch (e) {
      console.error('Failed to resolve printer for quick print:', e);
    }

    if (!printerName) {
      window.dispatchEvent(new CustomEvent('show-notification', {
        detail: { type: 'error', message: 'No printer available. Configure one in Printer settings.' }
      }));
      return;
    }

    // Phase 0b - Build print options, preferring the recipe.
    const recipe = originalJob.recipe;
    const recipePrint = recipe?.print;
    const paperSize = recipePrint?.paperSize || originalJob.paper_size;
    const copies = recipePrint?.copies || originalJob.copies;
    const colorMode = recipePrint?.colorMode
      ? (recipePrint.colorMode === 'color' ? 'Color' : 'BW')
      : originalJob.color_mode;
    const printType = recipePrint?.duplex !== undefined
      ? (recipePrint.duplex ? 'Double' : 'Single')
      : originalJob.print_type;
    const nupPages = recipePrint?.pagesPerSheet || originalJob.pages_per_sheet || 1;
    const nupOrientation =
      (recipePrint as any)?.nupOrientation ||
      (nupPages > 1 ? 'landscape' : (originalJob.nup_orientation || 'portrait'));
    const effectiveMargin = (recipePrint as any)?.margin || marginSetting;

    // Phase 0c - Snapshot what's already been done by background queues.
    const isReprint = originalJob.job_status === 'completed';
    const hasProcessed = !isReprint && Boolean(originalJob.processed_file_path);
    const initialDlState = downloadStates.get(originalJob.id);
    let filePathToUse =
      downloadedFilePaths?.get(originalJob.id) ||
      (initialDlState?.status === 'completed' ? initialDlState.filePath : undefined) ||
      initialDlState?.filePath ||
      (originalJob as any).file_path ||
      (originalJob as any).filePath;

    if (!filePathToUse && originalJob.file_url?.startsWith('local-pdf:')) {
      try {
        const parsed = new URL(originalJob.file_url);
        const p = parsed.searchParams.get('path');
        if (p) filePathToUse = p;
      } catch {}
    }

    // Cached-file fallback (file may be on disk but no `download-update` was
    // delivered to this renderer). Same trick runBackgroundRecipe uses.
    if (!filePathToUse && !hasProcessed && window.electron.downloadGetPath) {
      try {
        const r = await window.electron.downloadGetPath(originalJob.id);
        if (r.success && r.filePath) filePathToUse = r.filePath;
      } catch {
        // ignore
      }
    }

    const isLocalWhatsappPlaceholder = Boolean(originalJob.file_url && originalJob.file_url.startsWith('__whatsapp'));
    if (!filePathToUse && !hasProcessed && isLocalWhatsappPlaceholder) {
      window.dispatchEvent(new CustomEvent('show-notification', {
        detail: { type: 'error', message: 'Local WhatsApp file path is not ready yet or was removed.' }
      }));
      return;
    }

    const hasSelectedSubset = Array.isArray(originalJob.selected_pages) && originalJob.selected_pages.length > 0;
    const hasRecipeEdits = Boolean(
      recipe && (
        originalJob.has_edits ||
        recipe.pages?.some((p: any) => p.hasEdits) ||
        (recipe as any).excludedPages?.length ||
        (recipe as any).selectedPages?.length
      )
    );
    const needsRecipe = !hasProcessed && (hasRecipeEdits || hasSelectedSubset);
    const needsDownload = !hasProcessed && !filePathToUse && !originalJob.file_url?.startsWith('local-pdf:');

    // Common setup: clear cancelled, mark printing-started, update Supabase, etc.
    setCancelledJobIds(prev => {
      if (prev.has(originalJob.id)) {
        const newSet = new Set(prev);
        newSet.delete(originalJob.id);
        return newSet;
      }
      return prev;
    });
    setPrintDurations(prev => {
      const newMap = new Map(prev);
      newMap.delete(originalJob.id);
      return newMap;
    });

    const printStartTime = Date.now();
    clearJobPrintError(originalJob.id);
    setPrintingStartTimes(prev => new Map(prev).set(originalJob.id, printStartTime));
    setPrintingJobs(prev => new Set(prev).add(originalJob.id));
    setActivePrinterByJobId(prev => new Map(prev).set(originalJob.id, printerName!));
    setPhase(originalJob.id, needsDownload ? 'downloading' : needsRecipe ? 'applying_edits' : 'printing');

    if (onPrintStarted) {
      onPrintStarted(originalJob.id, printerName, {
        paper_size: paperSize,
        color_mode: colorMode,
        print_type: printType,
        copies,
        total_pages: originalJob.total_pages || originalJob.recipe?.source?.totalPages || 1
      });
    }

    if (!isReprint) {
      void (async () => {
        try {
          (window.electron as any)?.markJobPrinting?.(originalJob.id).catch(() => {});
          await updatePrintJob(originalJob.id, { job_status: 'printing', updated_at: new Date().toISOString() });
        } catch (e) {
          console.warn('Failed to update job status to printing:', e);
        }
      })();
    }

    // Yield 1 paint frame so the card moves to Printing Now visually before heavy IPC/PDF work starts
    await new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

    const isCancelled = () => cancelledJobIdsRef.current.has(originalJob.id);

    try {
      // Phase 1 - Download (skipped if already cached)
      if (needsDownload) {
        setPhase(originalJob.id, 'downloading');

        // Don't double-trigger if Dashboard's auto-queue already started one.
        const inFlight = downloadStates.get(originalJob.id)?.status === 'downloading';
        if (!inFlight && window.electron.downloadStart) {
          try {
            window.electron.downloadStart(originalJob.id, originalJob.file_url, originalJob.filename);
          } catch (e) {
            console.warn('downloadStart threw (will still poll):', e);
          }
        }

        // Poll for completion (mirrors runBackgroundRecipe's loop, lines 1150-1183).
        const startWait = Date.now();
        const maxWait = 3600000; // 1 hour - effectively no limit
        while (Date.now() - startWait < maxWait) {
          if (isCancelled()) throw new Error('cancelled');

          const state = downloadStates.get(originalJob.id);
          const thePath = downloadedFilePaths?.get(originalJob.id) || state?.filePath;
          if (thePath) {
            filePathToUse = thePath;
            break;
          }
          if (state?.status === 'error') {
            throw new Error('Download failed');
          }

          if (window.electron.downloadGetPath) {
            try {
              const r = await window.electron.downloadGetPath(originalJob.id);
              if (r.success && r.filePath) {
                filePathToUse = r.filePath;
                break;
              }
            } catch {
              // ignore
            }
          }

          await new Promise(resolve => setTimeout(resolve, 500));
        }

        if (!filePathToUse) throw new Error('Download timeout');
      }

      if (isCancelled()) throw new Error('cancelled');

      // Phase 2 - Apply recipe & print single or bundled PDFs cleanly (strictly halt on any failure!)
      const bundledFiles = getBundledFiles(originalJob);
      const isBundledOrder = bundledFiles.length > 1;
      const targets = isBundledOrder
        ? bundledFiles.map(bf => ({ filePath: bf.filePath, fileName: bf.fileName }))
        : [{ filePath: filePathToUse || originalJob.file_url, fileName: originalJob.filename }];

      for (let tIdx = 0; tIdx < targets.length; tIdx++) {
        const target = targets[tIdx];
        if (isCancelled()) throw new Error('cancelled');

        let phase2ProcessedPath: string | undefined;
        if (!isBundledOrder && needsRecipe && target.filePath && window.electron.processPdfWithRecipe) {
          setPhase(originalJob.id, 'applying_edits');
          const effectiveRecipe = recipe
            ? { ...recipe, selectedPages: (recipe as any).selectedPages || originalJob.selected_pages }
            : { selectedPages: originalJob.selected_pages };
          const result = await window.electron.processPdfWithRecipe(target.filePath, effectiveRecipe);
          if (result.success && result.processedPath) {
            phase2ProcessedPath = result.processedPath;
            originalJob.processed_file_path = result.processedPath;
            if (result.processedUrl) originalJob.processed_file_url = result.processedUrl;
          } else {
            const err: any = new Error(
              result?.error || `Failed to prepare customer edits for ${target.fileName}. Halted to prevent misprint.`
            );
            err.allowManualOverride = true;
            throw err;
          }
        } else if (isBundledOrder && hasRecipeEdits && target.filePath && window.electron.processPdfWithRecipe) {
          // For multi-PDF bundles, apply only shared/global Apply-to-All transformations safely to each file
          setPhase(originalJob.id, 'applying_edits');
          const sharedRecipe = {
            contentScale: (recipe as any)?.contentScale,
            contentRotation: (recipe as any)?.contentRotation,
            contentOffsetX: (recipe as any)?.contentOffsetX,
            contentOffsetY: (recipe as any)?.contentOffsetY,
            contentCrop: (recipe as any)?.contentCrop,
          };
          const hasSharedTransforms = Object.values(sharedRecipe).some(v => v !== undefined && v !== null);
          if (hasSharedTransforms) {
            const result = await window.electron.processPdfWithRecipe(target.filePath, sharedRecipe);
            if (result.success && result.processedPath) {
              phase2ProcessedPath = result.processedPath;
            } else {
              const err: any = new Error(
                result?.error || `Failed to apply shared edits to ${target.fileName}. Halted to prevent misprint.`
              );
              err.allowManualOverride = true;
              throw err;
            }
          }
        }

        if (isCancelled()) throw new Error('cancelled');

        setPhase(originalJob.id, 'printing');
        const fileToPrint =
          phase2ProcessedPath ||
          (!isBundledOrder ? originalJob.processed_file_path : undefined) ||
          target.filePath ||
          originalJob.file_url;

        const baseMark = buildOrderMarkPayload(originalJob);
        const effectiveMark = tIdx > 0 && baseMark?.orderIdentification === 'SEPARATE_SLIP'
          ? { ...baseMark, orderIdentification: 'ON_PAGE' as const }
          : baseMark;

        const result = await window.electron.downloadAndPrintFile(
          fileToPrint,
          target.fileName,
          printerName,
          copies,
          paperSize,
          colorMode,
          printType,
          nupPages,
          nupOrientation,
          effectiveMark,
          {
            margin: effectiveMargin,
            selectedPages: !isBundledOrder && !phase2ProcessedPath && !hasProcessed && hasSelectedSubset ? originalJob.selected_pages : null,
            fallbackFileUrl: tIdx === 0 ? (filePathToUse || originalJob.file_url) : target.filePath
          }
        );

        if (!result.success) {
          const err: any = new Error(result.error || `Print failed (${target.fileName})`);
          err.isAntivirusBlocked = Boolean((result as any).isAntivirusBlocked);
          err.allowManualOverride = Boolean((result as any).allowManualOverride);
          throw err;
        }
      }

      const isPdf = originalJob.filename.toLowerCase().endsWith('.pdf') || targets.some(t => t.fileName?.toLowerCase().endsWith('.pdf'));

      setSpoolPollUntilMs(Date.now() + 45000);
      refreshPrinterQueues();

      if (isPdf) {
        // Match the existing PDF flow's "last page out" wait (line 908).
        await new Promise(resolve => setTimeout(resolve, 3000));
      }

      const duration = (Date.now() - printStartTime) / 1000;
      setPrintDurations(prev => new Map(prev).set(originalJob.id, duration));

      if (!isCancelled()) {
        onMarkPrinted(originalJob.id, { processingTime: duration });
        window.dispatchEvent(new CustomEvent('show-notification', {
          detail: { type: 'success', message: `Print job sent to ${printerName}` }
        }));
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      if (msg !== 'cancelled') {
        console.error('Quick print failed:', error);
        if (!isReprint) {
          (window.electron as any)?.markJobPending?.(originalJob.id).catch(() => {});
          updatePrintJob(originalJob.id, { job_status: 'pending', updated_at: new Date().toISOString() }).catch(() => {});
        }
        recordJobPrintError(originalJob.id, {
          message: msg,
          isAntivirusBlocked: Boolean((error as any)?.isAntivirusBlocked),
          allowManualOverride: Boolean((error as any)?.allowManualOverride),
          onRetryRaw: (error as any)?.allowManualOverride
            ? () => handlePrintJob(originalJob, { printerName, allowRawFallback: true })
            : undefined
        });
        window.dispatchEvent(new CustomEvent('show-notification', {
          detail: { type: 'error', message: `Print failed: ${msg}` }
        }));
      }
    } finally {
      clearLocalPrintTracking(originalJob.id);
    }
  };

  // Show job details
  const handleViewJobDetails = (job: PrintJob) => {
    setSelectedJob(job);
    setShowJobDetails(true);
  };

  const handleRecordPaymentReceived = async (job: PrintJob) => {
    if (job.payment_status === 'paid') return;
    setRecordingPaymentJobId(job.id);
    try {
      const { error } = await updatePrintJob(job.id, { payment_status: 'paid' });
      if (error) throw new Error(error.message);
      onJobUpdated?.(job.id, { payment_status: 'paid' });
      setSelectedJob((prev) => (prev && prev.id === job.id ? { ...prev, payment_status: 'paid' } : prev));
      window.dispatchEvent(
        new CustomEvent('show-notification', {
          detail: { type: 'success', message: 'Payment recorded as paid in PrintGet.' }
        })
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Unknown error';
      window.dispatchEvent(
        new CustomEvent('show-notification', {
          detail: { type: 'error', message: `Could not update payment: ${msg}` }
        })
      );
    } finally {
      setRecordingPaymentJobId(null);
    }
  };

  // Handle delete job — only printed (completed) jobs can be deleted
  const handleDeleteJob = (job: PrintJob) => {
    if (job.job_status !== 'completed') {
      window.dispatchEvent(new CustomEvent('show-notification', {
        detail: {
          type: 'error',
          message: 'Only printed jobs can be deleted.'
        }
      }));
      return;
    }
    setSelectedJob(job);
    setShowDeleteConfirmation(true);
  };

  // Confirm delete job (only completed/printed jobs; hides locally while leaving server record intact)
  const confirmDeleteJob = async () => {
    if (!selectedJob) return;
    if (selectedJob.job_status !== 'completed') {
      setShowDeleteConfirmation(false);
      return;
    }

    setIsDeleting(true);

    try {
      setDeletedJobIds(prev => new Set(prev).add(selectedJob.id));

      // Clean up local cached web/WhatsApp files when the user clears a printed job
      window.electron?.downloadDelete?.(selectedJob.id).catch(() => {});
      (window.electron as any)?.whatsappRemoveJob?.(selectedJob.id, { onlyIfPrinted: true }).catch(() => {});

      const event = new CustomEvent('show-notification', {
        detail: {
          type: 'success',
          message: `Job "${truncateFilename(selectedJob.filename, 20)}" removed from dashboard`
        }
      });
      window.dispatchEvent(event);

      setShowDeleteConfirmation(false);

    } catch (error) {
      console.error('Error deleting job:', error);

      const event = new CustomEvent('show-notification', {
        detail: {
          type: 'error',
          message: `Failed to delete job: ${error instanceof Error ? error.message : 'Unknown error'}`
        }
      });
      window.dispatchEvent(event);

    } finally {
      setIsDeleting(false);
    }
  };

  // Handle cancel job
  const handleCancelJob = (job: PrintJob) => {
    setSelectedJob(job);
    setShowCancelConfirmation(true);
  };

  // Confirm cancel job
  const confirmCancelJob = async () => {
    if (!selectedJob) return;

    setIsCancelling(true);
    // Immediately show cancelling state in UI
    setCancellingJobs(prev => new Set(prev).add(selectedJob.id));

    try {
      const { error } = await updatePrintJob(selectedJob.id, {
        job_status: 'cancelled',
        updated_at: new Date().toISOString()
      });

      if (error) {
        throw new Error(error.message);
      }

      // Clear printing state if this job was printing
      (window.electron as any)?.markJobPending?.(selectedJob.id).catch(() => {});
      (window.electron as any)?.whatsappRemoveJob?.(selectedJob.id, { cancelOnly: true }).catch(() => {});
      clearLocalPrintTracking(selectedJob.id);

      // Add to cancelled jobs set for UI update
      setCancelledJobIds(prev => new Set(prev).add(selectedJob.id));

      const cancelledAtIso = new Date().toISOString();
      onJobUpdated?.(selectedJob.id, { job_status: 'cancelled', updated_at: cancelledAtIso });

      // Update the job in the local state
      const updatedJob = {
        ...selectedJob,
        job_status: 'cancelled' as const,
        updated_at: cancelledAtIso
      };

      setSelectedJob(updatedJob);

      // Show success notification
      const event = new CustomEvent('show-notification', {
        detail: {
          type: 'success',
          message: `Job "${truncateFilename(selectedJob.filename, 20)}" cancelled successfully`
        }
      });
      window.dispatchEvent(event);

      // Close confirmation modal
      setShowCancelConfirmation(false);

    } catch (error) {
      console.error('Error cancelling job:', error);

      // Show error notification
      const event = new CustomEvent('show-notification', {
        detail: {
          type: 'error',
          message: `Failed to cancel job: ${error instanceof Error ? error.message : 'Unknown error'}`
        }
      });
      window.dispatchEvent(event);

    } finally {
      setIsCancelling(false);
      if (selectedJob) {
        setCancellingJobs(prev => {
          const newSet = new Set(prev);
          newSet.delete(selectedJob.id);
          return newSet;
        });
      }
    }
  };

  const handleIndicatorClick = (e: React.MouseEvent, job: PrintJob) => {
    e.stopPropagation();
    const state = downloadStates.get(job.id);
    const status = state?.status || 'idle';

    if (status === 'downloading') {
      window.electron?.downloadPause?.(job.id);
    } else if (status === 'paused') {
      window.electron?.downloadResume?.(job.id);
    } else if (status === 'completed') {
      setShowDownloadManager(true);
    } else {
      // Idle or error -> Start download
      const isWaOrLocal = (job as any).is_downloading || job.file_url?.startsWith('__whatsapp') || job.file_url?.startsWith('local-pdf:');
      if (isWaOrLocal) {
        return;
      }
      console.log('Starting download for:', job.filename);
      window.electron?.downloadStart?.(job.id, job.file_url, job.filename);
    }
  };

  // Calculate queue positions for pending jobs (FIFO by created_at)
  const queuePositions = useMemo(() => {
    const positions = new Map<string, number>();
    const pendingJobs = jobs
      .filter(j => j.job_status === 'pending' && !cancelledJobIds.has(j.id) && !deletedJobIds.has(j.id))
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    pendingJobs.forEach((job, idx) => {
      positions.set(job.id, idx + 1);
    });
    return positions;
  }, [jobs, cancelledJobIds, deletedJobIds]);

  // Computed multi-printer queue layout: all active printing jobs + 1 matched Ready-to-Print slot per idle printer
  const { topJobs, isPrintingNow, queueUpNext, queueJobIds, assignmentsByJobId } = useMemo(() => {
    const searchFilteredJobs = jobs.filter(job => {
      if (!filters.searchQuery) return true;
      return jobMatchesSearch(job, filters.searchQuery);
    });

    const printing = searchFilteredJobs.filter(j =>
      !deletedJobIds.has(j.id) &&
      !cancellingJobs.has(j.id) && (
        j.job_status === 'printing' ||
        printingJobs.has(j.id) ||
        printingStartTimes.has(j.id)
      )
    );
    const printingIds = new Set(printing.map(j => j.id));

    const pending = searchFilteredJobs
      .filter(j =>
        j.job_status === 'pending' &&
        j.payment_status !== 'failed' &&
        !cancelledJobIds.has(j.id) &&
        !deletedJobIds.has(j.id) &&
        !cancellingJobs.has(j.id) &&
        !printingIds.has(j.id)
      )
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

    const configs = loadPrinterConfigs();
    const profiles = loadPrinterColorProfiles();
    const result = computeMultiPrinterQueue(
      printing,
      pending,
      configs,
      profiles,
      systemPrinters,
      activePrinterByJobId,
      printingStartTimes,
      Date.now(),
      spoolerBusyPrinters,
      erroredPrinterNames
    );

    const ids = new Set<string>();
    result.topJobs.forEach(j => ids.add(j.id));
    result.upNext.forEach(j => ids.add(j.id));

    return {
      topJobs: result.topJobs,
      isPrintingNow: printing.length > 0,
      queueUpNext: result.upNext,
      queueJobIds: ids,
      assignmentsByJobId: result.assignmentsByJobId,
    };
  }, [jobs, printingStartTimes, cancelledJobIds, deletedJobIds, printingJobs, cancellingJobs, filters.searchQuery, activePrinterByJobId, spoolerBusyPrinters, erroredPrinterNames, systemPrinters, routingConfigRevision]);

  const activeSpoolerEntries = useMemo(() => {
    return Object.entries(spoolerQueues).filter(([, q]) => q.activeJobs > 0 || q.hasError);
  }, [spoolerQueues]);

  return (
    <div className="card p-5 sm:p-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:justify-between lg:items-center mb-5 gap-3">
        <div className="flex items-center">
          <div className="w-10 h-10 bg-gradient-primary rounded-xl flex items-center justify-center shadow-soft mr-3">
            <FileText className="h-5 w-5 text-white" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">Print Jobs</h2>
            <p className="text-sm text-gray-600 dark:text-gray-400">{jobs.length} jobs</p>
          </div>
        </div>
        {activeSpoolerEntries.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {activeSpoolerEntries.map(([prn, q]) => (
              <span
                key={prn}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${
                  q.hasError
                    ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-300 dark:border-red-800/60'
                    : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800/60'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${q.hasError ? 'bg-red-500' : 'bg-amber-500 animate-pulse'}`} />
                <span className="max-w-[140px] truncate">{prn}</span>
                <span>{q.hasError ? `· ${q.errorText || 'Error'}` : `· ${q.activeJobs} printing in queue`}</span>
              </span>
            ))}
          </div>
        )}
        {/* Downloads & universal Margin controls moved to Settings → Downloads & Margin */}
      </div>



      {/* PDF Preview Modal */}
      {showPdfPreview && (
        <Modal isOpen={!!showPdfPreview} onClose={() => { setShowPdfPreview(null); setIsPdfPreviewProcessing(false); }} title="" maxWidth="max-w-4xl" showCloseButton={false}>
          <PdfPreview
            isProcessing={isPdfPreviewProcessing}
            isDownloading={previewJobId ? downloadStates.get(previewJobId)?.status === 'downloading' : false}
            downloadProgress={previewJobId ? downloadStates.get(previewJobId)?.progress || 0 : 0}
            fileUrl={showPdfPreview}
            fallbackUrl={(() => {
              const job = jobs.find(j => j.id === previewJobId);
              return job ? (job.processed_file_url || job.file_url) : undefined;
            })()}
            jobData={(() => {
              const job = jobs.find(j => j.id === previewJobId);
              if (!job) return undefined;
              const nup = job.pages_per_sheet || 1;
              return {
                filename: job.filename,
                order_identification: job.order_identification,
                paper_size: job.paper_size,
                copies: job.copies,
                color_mode: job.color_mode as 'BW' | 'Color',
                print_type: job.print_type as 'Single' | 'Double',
                pages_per_sheet: nup,
                nup_orientation: nup > 1 ? (job.nup_orientation || 'landscape') : (job.nup_orientation || 'portrait'),
                margin: marginSetting,
                selected_pages: job.processed_file_path ? undefined : job.selected_pages
              };
            })()}
            onPrint={(() => {
              const job = jobs.find(j => j.id === previewJobId);
              if (!job) console.warn('⚠️ Job not found for preview ID:', previewJobId);
              return job ? handlePrintFromPreview(job) : async () => { console.error('❌ No job found for print handler'); };
            })()}
            onClose={() => { setShowPdfPreview(null); setPreviewJobId(null); setIsPdfPreviewProcessing(false); }}
          />
        </Modal>
      )}

      {/* Print Output Modal */}
      {showPrintOutput && (
        <Modal isOpen={showPrintOutput} onClose={() => setShowPrintOutput(false)} title="Print Job Status">
          <div className="bg-black text-green-400 font-mono text-sm p-4 rounded-lg h-64 overflow-y-auto mb-4">
            {printOutput || 'Waiting for print output...'}
          </div>

          <div className="flex justify-between">
            <p className="text-sm text-gray-600 dark:text-gray-400">
              PDF files print silently via {printEngineLabel} without opening any popup windows.
            </p>
            <button
              onClick={() => setShowPrintOutput(false)}
              className="btn-primary"
            >
              Close
            </button>
          </div>
        </Modal>
      )}

      {/* Job Details Modal */}
      {selectedJob && showJobDetails && (
        <Modal
          isOpen={showJobDetails}
          onClose={() => setShowJobDetails(false)}
          title="Job Details"
        >
          <div className="space-y-4">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 bg-gradient-to-r from-blue-100 to-indigo-100 dark:from-blue-900 dark:to-indigo-900 rounded-lg flex items-center justify-center overflow-hidden">
                {isPdfFile(selectedJob.filename) && (downloadedFilePaths?.get(selectedJob.id) || selectedJob.file_url) ? (
                  <PdfThumbnail 
                    fileUrl={downloadedFilePaths?.get(selectedJob.id) || selectedJob.file_url} 
                    fallbackClassName="h-6 w-6 text-blue-600 dark:text-blue-400"
                    className="w-full h-full bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700/50"
                    canvasClassName={`w-full h-full ${selectedJob.shop_id === 'whatsapp-local' ? 'object-contain p-1' : 'object-cover'}`}
                  />
                ) : (
                  <FileText className="h-6 w-6 text-blue-600 dark:text-blue-400" />
                )}
              </div>
              <div>
                <h3 className="font-bold text-lg text-gray-900 dark:text-white break-anywhere">
                  {selectedJob.filename}
                </h3>
                <div className="flex items-center text-sm text-gray-600 dark:text-gray-400">
                  <Calendar className="h-3 w-3 mr-1" />
                  {formatDate(selectedJob.created_at)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <h4 className="font-semibold text-gray-900 dark:text-white">Pickup Order ID</h4>
                <div className="bg-gray-50 dark:bg-gray-700 p-3 rounded-lg">
                  <div className="flex items-center mb-2">
                    <Hash className="h-4 w-4 text-blue-600 mr-2" />
                    <span className="font-mono font-bold text-lg">{formatPickupOrderLabel(selectedJob)}</span>
                  </div>
                  {selectedJob.customer_name && selectedJob.customer_name !== 'Customer' && (
                    <div className="flex items-center text-sm text-gray-600 dark:text-gray-400 ml-6 mb-1">
                      <User className="h-3.5 w-3.5 mr-1.5" />
                      {selectedJob.customer_name}
                    </div>
                  )}
                  {selectedJob.customer_email && (
                    <div className="text-sm text-gray-600 dark:text-gray-400 ml-6">
                      Email: {selectedJob.customer_email}
                    </div>
                  )}
                  {selectedJob.customer_phone && (
                    <div className="text-sm text-gray-600 dark:text-gray-400 ml-6">
                      Phone: {selectedJob.customer_phone}
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="font-semibold text-gray-900 dark:text-white">Job Status</h4>
                <div className="bg-gray-50 dark:bg-gray-700 p-3 rounded-lg">
                  <div className="flex justify-between mb-2">
                    <span className="text-gray-600 dark:text-gray-400">Status:</span>
                    <div className="flex gap-2">
                      {selectedJob.has_edits && !selectedJob.processed_file_url && selectedJob.job_status !== 'completed' && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowJobDetails(false);
                            if (isPdfFile(selectedJob.filename)) handlePreviewPdf(selectedJob);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-amber-100 hover:bg-amber-200 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200 font-medium cursor-pointer"
                        >
                          <Pencil className="h-3 w-3" />
                          Edit Needed
                        </button>
                      )}
                      <span className={`${getStatusColor(selectedJob.job_status)}`}>
                        {getStatusIcon(selectedJob.job_status)}
                        <span className="ml-1">{selectedJob.job_status.charAt(0).toUpperCase() + selectedJob.job_status.slice(1)}</span>
                      </span>
                    </div>
                  </div>
                  <div className="flex justify-between items-start gap-2">
                    <span className="text-gray-600 dark:text-gray-400 shrink-0">Payment:</span>
                    <div className="text-right space-y-2 min-w-0">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-xs ${getPaymentStatusColor(selectedJob.payment_status)}`}>
                        {selectedJob.payment_status.charAt(0).toUpperCase() + selectedJob.payment_status.slice(1)}
                      </span>
                      {selectedJob.payment_status !== 'paid' && (
                        <>
                          <p className="text-xs text-gray-500 dark:text-gray-400 text-left max-w-xs">
                            PhonePe and other UPI apps pay your shop directly. PrintGet is not notified by those apps, so this can stay pending until you confirm here or your customer web flow updates the order in the database.
                          </p>
                          <button
                            type="button"
                            disabled={recordingPaymentJobId === selectedJob.id}
                            onClick={() => handleRecordPaymentReceived(selectedJob)}
                            className="btn-success text-sm py-1.5 px-3 inline-flex items-center gap-1.5"
                          >
                            <Banknote className="h-4 w-4 shrink-0" />
                            {recordingPaymentJobId === selectedJob.id ? 'Saving…' : 'Record payment received'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="font-semibold text-gray-900 dark:text-white">Print Specifications</h4>
              <div className="bg-gray-50 dark:bg-gray-700 p-3 rounded-lg">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <span className="text-gray-600 dark:text-gray-400 text-sm">Copies:</span>
                    <p className="font-medium">{selectedJob.copies}</p>
                  </div>
                  <div>
                    <span className="text-gray-600 dark:text-gray-400 text-sm">Paper Size:</span>
                    <p className="font-medium">{selectedJob.paper_size}</p>
                  </div>
                  <div>
                    <span className="text-gray-600 dark:text-gray-400 text-sm">Color Mode:</span>
                    <p className="font-medium">{selectedJob.color_mode}</p>
                  </div>
                  <div>
                    <span className="text-gray-600 dark:text-gray-400 text-sm">Print Type:</span>
                    <p className="font-medium">{selectedJob.print_type}</p>
                  </div>
                  <div>
                    <span className="text-gray-600 dark:text-gray-400 text-sm">Layout:</span>
                    <p className="font-medium">
                      {selectedJob.pages_per_sheet === 1
                        ? '1-up (Normal)'
                        : `${selectedJob.pages_per_sheet}-up`}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="font-semibold text-gray-900 dark:text-white">Payment Information</h4>
              <div className="bg-gray-50 dark:bg-gray-700 p-3 rounded-lg">
                <div className="flex justify-between items-center">
                  <span className="text-gray-600 dark:text-gray-400">Total Cost:</span>
                  <span className="text-xl font-bold text-green-600 dark:text-green-400">₹{selectedJob.total_cost}</span>
                </div>
              </div>
            </div>

            {selectedJob.notes && (
              <div className="space-y-2">
                <h4 className="font-semibold text-gray-900 dark:text-white">Notes</h4>
                <div className="bg-gray-50 dark:bg-gray-700 p-3 rounded-lg">
                  <p className="text-gray-600 dark:text-gray-400">{selectedJob.notes}</p>
                </div>
              </div>
            )}

            {(() => {
              const isSelectedDownloading = isJobAwaitingDownload(selectedJob);
              return (
            <div className="flex flex-wrap gap-3 pt-4 border-t border-gray-200 dark:border-gray-700">
              {selectedJob.job_status === 'pending' && (
                <button
                  disabled={isSelectedDownloading || printingJobs.has(selectedJob.id)}
                  onClick={() => {
                    setShowJobDetails(false);
                    handleQuickPrint(selectedJob);
                  }}
                  title={isSelectedDownloading ? 'Waiting for WhatsApp file download to complete' : undefined}
                  className={`btn-primary ${isSelectedDownloading ? 'opacity-60 cursor-not-allowed' : ''}`}
                >
                  <Printer className="h-4 w-4 mr-2" />
                  {isSelectedDownloading ? 'Waiting for File...' : 'Print Now'}
                </button>
              )}

              {selectedJob.job_status === 'completed' && (
                <button
                  disabled={isSelectedDownloading || printingJobs.has(selectedJob.id)}
                  onClick={() => {
                    setShowJobDetails(false);
                    handleQuickPrint(selectedJob);
                  }}
                  title={isSelectedDownloading ? 'Waiting for WhatsApp file download to complete' : undefined}
                  className={`btn-primary ${isSelectedDownloading ? 'opacity-60 cursor-not-allowed' : ''}`}
                >
                  <RefreshCw className="h-4 w-4 mr-2" />
                  {isSelectedDownloading ? 'Waiting for File...' : 'Reprint'}
                </button>
              )}

              {selectedJob.job_status !== 'completed' && selectedJob.job_status !== 'cancelled' && (
                <button
                  onClick={() => {
                    setShowJobDetails(false);
                    onMarkPrinted(selectedJob.id);
                  }}
                  className="btn-success"
                >
                  <Check className="h-4 w-4 mr-2" />
                  Mark Completed
                </button>
              )}

              {selectedJob.job_status !== 'cancelled' && (
                <button
                  onClick={() => {
                    setShowJobDetails(false);
                    handleCancelJob(selectedJob);
                  }}
                  className="btn-warning"
                >
                  <AlertTriangle className="h-4 w-4 mr-2" />
                  Cancel Job
                </button>
              )}

              <button
                disabled={isSelectedDownloading}
                onClick={() => downloadFile(selectedJob.file_url, selectedJob.filename)}
                title={isSelectedDownloading ? 'Waiting for WhatsApp file download to complete' : undefined}
                className={`btn-secondary ${isSelectedDownloading ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                <Download className="h-4 w-4 mr-2" />
                Download File
              </button>

              {isPdfFile(selectedJob.filename) && (
                <button
                  disabled={isSelectedDownloading}
                  onClick={() => {
                    setShowJobDetails(false);
                    handlePreviewPdf(selectedJob);
                  }}
                  title={isSelectedDownloading ? 'Waiting for WhatsApp file download to complete' : undefined}
                  className={`btn-secondary ${isSelectedDownloading ? 'opacity-50 cursor-not-allowed' : ''}`}
                >
                  <FileText className="h-4 w-4 mr-2" />
                  Preview PDF
                </button>
              )}

              <button
                disabled={isSelectedDownloading}
                onClick={() => handleOpenForPrinting(selectedJob)}
                title={isSelectedDownloading ? 'Waiting for WhatsApp file download to complete' : undefined}
                className={`btn-secondary ${isSelectedDownloading ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                <ExternalLink className="h-4 w-4 mr-2" />
                Open File
              </button>

              {selectedJob.job_status === 'completed' && (
                <button
                  onClick={() => {
                    setShowJobDetails(false);
                    handleDeleteJob(selectedJob);
                  }}
                  className="btn-danger"
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  Delete Job
                </button>
              )}
            </div>
              );
            })()}
          </div>
        </Modal>
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmationModal
        isOpen={showDeleteConfirmation}
        onClose={() => setShowDeleteConfirmation(false)}
        onConfirm={confirmDeleteJob}
        title="Delete Job"
        message={`Remove printed job "${selectedJob?.filename}" from your dashboard? The job remains on the server (this only hides it locally).`}
        confirmText="Delete Job"
        cancelText="Cancel"
        type="delete"
        isProcessing={isDeleting}
      />

      {/* Cancel Confirmation Modal */}
      <ConfirmationModal
        isOpen={showCancelConfirmation}
        onClose={() => setShowCancelConfirmation(false)}
        onConfirm={confirmCancelJob}
        title="Cancel Job"
        message={`Are you sure you want to cancel the job "${selectedJob?.filename}"? This will mark the job as cancelled.`}
        confirmText="Cancel Job"
        cancelText="Keep Job"
        type="cancel"
        isProcessing={isCancelling}
      />

      {/* Printer Selection Modal */}
      {showPrinterSelection && (
        <Modal isOpen={!!showPrinterSelection} onClose={() => setShowPrinterSelection(null)} title="Print Options">
          <div className="space-y-4">
            {/* Paper Size Selection */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Paper Size
              </label>
              <select
                value={selectedPaperSize}
                onChange={(e) => setSelectedPaperSize(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg"
              >
                {availablePaperSizes.map((size) => (
                  <option key={size.key} value={size.key}>
                    {size.name} ({size.description})
                  </option>
                ))}
              </select>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                Make sure your printer supports this paper size
              </p>
            </div>

            {/* Copies Selection */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Copies
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={selectedCopies === 0 ? '' : selectedCopies}
                onChange={(e) => {
                  const digits = e.target.value.replace(/[^0-9]/g, '');
                  if (digits === '') {
                    setSelectedCopies(0);
                  } else {
                    setSelectedCopies(Math.min(999, Math.max(1, parseInt(digits, 10))));
                  }
                }}
                onBlur={() => {
                  if (!selectedCopies || selectedCopies < 1) setSelectedCopies(1);
                }}
                className="w-full px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg"
              />
            </div>

            {/* Color Mode Selection */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Color Mode
              </label>
              <select
                value={selectedColorMode}
                onChange={(e) => setSelectedColorMode(e.target.value as 'BW' | 'Color')}
                className="w-full px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg"
              >
                <option value="BW">Black & White</option>
                <option value="Color">Color</option>
              </select>
            </div>

            {/* Print Type Selection */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Print Type
              </label>
              <select
                value={selectedPrintType}
                onChange={(e) => setSelectedPrintType(e.target.value as 'Single' | 'Double')}
                className="w-full px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg"
              >
                <option value="Single">Single Sided</option>
                <option value="Double">Double Sided</option>
              </select>
            </div>

            <div className="space-y-3 max-h-60 overflow-y-auto">
              <h4 className="font-medium text-gray-700 dark:text-gray-300 mb-2">Select Printer:</h4>
              {availablePrinters.map((printer, index) => (
                <div key={index} className="relative">
                  <button
                    onClick={() => {
                      const job = jobs.find(j => j.id === showPrinterSelection);
                      if (job) {
                        // Create a modified job with the selected options
                        const modifiedJob = {
                          ...job,
                          paper_size: selectedPaperSize || job.paper_size,
                          copies: selectedCopies || job.copies,
                          color_mode: selectedColorMode || job.color_mode,
                          print_type: selectedPrintType || job.print_type
                        };
                        handlePrintJob(modifiedJob, { printerName: printer.name });
                      }
                    }}
                    disabled={testingPrinter === printer.name}
                    className="w-full p-3 flex items-center justify-between bg-gray-50 dark:bg-gray-700 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-lg transition-colors"
                  >
                    <div className="flex items-center">
                      <div className={`w-2 h-2 rounded-full mr-3 ${printer.isVirtual ? 'bg-purple-500' : 'bg-green-500'}`}></div>
                      <span className="font-medium">{printer.name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {printer.default && (
                        <span className="text-xs bg-blue-100 dark:bg-blue-900 text-blue-800 dark:text-blue-300 px-2 py-1 rounded-full">
                          Default
                        </span>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          testPrinter(printer.name);
                        }}
                        disabled={testingPrinter === printer.name}
                        className="p-1 text-gray-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-full"
                        title={`Test printer with ${selectedPaperSize} paper`}
                      >
                        {testingPrinter === printer.name ? (
                          <RefreshCw className="h-4 w-4 animate-spin" />
                        ) : (
                          <RefreshCw className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </button>

                  {/* Test result message */}
                  {printResults[printer.name] && (
                    <div className={`mt-1 text-xs p-2 rounded ${printResults[printer.name].success
                      ? 'bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300'
                      : 'bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300'
                      }`}>
                      {printResults[printer.name].success ? (
                        <div className="flex items-center">
                          <CheckCircle className="h-3 w-3 mr-1" />
                          {printResults[printer.name].message || `Test print successful with ${selectedPaperSize}!`}
                        </div>
                      ) : (
                        <div className="flex items-center">
                          <AlertTriangle className="h-3 w-3 mr-1" />
                          {printResults[printer.name].error || 'Test print failed'}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => {
                  const job = jobs.find(j => j.id === showPrinterSelection);
                  if (job) {
                    // Create a modified job with the selected options
                    const modifiedJob = {
                      ...job,
                      paper_size: selectedPaperSize || job.paper_size,
                      copies: selectedCopies || job.copies,
                      color_mode: selectedColorMode || job.color_mode,
                      print_type: selectedPrintType || job.print_type
                    };
                    handlePrintJob(modifiedJob);
                  }
                }}
                className="btn-primary flex-1"
              >
                <Printer className="h-4 w-4 mr-2" />
                Use Configured Printer
              </button>
              <button
                onClick={() => setShowPrinterSelection(null)}
                className="btn-secondary flex-1"
              >
                Cancel
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Print Queue Section - Always shows top job(s) unless filtered to Completed/Cancelled */}
      {(() => {
        if (filters.status === 'completed' || filters.status === 'cancelled') return null;
        if (topJobs.length === 0 && queueUpNext.length === 0) return null;

        const expandAllQueue = showFullQueue || filters.status === 'pending';
        const visibleUpNext = expandAllQueue ? queueUpNext : queueUpNext.slice(0, 2);
        const hiddenCount = queueUpNext.length - 2;

        return (
          <div className="mb-6">
            {/* Queue Header */}
            <div className="flex items-center justify-between mb-3 px-1">
              <div className="flex items-center gap-2">
                <Printer className="h-5 w-5 text-gray-400" />
                <h3 className="text-lg font-bold text-gray-900 dark:text-white">Print Queue</h3>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400">
                  {topJobs.length + queueUpNext.length}
                </span>
              </div>
              <div className="flex items-center gap-3 flex-wrap">
                {(() => {
                  const readyParallelJobs = topJobs.filter(
                    (j) =>
                      j.job_status === 'pending' &&
                      !printingJobs.has(j.id) &&
                      !printingStartTimes.has(j.id) &&
                      !printPhases.has(j.id) &&
                      !cancellingJobs.has(j.id) &&
                      !(j as any).is_downloading &&
                      assignmentsByJobId.has(j.id)
                  );
                  if (readyParallelJobs.length < 2) return null;
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        readyParallelJobs.forEach((job) => {
                          const assignedPrinter = assignmentsByJobId.get(job.id)?.printerName;
                          handleQuickPrint(job, assignedPrinter);
                        });
                      }}
                      className="btn-primary text-xs px-3.5 py-1.5"
                      title="Start all matched ready orders in parallel on their assigned idle printers"
                    >
                      <Printer className="h-3.5 w-3.5 mr-1.5" />
                      Print All Ready ({readyParallelJobs.length})
                    </button>
                  );
                })()}
                {isPrintingNow ? (
                  <span className="flex items-center gap-1.5 text-sm font-medium text-green-600 dark:text-green-400">
                    <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
                    Printing Now
                  </span>
                ) : topJobs.length > 0 ? (
                  <span className="flex items-center gap-1.5 text-sm font-medium text-blue-600 dark:text-blue-400">
                    <div className="w-2 h-2 rounded-full bg-blue-500" />
                    Ready to Print{topJobs.length > 1 ? ` (${topJobs.length})` : ''}
                  </span>
                ) : null}
              </div>
            </div>

            <div className="space-y-5">
              {/* Top Jobs: Currently Printing or Ready to Print */}
              {topJobs.map((job, idx) => renderJobCard(job, idx, true))}

              {/* Up Next */}
              {visibleUpNext.length > 0 && (
                <>
                  <div className="pt-2 pb-1 px-1">
                    <span className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Up Next</span>
                  </div>
                  {visibleUpNext.map((job, idx) => renderJobCard(job, idx + topJobs.length, true))}
                </>
              )}

              {/* Expand/Collapse */}
              {!showFullQueue && hiddenCount > 0 && (
                <button
                  onClick={() => setShowFullQueue(true)}
                  className="w-full py-2 text-sm font-medium text-gray-500 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors text-center"
                >
                  ▼ Show {hiddenCount} More in Queue
                </button>
              )}
              {showFullQueue && queueUpNext.length > 2 && (
                <button
                  onClick={() => setShowFullQueue(false)}
                  className="w-full py-2 text-sm font-medium text-gray-500 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors text-center"
                >
                  ▲ Show Less
                </button>
              )}
            </div>
          </div>
        );
      })()}

      {/* Completed & Cancelled Section */}
      <div className="space-y-4">
        {(() => {
          const mainListJobs = filteredJobs.filter(job => !queueJobIds.has(job.id));

          return (
            <div className="animate-fade-in">
              {/* Filter tabs + Search bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-2 border-b border-gray-100 dark:border-gray-800">
                <div className="flex flex-wrap items-center gap-2">
                  {filters.status !== 'all' && (
                    <button
                      onClick={() => updateStatusFilter('all')}
                      className="px-3 py-1.5 rounded-full text-sm font-medium bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-300 transition-colors"
                    >
                      All Orders
                    </button>
                  )}
                  <button
                    onClick={() => updateStatusFilter(filters.status === 'pending' ? 'all' : 'pending')}
                    className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${filters.status === 'pending'
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300'
                      : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-600'
                      }`}
                  >
                    <Clock className="h-3.5 w-3.5 inline mr-1" />
                    Waiting
                  </button>
                  <button
                    onClick={() => updateStatusFilter(filters.status === 'completed' ? 'all' : 'completed')}
                    className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${filters.status === 'completed'
                      ? 'bg-green-100 text-green-800 dark:bg-green-900/50 dark:text-green-300'
                      : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-600'
                      }`}
                  >
                    <CheckCircle className="h-3.5 w-3.5 inline mr-1" />
                    Completed
                  </button>
                  <button
                    onClick={() => updateStatusFilter(filters.status === 'cancelled' ? 'all' : 'cancelled')}
                    className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${filters.status === 'cancelled'
                      ? 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300'
                      : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-600'
                      }`}
                  >
                    <AlertTriangle className="h-3.5 w-3.5 inline mr-1" />
                    Cancelled / Failed
                  </button>
                  <span className="text-xs font-medium text-gray-400 dark:text-gray-500 ml-1">
                    {mainListJobs.length}
                  </span>
                </div>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
                  <input
                    type="text"
                    name="searchQuery"
                    value={filters.searchQuery}
                    onChange={handleFilterChange}
                    placeholder="Search jobs..."
                    className="input pl-10 w-48"
                  />
                </div>
              </div>

              {mainListJobs.length > 0 ? (
                <div className="space-y-5">
                  {mainListJobs.map((job, index) => renderJobCard(job, index))}
                </div>
              ) : (
                <div className="text-center py-12">
                  <div className="w-16 h-16 bg-gray-100 dark:bg-gray-700 rounded-full flex items-center justify-center mx-auto mb-4">
                    <FileText className="h-8 w-8 text-gray-400" />
                  </div>
                  <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">
                    {jobs.length === 0 ? 'No orders yet' : 'No jobs found'}
                  </h3>
                  <p className="text-gray-500 dark:text-gray-400">
                    {jobs.length === 0
                      ? 'Print jobs will appear here when customers place orders through your web app.'
                      : filters.searchQuery || filters.status !== 'all'
                        ? 'Try adjusting your filters to see more results.'
                        : 'All matching jobs are in the queue above.'}
                  </p>
                  {jobs.length === 0 && (
                    <div className="mt-6">
                      <p className="text-sm text-blue-600 dark:text-blue-400 mb-2">
                        💡 To receive orders:
                      </p>
                      <ol className="text-sm text-gray-600 dark:text-gray-400 space-y-1">
                        <li>1. Set up your shop information in Settings</li>
                        <li>2. Configure your pricing and printers</li>
                        <li>3. Generate and display your QR code</li>
                        <li>4. Customers scan QR code to place orders</li>
                      </ol>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* Download Manager Popup */}
      <DownloadManager
        isOpen={showDownloadManager}
        onClose={() => setShowDownloadManager(false)}
        jobs={jobs}
      />
    </div >
  );
};

export default JobList;