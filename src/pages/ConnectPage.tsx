import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  Smartphone,
  CheckCircle2,
  Printer,
  QrCode,
  RefreshCw,
  Pause,
  Play,
  Trash2,
  AlertCircle,
  PauseCircle,
  Layers,
  Lock,
  History,
  Clock,
  FileText,
  FolderArchive,
  Search,
  IndianRupee,
  ShieldCheck,
  Wifi,
  ChevronDown,
  ArrowUpRight,
  X
} from 'lucide-react';
import {
  getPrintJobs,
  fetchWhatsappConnectHistoryFromDb,
  syncWhatsappConnectHistoryToDb,
  fetchWhatsappSharedFilesHistoryFromDb,
  syncWhatsappSharedFilesHistoryToDb,
  type WhatsAppConnectHistoryState,
  type WhatsAppSharedFilesHistoryState
} from '../utils/supabase';

interface WhatsappStatusPayload {
  status: string;
  qrCode: string | null;
  user: string | null;
  isPaused?: boolean;
  lastError?: string | null;
  statusDetail?: string | null;
  qrExpiresAt?: number | null;
}

interface ConnectHistoryEntry {
  id: string;
  phoneNumber: string;
  displayName?: string | null;
  loginId: string;
  userEmail?: string | null;
  shopId?: string | null;
  firstConnectedAt: number;
  lastConnectedAt: number;
  lastDisconnectedAt?: number | null;
  connectionCount?: number;
  status: 'CONNECTED' | 'PAUSED' | 'DISCONNECTED' | 'REMOVED' | string;
}

interface SharedFileHistoryEntry {
  id: string;
  loginId: string;
  shopId?: string | null;
  connectedPhone?: string | null;
  customerName: string;
  customerPhone: string;
  fileName: string;
  originalFileNames?: string[];
  filesCount: number;
  totalPages: number;
  totalBytes: number;
  totalCost: number;
  shopOrderNumber?: string | number | null;
  paymentStatus: 'paid' | 'pending' | string;
  orderStatus: 'PRINTED' | 'PAID' | 'READY' | 'CONFIGURING' | 'EXPIRED' | 'CANCELLED' | string;
  expiredReason?: string | null;
  sharedAt: number;
  updatedAt: number;
  paidAt?: number | null;
  printedAt?: number | null;
  expiredAt?: number | null;
}

type ConnectTab = 'orders' | 'files' | 'numbers';
type OrderFilter = 'all' | 'paid' | 'pending';
type HistoryFilter = 'all' | 'printed' | 'paid' | 'pending' | 'expired';

interface ConnectPageProps {
  currentUser?: {
    id?: string;
    email?: string;
    name?: string;
    shopId?: string;
  } | null;
}

const ConnectPage: React.FC<ConnectPageProps> = ({ currentUser }) => {
  const [status, setStatus] = useState<string>('DISCONNECTED');
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [user, setUser] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [statusDetail, setStatusDetail] = useState<string | null>(null);
  const [qrExpiresAt, setQrExpiresAt] = useState<number | null>(null);
  const [qrSecondsLeft, setQrSecondsLeft] = useState<number | null>(null);
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [jobs, setJobs] = useState<any[]>([]);
  const [connectHistory, setConnectHistory] = useState<ConnectHistoryEntry[]>([]);
  const [sharedFilesHistory, setSharedFilesHistory] = useState<SharedFileHistoryEntry[]>([]);

  const [activeTab, setActiveTab] = useState<ConnectTab>('orders');
  const [orderFilter, setOrderFilter] = useState<OrderFilter>('all');
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [expandedEntryIds, setExpandedEntryIds] = useState<Record<string, boolean>>({});
  const [isCornerCardOpen, setIsCornerCardOpen] = useState<boolean>(false);

  const cornerCardRef = useRef<HTMLDivElement | null>(null);
  const shopId = currentUser?.shopId || localStorage.getItem('shop-id') || '';
  const loginId = currentUser?.id || shopId || 'local';
  const loginLabel = currentUser?.email || currentUser?.id || shopId || 'Current Account';
  const isMergingCloudHistoryRef = useRef(false);
  const isMergingSharedFilesRef = useRef(false);

  const applyStatus = useCallback((nextStatus: WhatsappStatusPayload) => {
    setStatus(nextStatus.status || 'DISCONNECTED');
    setQrCode(nextStatus.qrCode ?? null);
    setUser(nextStatus.user ?? null);
    setIsPaused(Boolean(nextStatus.isPaused));
    setLastError(nextStatus.lastError ?? null);
    setStatusDetail(nextStatus.statusDetail ?? null);
    setQrExpiresAt(typeof nextStatus.qrExpiresAt === 'number' ? nextStatus.qrExpiresAt : null);
  }, []);

  const pushHistoryToCloud = useCallback(async (state?: WhatsAppConnectHistoryState) => {
    if (!shopId || !state) return;
    await syncWhatsappConnectHistoryToDb(shopId, {
      loginId: state.loginId || loginId,
      entries: state.entries || [],
      deletedPhones: state.deletedPhones || {}
    }).catch(() => {});
  }, [shopId, loginId]);

  const pushSharedFilesToCloud = useCallback(async (state?: WhatsAppSharedFilesHistoryState) => {
    if (!shopId || !state) return;
    await syncWhatsappSharedFilesHistoryToDb(shopId, {
      loginId: state.loginId || loginId,
      entries: state.entries || [],
      deletedIds: state.deletedIds || {}
    }).catch(() => {});
  }, [shopId, loginId]);

  useEffect(() => {
    if (shopId && window.electron?.whatsappSetShopConfig) {
      window.electron.whatsappSetShopConfig({
        shopId,
        ownerId: currentUser?.id || '',
        userEmail: currentUser?.email || ''
      }).catch(() => {});
    }

    if (window.electron?.whatsappStatus) {
      window.electron.whatsappStatus().then(res => {
        if (res.success && res.status) {
          applyStatus(res.status);
        }
      });
    }

    if (window.electron?.whatsappGetJobs) {
      window.electron.whatsappGetJobs().then(res => {
        if (res.success && res.jobs) {
          setJobs(res.jobs);
        }
      });
    }

    const initConnectHistory = async () => {
      if (!window.electron?.whatsappGetConnectHistory) return;
      const localRes = await window.electron.whatsappGetConnectHistory(loginId);
      if (localRes?.success && Array.isArray(localRes.entries)) {
        setConnectHistory(localRes.entries);
      }

      if (shopId && !isMergingCloudHistoryRef.current) {
        isMergingCloudHistoryRef.current = true;
        try {
          const remoteRes = await fetchWhatsappConnectHistoryFromDb(shopId);
          if (remoteRes.success && remoteRes.state && window.electron?.whatsappMergeConnectHistory) {
            const mergedRes = await window.electron.whatsappMergeConnectHistory(remoteRes.state, loginId);
            if (mergedRes?.success && Array.isArray(mergedRes.entries)) {
              setConnectHistory(mergedRes.entries);
              await pushHistoryToCloud({
                loginId: mergedRes.loginId || loginId,
                entries: mergedRes.entries,
                deletedPhones: mergedRes.deletedPhones || {}
              });
            }
          }
        } finally {
          isMergingCloudHistoryRef.current = false;
        }
      }
    };
    initConnectHistory().catch(() => {});

    const initSharedFilesHistory = async () => {
      if (!window.electron?.whatsappGetSharedFilesHistory) return;
      const localRes = await window.electron.whatsappGetSharedFilesHistory(loginId);
      if (localRes?.success && Array.isArray(localRes.entries)) {
        setSharedFilesHistory(localRes.entries);
      }

      if (shopId && !isMergingSharedFilesRef.current) {
        isMergingSharedFilesRef.current = true;
        try {
          const remoteRes = await fetchWhatsappSharedFilesHistoryFromDb(shopId);
          if (remoteRes.success && remoteRes.state && window.electron?.whatsappMergeSharedFilesHistory) {
            const mergedRes = await window.electron.whatsappMergeSharedFilesHistory(remoteRes.state, loginId);
            if (mergedRes?.success && Array.isArray(mergedRes.entries)) {
              setSharedFilesHistory(mergedRes.entries);
              await pushSharedFilesToCloud({
                loginId: mergedRes.loginId || loginId,
                entries: mergedRes.entries,
                deletedIds: mergedRes.deletedIds || {}
              });
            }
          }
        } finally {
          isMergingSharedFilesRef.current = false;
        }
      }
    };
    initSharedFilesHistory().catch(() => {});

    // Keep Connect paid tags and shared-files history live even when Dashboard isn't active
    const syncPaidOrders = async () => {
      if (!shopId || !window.electron?.whatsappSyncPaidJobs) return;
      const { data } = await getPrintJobs(shopId);
      if (data && data.length > 0) {
        await window.electron.whatsappSyncPaidJobs(data);
      }
    };
    syncPaidOrders().catch(() => {});
    const paidSyncTimer = setInterval(() => {
      syncPaidOrders().catch(() => {});
    }, 15000);

    let cleanupQR: (() => void) | undefined;
    let cleanupStatus: (() => void) | undefined;
    let cleanupJobs: (() => void) | undefined;
    let cleanupHistory: (() => void) | undefined;
    let cleanupSharedFiles: (() => void) | undefined;

    if (window.electron?.onWhatsappQR) {
      cleanupQR = window.electron.onWhatsappQR((qr) => setQrCode(qr ?? null));
    }
    if (window.electron?.onWhatsappStatus) {
      cleanupStatus = window.electron.onWhatsappStatus((newStatus) => {
        applyStatus(newStatus);
      });
    }
    if (window.electron?.onWhatsappJobs) {
      cleanupJobs = window.electron.onWhatsappJobs((newJobs) => {
        setJobs(newJobs);
      });
    }
    if (window.electron?.onWhatsappConnectHistory) {
      cleanupHistory = window.electron.onWhatsappConnectHistory((state) => {
        if (!state || (state.loginId && loginId !== 'local' && state.loginId !== loginId)) return;
        if (Array.isArray(state.entries)) {
          setConnectHistory(state.entries);
        }
        if (!isMergingCloudHistoryRef.current && shopId) {
          pushHistoryToCloud({
            loginId: state.loginId || loginId,
            entries: state.entries || [],
            deletedPhones: state.deletedPhones || {}
          }).catch(() => {});
        }
      });
    }
    if (window.electron?.onWhatsappSharedFilesHistory) {
      cleanupSharedFiles = window.electron.onWhatsappSharedFilesHistory((state) => {
        if (!state || (state.loginId && loginId !== 'local' && state.loginId !== loginId)) return;
        if (Array.isArray(state.entries)) {
          setSharedFilesHistory(state.entries);
        }
        if (!isMergingSharedFilesRef.current && shopId) {
          pushSharedFilesToCloud({
            loginId: state.loginId || loginId,
            entries: state.entries || [],
            deletedIds: state.deletedIds || {}
          }).catch(() => {});
        }
      });
    }

    return () => {
      clearInterval(paidSyncTimer);
      if (cleanupQR) cleanupQR();
      if (cleanupStatus) cleanupStatus();
      if (cleanupJobs) cleanupJobs();
      if (cleanupHistory) cleanupHistory();
      if (cleanupSharedFiles) cleanupSharedFiles();
    };
  }, [applyStatus, loginId, shopId, currentUser?.id, currentUser?.email, pushHistoryToCloud, pushSharedFilesToCloud]);

  // Close expanded corner device drawer on outside click, Escape, or disconnect
  useEffect(() => {
    if (status !== 'CONNECTED') {
      setIsCornerCardOpen(false);
    }
  }, [status]);

  useEffect(() => {
    if (!isCornerCardOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (cornerCardRef.current && !cornerCardRef.current.contains(e.target as Node)) {
        setIsCornerCardOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsCornerCardOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [isCornerCardOpen]);

  useEffect(() => {
    if (!qrCode || !qrExpiresAt) {
      setQrSecondsLeft(null);
      return;
    }
    const tick = () => {
      setQrSecondsLeft(Math.max(0, Math.ceil((qrExpiresAt - Date.now()) / 1000)));
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [qrCode, qrExpiresAt]);

  const runAction = async (action?: () => Promise<any>) => {
    if (!action || isBusy) return;
    setIsBusy(true);
    try {
      await action();
    } finally {
      setIsBusy(false);
    }
  };

  const handleGenerateQR = () =>
    runAction(async () => {
      setLastError(null);
      if (window.electron?.whatsappConnect) {
        await window.electron.whatsappConnect();
      }
    });

  const handleResetAndFreshQR = () =>
    runAction(async () => {
      setLastError(null);
      setQrCode(null);
      if (window.electron?.whatsappResetQR) {
        await window.electron.whatsappResetQR();
      } else if (window.electron?.whatsappDisconnect && window.electron?.whatsappConnect) {
        await window.electron.whatsappDisconnect();
        await window.electron.whatsappConnect();
      }
    });

  const handleTogglePause = () =>
    runAction(async () => {
      if (window.electron?.whatsappPause) {
        const res = await window.electron.whatsappPause(!isPaused);
        if (res?.success && typeof res.isPaused === 'boolean') {
          setIsPaused(res.isPaused);
        }
      }
    });

  const handleCancel = () =>
    runAction(async () => {
      if (window.electron?.whatsappDisconnect) {
        await window.electron.whatsappDisconnect();
      }
    });

  const isJobPaid = (job: any) =>
    Boolean(
      job?.isPaid ||
      job?.paymentStatus === 'paid' ||
      job?.status === 'PAID' ||
      job?.status === 'COMPLETED' ||
      job?.status === 'PRINTED' ||
      job?._preAppendStatus === 'PAID' ||
      job?._preAppendStatus === 'COMPLETED' ||
      job?._preAppendStatus === 'PRINTED'
    );

  const isJobPrinted = (job: any) =>
    Boolean(
      job?.status === 'COMPLETED' ||
      job?.status === 'PRINTED' ||
      job?._preAppendStatus === 'COMPLETED' ||
      job?._preAppendStatus === 'PRINTED'
    );

  const visibleJobs = useMemo(
    () =>
      jobs
        .filter(job => job.status !== 'CANCELLED')
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)),
    [jobs]
  );

  const paidCount = visibleJobs.filter(isJobPaid).length;
  const pendingCount = visibleJobs.length - paidCount;
  const printedCount = visibleJobs.filter(isJobPrinted).length;

  const filteredVisibleJobs = useMemo(() => {
    if (orderFilter === 'paid') return visibleJobs.filter(isJobPaid);
    if (orderFilter === 'pending') return visibleJobs.filter(j => !isJobPaid(j));
    return visibleJobs;
  }, [visibleJobs, orderFilter]);

  const isHistoryPrinted = (entry: SharedFileHistoryEntry) =>
    String(entry.orderStatus || '').toUpperCase() === 'PRINTED';

  const isHistoryPaid = (entry: SharedFileHistoryEntry) =>
    isHistoryPrinted(entry) || entry.paymentStatus === 'paid' || entry.orderStatus === 'PAID';

  const printedHistoryCount = useMemo(
    () => sharedFilesHistory.filter(isHistoryPrinted).length,
    [sharedFilesHistory]
  );

  const totalSharedFilesCount = useMemo(
    () => sharedFilesHistory.reduce((acc, e) => acc + Math.max(1, Number(e.filesCount || e.originalFileNames?.length || 1)), 0),
    [sharedFilesHistory]
  );

  const filteredSharedHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sharedFilesHistory.filter((entry) => {
      if (historyFilter === 'printed' && !isHistoryPrinted(entry)) return false;
      if (historyFilter === 'paid' && !isHistoryPaid(entry)) return false;
      if (historyFilter === 'pending' && (isHistoryPaid(entry) || entry.orderStatus === 'EXPIRED' || entry.orderStatus === 'CANCELLED')) return false;
      if (historyFilter === 'expired' && entry.orderStatus !== 'EXPIRED' && entry.orderStatus !== 'CANCELLED') return false;

      if (!q) return true;
      const haystack = [
        entry.customerName,
        entry.customerPhone,
        entry.fileName,
        entry.shopOrderNumber ? `wa-${entry.shopOrderNumber}` : '',
        entry.connectedPhone,
        ...(entry.originalFileNames || [])
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [sharedFilesHistory, historyFilter, searchQuery]);

  const handleDeleteOrder = async (job: any) => {
    if (!isJobPrinted(job)) return;
    if (window.electron?.whatsappRemoveJob) {
      await window.electron.whatsappRemoveJob(job.id, { onlyIfPrinted: true });
    } else {
      setJobs(prev => prev.filter(j => j.id !== job.id));
    }
  };

  const handleClearPrintedOrders = async () => {
    const printedJobs = visibleJobs.filter(isJobPrinted);
    if (printedJobs.length === 0) return;

    if (window.electron?.whatsappClearJobs) {
      await window.electron.whatsappClearJobs();
    } else if (window.electron?.whatsappRemoveJob) {
      for (const job of printedJobs) {
        await window.electron.whatsappRemoveJob(job.id, { onlyIfPrinted: true });
      }
    }
  };

  const handleDeleteSharedHistoryEntry = async (entry: SharedFileHistoryEntry) => {
    if (!isHistoryPrinted(entry) || !window.electron?.whatsappDeleteSharedFileHistory) return;
    const res = await window.electron.whatsappDeleteSharedFileHistory(entry.id, loginId);
    if (res?.success && Array.isArray(res.entries)) {
      setSharedFilesHistory(res.entries);
      await pushSharedFilesToCloud({
        loginId: res.loginId || loginId,
        entries: res.entries,
        deletedIds: res.deletedIds || {}
      });
    }
  };

  const handleClearPrintedSharedHistory = async () => {
    if (printedHistoryCount === 0 || !window.electron?.whatsappClearPrintedSharedHistory) return;
    const res = await window.electron.whatsappClearPrintedSharedHistory(loginId);
    if (res?.success && Array.isArray(res.entries)) {
      setSharedFilesHistory(res.entries);
      await pushSharedFilesToCloud({
        loginId: res.loginId || loginId,
        entries: res.entries,
        deletedIds: res.deletedIds || {}
      });
    }
  };

  const handleDeleteHistoryEntry = async (entry: ConnectHistoryEntry) => {
    if (!window.electron?.whatsappDeleteConnectHistory) return;
    const res = await window.electron.whatsappDeleteConnectHistory(entry.id, loginId);
    if (res?.success && Array.isArray(res.entries)) {
      setConnectHistory(res.entries);
      await pushHistoryToCloud({
        loginId: res.loginId || loginId,
        entries: res.entries,
        deletedPhones: res.deletedPhones || {}
      });
    }
  };

  const handleClearConnectHistory = async () => {
    if (!window.electron?.whatsappClearConnectHistory || connectHistory.length === 0) return;
    const res = await window.electron.whatsappClearConnectHistory(loginId);
    if (res?.success && Array.isArray(res.entries)) {
      setConnectHistory(res.entries);
      await pushHistoryToCloud({
        loginId: res.loginId || loginId,
        entries: res.entries,
        deletedPhones: res.deletedPhones || {}
      });
    }
  };

  const formatMb = (bytes?: number) => {
    if (!bytes || bytes <= 0) return '0.0 MB';
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const formatDateTime = (ts?: number | null) => {
    if (!ts) return '—';
    try {
      return new Date(ts).toLocaleString([], {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return '—';
    }
  };

  const getOrderStageLabel = (job: any, paid: boolean) => {
    if (job.isDownloading || job.status === 'DOWNLOADING') return 'Receiving files';
    if (job.status === 'COMPLETED' || job.status === 'PRINTED') return 'Printed';
    if (job.status === 'PRINTING') return 'Printing';
    if (paid) return 'Ready on Dashboard';
    if (job.status === 'READY' || job.status === 'APPEND_CONFIRMATION') return 'Payment link sent';
    if (job.status === 'WAITING_FILES' || job.status === 'APPEND_WAITING') return 'Waiting for more files';
    return 'Choosing print options';
  };

  const getHistoryStatusBadge = (entry: SharedFileHistoryEntry) => {
    const st = String(entry.orderStatus || '').toUpperCase();
    if (st === 'PRINTED') {
      return {
        label: 'Printed',
        cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800/60'
      };
    }
    if (st === 'PAID' || entry.paymentStatus === 'paid') {
      return {
        label: 'Paid · Unprinted',
        cls: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-300 dark:border-blue-800/60'
      };
    }
    if (st === 'EXPIRED' || st === 'CANCELLED') {
      return {
        label: entry.expiredReason === 'idle_45m' ? 'Expired (Left Chat)' : st === 'EXPIRED' ? 'Expired (Unpaid)' : 'Cancelled',
        cls: 'bg-gray-100 text-gray-600 border-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:border-gray-600'
      };
    }
    if (st === 'READY') {
      return {
        label: 'Payment Link Sent',
        cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800/60'
      };
    }
    return {
      label: 'Configuring',
      cls: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-gray-700 dark:text-gray-300 dark:border-gray-600'
    };
  };

  const statusPill =
    status === 'CONNECTED'
      ? isPaused
        ? {
            label: user ? `Bot Paused · +${user}` : 'Bot Paused',
            dot: 'bg-amber-500',
            pill: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800/60'
          }
        : {
            label: user ? `Connected · +${user}` : 'Connected Live',
            dot: 'bg-emerald-500 animate-pulse',
            pill: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800/60'
          }
      : status === 'CONNECTING'
        ? {
            label: qrCode ? 'Scan QR Code' : 'Connecting...',
            dot: 'bg-blue-500 animate-pulse',
            pill: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-300 dark:border-blue-800/60'
          }
        : {
            label: 'Not Connected',
            dot: 'bg-gray-400',
            pill: 'bg-gray-100 text-gray-600 border-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700'
          };

  const isConnected = status === 'CONNECTED';

  return (
    <div className="container-max-space space-y-5 animate-fade-in">
      {/* Page Header + Corner Expandable Connected Device Widget */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5">
          <div className="w-11 h-11 bg-gradient-primary rounded-xl flex items-center justify-center shadow-soft shrink-0">
            <Smartphone className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">
                WhatsApp Connect
              </h1>
              {!isConnected && (
                <span className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full border ${statusPill.pill}`}>
                  <span className={`w-2 h-2 rounded-full ${statusPill.dot}`} />
                  {statusPill.label}
                </span>
              )}
            </div>
            <p className="text-sm text-gray-600 dark:text-gray-400 mt-0.5">
              Receive print orders over WhatsApp automatically, track every shared file, and move paid orders straight to Dashboard.
            </p>
          </div>
        </div>

        {/* Top-Right Corner Controls: Account pill + Expandable Connected Device Pill */}
        <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-auto" ref={cornerCardRef}>
          <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs text-gray-600 dark:text-gray-300">
            <ShieldCheck className="w-3.5 h-3.5 text-blue-500 shrink-0" />
            <span className="truncate max-w-[190px]" title={loginLabel}>
              <span className="font-semibold text-gray-900 dark:text-white">{loginLabel}</span>
            </span>
          </div>

          {isConnected && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsCornerCardOpen(prev => !prev)}
                aria-expanded={isCornerCardOpen}
                className={`group inline-flex items-center gap-2.5 pl-3 pr-2.5 py-1.5 rounded-xl border text-xs font-semibold shadow-sm transition-all duration-200 cursor-pointer ${
                  isPaused
                    ? 'bg-amber-50 hover:bg-amber-100/90 text-amber-800 border-amber-200 dark:bg-amber-900/30 dark:hover:bg-amber-900/50 dark:text-amber-200 dark:border-amber-800/60'
                    : 'bg-white hover:bg-emerald-50/70 text-gray-900 border-emerald-200 dark:bg-gray-800 dark:hover:bg-emerald-950/30 dark:text-white dark:border-emerald-800/60'
                } ${isCornerCardOpen ? 'ring-2 ring-blue-500/30 border-blue-400 dark:border-blue-500' : ''}`}
                title="Click to manage connected WhatsApp number"
              >
                <span className={`w-2 h-2 rounded-full shrink-0 ${isPaused ? 'bg-amber-500' : 'bg-emerald-500 animate-pulse'}`} />
                <span className="flex flex-col items-start leading-tight text-left">
                  <span className="text-[10px] font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
                    {isPaused ? 'Bot Paused' : 'WhatsApp Live'}
                  </span>
                  <span className="text-xs font-bold tabular-nums">
                    {user ? `+${user}` : 'Connected'}
                  </span>
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-gray-400 transition-transform duration-200 ${
                    isCornerCardOpen ? 'rotate-180 text-blue-600 dark:text-blue-400' : 'group-hover:text-gray-600 dark:group-hover:text-gray-200'
                  }`}
                />
              </button>

              {/* Smoothly Animated Expandable Corner Card */}
              <div
                className={`absolute right-0 mt-2 w-80 sm:w-[340px] z-50 origin-top-right transition-all duration-200 ease-out ${
                  isCornerCardOpen
                    ? 'opacity-100 scale-100 translate-y-0 pointer-events-auto'
                    : 'opacity-0 scale-95 -translate-y-2 pointer-events-none'
                }`}
              >
                <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-700 p-5">
                  <div className="flex items-start justify-between gap-3 mb-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                          isPaused
                            ? 'bg-amber-50 dark:bg-amber-900/30 text-amber-500'
                            : 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-500'
                        }`}
                      >
                        {isPaused ? <PauseCircle className="w-6 h-6" /> : <CheckCircle2 className="w-6 h-6" />}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-gray-900 dark:text-white">
                          {isPaused ? 'Bot Paused' : 'WhatsApp Connected'}
                        </p>
                        {user && (
                          <p className={`text-xs font-semibold inline-flex items-center gap-1 mt-0.5 ${
                            isPaused ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'
                          }`}>
                            <Wifi className="w-3 h-3" />
                            +{user}
                          </p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsCornerCardOpen(false)}
                      className="p-1 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                      aria-label="Close WhatsApp status panel"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed mb-4">
                    {isPaused
                      ? 'Your number stays linked, but automated replies and new file intake are paused.'
                      : 'Receiving files and guiding customers through print preferences automatically.'}
                  </p>

                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={handleTogglePause}
                      disabled={isBusy}
                      className={`w-full inline-flex items-center justify-center gap-2 font-medium py-2 px-3.5 rounded-xl text-xs transition-colors disabled:opacity-50 ${
                        isPaused
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          : 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-900/20 dark:hover:bg-amber-900/40 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800/60'
                      }`}
                    >
                      {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                      <span>{isPaused ? 'Resume WhatsApp Bot' : 'Pause WhatsApp Bot'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsCornerCardOpen(false);
                        handleResetAndFreshQR();
                      }}
                      disabled={isBusy}
                      className="w-full inline-flex items-center justify-center gap-2 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800/50 disabled:opacity-50 font-medium py-2 px-3.5 rounded-xl text-xs transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{isBusy ? 'Resetting...' : 'Remove Number & Fresh QR'}</span>
                    </button>
                  </div>

                  <div className="mt-4 pt-3 border-t border-gray-100 dark:border-gray-700 space-y-2">
                    <div className="flex items-start gap-2">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      <p className="text-[11px] text-gray-600 dark:text-gray-300 leading-relaxed">
                        <span className="font-semibold text-gray-800 dark:text-gray-100">One Email · One WhatsApp:</span> Each email binds to one number only. Unlink here first before moving it to another email.
                      </p>
                    </div>
                    <div className="flex items-start gap-2">
                      <Lock className="w-3.5 h-3.5 text-blue-500 shrink-0 mt-0.5" />
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 leading-relaxed">
                        Files stay preview-locked until paid. Only completed printed orders can be deleted.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Clickable Navigation Stats Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => {
            setActiveTab('orders');
            setOrderFilter('all');
          }}
          className={`group text-left bg-white dark:bg-gray-800 rounded-xl p-4 border transition-all duration-200 cursor-pointer flex items-center justify-between ${
            activeTab === 'orders' && orderFilter === 'all'
              ? 'border-blue-400 dark:border-blue-500 ring-2 ring-blue-500/15 shadow-sm'
              : 'border-gray-200 dark:border-gray-700 hover:border-blue-300 dark:hover:border-blue-700 hover:shadow-sm'
          }`}
        >
          <div>
            <p className="text-xs font-medium text-gray-500 dark:text-gray-400 flex items-center gap-1">
              <span>Live Orders</span>
              <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100 text-blue-500 transition-opacity" />
            </p>
            <p className="text-xl font-bold text-gray-900 dark:text-white mt-0.5 tabular-nums">{visibleJobs.length}</p>
          </div>
          <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-900/30 flex items-center justify-center shrink-0">
            <Printer className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          </div>
        </button>

        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            setActiveTab('orders');
            setOrderFilter(prev => (prev === 'paid' ? 'pending' : prev === 'pending' ? 'all' : 'paid'));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setActiveTab('orders');
              setOrderFilter(prev => (prev === 'paid' ? 'pending' : prev === 'pending' ? 'all' : 'paid'));
            }
          }}
          className={`group text-left bg-white dark:bg-gray-800 rounded-xl p-4 border transition-all duration-200 cursor-pointer flex items-center justify-between ${
            activeTab === 'orders' && (orderFilter === 'paid' || orderFilter === 'pending')
              ? 'border-emerald-400 dark:border-emerald-500 ring-2 ring-emerald-500/15 shadow-sm'
              : 'border-gray-200 dark:border-gray-700 hover:border-emerald-300 dark:hover:border-emerald-700 hover:shadow-sm'
          }`}
          title="Filter live orders by Paid or Pending"
        >
          <div>
            <p className="text-xs font-medium text-gray-500 dark:text-gray-400 flex items-center gap-1">
              <span>Paid / Pending</span>
              <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100 text-emerald-500 transition-opacity" />
            </p>
            <div className="flex items-center gap-1.5 mt-0.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveTab('orders');
                  setOrderFilter('paid');
                }}
                className={`text-xl font-bold tabular-nums px-1.5 -ml-1.5 rounded-md transition-colors ${
                  activeTab === 'orders' && orderFilter === 'paid'
                    ? 'bg-emerald-50 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300'
                    : 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/30'
                }`}
                title="Show Paid live orders"
              >
                {paidCount}
              </button>
              <span className="text-lg text-gray-300 dark:text-gray-600 font-semibold">/</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveTab('orders');
                  setOrderFilter('pending');
                }}
                className={`text-xl font-bold tabular-nums px-1.5 rounded-md transition-colors ${
                  activeTab === 'orders' && orderFilter === 'pending'
                    ? 'bg-amber-50 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300'
                    : 'text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/30'
                }`}
                title="Show Pending live orders"
              >
                {pendingCount}
              </button>
            </div>
          </div>
          <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-900/30 flex items-center justify-center shrink-0">
            <IndianRupee className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setActiveTab('files');
            setHistoryFilter('all');
          }}
          className={`group text-left bg-white dark:bg-gray-800 rounded-xl p-4 border transition-all duration-200 cursor-pointer flex items-center justify-between ${
            activeTab === 'files'
              ? 'border-indigo-400 dark:border-indigo-500 ring-2 ring-indigo-500/15 shadow-sm'
              : 'border-gray-200 dark:border-gray-700 hover:border-indigo-300 dark:hover:border-indigo-700 hover:shadow-sm'
          }`}
        >
          <div>
            <p className="text-xs font-medium text-gray-500 dark:text-gray-400 flex items-center gap-1">
              <span>Files Shared Log</span>
              <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100 text-indigo-500 transition-opacity" />
            </p>
            <p className="text-xl font-bold text-gray-900 dark:text-white mt-0.5 tabular-nums">
              {totalSharedFilesCount}
              <span className="text-xs font-normal text-gray-400 dark:text-gray-500 ml-1">
                ({sharedFilesHistory.length} orders)
              </span>
            </p>
          </div>
          <div className="w-9 h-9 rounded-lg bg-indigo-50 dark:bg-indigo-900/30 flex items-center justify-center shrink-0">
            <FolderArchive className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('numbers')}
          className={`group text-left bg-white dark:bg-gray-800 rounded-xl p-4 border transition-all duration-200 cursor-pointer flex items-center justify-between ${
            activeTab === 'numbers'
              ? 'border-slate-400 dark:border-slate-500 ring-2 ring-slate-500/15 shadow-sm'
              : 'border-gray-200 dark:border-gray-700 hover:border-slate-300 dark:hover:border-slate-600 hover:shadow-sm'
          }`}
        >
          <div>
            <p className="text-xs font-medium text-gray-500 dark:text-gray-400 flex items-center gap-1">
              <span>Linked Numbers</span>
              <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100 text-slate-500 transition-opacity" />
            </p>
            <p className="text-xl font-bold text-gray-900 dark:text-white mt-0.5 tabular-nums">{connectHistory.length}</p>
          </div>
          <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-gray-700 flex items-center justify-center shrink-0">
            <History className="w-4 h-4 text-slate-600 dark:text-slate-300" />
          </div>
        </button>
      </div>

      {/* Main Workspace: Pairing Panel smoothly collapses into Corner Pill when Connected */}
      <div className="flex flex-col lg:flex-row items-start">
        {/* Left Pairing Column (auto-collapses cleanly when Connected) */}
        <div
          aria-hidden={isConnected}
          className={`shrink-0 transition-all duration-300 ease-out origin-top-left ${
            isConnected
              ? 'w-full lg:w-0 max-h-0 opacity-0 -translate-x-4 lg:mr-0 mb-0 overflow-hidden pointer-events-none'
              : 'w-full lg:w-[330px] xl:w-[350px] max-h-[900px] opacity-100 translate-x-0 lg:mr-6 mb-6 lg:mb-0 space-y-4'
          }`}
        >
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6 flex flex-col items-center text-center shadow-sm">
            {lastError && (
              <div className="w-full mb-4 p-3 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/50 text-left flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                <p className="text-xs text-red-700 dark:text-red-300 leading-relaxed">{lastError}</p>
              </div>
            )}

            {status === 'DISCONNECTED' && (
              <>
                <div className="w-16 h-16 bg-slate-100 dark:bg-gray-700/80 rounded-2xl flex items-center justify-center mb-4">
                  <Smartphone className="w-8 h-8 text-slate-500 dark:text-gray-300" />
                </div>
                <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-1.5">
                  Link Your WhatsApp
                </h2>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-6 leading-relaxed">
                  {window.electron?.whatsappConnect
                    ? 'Generate a QR code and scan it from the screen with WhatsApp. The code on this page refreshes by itself for 10 minutes.'
                    : 'WhatsApp bot is available only inside the PrintGet Desktop app.'}
                </p>
                <div className="w-full space-y-2.5">
                  <button
                    onClick={handleGenerateQR}
                    disabled={!window.electron?.whatsappConnect || isBusy}
                    className="btn-primary w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <QrCode className="w-4 h-4" />
                    <span>{isBusy ? 'Starting...' : 'Generate QR Code'}</span>
                  </button>
                  <button
                    onClick={handleResetAndFreshQR}
                    disabled={!window.electron?.whatsappConnect || isBusy}
                    className="btn-secondary w-full inline-flex items-center justify-center gap-2 py-2 px-4 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>Reset Session & Fresh QR</span>
                  </button>
                </div>
              </>
            )}

            {status === 'CONNECTING' && (
              <>
                <div className="w-16 h-16 bg-blue-50 dark:bg-blue-900/20 rounded-2xl flex items-center justify-center mb-4">
                  {qrCode ? (
                    <QrCode className="w-8 h-8 text-blue-600 dark:text-blue-400" />
                  ) : (
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
                  )}
                </div>
                <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-1.5">
                  {qrCode ? 'Scan QR Code' : 'Preparing QR Code...'}
                </h2>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-5">
                  {qrCode
                    ? 'WhatsApp → Linked Devices → Link a Device'
                    : (statusDetail || 'Connecting to WhatsApp servers...')}
                </p>

                {qrCode && (
                  <div className="bg-white p-3 rounded-xl shadow-sm border border-gray-200 mb-3 flex justify-center">
                    <img src={qrCode} alt="WhatsApp QR Code" className="w-56 h-56 rounded" />
                  </div>
                )}
                {qrCode && (
                  <p
                    className="text-sm font-medium text-gray-800 dark:text-gray-100 mb-5"
                    data-qr-seconds={qrSecondsLeft ?? ''}
                  >
                    {qrSecondsLeft && qrSecondsLeft > 0
                      ? `Scan this code on the screen. A new code replaces it in ${qrSecondsLeft}s.`
                      : 'Replacing this code with a new one.'}
                  </p>
                )}

                <div className="w-full space-y-2.5">
                  <button
                    onClick={handleResetAndFreshQR}
                    disabled={isBusy}
                    className="w-full inline-flex items-center justify-center gap-2 bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/30 dark:hover:bg-blue-900/50 text-blue-700 dark:text-blue-300 disabled:opacity-50 font-medium py-2.5 px-4 rounded-lg text-sm transition-colors"
                  >
                    <RefreshCw className={`w-4 h-4 ${isBusy ? 'animate-spin' : ''}`} />
                    <span>Generate Fresh QR</span>
                  </button>
                  <button
                    onClick={handleCancel}
                    disabled={isBusy}
                    className="btn-secondary w-full py-2 px-4 text-sm disabled:opacity-50"
                  >
                    Cancel
                  </button>
                </div>
              </>
            )}
          </div>

          <div className="bg-slate-50/90 dark:bg-gray-800/70 rounded-xl border border-gray-200 dark:border-gray-700 p-4 text-left space-y-2.5">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <p className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed">
                <span className="font-semibold text-gray-900 dark:text-white">One Email · One WhatsApp Policy:</span> One account allows one WhatsApp number, keeping orders strictly separated per email.
              </p>
            </div>
            <div className="flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
              <p className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed">
                Files stay preview-locked here until paid. Unprinted and paid jobs cannot be deleted — only completed printed items can be cleared.
              </p>
            </div>
          </div>
        </div>

        {/* Right: Full-Width Tabbed Orders / Files Shared History / Connected Numbers */}
        <div className="flex-1 w-full min-w-0 transition-all duration-300 ease-out">
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm p-5 sm:p-6 h-[630px] flex flex-col">
            {/* Tab Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-gray-200 dark:border-gray-700 shrink-0">
              <div className="inline-flex flex-wrap bg-gray-100 dark:bg-gray-700/70 p-1 rounded-xl gap-1">
                <button
                  type="button"
                  onClick={() => setActiveTab('orders')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    activeTab === 'orders'
                      ? 'bg-white dark:bg-gray-800 text-blue-600 dark:text-blue-400 shadow-sm'
                      : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Live Orders</span>
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-blue-50 dark:bg-blue-900/40 text-blue-600 dark:text-blue-300">
                    {visibleJobs.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('files')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    activeTab === 'files'
                      ? 'bg-white dark:bg-gray-800 text-blue-600 dark:text-blue-400 shadow-sm'
                      : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  <FolderArchive className="w-3.5 h-3.5" />
                  <span>Files Shared History</span>
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-indigo-50 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-300">
                    {sharedFilesHistory.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('numbers')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    activeTab === 'numbers'
                      ? 'bg-white dark:bg-gray-800 text-blue-600 dark:text-blue-400 shadow-sm'
                      : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  <span>Connected Numbers</span>
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-gray-200 dark:bg-gray-600 text-gray-700 dark:text-gray-200">
                    {connectHistory.length}
                  </span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {activeTab === 'orders' && visibleJobs.length > 0 && (
                  <div className="inline-flex items-center gap-1 bg-gray-100 dark:bg-gray-700/60 p-0.5 rounded-lg">
                    {([
                      { id: 'all', label: `All (${visibleJobs.length})` },
                      { id: 'paid', label: `Paid (${paidCount})` },
                      { id: 'pending', label: `Pending (${pendingCount})` }
                    ] as Array<{ id: OrderFilter; label: string }>).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setOrderFilter(f.id)}
                        className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                          orderFilter === f.id
                            ? 'bg-white dark:bg-gray-800 text-blue-600 dark:text-blue-400 shadow-sm'
                            : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                )}

                {activeTab === 'orders' && printedCount > 0 && (
                  <button
                    onClick={handleClearPrintedOrders}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 px-3 py-1.5 rounded-lg transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear Printed ({printedCount})
                  </button>
                )}

                {activeTab === 'files' && printedHistoryCount > 0 && (
                  <button
                    onClick={handleClearPrintedSharedHistory}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 px-3 py-1.5 rounded-lg transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear Printed ({printedHistoryCount})
                  </button>
                )}

                {activeTab === 'numbers' && connectHistory.length > 0 && (
                  <button
                    onClick={handleClearConnectHistory}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 px-3 py-1.5 rounded-lg transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear History
                  </button>
                )}
              </div>
            </div>

            {/* TAB 1: LIVE ORDERS */}
            {activeTab === 'orders' && (
              <div className="flex-1 overflow-y-auto pt-4 pr-1 space-y-3">
                {filteredVisibleJobs.length === 0 ? (
                  <div className="text-center py-16">
                    <div className="w-14 h-14 bg-gray-100 dark:bg-gray-700/70 rounded-2xl flex items-center justify-center mx-auto mb-3">
                      <Printer className="w-7 h-7 text-gray-400 dark:text-gray-500" />
                    </div>
                    <p className="text-gray-700 dark:text-gray-200 font-medium">
                      {visibleJobs.length === 0 ? 'No active WhatsApp orders' : `No ${orderFilter} orders right now`}
                    </p>
                    <p className="text-sm text-gray-400 dark:text-gray-500 mt-1 max-w-sm mx-auto">
                      {visibleJobs.length === 0
                        ? 'New customer files appear live here while they select options or pay. Past orders stay saved in Files Shared History.'
                        : 'Switch back to All to see every live WhatsApp order.'}
                    </p>
                  </div>
                ) : (
                  filteredVisibleJobs.map((job) => {
                    const isDownloading = Boolean(job.isDownloading || job.status === 'DOWNLOADING');
                    const pct = Math.max(0, Math.min(100, Math.round(job.downloadProgress || 0)));
                    const paid = isJobPaid(job);
                    const printed = isJobPrinted(job);
                    const hasDownloadedFile = Boolean(!isDownloading && (job.hasLocalFile || job.filePath));
                    const mergedFilesCount = Math.max(1, Number(job.mergedFilesCount || job._mergedFilesCount || job.filesCount || 1));
                    const origNames: string[] = Array.isArray(job.originalFileNames) ? job.originalFileNames : [];

                    return (
                      <div
                        key={job.id}
                        className="flex items-start gap-3.5 p-4 border border-gray-200 dark:border-gray-700 rounded-xl bg-white dark:bg-gray-800/80 hover:border-blue-200 dark:hover:border-blue-800/60 transition-colors"
                      >
                        <div className="relative shrink-0">
                          {job.dpUrl ? (
                            <img src={job.dpUrl} alt="Sender" className="w-11 h-11 rounded-full object-cover border-2 border-white dark:border-gray-800 shadow-sm" />
                          ) : (
                            <div className="w-11 h-11 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center border-2 border-white dark:border-gray-800 shadow-sm">
                              <span className="text-blue-600 dark:text-blue-400 font-bold text-base">
                                {(job.sender || 'W').charAt(0).toUpperCase()}
                              </span>
                            </div>
                          )}
                          <div
                            className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white dark:border-gray-800 ${
                              isDownloading ? 'bg-blue-500 animate-pulse' : paid ? 'bg-emerald-500' : 'bg-amber-400'
                            }`}
                          />
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                                {job.sender || job.phoneNumber || 'Customer'}
                              </p>
                              <p className="text-xs text-gray-500 dark:text-gray-400 truncate mt-0.5">
                                {job.phoneNumber}
                                {job.shopOrderNumber ? ` · WA - ${job.shopOrderNumber}` : ''}
                              </p>
                            </div>

                            <div className="flex items-center gap-1.5 flex-wrap">
                              {paid ? (
                                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
                                  Payment Paid
                                </span>
                              ) : (
                                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">
                                  Payment Pending
                                </span>
                              )}

                              {hasDownloadedFile && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 dark:bg-gray-700 dark:text-gray-300">
                                  <Lock className="w-3 h-3" />
                                  {paid ? 'Dashboard Only' : 'Locked'}
                                </span>
                              )}

                              {printed && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteOrder(job)}
                                  className="p-1.5 text-red-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                                  title="Delete completed printed order"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="mt-2 flex items-center gap-1.5 text-xs font-medium text-gray-700 dark:text-gray-200">
                            <FileText className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                            <span className="truncate">{job.fileName || 'Document.pdf'}</span>
                          </div>

                          {origNames.length > 1 && (
                            <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1 truncate">
                              Shared: {origNames.join(', ')}
                            </p>
                          )}

                          {isDownloading && (
                            <div className="mt-2.5 bg-blue-50/70 dark:bg-blue-900/20 rounded-lg p-2.5 border border-blue-100 dark:border-blue-800/50">
                              <div className="flex items-center justify-between text-[11px] font-medium text-blue-700 dark:text-blue-300 mb-1">
                                <span>Receiving files from WhatsApp... {pct}%</span>
                                <span>
                                  {formatMb(job.downloadBytes)}
                                  {job.totalBytes > 0 ? ` / ${formatMb(job.totalBytes)}` : ''}
                                </span>
                              </div>
                              <div className="w-full h-1.5 bg-blue-100 dark:bg-blue-900/60 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-gradient-to-r from-blue-500 to-indigo-600 rounded-full transition-all duration-300 ease-out"
                                  style={{ width: `${Math.max(4, pct)}%` }}
                                />
                              </div>
                            </div>
                          )}

                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded border ${
                                mergedFilesCount > 1
                                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-900/30 dark:text-indigo-300 dark:border-indigo-800/60'
                                  : 'bg-gray-100 text-gray-600 border-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:border-gray-600'
                              }`}
                            >
                              <Layers className="w-3 h-3" />
                              {mergedFilesCount === 1 ? '1 file' : `${mergedFilesCount} files merged`}
                            </span>

                            {job.totalPages > 0 && (
                              <span className="inline-flex text-[11px] px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-600">
                                {job.totalPages} {job.totalPages === 1 ? 'page' : 'pages'}
                              </span>
                            )}

                            {Number(job.totalCost || 0) > 0 && (
                              <span className="inline-flex text-[11px] font-medium px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50">
                                ₹{Number(job.totalCost).toFixed(2)}
                              </span>
                            )}

                            <span className="inline-flex text-[11px] px-2 py-0.5 rounded bg-gray-50 dark:bg-gray-800 text-gray-500 dark:text-gray-400 border border-gray-200 dark:border-gray-700">
                              {getOrderStageLabel(job, paid)}
                            </span>

                            {job.settings?.copies && (
                              <span className="inline-flex text-[11px] px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-600">
                                {job.settings.copies} {job.settings.copies === 1 ? 'copy' : 'copies'}
                              </span>
                            )}
                            {job.settings?.color && (
                              <span className="inline-flex text-[11px] px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-600">
                                {job.settings.color}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* TAB 2: FILES SHARED HISTORY */}
            {activeTab === 'files' && (
              <div className="flex-1 flex flex-col min-h-0 pt-4">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 mb-3 shrink-0">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search filename, customer name, phone, or WA order #..."
                      className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/60 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                    />
                  </div>
                  <div className="inline-flex items-center gap-1 flex-wrap">
                    {(['all', 'printed', 'paid', 'pending', 'expired'] as HistoryFilter[]).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setHistoryFilter(f)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium capitalize transition-colors ${
                          historyFilter === f
                            ? 'bg-blue-600 text-white'
                            : 'bg-gray-100 dark:bg-gray-700/70 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto pr-1 space-y-2.5">
                  {filteredSharedHistory.length === 0 ? (
                    <div className="text-center py-16">
                      <div className="w-14 h-14 bg-gray-100 dark:bg-gray-700/70 rounded-2xl flex items-center justify-center mx-auto mb-3">
                        <FolderArchive className="w-7 h-7 text-gray-400 dark:text-gray-500" />
                      </div>
                      <p className="text-gray-700 dark:text-gray-200 font-medium">
                        {sharedFilesHistory.length === 0
                          ? 'No shared files recorded yet'
                          : 'No matching records found'}
                      </p>
                      <p className="text-sm text-gray-400 dark:text-gray-500 mt-1 max-w-sm mx-auto">
                        Every document & image shared to this account via WhatsApp Connect is logged here automatically. Only printed entries can be deleted.
                      </p>
                    </div>
                  ) : (
                    filteredSharedHistory.map((entry) => {
                      const canDelete = isHistoryPrinted(entry);
                      const paid = isHistoryPaid(entry);
                      const statusBadge = getHistoryStatusBadge(entry);
                      const names = entry.originalFileNames && entry.originalFileNames.length > 0
                        ? entry.originalFileNames
                        : [entry.fileName];
                      const isExpanded = Boolean(expandedEntryIds[entry.id]);
                      const visibleNames = isExpanded ? names : names.slice(0, 3);

                      return (
                        <div
                          key={entry.id}
                          className="p-3.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/80 hover:border-gray-300 dark:hover:border-gray-600 transition-colors"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                                  {entry.customerName || entry.customerPhone || 'Customer'}
                                </span>
                                {entry.customerPhone && (
                                  <span className="text-xs text-gray-500 dark:text-gray-400">
                                    {entry.customerPhone}
                                  </span>
                                )}
                                {entry.shopOrderNumber && (
                                  <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-100 dark:bg-gray-700 text-slate-700 dark:text-gray-200">
                                    WA - {entry.shopOrderNumber}
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                                <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${statusBadge.cls}`}>
                                  {statusBadge.label}
                                </span>
                                <span
                                  className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                                    paid
                                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                                      : 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                                  }`}
                                >
                                  {paid ? 'Payment Paid' : 'Payment Pending'}
                                </span>
                                <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                                  <Layers className="w-3 h-3" />
                                  {entry.filesCount} {entry.filesCount === 1 ? 'file' : 'files'}
                                </span>
                                {entry.totalPages > 0 && (
                                  <span className="text-[11px] px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                                    {entry.totalPages}p
                                  </span>
                                )}
                                {entry.totalCost > 0 && (
                                  <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300">
                                    ₹{Number(entry.totalCost).toFixed(2)}
                                  </span>
                                )}
                              </div>

                              {/* Shared Filenames List */}
                              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                                {visibleNames.map((fn, idx) => (
                                  <span
                                    key={`${entry.id}-fn-${idx}`}
                                    className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-slate-50 dark:bg-gray-900/60 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 max-w-[230px]"
                                    title={fn}
                                  >
                                    <FileText className="w-3 h-3 text-blue-500 shrink-0" />
                                    <span className="truncate">{fn}</span>
                                  </span>
                                ))}
                                {names.length > 3 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedEntryIds(prev => ({ ...prev, [entry.id]: !isExpanded }))
                                    }
                                    className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline px-1"
                                  >
                                    {isExpanded ? 'Show less' : `+${names.length - 3} more`}
                                  </button>
                                )}
                              </div>

                              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-500 dark:text-gray-400">
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  Shared: {formatDateTime(entry.sharedAt)}
                                </span>
                                {entry.printedAt && (
                                  <span>Printed: {formatDateTime(entry.printedAt)}</span>
                                )}
                                {entry.connectedPhone && (
                                  <span>Via +{entry.connectedPhone}</span>
                                )}
                              </div>
                            </div>

                            {canDelete ? (
                              <button
                                type="button"
                                onClick={() => handleDeleteSharedHistoryEntry(entry)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 px-2.5 py-1.5 rounded-lg transition-colors shrink-0"
                                title="Delete printed entry from history"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Delete</span>
                              </button>
                            ) : (
                              <span
                                className="inline-flex items-center gap-1 text-[11px] text-gray-400 dark:text-gray-500 bg-gray-100 dark:bg-gray-700/60 px-2 py-1 rounded-lg shrink-0"
                                title="Unprinted items cannot be deleted"
                              >
                                <Lock className="w-3 h-3" />
                                <span className="hidden sm:inline">Protected</span>
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: CONNECTED NUMBERS HISTORY */}
            {activeTab === 'numbers' && (
              <div className="flex-1 overflow-y-auto pt-4 pr-1">
                {connectHistory.length === 0 ? (
                  <div className="text-center py-16">
                    <div className="w-14 h-14 bg-gray-100 dark:bg-gray-700/70 rounded-2xl flex items-center justify-center mx-auto mb-3">
                      <Smartphone className="w-7 h-7 text-gray-400 dark:text-gray-500" />
                    </div>
                    <p className="text-gray-700 dark:text-gray-200 font-medium">
                      No connected numbers recorded yet
                    </p>
                    <p className="text-sm text-gray-400 dark:text-gray-500 mt-1 max-w-sm mx-auto">
                      Every WhatsApp number ever connected to {loginLabel} will be kept here until you delete it.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-gray-100 dark:divide-gray-700 border border-gray-200 dark:border-gray-700 rounded-xl overflow-hidden bg-white dark:bg-gray-800/80">
                    {connectHistory.map((entry) => {
                      const isActive = entry.status === 'CONNECTED' || entry.status === 'PAUSED';
                      return (
                        <div
                          key={entry.id}
                          className="flex flex-wrap items-center justify-between gap-4 p-4 hover:bg-gray-50 dark:hover:bg-gray-700/40 transition-colors"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                                entry.status === 'CONNECTED'
                                  ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-300'
                                  : entry.status === 'PAUSED'
                                    ? 'bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-300'
                                    : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400'
                              }`}
                            >
                              <Smartphone className="w-5 h-5" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-semibold text-gray-900 dark:text-white">
                                  {entry.phoneNumber}
                                </span>
                                {entry.displayName && (
                                  <span className="text-xs text-gray-500 dark:text-gray-400 truncate">
                                    ({entry.displayName})
                                  </span>
                                )}
                                <span
                                  className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                                    entry.status === 'CONNECTED'
                                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                                      : entry.status === 'PAUSED'
                                        ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                                        : entry.status === 'REMOVED'
                                          ? 'bg-red-50 text-red-600 dark:bg-red-900/20 dark:text-red-300'
                                          : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
                                  }`}
                                >
                                  {entry.status === 'CONNECTED'
                                    ? 'Connected Now'
                                    : entry.status === 'PAUSED'
                                      ? 'Paused'
                                      : entry.status === 'REMOVED'
                                        ? 'Removed'
                                        : 'Disconnected'}
                                </span>
                                {(entry.connectionCount || 1) > 1 && (
                                  <span className="text-[11px] text-gray-400 dark:text-gray-500">
                                    {entry.connectionCount} links
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 text-xs text-gray-500 dark:text-gray-400">
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  First linked: {formatDateTime(entry.firstConnectedAt)}
                                </span>
                                <span>Last active: {formatDateTime(entry.lastConnectedAt)}</span>
                                {!isActive && entry.lastDisconnectedAt && (
                                  <span>Disconnected: {formatDateTime(entry.lastDisconnectedAt)}</span>
                                )}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleDeleteHistoryEntry(entry)}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 px-3 py-1.5 rounded-lg transition-colors shrink-0"
                            title="Delete this number from history"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ConnectPage;
