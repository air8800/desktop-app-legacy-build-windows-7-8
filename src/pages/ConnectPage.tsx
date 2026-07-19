import React, { useState, useEffect } from 'react';
import { Smartphone, CheckCircle2, XCircle, Printer } from 'lucide-react';

const ConnectPage: React.FC = () => {
  const [status, setStatus] = useState<string>('DISCONNECTED');
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [user, setUser] = useState<string | null>(null);
  const [jobs, setJobs] = useState<any[]>([]);
  const [clearedBefore, setClearedBefore] = useState<number>(() => {
    const saved = localStorage.getItem('wa-cleared-before');
    return saved ? parseInt(saved, 10) : 0;
  });

  useEffect(() => {
    // Initial fetch
    if (window.electron?.whatsappStatus) {
      window.electron.whatsappStatus().then(res => {
        if (res.success && res.status) {
          setStatus(res.status.status);
          setQrCode(res.status.qrCode);
          setUser(res.status.user);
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
      cleanupQR = window.electron.onWhatsappQR((qr) => setQrCode(qr));
    }
    if (window.electron?.onWhatsappStatus) {
      cleanupStatus = window.electron.onWhatsappStatus((newStatus) => {
        setStatus(newStatus.status);
        if (newStatus.qrCode) setQrCode(newStatus.qrCode);
        if (newStatus.user) setUser(newStatus.user);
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
  }, []);

  const handleConnect = async () => {
    if (window.electron?.whatsappConnect) {
      await window.electron.whatsappConnect();
    }
  };

  const handleDisconnect = async () => {
    if (window.electron?.whatsappDisconnect) {
      await window.electron.whatsappDisconnect();
    }
  };

  const visibleJobs = jobs.filter(job => !job.timestamp || job.timestamp >= clearedBefore);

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
            
            {status === 'DISCONNECTED' && (
              <>
                <div className="w-16 h-16 bg-gray-100 dark:bg-gray-700 rounded-full flex items-center justify-center mb-4">
                  <Smartphone className="w-8 h-8 text-gray-500" />
                </div>
                <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">Not Connected</h2>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
                  Click connect to generate a QR code and link your device.
                </p>
                <button
                  onClick={handleConnect}
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white font-medium py-2.5 px-4 rounded-lg transition-colors"
                >
                  Connect WhatsApp
                </button>
              </>
            )}

            {status === 'CONNECTING' && (
              <>
                <div className="w-16 h-16 bg-blue-50 dark:bg-blue-900/20 rounded-full flex items-center justify-center mb-4">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
                </div>
                <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">Connecting...</h2>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
                  {qrCode ? 'Please scan the QR code' : 'Starting WhatsApp service...'}
                </p>
                
                {qrCode && (
                  <div className="bg-white p-2 rounded-xl shadow-sm border border-gray-100 mb-6 flex justify-center">
                    <img src={qrCode} alt="WhatsApp QR Code" className="w-48 h-48" />
                  </div>
                )}
                
                <button
                  onClick={handleDisconnect}
                  className="w-full bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 font-medium py-2.5 px-4 rounded-lg transition-colors"
                >
                  Cancel
                </button>
              </>
            )}

            {status === 'CONNECTED' && (
              <>
                <div className="w-16 h-16 bg-green-50 dark:bg-green-900/20 rounded-full flex items-center justify-center mb-4">
                  <CheckCircle2 className="w-8 h-8 text-green-500" />
                </div>
                <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">Connected</h2>
                <p className="text-sm font-medium text-green-600 dark:text-green-400 mb-1">
                  +{user}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-6">
                  Receiving print jobs automatically
                </p>
                <button
                  onClick={handleDisconnect}
                  className="w-full bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 text-red-600 dark:text-red-400 font-medium py-2.5 px-4 rounded-lg transition-colors"
                >
                  Disconnect
                </button>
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
                {visibleJobs.map((job) => (
                  <div key={job.id} className="flex items-center p-4 border border-gray-100 dark:border-gray-700 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                    <div className="relative">
                      {job.dpUrl ? (
                        <img src={job.dpUrl} alt="Sender" className="w-12 h-12 rounded-full object-cover border-2 border-white dark:border-gray-800 shadow-sm" />
                      ) : (
                        <div className="w-12 h-12 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center border-2 border-white dark:border-gray-800 shadow-sm">
                          <span className="text-blue-600 dark:text-blue-400 font-bold text-lg">
                            {job.sender.charAt(0).toUpperCase()}
                          </span>
                        </div>
                      )}
                      <div className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 border-white dark:border-gray-800 ${job.status === 'READY' ? 'bg-green-500' : 'bg-amber-400'}`}></div>
                    </div>
                    
                    <div className="ml-4 flex-1">
                      <div className="flex justify-between items-start">
                        <div>
                          <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{job.sender}</h3>
                          {job.phoneNumber && <p className="text-xs text-gray-500 font-medium truncate mb-1">{job.phoneNumber}</p>}
                          <p 
                            className="text-xs text-blue-500 font-medium truncate max-w-[200px] cursor-pointer hover:underline"
                            onClick={() => window.electron?.openPath && window.electron.openPath(job.filePath)}
                            title="Click to open file"
                          >
                            {job.fileName}
                          </p>
                        </div>
                        <span className={`text-xs px-2 py-1 rounded-full font-medium ${job.status === 'READY' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400'}`}>
                          {job.status === 'READY' ? 'Ready to Print' : 'Waiting for details'}
                        </span>
                      </div>
                      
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
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ConnectPage;
