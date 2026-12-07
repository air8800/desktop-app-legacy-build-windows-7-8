import React, { useState, useEffect, useCallback, useRef } from 'react';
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
  Clock
} from 'lucide-react';
import {
  getPrintJobs,
  fetchWhatsappConnectHistoryFromDb,
  syncWhatsappConnectHistoryToDb,
  type WhatsAppConnectHistoryState
} from '../utils/supabase';

interface WhatsappStatusPayload {
  status: string;
  qrCode: string | null;
  user: string | null;
  isPaused?: boolean;
  lastError?: string | null;
  statusDetail?: string | null;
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
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [jobs, setJobs] = useState<any[]>([]);
  const [connectHistory, setConnectHistory] = useState<ConnectHistoryEntry[]>([]);

  const shopId = currentUser?.shopId || localStorage.getItem('shop-id') || '';
  const loginId = currentUser?.id || shopId || 'local';
  const loginLabel = currentUser?.email || currentUser?.id || shopId || 'Current Account';
  const isMergingCloudHistoryRef = useRef(false);

  const applyStatus = useCallback((nextStatus: WhatsappStatusPayload) => {
    setStatus(nextStatus.status || 'DISCONNECTED');
    setQrCode(nextStatus.qrCode ?? null);
    setUser(nextStatus.user ?? null);
    setIsPaused(Boolean(nextStatus.isPaused));
    setLastError(nextStatus.lastError ?? null);
    setStatusDetail(nextStatus.statusDetail ?? null);
  }, []);

  const pushHistoryToCloud = useCallback(async (state?: WhatsAppConnectHistoryState) => {
    if (!shopId || !state) return;
    await syncWhatsappConnectHistoryToDb(shopId, {
      loginId: state.loginId || loginId,
      entries: state.entries || [],
      deletedPhones: state.deletedPhones || {}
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
      if (window.electron?.whatsappGetConnectHistory) {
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
      }
    };
    initConnectHistory().catch(() => {});

    // Keep Connect paid tags live even when Dashboard isn't active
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

    return () => {
      clearInterval(paidSyncTimer);
      if (cleanupQR) cleanupQR();
      if (cleanupStatus) cleanupStatus();
      if (cleanupJobs) cleanupJobs();
      if (cleanupHistory) cleanupHistory();
    };
  }, [applyStatus, loginId, shopId, currentUser?.id, currentUser?.email, pushHistoryToCloud]);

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

  const visibleJobs = jobs
    .filter(job => job.status !== 'CANCELLED')
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

  const paidCount = visibleJobs.filter(isJobPaid).length;
  const pendingCount = visibleJobs.length - paidCount;
  const printedCount = visibleJobs.filter(isJobPrinted).length;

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
    if (!window.electron?.whatsappClearConnectHistory) return;
    if (!window.confirm('Delete all connected number history saved for this login ID?')) return;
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

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">WhatsApp Connect</h1>
        <p className="text-gray-600 dark:text-gray-400">
          Link your WhatsApp to receive files automatically. All paid and unpaid orders appear here; paid orders automatically move to Dashboard for printing.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="md:col-span-1">
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-6 flex flex-col items-center text-center">

            {lastError && (
              <div className="w-full mb-4 p-3 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/50 text-left flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                <p className="text-xs text-red-700 dark:text-red-300 leading-relaxed">{lastError}</p>
              </div>
            )}

            {status === 'DISCONNECTED' && (
              <>
                <div className="w-16 h-16 bg-gray-100 dark:bg-gray-700 rounded-full flex items-center justify-center mb-4">
                  <Smartphone className="w-8 h-8 text-gray-500" />
                </div>
                <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">Not Connected</h2>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
                  {window.electron?.whatsappConnect
                    ? 'Generate a QR code and scan it from WhatsApp on your phone to link this shop.'
                    : 'WhatsApp bot is available only inside the PrintGet Desktop app.'}
                </p>
                <div className="w-full space-y-2.5">
                  <button
                    onClick={handleGenerateQR}
                    disabled={!window.electron?.whatsappConnect || isBusy}
                    className="w-full inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 dark:disabled:bg-gray-700 disabled:cursor-not-allowed text-white font-medium py-2.5 px-4 rounded-lg transition-colors"
                  >
                    <QrCode className="w-4 h-4" />
                    <span>{isBusy ? 'Starting...' : 'Generate QR Code'}</span>
                  </button>
                  <button
                    onClick={handleResetAndFreshQR}
                    disabled={!window.electron?.whatsappConnect || isBusy}
                    className="w-full inline-flex items-center justify-center gap-2 bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 disabled:opacity-50 disabled:cursor-not-allowed text-gray-700 dark:text-gray-200 font-medium py-2 px-4 rounded-lg text-sm transition-colors"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>Reset Session & Fresh QR</span>
                  </button>
                </div>
              </>
            )}

            {status === 'CONNECTING' && (
              <>
                <div className="w-16 h-16 bg-blue-50 dark:bg-blue-900/20 rounded-full flex items-center justify-center mb-4">
                  {qrCode ? (
                    <QrCode className="w-8 h-8 text-blue-600 dark:text-blue-400" />
                  ) : (
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
                  )}
                </div>
                <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
                  {qrCode ? 'Scan QR Code' : 'Generating QR Code...'}
                </h2>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-5">
                  {qrCode
                    ? 'Open WhatsApp on your phone → Linked Devices → Link a Device.'
                    : (statusDetail || 'Connecting to WhatsApp servers...')}
                </p>

                {qrCode && (
                  <div className="bg-white p-2.5 rounded-xl shadow-sm border border-gray-100 mb-5 flex justify-center">
                    <img src={qrCode} alt="WhatsApp QR Code" className="w-48 h-48" />
                  </div>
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
                    className="w-full bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 disabled:opacity-50 text-gray-700 dark:text-gray-200 font-medium py-2 px-4 rounded-lg text-sm transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </>
            )}

            {status === 'CONNECTED' && (
              <>
                <div
                  className={`w-16 h-16 rounded-full flex items-center justify-center mb-4 ${
                    isPaused
                      ? 'bg-amber-50 dark:bg-amber-900/20'
                      : 'bg-green-50 dark:bg-green-900/20'
                  }`}
                >
                  {isPaused ? (
                    <PauseCircle className="w-8 h-8 text-amber-500" />
                  ) : (
                    <CheckCircle2 className="w-8 h-8 text-green-500" />
                  )}
                </div>
                <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
                  {isPaused ? 'Bot Paused' : 'Connected'}
                </h2>
                {user && (
                  <p
                    className={`text-sm font-medium mb-2 ${
                      isPaused
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-green-600 dark:text-green-400'
                    }`}
                  >
                    +{user}
                  </p>
                )}
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-6">
                  {isPaused
                    ? 'Your number stays linked, but automated replies & new print jobs are paused.'
                    : 'Receiving print jobs and replying to customers automatically.'}
                </p>

                <div className="w-full space-y-2.5">
                  <button
                    onClick={handleTogglePause}
                    disabled={isBusy}
                    className={`w-full inline-flex items-center justify-center gap-2 font-medium py-2.5 px-4 rounded-lg transition-colors disabled:opacity-50 ${
                      isPaused
                        ? 'bg-green-600 hover:bg-green-700 text-white'
                        : 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-900/20 dark:hover:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/50'
                    }`}
                  >
                    {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                    <span>{isPaused ? 'Resume WhatsApp Bot' : 'Pause WhatsApp Bot'}</span>
                  </button>

                  <button
                    onClick={handleResetAndFreshQR}
                    disabled={isBusy}
                    className="w-full inline-flex items-center justify-center gap-2 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800/50 disabled:opacity-50 font-medium py-2.5 px-4 rounded-lg transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>{isBusy ? 'Resetting...' : 'Remove Number & Fresh QR'}</span>
                  </button>
                </div>
              </>
            )}

          </div>
        </div>

        <div className="md:col-span-2">
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-6 h-[500px] flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4 shrink-0">
              <div>
                <div className="flex items-center gap-2.5">
                  <h2 className="text-lg font-semibold text-gray-900 dark:text-white">WhatsApp Orders</h2>
                  {visibleJobs.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
                        {paidCount} Paid
                      </span>
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
                        {pendingCount} Pending
                      </span>
                    </div>
                  )}
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  Preview & printing stay locked here. Once paid, the order automatically appears on Dashboard.
                </p>
              </div>
              {printedCount > 0 && (
                <button
                  onClick={handleClearPrintedOrders}
                  className="text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 px-3 py-1.5 rounded transition-colors"
                >
                  Clear Printed ({printedCount})
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto pr-1">
              {visibleJobs.length === 0 ? (
                <div className="text-center py-12">
                  <Printer className="w-12 h-12 text-gray-300 dark:text-gray-600 mx-auto mb-3" />
                  <p className="text-gray-500 dark:text-gray-400 font-medium">No WhatsApp orders yet</p>
                  <p className="text-sm text-gray-400 dark:text-gray-500 mt-1">
                    When customers send files to your connected WhatsApp, both paid and unpaid orders will show here.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {visibleJobs.map((job) => {
                    const isDownloading = Boolean(job.isDownloading || job.status === 'DOWNLOADING');
                    const pct = Math.max(0, Math.min(100, Math.round(job.downloadProgress || 0)));
                    const paid = isJobPaid(job);
                    const printed = isJobPrinted(job);
                    const hasDownloadedFile = Boolean(!isDownloading && (job.hasLocalFile || job.filePath));
                    const mergedFilesCount = Math.max(1, Number(job.mergedFilesCount || job._mergedFilesCount || job.filesCount || 1));

                    return (
                      <div key={job.id} className="flex items-start p-4 border border-gray-100 dark:border-gray-700 rounded-lg hover:bg-gray-50/70 dark:hover:bg-gray-700/40 transition-colors">
                        <div className="relative shrink-0">
                          {job.dpUrl ? (
                            <img src={job.dpUrl} alt="Sender" className="w-12 h-12 rounded-full object-cover border-2 border-white dark:border-gray-800 shadow-sm" />
                          ) : (
                            <div className="w-12 h-12 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center border-2 border-white dark:border-gray-800 shadow-sm">
                              <span className="text-blue-600 dark:text-blue-400 font-bold text-lg">
                                {(job.sender || 'W').charAt(0).toUpperCase()}
                              </span>
                            </div>
                          )}
                          <div
                            className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 border-white dark:border-gray-800 ${
                              isDownloading
                                ? 'bg-blue-500 animate-pulse'
                                : paid
                                  ? 'bg-emerald-500'
                                  : 'bg-amber-400'
                            }`}
                          ></div>
                        </div>

                        <div className="ml-4 flex-1 min-w-0">
                          <div className="flex justify-between items-start gap-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="text-sm font-semibold text-gray-900 dark:text-white truncate">{job.sender}</h3>
                                {job.shopOrderNumber && (
                                  <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200">
                                    WA-{job.shopOrderNumber}
                                  </span>
                                )}
                              </div>
                              {job.phoneNumber && (
                                <p className="text-xs text-gray-500 font-medium truncate mb-1">{job.phoneNumber}</p>
                              )}
                              <div
                                className="inline-flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-300 font-medium max-w-[280px] cursor-default select-none"
                                title="Files cannot be opened from Connect. Paid orders are available to preview and print on Dashboard."
                              >
                                <Lock className="w-3 h-3 text-gray-400 shrink-0" />
                                <span className="truncate">{job.fileName || 'Document.pdf'}</span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                              {/* Payment Tag: Payment Paid vs Payment Pending */}
                              <span
                                className={`text-xs px-2.5 py-1 rounded-full font-semibold inline-flex items-center gap-1.5 ${
                                  paid
                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                                    : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                                }`}
                              >
                                {paid ? 'Payment Paid' : 'Payment Pending'}
                              </span>

                              {/* Download Tag */}
                              <span
                                className={`text-xs px-2.5 py-1 rounded-full font-medium inline-flex items-center gap-1.5 ${
                                  isDownloading
                                    ? 'bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
                                    : hasDownloadedFile
                                      ? 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                                      : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
                                }`}
                              >
                                {isDownloading && (
                                  <span className="w-2 h-2 rounded-full bg-blue-500 animate-ping" />
                                )}
                                {isDownloading
                                  ? (pct > 0 ? `Downloading ${pct}%` : 'Downloading...')
                                  : hasDownloadedFile
                                    ? `Downloaded${job.totalBytes ? ` · ${formatMb(job.totalBytes)}` : ''}`
                                    : 'Waiting for file'}
                              </span>

                              {printed && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteOrder(job)}
                                  title="Delete printed order"
                                  className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:text-red-400 dark:hover:bg-red-900/20 transition-colors"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </div>

                          {isDownloading && (
                            <div className="mt-2.5 bg-blue-50/70 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 rounded-md px-2.5 py-2">
                              <div className="flex items-center justify-between text-[11px] font-medium text-blue-700 dark:text-blue-300 mb-1.5 tabular-nums">
                                <span>Receiving file from WhatsApp...</span>
                                <span>
                                  {job.totalBytes ? `${formatMb(job.downloadBytes)} / ${formatMb(job.totalBytes)} · ` : ''}
                                  {pct}%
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

                          <div className="mt-2 flex flex-wrap items-center gap-2">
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
                            {job.settings?.sides && (
                              <span className="inline-flex text-[11px] px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-600">
                                {job.settings.sides}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Connected Numbers History for current Login ID */}
      <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-gray-700 flex items-center justify-center shrink-0">
              <History className="w-5 h-5 text-slate-600 dark:text-slate-300" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
                Connected Numbers History
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                All WhatsApp numbers ever connected to login ID <span className="font-medium text-gray-700 dark:text-gray-200">{loginLabel}</span>
              </p>
            </div>
          </div>

          {connectHistory.length > 0 && (
            <button
              type="button"
              onClick={handleClearConnectHistory}
              className="text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 px-3 py-1.5 rounded transition-colors"
            >
              Clear History
            </button>
          )}
        </div>

        {connectHistory.length === 0 ? (
          <div className="text-center py-8 border border-dashed border-gray-200 dark:border-gray-700 rounded-lg">
            <Smartphone className="w-8 h-8 text-gray-300 dark:text-gray-600 mx-auto mb-2" />
            <p className="text-sm text-gray-500 dark:text-gray-400 font-medium">
              No connected number history recorded yet for this login ID
            </p>
            <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
              Every WhatsApp number you link with this account will be saved here until you delete it.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-gray-700 border border-gray-100 dark:border-gray-700 rounded-lg overflow-hidden">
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
                            Connected {entry.connectionCount} times
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 text-xs text-gray-500 dark:text-gray-400">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          First linked: {formatDateTime(entry.firstConnectedAt)}
                        </span>
                        <span>Last connected: {formatDateTime(entry.lastConnectedAt)}</span>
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
    </div>
  );
};

export default ConnectPage;
