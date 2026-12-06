import React, { useState, useEffect, useCallback } from 'react';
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
  PauseCircle
} from 'lucide-react';

interface WhatsappStatusPayload {
  status: string;
  qrCode: string | null;
  user: string | null;
  isPaused?: boolean;
  lastError?: string | null;
  statusDetail?: string | null;
}

const ConnectPage: React.FC = () => {
  const [status, setStatus] = useState<string>('DISCONNECTED');
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [user, setUser] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [statusDetail, setStatusDetail] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [jobs, setJobs] = useState<any[]>([]);
  const [clearedBefore, setClearedBefore] = useState<number>(() => {
    const saved = localStorage.getItem('wa-cleared-before');
    return saved ? parseInt(saved, 10) : 0;
  });

  const applyStatus = useCallback((nextStatus: WhatsappStatusPayload) => {
    setStatus(nextStatus.status || 'DISCONNECTED');
    setQrCode(nextStatus.qrCode ?? null);
    setUser(nextStatus.user ?? null);
    setIsPaused(Boolean(nextStatus.isPaused));
    setLastError(nextStatus.lastError ?? null);
    setStatusDetail(nextStatus.statusDetail ?? null);
  }, []);

  useEffect(() => {
    // Initial fetch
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

    // Subscriptions
    let cleanupQR: (() => void) | undefined;
    let cleanupStatus: (() => void) | undefined;
    let cleanupJobs: (() => void) | undefined;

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

    return () => {
      if (cleanupQR) cleanupQR();
      if (cleanupStatus) cleanupStatus();
      if (cleanupJobs) cleanupJobs();
    };
  }, [applyStatus]);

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

  const visibleJobs = jobs.filter(job => job.status !== 'CANCELLED' && (!job.timestamp || job.timestamp >= clearedBefore));

  const formatMb = (bytes?: number) => {
    if (!bytes || bytes <= 0) return '0.0 MB';
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">WhatsApp Connect</h1>
        <p className="text-gray-600 dark:text-gray-400">
          Link your WhatsApp to automatically receive PDFs and print instructions from customers.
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
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-6 h-[500px] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Live Print Queue</h2>
              {visibleJobs.length > 0 && (
                <button
                  onClick={() => {
                    const now = Date.now();
                    setClearedBefore(now);
                    localStorage.setItem('wa-cleared-before', now.toString());
                  }}
                  className="text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 px-3 py-1.5 rounded transition-colors"
                >
                  Clear All Jobs
                </button>
              )}
            </div>
            
            {visibleJobs.length === 0 ? (
              <div className="text-center py-12">
                <Printer className="w-12 h-12 text-gray-300 dark:text-gray-600 mx-auto mb-3" />
                <p className="text-gray-500 dark:text-gray-400 font-medium">No jobs in queue</p>
                <p className="text-sm text-gray-400 dark:text-gray-500 mt-1">
                  When customers send PDFs to your connected WhatsApp, they will appear here.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {visibleJobs.map((job) => {
                  const isDownloading = Boolean(job.isDownloading || job.status === 'DOWNLOADING');
                  const pct = Math.max(0, Math.min(100, Math.round(job.downloadProgress || 0)));
                  const canOpenFile = Boolean(!isDownloading && job.filePath);

                  return (
                    <div key={job.id} className="flex items-start p-4 border border-gray-100 dark:border-gray-700 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                      <div className="relative shrink-0">
                        {job.dpUrl ? (
                          <img src={job.dpUrl} alt="Sender" className="w-12 h-12 rounded-full object-cover border-2 border-white dark:border-gray-800 shadow-sm" />
                        ) : (
                          <div className="w-12 h-12 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center border-2 border-white dark:border-gray-800 shadow-sm">
                            <span className="text-blue-600 dark:text-blue-400 font-bold text-lg">
                              {job.sender.charAt(0).toUpperCase()}
                            </span>
                          </div>
                        )}
                        <div
                          className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 border-white dark:border-gray-800 ${
                            isDownloading
                              ? 'bg-blue-500 animate-pulse'
                              : job.status === 'READY'
                                ? 'bg-green-500'
                                : 'bg-amber-400'
                          }`}
                        ></div>
                      </div>

                      <div className="ml-4 flex-1 min-w-0">
                        <div className="flex justify-between items-start gap-3">
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-gray-900 dark:text-white truncate">{job.sender}</h3>
                            {job.phoneNumber && <p className="text-xs text-gray-500 font-medium truncate mb-1">{job.phoneNumber}</p>}
                            {canOpenFile ? (
                              <button
                                type="button"
                                className="text-xs text-blue-600 dark:text-blue-400 font-medium truncate max-w-[240px] cursor-pointer hover:underline text-left block"
                                onClick={() => window.electron?.openPath && window.electron.openPath(job.filePath)}
                                title="Click to open file"
                              >
                                {job.fileName}
                              </button>
                            ) : (
                              <p
                                className="text-xs text-gray-600 dark:text-gray-300 font-medium truncate max-w-[240px] cursor-default"
                                title={isDownloading ? 'File is still downloading...' : 'Preparing file...'}
                              >
                                {job.fileName}
                              </p>
                            )}
                          </div>
                          <span
                            className={`text-xs px-2.5 py-1 rounded-full font-medium shrink-0 inline-flex items-center gap-1.5 ${
                              isDownloading
                                ? 'bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
                                : job.status === 'READY'
                                  ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                                  : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400'
                            }`}
                          >
                            {isDownloading && (
                              <span className="w-2 h-2 rounded-full bg-blue-500 animate-ping" />
                            )}
                            {isDownloading
                              ? (pct > 0 ? `Downloading ${pct}%` : 'Downloading...')
                              : job.status === 'READY'
                                ? 'Ready to Print'
                                : 'Waiting for details'}
                          </span>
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

                        <div className="mt-2 flex flex-wrap gap-2">
                          {job.settings.copies && (
                            <span className="inline-flex text-[11px] px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-600">
                              {job.settings.copies} {job.settings.copies === 1 ? 'copy' : 'copies'}
                            </span>
                          )}
                          {job.settings.color && (
                            <span className="inline-flex text-[11px] px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-600">
                              {job.settings.color}
                            </span>
                          )}
                          {job.settings.sides && (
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
  );
};

export default ConnectPage;
