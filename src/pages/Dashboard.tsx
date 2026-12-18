import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import JobList from '../components/JobList';
import StatsCards, { computeDashboardStats } from '../components/StatsCards';
// import AveragePrintTimeStats from '../components/AveragePrintTimeStats'; // Removed from main view, used in Sidebar only
import { PrintJob } from '../types';
import { supabase, getPrintJobs, subscribeToAllJobChanges, updatePrintJob, requestNotificationPermission, testConnection, upsertPrintJob, getCostConfigs, getPrinterConfigs, calculateOrderCost } from '../utils/supabase';
import { PRINTER_ROUTING_UPDATED_EVENT } from '../utils/printerRouting';
import { ensureValidSupabaseSession } from '../utils/auth';
import { NOTIFICATION_ICON_URL } from '../utils/assetUrl';
import { Activity, FileText, RefreshCw, Wifi, WifiOff, BarChart3, AlertTriangle, MessageSquare } from 'lucide-react';

const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const [jobs, setJobs] = useState<PrintJob[]>([]);
  const jobsRef = useRef<PrintJob[]>([]);
  const jobOrderNumbersRef = useRef<Map<string, string>>(new Map());
  const dashboardStartTimeRef = useRef<number>(Date.now());

  useEffect(() => {
    jobsRef.current = jobs;
  }, [jobs]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<'connected' | 'disconnected' | 'connecting'>('connecting');
  const [lastJobCount, setLastJobCount] = useState(0);
  const [downloadingFiles, setDownloadingFiles] = useState<Set<string>>(new Set());
  const [downloadedFilePaths, setDownloadedFilePaths] = useState<Map<string, string>>(new Map());
  const [queueTrigger, setQueueTrigger] = useState(0); // Trigger for sequential queue
  const [appVersion, setAppVersion] = useState<string>('');

  const [shopIdState, setShopIdState] = useState<string | null>(localStorage.getItem('shop-id'));
  const shopIdRef = useRef<string | null>(localStorage.getItem('shop-id'));
  const [waJobs, setWaJobs] = useState<PrintJob[]>([]);
  const syncedWaJobsRef = useRef<Set<string>>(new Set());
  const waToSupabaseIdMapRef = useRef<Map<string, string>>(new Map());
  const paymentSentRef = useRef<Map<string, string>>(new Map());
  const recoveredStalePrintingRef = useRef<Map<string, number>>(new Map());


  // Refs for cleanup
  const subscriptionRef = useRef<any>(null);
  const pollingIntervalRef = useRef<any>(null);
  const mountedRef = useRef(true);
  const processingQueueRef = useRef<boolean>(false);
  const jobPrinterMapRef = useRef<Map<string, { printerName: string, settings: any }>>(new Map());

  // Auto-print disabled flag - DEFAULT TO TRUE (disabled)
  const [autoProcessingDisabled, setAutoProcessingDisabled] = useState(true);

  const [dashboardStatusFilter, setDashboardStatusFilter] = useState<string>('all');
  const [showAnalyticsModal, setShowAnalyticsModal] = useState(false);

  // WhatsApp startup & live connection monitoring for Dashboard top warning banner
  const [waStatus, setWaStatus] = useState<{ status: string; isPaused?: boolean; hasSavedSession?: boolean; lastError?: string | null } | null>(null);
  const [waStartupSettled, setWaStartupSettled] = useState(false);
  const [waWarningIgnored, setWaWarningIgnored] = useState(false);

  useEffect(() => {
    const settleTimer = setTimeout(() => setWaStartupSettled(true), 4500);

    // Check current status & ensure any paired WhatsApp session reconnects cleanly on startup
    if (window.electron?.whatsappStatus) {
      window.electron.whatsappStatus().then((res: any) => {
        if (res?.status) {
          setWaStatus(res.status);
        }
      }).catch(() => {});
    }
    (window.electron as any)?.whatsappEnsureConnected?.().catch(() => {});

    const unsubscribe = window.electron?.onWhatsappStatus?.((next: any) => {
      if (!next) return;
      setWaStatus(next);
      if (next.status === 'CONNECTED' && !next.isPaused) {
        setWaWarningIgnored(false);
      }
    });

    const handleOnline = () => {
      (window.electron as any)?.whatsappEnsureConnected?.().catch(() => {});
    };
    window.addEventListener('online', handleOnline);

    return () => {
      clearTimeout(settleTimer);
      window.removeEventListener('online', handleOnline);
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, []);

  const showWaWarningBanner = Boolean(
    !waWarningIgnored &&
    waStatus && (
      waStatus.isPaused ||
      (waStatus.status !== 'CONNECTED' && !(waStatus.hasSavedSession && !waStartupSettled))
    )
  );

  const paidDisplayJobs = useMemo(() => {
    const displayJobs = [...jobs];
    for (const wj of waJobs) {
      const existingIndex = displayJobs.findIndex((j) => j.id === wj.id);
      if (existingIndex >= 0) {
        const existingJob = displayJobs[existingIndex];
        displayJobs[existingIndex] = {
          ...existingJob,
          filename: wj.filename || (wj as any).fileName || existingJob.filename,
          total_cost: wj.total_cost || existingJob.total_cost,
          paper_size: wj.paper_size || existingJob.paper_size,
          color_mode: wj.color_mode || existingJob.color_mode,
          copies: wj.copies || existingJob.copies,
          total_pages: wj.total_pages || existingJob.total_pages,
          print_type: wj.print_type || existingJob.print_type,
          pages_per_sheet: wj.pages_per_sheet || existingJob.pages_per_sheet,
          has_edits: wj.has_edits !== undefined ? wj.has_edits : existingJob.has_edits,
          payment_status: existingJob.payment_status === 'paid' ? 'paid' : (wj.payment_status || existingJob.payment_status),
          shop_order_number: existingJob.shop_order_number || wj.shop_order_number,
          file_url: (wj.file_url && wj.file_url !== '__whatsapp__' && wj.file_url !== '__whatsapp_downloading__') ? wj.file_url : existingJob.file_url,
          file_path: (wj as any).filePath || (wj as any).file_path || (existingJob as any).file_path,
          is_downloading: Boolean((wj as any).is_downloading),
          download_progress: (wj as any).download_progress,
          download_bytes: (wj as any).download_bytes,
          total_bytes: (wj as any).total_bytes,
          is_whatsapp: Boolean((existingJob as any).is_whatsapp || (wj as any).is_whatsapp)
        } as any;
      } else {
        displayJobs.push({
          ...wj,
          filename: wj.filename || (wj as any).fileName,
          file_path: (wj as any).filePath || (wj as any).file_path,
          is_whatsapp: true
        } as any);
      }
    }
    const filteredPaid = displayJobs.filter((j) => j.payment_status === 'paid');
    filteredPaid.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    return filteredPaid;
  }, [jobs, waJobs]);

  const summaryStats = useMemo(() => computeDashboardStats(paidDisplayJobs), [paidDisplayJobs]);


  useEffect(() => {
    let unsubscribeWhatsapp: (() => void) | undefined;

    const convertWaJob = (wj: any, currentShopId: string): any => {
      const legacyCosts = Object.values(wj.costs || {}).reduce((sum: any, cost: any) => sum + cost, 0) as number;
      const finalCost = typeof wj.totalCost === 'number' ? wj.totalCost : legacyCosts;
      const rawSides = String(wj.settings?.sides || '');
      const printType = (rawSides === 'double' || rawSides === 'Double' || rawSides === 'Double Sided' || rawSides.toLowerCase().includes('double')) ? 'Double' : 'Single';
      const rawColor = String(wj.settings?.color || '');
      const colorMode = (rawColor === 'Color' || rawColor === 'color') ? 'Color' : 'BW';
      let jobStatus = 'pending';
      if (wj.status === 'COMPLETED' || wj.status === 'PRINTED') jobStatus = 'completed';
      else if (wj.status === 'PRINTING') jobStatus = 'printing';
      const isDownloading = Boolean((wj.isDownloading || wj.status === 'DOWNLOADING') && !wj.filePath);
      return {
        id: wj.id,
        shop_id: currentShopId || '',
        filename: wj.fileName,
        file_url: wj.filePath ? `local-pdf://read?path=${encodeURIComponent(wj.filePath)}&v=${encodeURIComponent(`${wj.totalPages || 0}-${wj._mergedFilesCount || wj.filesCount || 1}`)}` : (isDownloading ? '__whatsapp_downloading__' : '__whatsapp__'),
        filePath: wj.filePath,
        file_path: wj.filePath,
        is_downloading: isDownloading,
        is_whatsapp: true,
        download_progress: typeof wj.downloadProgress === 'number' ? wj.downloadProgress : (wj.filePath ? 100 : 0),
        download_bytes: wj.downloadBytes || 0,
        total_bytes: wj.totalBytes || 0,
        paper_size: wj.settings?.size ? String(wj.settings.size) : 'A4',
        color_mode: colorMode,
        copies: parseInt(wj.settings?.copies) || 1,
        print_type: printType,
        pages_per_sheet: wj.settings?.pages_per_sheet || 1,
        total_pages: wj.totalPages || 0,
        customer_name: wj.sender,
        customer_phone: wj.phoneNumber || 'WhatsApp Contact',
        total_cost: finalCost || 0,
        payment_status: (wj.isPaid || wj.status === 'PAID' || wj.status === 'COMPLETED' || wj.status === 'PRINTED') ? 'paid' : 'pending',
        rawStatus: wj.status,
        job_status: jobStatus,
        shop_order_number: wj.shopOrderNumber ? Number(wj.shopOrderNumber) : undefined,
        has_edits: wj.settings?.needsEdit || false,
        order_identification: wj.orderIdentification || 'ON_PAGE',
        recipe: (wj.recipe || wj.bundledFiles?.length)
          ? { ...(wj.recipe || {}), ...(wj.bundledFiles?.length ? { bundledFiles: wj.bundledFiles } : {}) }
          : undefined,
        created_at: wj.timestamp ? new Date(wj.timestamp).toISOString() : new Date().toISOString(),
        updated_at: wj.updatedAt ? new Date(wj.updatedAt).toISOString() : new Date().toISOString(),
        completed_at: wj.printedAt ? new Date(wj.printedAt).toISOString() : undefined
      };
    };

    const handleWhatsappJobs = (newJobs: any[]) => {
      console.log('[DASHBOARD-DEBUG] handleWhatsappJobs received', newJobs?.length, 'jobs');
      if (!newJobs || newJobs.length === 0) return; // NEVER wipe state with empty broadcast
      
      const currentShopId = shopIdRef.current || localStorage.getItem('shop-id') || '';

      // Register file paths for all incoming jobs
      newJobs.forEach((wj: any) => {
        if (wj.filePath) {
          setDownloadedFilePaths(prev => {
            if (prev.get(wj.id) === wj.filePath) return prev;
            const next = new Map(prev);
            next.set(wj.id, wj.filePath);
            return next;
          });
        }
      });

      const incomingConverted = newJobs.map((wj: any) => convertWaJob(wj, currentShopId));

      // MERGE: update existing jobs, add new ones, remove explicitly cancelled/expired jobs
      setWaJobs(prev => {
        const merged = new Map<string, any>();
        for (const j of prev) merged.set(j.id, j);
        for (const j of incomingConverted) {
          if ((j as any).rawStatus === 'CANCELLED') {
            merged.delete(j.id);
          } else {
            merged.set(j.id, j);
          }
        }
        return Array.from(merged.values());
      });
    };

    if (window.electron?.onWhatsappJobs) {
      // Initial load from bot's in-memory jobs
      if (window.electron.whatsappGetJobs) {
        window.electron.whatsappGetJobs().then((res: any) => {
          if (res && res.jobs && res.jobs.length > 0) {
            handleWhatsappJobs(res.jobs);
          }
        }).catch(console.error);
      }
      // Live updates from bot
      unsubscribeWhatsapp = window.electron.onWhatsappJobs(handleWhatsappJobs);
    }

    return () => {
      if (unsubscribeWhatsapp) unsubscribeWhatsapp();
    };
  }, []);

  useEffect(() => {
    shopIdRef.current = shopIdState;
    if (shopIdState && window.electron?.whatsappGetJobs) {
      window.electron.whatsappGetJobs().then((res: any) => {
        if (res && res.jobs && res.jobs.length > 0) {
          setWaJobs(prev => {
            if (prev.length > 0) return prev;
            const currentShopId = shopIdState;
            return res.jobs
              .filter((wj: any) => wj.status !== 'CANCELLED')
              .map((wj: any) => {
                const legacyCosts = Object.values(wj.costs || {}).reduce((sum: any, cost: any) => sum + cost, 0) as number;
                const finalCost = typeof wj.totalCost === 'number' ? wj.totalCost : legacyCosts;
                const rawSides = String(wj.settings?.sides || '');
                const printType = (rawSides === 'double' || rawSides === 'Double' || rawSides === 'Double Sided' || rawSides.toLowerCase().includes('double')) ? 'Double' : 'Single';
                const rawColor = String(wj.settings?.color || '');
                const colorMode = (rawColor === 'Color' || rawColor === 'color') ? 'Color' : 'BW';
                let jobStatus = 'pending';
                if (wj.status === 'COMPLETED' || wj.status === 'PRINTED') jobStatus = 'completed';
                else if (wj.status === 'PRINTING') jobStatus = 'printing';
                const isDownloading = Boolean((wj.isDownloading || wj.status === 'DOWNLOADING') && !wj.filePath);
                return {
                  id: wj.id,
                  shop_id: currentShopId || '',
                  filename: wj.fileName,
                  file_url: wj.filePath ? `local-pdf://read?path=${encodeURIComponent(wj.filePath)}&v=${encodeURIComponent(`${wj.totalPages || 0}-${wj._mergedFilesCount || wj.filesCount || 1}`)}` : (isDownloading ? '__whatsapp_downloading__' : '__whatsapp__'),
                  filePath: wj.filePath,
                  file_path: wj.filePath,
                  is_downloading: isDownloading,
                  is_whatsapp: true,
                  download_progress: typeof wj.downloadProgress === 'number' ? wj.downloadProgress : (wj.filePath ? 100 : 0),
                  download_bytes: wj.downloadBytes || 0,
                  total_bytes: wj.totalBytes || 0,
                  paper_size: wj.settings?.size ? String(wj.settings.size) : 'A4',
                  color_mode: colorMode,
                  copies: parseInt(wj.settings?.copies) || 1,
                  print_type: printType,
                  pages_per_sheet: wj.settings?.pages_per_sheet || 1,
                  total_pages: wj.totalPages || 0,
                  customer_name: wj.sender,
                  customer_phone: wj.phoneNumber || 'WhatsApp Contact',
                  total_cost: finalCost || 0,
                  payment_status: (wj.isPaid || wj.status === 'PAID' || wj.status === 'COMPLETED' || wj.status === 'PRINTED') ? 'paid' : 'pending',
                  rawStatus: wj.status,
                  job_status: jobStatus,
                  shop_order_number: wj.shopOrderNumber ? Number(wj.shopOrderNumber) : undefined,
                  has_edits: wj.settings?.needsEdit || false,
                  order_identification: wj.orderIdentification || 'ON_PAGE',
                  recipe: (wj.recipe || wj.bundledFiles?.length)
                    ? { ...(wj.recipe || {}), ...(wj.bundledFiles?.length ? { bundledFiles: wj.bundledFiles } : {}) }
                    : undefined,
                  created_at: wj.timestamp ? new Date(wj.timestamp).toISOString() : new Date().toISOString(),
                  updated_at: wj.updatedAt ? new Date(wj.updatedAt).toISOString() : new Date().toISOString(),
                  completed_at: wj.printedAt ? new Date(wj.printedAt).toISOString() : undefined
                };
              });
          });
        }
      }).catch(() => {});
    }
  }, [shopIdState]);

  // Sync shop config to whatsapp bot INCLUDING pricing & configured paper sizes so bot sends real options & instant payment links
  useEffect(() => {
    if (!shopIdState || !window.electron?.whatsappSetShopConfig) return undefined;

    const pushShopConfigToBot = async () => {
      try {
        const [costRes, printerRes] = await Promise.all([
          getCostConfigs(shopIdState),
          getPrinterConfigs(shopIdState),
        ]);
        let costData: any[] = Array.isArray(costRes.data) ? costRes.data : [];
        let printerData: any[] = Array.isArray(printerRes.data) ? printerRes.data : [];

        // Prefer local cost-configs when present so tiers & advanced Single/Double/N-up rates stay authoritative
        try {
          const localCosts = JSON.parse(localStorage.getItem('cost-configs') || '[]');
          if (Array.isArray(localCosts) && localCosts.length > 0) {
            costData = localCosts;
          }
        } catch {}

        // Prefer local printer-configs if it has assigned printers (or if Supabase returned none yet)
        try {
          const localPrinters = JSON.parse(localStorage.getItem('printer-configs') || '[]');
          if (Array.isArray(localPrinters) && localPrinters.some((c: any) => Array.isArray(c?.printers) && c.printers.length > 0)) {
            printerData = localPrinters;
          }
        } catch {}

        await window.electron!.whatsappSetShopConfig({
          shopId: shopIdState,
          printers: printerData,
          costs: costData
        });
      } catch (err) {
        console.error('Failed to sync shop config to WhatsApp bot:', err);
      }
    };

    void pushShopConfigToBot();
    window.addEventListener(PRINTER_ROUTING_UPDATED_EVENT, pushShopConfigToBot);
    window.addEventListener('cost-configs-updated', pushShopConfigToBot);
    return () => {
      window.removeEventListener(PRINTER_ROUTING_UPDATED_EVENT, pushShopConfigToBot);
      window.removeEventListener('cost-configs-updated', pushShopConfigToBot);
    };
  }, [shopIdState]);

  useEffect(() => {
    loadJobs();

    // Fetch app version
    if (window.electron?.getAppVersion) {
      window.electron.getAppVersion().then((res: any) => {
        if (res?.version) setAppVersion(res.version);
      }).catch(() => {});
    }

    // Priority 2: Notification permission (non-blocking)
    requestNotificationPermission();

    // Stagger remaining startup tasks to reduce main thread contention
    // and prevent UI lag on app open

    // +200ms: Test database connection
    const dbTimer = setTimeout(() => {
      if (mountedRef.current) testDatabaseConnection();
    }, 200);

    // +400ms: Setup real-time subscriptions
    const rtTimer = setTimeout(() => {
      if (mountedRef.current) setupRealTimeAndPolling();
    }, 400);

    // +600ms: Clean up old print files
    const cleanupTimer = setTimeout(() => {
      if (mountedRef.current) cleanupOldFiles();
    }, 600);

    // +800ms: Fetch initial download status
    const downloadTimer = setTimeout(() => {
      if (!mountedRef.current) return;
      if (window.electron?.downloadStatus) {
        window.electron.downloadStatus().then((data) => {
          console.log('📦 [DASHBOARD] Initial download status:', data);
          const newPaths = new Map<string, string>();
          for (const item of data.downloaded || []) {
            if (item.filePath) {
              newPaths.set(item.jobId, item.filePath);
            }
          }
          setDownloadedFilePaths(newPaths);
        });
      }
    }, 800);

    // Listen for download updates to track cached file paths
    let unsubscribeDownload: (() => void) | undefined;
    if (window.electron?.onDownloadUpdate) {
      unsubscribeDownload = window.electron.onDownloadUpdate((data) => {
        const newPaths = new Map<string, string>();
        for (const item of data.downloaded || []) {
          if (item.filePath) {
            newPaths.set(item.jobId, item.filePath);
          }
        }
        setDownloadedFilePaths(newPaths);
      });
    }

    // Listen for network reconnect & window focus (recover cleanly after PC sleep or Wi-Fi drop)
    let lastAutoRefreshAt = Date.now();
    const handleOnline = () => {
      if (!mountedRef.current) return;
      lastAutoRefreshAt = Date.now();
      void loadJobs(true);
      if (!pollingIntervalRef.current) {
        setupRealTimeAndPolling();
      }
    };
    const handleFocus = () => {
      if (!mountedRef.current) return;
      if (Date.now() - lastAutoRefreshAt > 15000) {
        lastAutoRefreshAt = Date.now();
        void loadJobs(true);
      }
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('focus', handleFocus);

    // Cleanup on unmount
    return () => {
      mountedRef.current = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('focus', handleFocus);

      // Clear staggered startup timers
      clearTimeout(dbTimer);
      clearTimeout(rtTimer);
      clearTimeout(cleanupTimer);
      clearTimeout(downloadTimer);

      cleanupSubscriptions();
      unsubscribeDownload?.();
    };
  }, []);

  const testDatabaseConnection = async () => {
    try {
      const result = await testConnection();
      if (result.success) {
        setConnectionStatus('connected');
        console.log('✅ Database connection successful');
      } else {
        setConnectionStatus('disconnected');
        console.error('❌ Database connection failed:', result.error);
      }
    } catch (error) {
      setConnectionStatus('disconnected');
      console.error('❌ Database connection error:', error);
    }
  };

  // Background processing helper
  const processJobInBackground = async (job: PrintJob) => {
    // 1. Preload PDF in browser cache (PDF.js)
    if (job.file_url) {
      import('../utils/pdfUtils').then(({ preloadPdf }) => {
        preloadPdf(job.file_url);
      });
    }

    // 2. Pre-process recipe in Electron (for instant edits & page selections)
    const hasSelectedSubset = Array.isArray(job.selected_pages) && job.selected_pages.length > 0;
    const hasRecipeEdits = Boolean(
      job.recipe && (
        job.has_edits ||
        job.recipe.pages?.some((p) => p.hasEdits) ||
        (job.recipe as any).excludedPages?.length ||
        (job.recipe as any).selectedPages?.length
      )
    );
    if (window.electron?.processPdfWithRecipe && (hasRecipeEdits || hasSelectedSubset) && !job.processed_file_url) {
      try {
        // CRITICAL: Check if file is downloaded first - recipe processor ONLY accepts local files
        const localFilePath = downloadedFilePaths.get(job.id);

        if (!localFilePath) {
          console.log('⏭️ [BACKGROUND] Skipping recipe processing - file not downloaded yet:', job.filename);
          return; // Don't process, don't download - just skip
        }

        const effectiveRecipe = job.recipe
          ? { ...job.recipe, selectedPages: (job.recipe as any).selectedPages || job.selected_pages }
          : { selectedPages: job.selected_pages };

        console.log('🔄 [BACKGROUND] Starting recipe processing for:', job.filename);
        console.log('🧾 [BACKGROUND] Job Recipe:', JSON.stringify(effectiveRecipe, null, 2));
        console.log('📁 [BACKGROUND] Using cached local file:', localFilePath);

        const startTime = performance.now();
        const result = await window.electron.processPdfWithRecipe(localFilePath, effectiveRecipe);
        const duration = performance.now() - startTime;

        if (result.success && (result.processedUrl || result.processedPath)) {
          console.log('✅ [BACKGROUND] Recipe processing completed for:', job.filename);
          console.log('⏱️ [BACKGROUND] Processing took:', duration.toFixed(2), 'ms');

          // Update state to reflect the processed file is ready
          setJobs(prevJobs =>
            prevJobs.map(j =>
              j.id === job.id
                ? {
                  ...j,
                  processed_file_url: result.processedUrl,
                  processed_file_path: result.processedPath
                }
                : j
            )
          );
        } else {
          console.warn('⚠️ [BACKGROUND] Recipe processing failed for:', job.filename, result.error);
        }
      } catch (error) {
        console.error('❌ [BACKGROUND] Recipe processing error for:', job.filename, error);
      }
    }
  };

  // Auto-download and notify but don't auto-print
  const processNewJob = async (job: PrintJob) => {
    if (job.payment_status !== 'paid') {
      return;
    }
    if (!window.electron) {
      console.warn('Electron not available, skipping job processing');
      return;
    }

    if (downloadingFiles.has(job.id)) {
      console.log('File already being processed for job:', job.id);
      return;
    }

    setDownloadingFiles(prev => new Set(prev).add(job.id));

    try {
      console.log('🔄 New job received:', job.filename);

      // NOTE: We DO NOT auto-download here anymore.
      // Downloading is strictly handled by the "Top 3" useEffect to prevent
      // flooding the disk with low-priority jobs.

      // Show notification for new job
      showNotification(job);

      // Show in-app notification
      const event = new CustomEvent('show-notification', {
        detail: {
          type: 'info',
          message: `New job received: ${job.filename}`
        }
      });
      window.dispatchEvent(event);

    } catch (error) {
      console.error('❌ Job processing error:', error);
    } finally {
      setDownloadingFiles(prev => {
        const newSet = new Set(prev);
        newSet.delete(job.id);
        return newSet;
      });
    }
  };

  // Clean up old print files
  const cleanupOldFiles = async () => {
    if (!window.electron) return;

    try {
      const result = await window.electron.cleanupPrintFiles();
      if (result.success && result.cleanedCount && result.cleanedCount > 0) {
        console.log(`🧹 Cleaned up ${result.cleanedCount} old print files`);
      }
    } catch (error) {
      console.error('❌ Cleanup error:', error);
    }
  };

  const setupRealTimeAndPolling = async () => {
    let shopId = localStorage.getItem('shop-id') || shopIdRef.current;

    if (!shopId) {
      try {
        await ensureValidSupabaseSession();
        const { data: { user } } = await supabase.auth.getUser();
        if (user?.id) {
          const { data: shops } = await supabase
            .from('shops')
            .select('id')
            .eq('owner_id', user.id)
            .eq('is_active', true)
            .limit(1);
          if (shops && shops.length > 0) {
            shopId = shops[0].id;
            localStorage.setItem('shop-id', shopId);
            setShopIdState(shopId);
          }
        }
      } catch {
        /* ignore */
      }
    }

    if (!shopId) {
      console.warn('No shop ID found, cannot set up real-time subscription');
      setIsLoading(false);
      return;
    }

    cleanupSubscriptions();
    console.log('🔔 Setting up real-time subscription AND polling for shop:', shopId);

    // 1. Set up real-time subscription
    try {
      // Use any to bypass type mismatch between Supabase and App types
      subscriptionRef.current = subscribeToAllJobChanges(shopId, (newJobData: any, eventType: string) => {
        if (!mountedRef.current) return;

        if (eventType === 'DELETE') {
          if (newJobData?.id) {
            setJobs(prevJobs => prevJobs.filter(job => job.id !== newJobData.id));
          }
          return;
        }

        const newJob: PrintJob = {
          ...newJobData,
          pages_per_sheet: newJobData.nup_pages || newJobData.pages_per_sheet || 1,
          nup_orientation: newJobData.nup_orientation || 'portrait'
        };

        // Ignore unpaid orders on Dashboard — only show/notify once payment_status becomes 'paid'
        if (newJob.payment_status !== 'paid') {
          setJobs(prevJobs => prevJobs.filter(job => job.id !== newJob.id));
          return;
        }

        console.log(`🔔 PAID ORDER ${eventType} via real-time:`, newJob);
        window.electron?.whatsappSyncPaidJobs?.([newJob]).catch(() => {});

        setJobs(prevJobs => {
          const exists = prevJobs.some(job => job.id === newJob.id);
          if (exists) {
            return prevJobs.map(job => job.id === newJob.id ? { ...job, ...newJob } : job);
          }

          processNewJob(newJob);
          return [newJob, ...prevJobs];
        });

        setConnectionStatus('connected');
      });
    } catch (error) {
      console.error('❌ Failed to set up real-time subscription:', error);
    }

    // 2. Set up polling as fallback (every 10 seconds)
    pollingIntervalRef.current = setInterval(async () => {
      if (!mountedRef.current) return;

      try {
        await ensureValidSupabaseSession();
        let res = await getPrintJobs(shopId!);

        // Guard against silent RLS empty responses on stale JWTs by refreshing once cleanly
        if (res.error || (Array.isArray(res.data) && res.data.length === 0 && jobsRef.current.length > 0)) {
          const refreshed = await ensureValidSupabaseSession(true);
          if (refreshed.ok) {
            res = await getPrintJobs(shopId!);
          }
        }

        const { data: latestJobs, error } = res;

        if (error) {
          console.error('❌ Polling error:', error);
          setConnectionStatus('disconnected');
          return;
        }

        if (latestJobs) {
          console.log('📊 Found new jobs via polling:', latestJobs.length);
          window.electron?.whatsappSyncPaidJobs?.(latestJobs).catch(() => {});
          const reconciledLatest = await reconcileStalePrintingJobs(latestJobs, false);

          setJobs(prevJobs => {
            // Find truly new jobs (not in prev list)
            const newJobs = reconciledLatest.filter(latestJob =>
              !prevJobs.some(prevJob => prevJob.id === latestJob.id)
            );

            if (newJobs.length > 0) {
              console.log('🆕 Adding new jobs found via polling:', newJobs.length);
              newJobs.forEach(job => {
                processNewJob(job);
              });
            }

            // Merge: update existing jobs with fresh Supabase data, preserve local fields
            const printHistory = JSON.parse(localStorage.getItem('printHistory') || '{}');
            const merged = reconciledLatest.map(latestJob => {
              const existing = prevJobs.find(p => p.id === latestJob.id);
              const merged = { ...latestJob };
              if (existing) {
                // Preserve local fields
                if (existing.processed_file_url) merged.processed_file_url = existing.processed_file_url;
                if (existing.processed_file_path) merged.processed_file_path = existing.processed_file_path;
                if ((existing as any).file_path) (merged as any).file_path = (existing as any).file_path;
              }
              const localPath = downloadedFilePaths.get(latestJob.id);
              if (localPath) (merged as any).file_path = localPath;
              // Merge print history
              const historyEntries = Object.values(printHistory).filter((e: any) => e.job_id === latestJob.id || e.id === latestJob.id);
              if (historyEntries.length > 0) {
                const latest = historyEntries.sort((a: any, b: any) =>
                  new Date(b.completed_at).getTime() - new Date(a.completed_at).getTime()
                )[0] as any;
                if (latest.completed_at) merged.completed_at = latest.completed_at;
                if (latest.processing_time_seconds) merged.processing_time_seconds = latest.processing_time_seconds;
              }
              return merged;
            });

            return merged;
          });

          setLastJobCount(latestJobs.length);
          setConnectionStatus('connected');
        }
      } catch (error) {
        console.error('❌ Polling failed:', error);
        setConnectionStatus('disconnected');
      }
    }, 10000); // Poll every 10 seconds
  };

  const showNotification = (job: PrintJob) => {
    // Show desktop notification
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification('New Print Order!', {
        body: `${job.shop_order_number ? `ID - ${job.shop_order_number}` : 'New order'} · ${job.copies} copies of ${job.filename}`,
        icon: NOTIFICATION_ICON_URL,
        tag: job.id
      });
    }

    // Play notification sound (optional)
    try {
      const audio = new Audio('/notification.mp3');
      audio.play().catch(e => console.log('Could not play notification sound:', e));
    } catch (e) {
      console.log('Notification sound not available');
    }
  };

  const cleanupSubscriptions = () => {
    console.log('🧹 Cleaning up subscriptions and polling');

    if (subscriptionRef.current && typeof subscriptionRef.current.unsubscribe === 'function') {
      subscriptionRef.current.unsubscribe();
      subscriptionRef.current = null;
    }

    if (pollingIntervalRef.current) {
      clearInterval(pollingIntervalRef.current);
      pollingIntervalRef.current = null;
    }
  };

  // 🚀 OPTIMIZATION: Reactive Sequential Background Queue (FCFS)
  // Ensures we process only ONE job at a time, strictly ordered by time, and ONLY when downloaded
  useEffect(() => {
    // 1. Check if queue is already running
    if (processingQueueRef.current) return;

    // 2. Identify candidates: Has edits (recipe or selected_pages), Not processed, AND Downloaded
    // Sort by created_at ascending (Oldest first)
    const candidates = jobs
      .filter(job => {
        const hasSubset = Array.isArray(job.selected_pages) && job.selected_pages.length > 0;
        const hasEdits = Boolean(
          job.recipe && (
            job.has_edits ||
            job.recipe.pages?.some((p) => p.hasEdits) ||
            (job.recipe as any).excludedPages?.length ||
            (job.recipe as any).selectedPages?.length
          )
        );
        return (hasEdits || hasSubset) && !job.processed_file_url && downloadedFilePaths.has(job.id);
      })
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

    if (candidates.length === 0) return;

    const nextJob = candidates[0];

    const processNext = async () => {
      processingQueueRef.current = true;
      try {
        console.log(`🔄 [QUEUE] Starting sequential processing for: ${nextJob.filename}`);
        await processJobInBackground(nextJob);
        // Small delay to prevent CPU hogging
        await new Promise(resolve => setTimeout(resolve, 300));
      } catch (err) {
        console.error('Queue processing error:', err);
      } finally {
        processingQueueRef.current = false;
        // Trigger next iteration
        setQueueTrigger(prev => prev + 1);
      }
    };

    processNext();
  }, [jobs, downloadedFilePaths, queueTrigger]);

  // 📥 AUTO-DOWNLOAD: Reactive Top 3 Priority queue
  // Prioritizes "Printing" jobs, then "Pending" jobs by creation date (FIFO)
  useEffect(() => {
    if (!window.electron?.downloadStart || jobs.length === 0) return;

    // Filter relevant jobs
    const candidates = jobs.filter(j =>
      j.job_status === 'printing' || j.job_status === 'pending'
    );

    // Sort: Printing first, then by Date (Oldest first for FIFO)
    candidates.sort((a, b) => {
      // 1. Printing comes first
      if (a.job_status === 'printing' && b.job_status !== 'printing') return -1;
      if (b.job_status === 'printing' && a.job_status !== 'printing') return 1;

      // 2. Created Date (Oldest first)
      return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    });

    // Take top 3
    const topPriorityJobs = candidates.slice(0, 3);

    // 3. SEQUENTIAL DOWNLOAD: Trigger only ONE download at a time
    // Find the first job in our Top 3 that needs downloading
    const nextDownloadCandidate = topPriorityJobs.find(job =>
      job.file_url &&
      job.file_url !== '__whatsapp__' &&
      job.file_url !== '__whatsapp_downloading__' &&
      !job.file_url.startsWith('local-pdf:') &&
      !downloadedFilePaths.has(job.id) &&
      !downloadingFiles.has(job.id)
    );

    if (nextDownloadCandidate) {
      // Check if we are currently downloading ANY of the top 3?
      const isAnyDownloading = topPriorityJobs.some(job => downloadingFiles.has(job.id));

      if (!isAnyDownloading) {
        console.log(`📥 [AUTO-DL] Triggering sequential download for: ${nextDownloadCandidate.filename} (${nextDownloadCandidate.job_status})`);

        setDownloadingFiles(prev => new Set(prev).add(nextDownloadCandidate.id));

        window.electron.downloadStart(nextDownloadCandidate.id, nextDownloadCandidate.file_url, nextDownloadCandidate.filename)
          .catch(err => {
            console.error('Failed to start auto-download:', err);
            setDownloadingFiles(prev => {
              const next = new Set(prev);
              next.delete(nextDownloadCandidate.id);
              return next;
            });
          });
      }
    }

    // 🧹 RETENTION POLICY: Keep files for active jobs + Top 10 most recent completed jobs
    // User Request: "delete the the last download from as u only keep last 10 download only"

    // 1. Build "Keep List"
    const keepJobIds = new Set<string>();
    
    // Always keep pending, printing, and configuring jobs
    jobs.forEach(j => {
      const status = j.job_status as string;
      if (status === 'pending' || status === 'printing' || status === 'configuring' || status === 'waiting_files') {
        keepJobIds.add(j.id);
      }
    });

    // Keep the 10 most recent completed/cancelled jobs
    jobs.filter(j => {
          const status = j.job_status as string;
          return status !== 'pending' && status !== 'printing' && status !== 'configuring' && status !== 'waiting_files';
        })
        .sort((a, b) => new Date(b.updated_at || b.created_at).getTime() - new Date(a.updated_at || a.created_at).getTime())
        .slice(0, 10)
        .forEach(j => keepJobIds.add(j.id));

    // 2. Identify Excess Downloads
    downloadedFilePaths.forEach((_, jobId) => {
      const jobInSupabase = jobs.find(j => j.id === jobId);
      
      // If the job is NOT in Supabase yet (e.g. newly created local WhatsApp job), we DO NOT delete it!
      // If it IS in Supabase, but not in our Keep List, then we delete it.
      if (jobInSupabase && !keepJobIds.has(jobId)) {
        console.log(`🗑️ [RETENTION] Deleting excess cached file for job: ${jobId} (Not in Keep List)`);
        if (window.electron?.downloadDelete) {
          window.electron.downloadDelete(jobId).catch(console.error);
          // State update will happen via 'download-update' event listener
        }
      }
    });

  }, [jobs, downloadedFilePaths, downloadingFiles]);

  const hasLoadedOnceRef = useRef(false);

  const reconcileStalePrintingJobs = async (rawJobs: PrintJob[], isInitialLoad: boolean): Promise<PrintJob[]> => {
    let activePrintSet = new Set<string>();
    try {
      const activeRes = await (window.electron as any)?.getActivePrintJobs?.();
      if (activeRes?.success && Array.isArray(activeRes.jobIds)) {
        activePrintSet = new Set(activeRes.jobIds);
      }
    } catch {
      // ignore if IPC unavailable
    }

    const STALE_PRINTING_THRESHOLD_MS = 10 * 60 * 1000;
    const now = Date.now();
    const toRecover: PrintJob[] = [];

    const adjusted = rawJobs.map((job) => {
      if (job.job_status !== 'printing') return job;
      if (activePrintSet.has(job.id)) return job;
      const lastAttempt = recoveredStalePrintingRef.current.get(job.id);
      if (lastAttempt && now - lastAttempt < 30000) return job;

      const updatedMs = new Date(job.updated_at || job.created_at || 0).getTime();
      const ageMs = Number.isFinite(updatedMs) ? now - updatedMs : STALE_PRINTING_THRESHOLD_MS + 1;
      if (!isInitialLoad && ageMs < STALE_PRINTING_THRESHOLD_MS) {
        return job;
      }

      toRecover.push(job);
      recoveredStalePrintingRef.current.set(job.id, now);
      return { ...job, job_status: 'pending' as const, updated_at: new Date().toISOString() };
    });

    if (toRecover.length > 0) {
      for (const staleJob of toRecover) {
        console.warn(`🧹 Recovering stale 'printing' status back to 'pending' for job ${staleJob.id}`);
        jobPrinterMapRef.current.delete(staleJob.id);
        (window.electron as any)?.markJobPending?.(staleJob.id).catch(() => {});
        void updatePrintJob(staleJob.id, {
          job_status: 'pending',
          updated_at: new Date().toISOString()
        }).catch(() => {});
      }
      try {
        localStorage.setItem('jobPrinterMap', JSON.stringify(Array.from(jobPrinterMapRef.current.entries())));
      } catch {}
    }

    return adjusted;
  };

  const loadJobs = async (background = false) => {
    const showBlockingLoader = !background && !hasLoadedOnceRef.current && !isRefreshing && jobsRef.current.length === 0;
    if (showBlockingLoader) {
      setIsLoading(true);
    }
    if (!background) {
      setError(null);
    }

    try {
      const sessionSync = await ensureValidSupabaseSession();
      if (!sessionSync.ok && sessionSync.authExpired) {
        if (!hasLoadedOnceRef.current && jobsRef.current.length === 0) {
          setError('Your login session expired. Please sign in again.');
        }
        setConnectionStatus('disconnected');
        return;
      }

      let shopId = localStorage.getItem('shop-id') || shopIdRef.current;

      // Fallback: shop-id missing from localStorage but Supabase session may still be valid
      if (!shopId) {
        console.warn('⚠️ shop-id missing from localStorage — trying to recover from Supabase session...');
        try {
          const { data: { user } } = await supabase.auth.getUser();
          if (user?.id) {
            const { data: shops } = await supabase
              .from('shops')
              .select('id')
              .eq('owner_id', user.id)
              .eq('is_active', true)
              .limit(1);
            if (shops && shops.length > 0) {
              shopId = shops[0].id;
              localStorage.setItem('shop-id', shopId); setShopIdState(shopId);
              console.log('✅ Recovered shop-id from Supabase session:', shopId);
            }
          }
        } catch (recoverErr) { console.error('❌ Failed to recover shop-id:', recoverErr); } } else { setShopIdState(shopId); }

      if (!shopId) {
        console.warn('No shop ID found, cannot load jobs');
        if (jobsRef.current.length === 0) setJobs([]);
        return;
      }

      if (!pollingIntervalRef.current) {
        void setupRealTimeAndPolling();
      }

      console.log('🔄 Loading jobs for shop:', shopId);

      let result = await getPrintJobs(shopId);
      if (result.error || (Array.isArray(result.data) && result.data.length === 0)) {
        const retrySync = await ensureValidSupabaseSession(true);
        if (retrySync.ok) {
          result = await getPrintJobs(shopId);
        }
      }

      const { data: jobsData, error } = result;


      if (error) {
        console.error('❌ Error loading jobs:', error);
        if (jobsRef.current.length === 0) {
          setError('Failed to load orders. Please check your connection.');
        }
        setConnectionStatus('disconnected');
        return;
      }

      if (jobsData) {
        // Map Supabase type to App type
        const mappedData = jobsData.map((job: any) => {
          let totalPages = job.total_pages;
          let parsedRecipe = job.recipe;

          if (typeof job.recipe === 'string' && job.recipe.trim()) {
            try {
              parsedRecipe = JSON.parse(job.recipe);
            } catch (e) {
              console.warn('Failed to parse recipe JSON', e);
            }
          }

          if (!totalPages && parsedRecipe && typeof parsedRecipe === 'object') {
            totalPages = parsedRecipe.source?.totalPages || parsedRecipe.totalPages;
          }

          return {
            ...job,
            recipe: parsedRecipe,
            total_pages: totalPages || 1,
            pages_per_sheet: job.nup_pages || job.pages_per_sheet || 1,
            nup_orientation: job.nup_orientation || 'portrait'
          };
        }) as PrintJob[];

        const rawData = await reconcileStalePrintingJobs(mappedData, !hasLoadedOnceRef.current);

        // Use functional update to access the LATEST state and preserve local fields
        setJobs(prevJobs => {
          // Load print history from localStorage
          const printHistory = JSON.parse(localStorage.getItem('printHistory') || '{}');

          return rawData.map(newJob => {
            // Preserve local processing state and local file path if it exists
            const existingJob = prevJobs.find(j => j.id === newJob.id);
            if (existingJob) {
              if (existingJob.processed_file_url) newJob.processed_file_url = existingJob.processed_file_url;
              if (existingJob.processed_file_path) newJob.processed_file_path = existingJob.processed_file_path;
              if ((existingJob as any).file_path) (newJob as any).file_path = (existingJob as any).file_path;
            }
            const localPath = downloadedFilePaths.get(newJob.id);
            if (localPath) (newJob as any).file_path = localPath;

            // Merge print history from localStorage (completed_at, processing_time_seconds)
            // Look for the latest history entry for this job
            const historyEntries = Object.values(printHistory).filter((e: any) => e.job_id === newJob.id || e.id === newJob.id);
            if (historyEntries.length > 0) {
              const latest = historyEntries.sort((a: any, b: any) =>
                new Date(b.completed_at).getTime() - new Date(a.completed_at).getTime()
              )[0] as any;

              if (latest.completed_at) newJob.completed_at = latest.completed_at;
              if (latest.processing_time_seconds) newJob.processing_time_seconds = latest.processing_time_seconds;
            }
            return newJob;
          });
        });
        setLastJobCount(rawData.length);
        setConnectionStatus('connected');
        hasLoadedOnceRef.current = true;

        // NOTE: Auto-download is now handled by the reactive useEffect below

        // NOTE: Background processing is now handled by the reactive useEffect queue above
        // This ensures purely sequential FCFS processing triggered immediately upon download completion
      } else {
        console.log('📭 No jobs found for this shop');
        setJobs([]);
        setLastJobCount(0);
        hasLoadedOnceRef.current = true;
      }
    } catch (error) {
      console.error('❌ Error loading jobs:', error);
      if (!hasLoadedOnceRef.current && jobsRef.current.length === 0) {
        setError('An unexpected error occurred while loading orders.');
      }
      setConnectionStatus('disconnected');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await loadJobs(true);
    // Also clean up old files during refresh
    await cleanupOldFiles();
    setIsRefreshing(false);
  };

  // Persist printer mapping to localStorage to survive reloads
  useEffect(() => {
    try {
      const savedMap = localStorage.getItem('jobPrinterMap');
      if (savedMap) {
        const parsed = JSON.parse(savedMap);
        jobPrinterMapRef.current = new Map(parsed);
      }
    } catch (e) {
      console.error('Failed to load printer map', e);
    }
  }, []);

  const updatePrinterMap = (jobId: string, printerName: string, settings?: any) => {
    jobPrinterMapRef.current.set(jobId, { printerName, settings });
    // Save to localStorage
    try {
      localStorage.setItem('jobPrinterMap', JSON.stringify(Array.from(jobPrinterMapRef.current.entries())));
    } catch (e) {
      console.error('Failed to save printer map', e);
    }
  };

  const handleMarkPrinted = async (jobId: string, details?: { processingTime?: number }) => {
    try {
      console.log('🖨️ [Dashboard] Marking job as printed:', jobId, details);

      const completedAt = new Date().toISOString();
      const processingTime = details?.processingTime || 0;

      // Update local state immediately for instant UI feedback
      setJobs(prevJobs =>
        prevJobs.map(job =>
          job.id === jobId
            ? {
              ...job,
              job_status: 'completed' as const,
              updated_at: completedAt,
              completed_at: completedAt,
              processing_time_seconds: processingTime
            }
            : job
        )
      );
      setWaJobs(prevWa =>
        prevWa.map(job =>
          job.id === jobId
            ? {
              ...job,
              job_status: 'completed' as const,
              updated_at: completedAt,
              completed_at: completedAt,
              processing_time_seconds: processingTime
            }
            : job
        )
      );

      // Persist print history to localStorage so it survives restarts
      try {
        const printHistory = JSON.parse(localStorage.getItem('printHistory') || '{}');

        // Get printer name and settings from our tracking map
        const trackedData = jobPrinterMapRef.current.get(jobId);
        const printerName = typeof trackedData === 'string' ? trackedData : (trackedData?.printerName || 'Unknown Printer');
        const actualSettings = typeof trackedData === 'object' ? trackedData?.settings : undefined;

        console.log('📊 [Dashboard] Stats capture for job:', jobId, 'Printer:', printerName, 'Settings:', actualSettings);

        // Find job details for fallback settings if they aren't in the map
        const job = jobs.find(j => j.id === jobId) || waJobs.find(j => j.id === jobId);

        // Create a unique key for this specific print event
        const historyKey = `${jobId}_${new Date(completedAt).getTime()}`;

        let totalPages = job?.total_pages;
        if (!totalPages && job?.recipe) {
          try {
            const recipe = typeof job.recipe === 'string' ? JSON.parse(job.recipe) : job.recipe;
            totalPages = recipe.source?.totalPages || recipe.totalPages;
          } catch (e) { }
        }

        printHistory[historyKey] = {
          job_id: jobId,
          completed_at: completedAt,
          processing_time_seconds: processingTime,
          printer_name: printerName,
          total_pages: totalPages || 1,
          settings: actualSettings || (job ? {
            paper_size: job.paper_size,
            color_mode: job.color_mode,
            print_type: job.print_type,
            copies: job.copies
          } : undefined)
        };
        localStorage.setItem('printHistory', JSON.stringify(printHistory));

        // Clean up tracking map and sync to localStorage
        jobPrinterMapRef.current.delete(jobId);
        try {
          localStorage.setItem('jobPrinterMap', JSON.stringify(Array.from(jobPrinterMapRef.current.entries())));
        } catch (e) {
          console.warn('⚠️ Could not sync jobPrinterMap to localStorage:', e);
        }

      } catch (e) {
        console.warn('⚠️ Could not save print history to localStorage:', e);
      }

      // Update in database (completed_at not in DB schema, use updated_at as printed time)
      const { error } = await updatePrintJob(jobId, {
        job_status: 'completed',
        updated_at: completedAt
      });

      if (error) {
        console.error('❌ Error updating job status:', error);
        // Revert the local state change
        setJobs(prevJobs =>
          prevJobs.map(job =>
            job.id === jobId
              ? { ...job, job_status: 'pending' as const }
              : job
          )
        );
        alert('Failed to update job status. Please try again.');
        return;
      }

      console.log('✅ Job marked as completed successfully');

      // Also try to mark as printed via Electron if available
      if (window.electron) {
        try {
          await window.electron.markJobPrinted(jobId);
        } catch (electronError) {
          console.warn('Electron markJobPrinted failed:', electronError);
        }
      }
    } catch (error) {
      console.error('❌ Error marking job as printed:', error);
      alert('An unexpected error occurred. Please try again.');
    }
  };

  // Toggle auto-processing
  const toggleAutoProcessing = () => {
    setAutoProcessingDisabled(!autoProcessingDisabled);

    // Show notification about the change
    const event = new CustomEvent('show-notification', {
      detail: {
        type: autoProcessingDisabled ? 'info' : 'warning',
        message: autoProcessingDisabled
          ? 'Auto-printing enabled. New jobs will be printed automatically.'
          : 'Auto-printing disabled. You must manually print new jobs.'
      }
    });
    window.dispatchEvent(event);
  };

  if (isLoading) {
    return (
      <div className="container-max-space">
        <div className="flex justify-center items-center h-96">
          <div className="relative flex items-center">
            <div className="w-12 h-12 border-4 border-blue-200 dark:border-blue-800 rounded-full animate-spin"></div>
            <div className="absolute top-0 left-0 w-12 h-12 border-4 border-transparent border-t-blue-600 rounded-full animate-spin"></div>
            <div className="ml-4">
              <p className="text-lg font-medium text-gray-900 dark:text-white">Loading orders...</p>
              <p className="text-sm text-gray-600 dark:text-gray-400">Connecting to database</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="container-max-space">
        <div className="flex justify-center items-center h-96">
          <div className="text-center">
            <div className="w-16 h-16 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center mx-auto mb-4">
              <FileText className="h-8 w-8 text-red-600 dark:text-red-400" />
            </div>
            <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">Failed to Load Orders</h3>
            <p className="text-gray-600 dark:text-gray-400 mb-4">{error}</p>
            <button
              onClick={loadJobs}
              className="btn-primary"
            >
              Try Again
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Handle Print Started (Capture printer name and settings for stats)
  const handlePrintStarted = (jobId: string, printerName: string, settings: any) => {
    // Track which printer and settings are used for this job
    updatePrinterMap(jobId, printerName, settings);
    console.log(`📊 [STATS] Tracking printer for Job ${jobId}: ${printerName} with settings:`, settings);
  };

  return (
    <div className="container-max-space animate-fade-in">
      {/* Header */}
      <div className="mb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center">
            <div className="w-11 h-11 bg-gradient-primary rounded-xl flex items-center justify-center shadow-soft mr-3.5 shrink-0">
              <Activity className="h-5 w-5 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-gradient-primary flex items-center gap-2">
                Dashboard
              </h1>
              <div className="flex items-center gap-3">
                <p className="text-sm text-gray-600 dark:text-gray-400">Monitor your shop's performance and activity</p>

                {/* Connection Status Indicator */}
                <div className="flex items-center">
                  {connectionStatus === 'connected' && (
                    <div className="flex items-center text-green-600 dark:text-green-400">
                      <Wifi className="h-3.5 w-3.5 mr-1" />
                      <div className="w-2 h-2 bg-green-500 rounded-full mr-1 animate-pulse"></div>
                      <span className="text-xs font-medium">Live Updates</span>
                    </div>
                  )}
                  {connectionStatus === 'disconnected' && (
                    <div className="flex items-center text-red-600 dark:text-red-400">
                      <WifiOff className="h-3.5 w-3.5 mr-1" />
                      <span className="text-xs font-medium">Offline Mode</span>
                    </div>
                  )}
                  {connectionStatus === 'connecting' && (
                    <div className="flex items-center text-yellow-600 dark:text-yellow-400">
                      <div className="w-3.5 h-3.5 border-2 border-yellow-600 border-t-transparent rounded-full animate-spin mr-1"></div>
                      <span className="text-xs font-medium">Connecting...</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Inline Single-Line Live Summary Strip (Display Only — Non-Clickable) */}
            <div className="inline-flex flex-wrap items-center bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl px-2.5 py-1 shadow-sm text-xs gap-1 select-none cursor-default">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-medium text-gray-700 dark:text-gray-200">
                <span className={`w-1.5 h-1.5 rounded-full ${summaryStats.waitingNow > 0 ? 'bg-amber-500 animate-pulse' : 'bg-gray-400'}`} />
                <span>Waiting</span>
                <span className="font-bold tabular-nums">{summaryStats.waitingNow}</span>
              </span>
              <span className="text-gray-300 dark:text-gray-600">|</span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-medium text-gray-700 dark:text-gray-200">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                <span>Done Today</span>
                <span className="font-bold tabular-nums">{summaryStats.printedToday}</span>
              </span>
              <span className="text-gray-300 dark:text-gray-600">|</span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold text-green-700 dark:text-green-400 tabular-nums">
                <span>Today ₹{summaryStats.revenue.today.toLocaleString()}</span>
              </span>
            </div>

            {/* Analytics Quick Button */}
            <button
              type="button"
              onClick={() => setShowAnalyticsModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 shadow-sm transition-colors"
              title="View full revenue & channel breakdown"
            >
              <BarChart3 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <span className="hidden sm:inline">Analytics</span>
            </button>

            {/* Refresh Button */}
            <button
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="btn-primary shadow-soft hover:shadow-md disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw className={`h-4 w-4 mr-2 ${isRefreshing ? 'animate-spin' : ''}`} />
              {isRefreshing ? 'Refreshing...' : 'Refresh Orders'}
            </button>
          </div>
        </div>
      </div>

      {/* WhatsApp Disconnected / Paused Warning Banner */}
      {showWaWarningBanner && waStatus && (
        <div
          className={`mb-4 rounded-xl border px-4 py-3 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
            waStatus.isPaused
              ? 'bg-amber-50/95 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/70'
              : 'bg-red-50/95 dark:bg-red-950/30 border-red-200 dark:border-red-800/70'
          }`}
          role="alert"
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                waStatus.isPaused
                  ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300'
                  : 'bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300'
              }`}
            >
              <AlertTriangle className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <p
                className={`text-sm font-semibold ${
                  waStatus.isPaused ? 'text-amber-900 dark:text-amber-200' : 'text-red-900 dark:text-red-200'
                }`}
              >
                {waStatus.isPaused ? 'WhatsApp Bot is Paused' : 'WhatsApp Number Not Connected'}
              </p>
              <p
                className={`text-xs mt-0.5 ${
                  waStatus.isPaused ? 'text-amber-800/90 dark:text-amber-300/90' : 'text-red-800/90 dark:text-red-300/90'
                }`}
              >
                {waStatus.isPaused
                  ? 'Incoming customer WhatsApp messages are currently paused. Resume or connect to continue receiving orders.'
                  : 'Connect your shop WhatsApp number to receive customer files and orders automatically.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0 self-end sm:self-center">
            <button
              type="button"
              onClick={async () => {
                if (waStatus.isPaused && window.electron?.whatsappPause) {
                  await window.electron.whatsappPause(false).catch(() => {});
                }
                if (waStatus.status !== 'CONNECTED') {
                  navigate('/connect');
                }
              }}
              className="btn-primary text-xs px-3.5 py-2"
            >
              <MessageSquare className="h-3.5 w-3.5 mr-1.5" />
              Connect
            </button>
            <button
              type="button"
              onClick={() => setWaWarningIgnored(true)}
              className="btn-secondary text-xs px-3.5 py-2"
            >
              Ignore
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="content-max-space animate-slide-up">
        <div className="space-y-4 h-full">
          <StatsCards
            jobs={paidDisplayJobs}
            showAnalyticsModal={showAnalyticsModal}
            onAnalyticsModalChange={setShowAnalyticsModal}
          />
          <div className="flex-1">
            <JobList
              jobs={paidDisplayJobs}
              onMarkPrinted={handleMarkPrinted}
              onPrintStarted={handlePrintStarted}
              onJobUpdated={(jobId, updates) => {
                setJobs((prev) => prev.map((j) => (j.id === jobId ? { ...j, ...updates } : j)));
              }}
              downloadedFilePaths={downloadedFilePaths}
              externalStatusFilter={dashboardStatusFilter}
              onStatusFilterChange={(next) => setDashboardStatusFilter(next)}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;