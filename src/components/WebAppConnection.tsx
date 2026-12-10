import React, { useState, useEffect } from 'react';
import { Globe, Wifi, WifiOff, CheckCircle, AlertTriangle, Settings, Database, Monitor, Smartphone, ArrowRight, Copy, ExternalLink, RefreshCw, Check } from 'lucide-react';
import { WebAppSyncManager, initializeWebAppSync, type WebAppConfig } from '../utils/webAppSync';

interface ConnectionStatus {
  isConnected: boolean;
  method: 'supabase' | 'firebase' | 'websocket' | 'api' | null;
  lastSync: string | null;
  error: string | null;
}

const WebAppConnection: React.FC = () => {
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>({
    isConnected: false,
    method: null,
    lastSync: null,
    error: null
  });

  const [config, setConfig] = useState<WebAppConfig>({
    supabaseUrl: '',
    supabaseKey: '',
    apiEndpoint: '',
    websocketUrl: ''
  });

  const [isConnecting, setIsConnecting] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const [webAppUrl, setWebAppUrl] = useState('');
  const [shopId, setShopId] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    const savedConfig = localStorage.getItem('webapp-config');
    if (savedConfig) {
      try {
        setConfig(JSON.parse(savedConfig));
      } catch {}
    }

    const savedShopId = localStorage.getItem('shop-id');
    if (savedShopId) {
      setShopId(savedShopId);
      setWebAppUrl(`https://printget.in/shop/${savedShopId}`);
    }

    checkConnectionStatus();
  }, []);

  const checkConnectionStatus = async () => {
    try {
      WebAppSyncManager.getInstance();
      setConnectionStatus(prev => ({
        ...prev,
        isConnected: true,
        method: prev.method || 'supabase',
        lastSync: new Date().toISOString(),
        error: null
      }));
    } catch (error) {
      setConnectionStatus(prev => ({
        ...prev,
        isConnected: false,
        error: error instanceof Error ? error.message : 'Connection failed'
      }));
    }
  };

  const handleConnect = async () => {
    setIsConnecting(true);
    setConnectionStatus(prev => ({ ...prev, error: null }));

    try {
      localStorage.setItem('webapp-config', JSON.stringify(config));
      const syncManager = await initializeWebAppSync(config);
      await testConnection(syncManager);

      setConnectionStatus({
        isConnected: true,
        method: config.supabaseUrl ? 'supabase' : config.websocketUrl ? 'websocket' : 'api',
        lastSync: new Date().toISOString(),
        error: null
      });

      setShowConfig(false);
    } catch (error) {
      setConnectionStatus(prev => ({
        ...prev,
        isConnected: false,
        error: error instanceof Error ? error.message : 'Connection failed'
      }));
    } finally {
      setIsConnecting(false);
    }
  };

  const testConnection = async (syncManager: WebAppSyncManager) => {
    const parseJson = <T,>(raw: string | null, fallback: T): T => {
      if (!raw) return fallback;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return fallback;
      }
    };
    const shopInfo = parseJson<any>(localStorage.getItem('shop-info'), {});
    const costConfigs = parseJson<any[]>(localStorage.getItem('cost-configs'), []);
    const printerConfigs = parseJson<any[]>(localStorage.getItem('printer-configs'), []);

    if (shopId && shopInfo.name) {
      await syncManager.syncShopConfig({
        shopId,
        shopInfo,
        costConfigs,
        printerConfigs
      });
    }
  };

  const handleDisconnect = () => {
    const syncManager = WebAppSyncManager.getInstance();
    syncManager.disconnect();

    setConnectionStatus({
      isConnected: false,
      method: null,
      lastSync: null,
      error: null
    });
  };

  const copyWebAppUrl = () => {
    if (webAppUrl) {
      navigator.clipboard.writeText(webAppUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    }
  };

  const openWebApp = () => {
    if (webAppUrl) {
      window.open(webAppUrl, '_blank');
    }
  };

  return (
    <div className="space-y-5">
      {/* Main Storefront Integration Card */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-gray-100 dark:border-gray-700">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-lg flex items-center justify-center shrink-0">
              <Globe className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-gray-900 dark:text-white">Customer Web Storefront</h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Link between your desktop print queue and online shop page
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border ${
                connectionStatus.isConnected
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800/60'
                  : 'bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-300 dark:border-red-800/60'
              }`}
            >
              {connectionStatus.isConnected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              <span>{connectionStatus.isConnected ? 'Storefront Active' : 'Disconnected'}</span>
            </span>

            <button
              type="button"
              onClick={checkConnectionStatus}
              className="btn-secondary text-xs py-1.5 px-3"
            >
              <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
              Refresh Status
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 pt-5">
          <div className="bg-slate-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-xl p-3.5">
            <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400 mb-1">
              <span>Desktop App</span>
              <Monitor className="h-3.5 w-3.5" />
            </div>
            <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
              <CheckCircle className="h-4 w-4" />
              Running Live
            </p>
          </div>

          <div className="bg-slate-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-xl p-3.5">
            <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400 mb-1">
              <span>Shop ID</span>
              <Database className="h-3.5 w-3.5" />
            </div>
            <p className="text-xs font-mono font-semibold text-gray-900 dark:text-white truncate" title={shopId}>
              {shopId || 'Not assigned yet'}
            </p>
          </div>

          <div className="bg-slate-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-xl p-3.5">
            <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400 mb-1">
              <span>Last Checked</span>
              <Smartphone className="h-3.5 w-3.5" />
            </div>
            <p className="text-xs font-semibold text-gray-800 dark:text-gray-200 truncate">
              {connectionStatus.lastSync ? new Date(connectionStatus.lastSync).toLocaleTimeString() : 'Just now'}
            </p>
          </div>
        </div>

        {/* Storefront URL row */}
        {webAppUrl && (
          <div className="mt-4 p-3.5 rounded-xl border border-blue-200/80 dark:border-blue-800/60 bg-blue-50/40 dark:bg-blue-950/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-300">
                Customer Order Link
              </p>
              <p className="text-xs font-mono text-gray-800 dark:text-gray-200 truncate mt-0.5">
                {webAppUrl}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={copyWebAppUrl}
                className="btn-secondary text-xs py-1.5 px-3 inline-flex items-center gap-1.5"
              >
                {copiedUrl ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedUrl ? 'Copied' : 'Copy Link'}</span>
              </button>
              <button
                type="button"
                onClick={openWebApp}
                className="btn-primary text-xs py-1.5 px-3 inline-flex items-center gap-1.5"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open Store</span>
              </button>
            </div>
          </div>
        )}

        <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-700 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setShowConfig(!showConfig)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-600 dark:text-gray-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
          >
            <Settings className="h-3.5 w-3.5" />
            <span>{showConfig ? 'Hide Advanced Endpoint Overrides' : 'Advanced Endpoint Overrides'}</span>
          </button>

          {connectionStatus.isConnected && (
            <button
              type="button"
              onClick={handleDisconnect}
              className="text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400 hover:underline"
            >
              Pause Local Sync Client
            </button>
          )}
        </div>
      </div>

      {/* Error Display */}
      {connectionStatus.error && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/60 flex items-start gap-2.5 text-xs text-red-700 dark:text-red-300">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <strong>Connection Error: </strong>
            <span>{connectionStatus.error}</span>
          </div>
        </div>
      )}

      {/* Collapsible Advanced Config */}
      {showConfig && (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6 shadow-sm">
          <div className="flex items-center justify-between mb-5">
            <h3 className="text-base font-semibold text-gray-900 dark:text-white flex items-center">
              <Settings className="h-4 w-4 mr-2 text-blue-600 dark:text-blue-400" />
              Advanced Sync Configuration
            </h3>
            <button
              onClick={() => setShowConfig(false)}
              className="btn-secondary text-xs py-1.5 px-3"
            >
              Close
            </button>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="form-group">
                <label className="form-label">Supabase URL (Optional)</label>
                <input
                  type="url"
                  value={config.supabaseUrl}
                  onChange={(e) => setConfig(prev => ({ ...prev, supabaseUrl: e.target.value }))}
                  placeholder="https://your-project.supabase.co"
                  className="input cursor-visible"
                />
              </div>
              <div className="form-group">
                <label className="form-label">Supabase Anon Key (Optional)</label>
                <input
                  type="password"
                  value={config.supabaseKey}
                  onChange={(e) => setConfig(prev => ({ ...prev, supabaseKey: e.target.value }))}
                  placeholder="Your Supabase anon key"
                  className="input cursor-visible"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="form-group">
                <label className="form-label">Custom API Endpoint (Optional)</label>
                <input
                  type="url"
                  value={config.apiEndpoint}
                  onChange={(e) => setConfig(prev => ({ ...prev, apiEndpoint: e.target.value }))}
                  placeholder="https://your-api.com/api"
                  className="input cursor-visible"
                />
              </div>
              <div className="form-group">
                <label className="form-label">WebSocket URL (Optional)</label>
                <input
                  type="url"
                  value={config.websocketUrl}
                  onChange={(e) => setConfig(prev => ({ ...prev, websocketUrl: e.target.value }))}
                  placeholder="wss://your-api.com/ws"
                  className="input cursor-visible"
                />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Storefront URL</label>
              <input
                type="url"
                value={webAppUrl}
                onChange={(e) => setWebAppUrl(e.target.value)}
                placeholder="https://printget.in/shop/..."
                className="input cursor-visible"
              />
            </div>
          </div>

          <div className="mt-5 flex justify-end">
            <button
              onClick={handleConnect}
              disabled={isConnecting}
              className="btn-primary text-sm py-2 px-5"
            >
              {isConnecting ? (
                <span className="flex items-center">
                  <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  Connecting...
                </span>
              ) : (
                <span className="flex items-center">
                  <Wifi className="h-4 w-4 mr-2" />
                  Apply & Sync
                  <ArrowRight className="h-4 w-4 ml-2" />
                </span>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default WebAppConnection;
