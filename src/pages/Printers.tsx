import React, { useState, useEffect } from 'react';
import PrinterList from '../components/PrinterList';
import PrinterConfig from '../components/PrinterConfig';
import CostConfig from '../components/CostConfig';
import { Printer, PrinterConfigItem, PaperSize, CostConfigItem } from '../types';
import { Settings, Printer as PrinterIcon, IndianRupee, RefreshCw } from 'lucide-react';
import { syncPrinterConfigs, syncCostConfigs, forceSyncAllConfigurations } from '../utils/supabase';
import { PRINTER_ROUTING_UPDATED_EVENT } from '../utils/printerRouting';

const STORAGE_KEY = 'printer-configs';
const CUSTOM_SIZES_KEY = 'custom-paper-sizes';
const COST_CONFIGS_KEY = 'cost-configs';

const safeParseJson = <T,>(raw: string | null, fallback: T): T => {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

const Printers: React.FC = () => {
  const [printers, setPrinters] = useState<Printer[]>([]);
  const [printerConfigs, setPrinterConfigs] = useState<PrinterConfigItem[]>(() =>
    safeParseJson<PrinterConfigItem[]>(localStorage.getItem(STORAGE_KEY), [])
  );
  const [costConfigs, setCostConfigs] = useState<CostConfigItem[]>(() =>
    safeParseJson<CostConfigItem[]>(localStorage.getItem(COST_CONFIGS_KEY), [])
  );
  const [customSizes, setCustomSizes] = useState<any[]>(() =>
    safeParseJson<any[]>(localStorage.getItem(CUSTOM_SIZES_KEY), [])
  ); // Array of CustomPaperSize
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'list' | 'config' | 'cost'>('config');
  const [syncStatus, setSyncStatus] = useState<{
    lastSynced: string | null;
    syncing: boolean;
    error: string | null;
  }>({
    lastSynced: null,
    syncing: false,
    error: null
  });
  const [isForceSyncing, setIsForceSyncing] = useState(false);

  const loadPrinters = async () => {
    setIsLoading(true);
    try {
      if (!window.electron?.getPrinters) {
        setPrinters([]);
        return;
      }
      const result = await window.electron.getPrinters();
      if (result.success) {
        setPrinters(result.printers);
      } else {
        console.error('Error fetching printers:', result.error);
      }
    } catch (error) {
      console.error('Error fetching printers:', error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadPrinters();
    
    // Re-register persisted custom sizes with backend immediately
    const parsedSizes = safeParseJson<any[]>(localStorage.getItem(CUSTOM_SIZES_KEY), []);
    if (parsedSizes.length > 0 && window.electron?.registerCustomPaperSizes) {
      window.electron.registerCustomPaperSizes(parsedSizes).catch(console.error);
    }
    
    // Initial sync to database
    initialSyncToDatabase();
  }, []);

  // 🔥 NEW: Initial sync function
  const initialSyncToDatabase = async () => {
    try {
      setSyncStatus(prev => ({ ...prev, syncing: true, error: null }));
      
      const shopId = localStorage.getItem('shop-id');
      if (!shopId) {
        console.warn('No shop ID found for initial sync');
        return;
      }
      
      // Load saved configurations
      const savedConfigs = localStorage.getItem(STORAGE_KEY);
      const savedCostConfigs = localStorage.getItem(COST_CONFIGS_KEY);
      
      if (savedConfigs) {
        const printerConfigsData = JSON.parse(savedConfigs);
        await syncPrinterConfigs(shopId, printerConfigsData);
        if (window.electron?.whatsappSetShopConfig) {
          window.electron.whatsappSetShopConfig({ shopId, printers: printerConfigsData }).catch(() => {});
        }
      }
      
      if (savedCostConfigs) {
        const costConfigsData = JSON.parse(savedCostConfigs);
        await syncCostConfigs(shopId, costConfigsData);
      }
      
      setSyncStatus(prev => ({ 
        ...prev, 
        syncing: false, 
        lastSynced: new Date().toISOString(),
        error: null
      }));
      
      console.log('✅ Initial sync to database completed successfully');
    } catch (error) {
      console.error('❌ Error during initial sync:', error);
      setSyncStatus(prev => ({ 
        ...prev, 
        syncing: false, 
        error: error instanceof Error ? error.message : 'Unknown error'
      }));
    }
  };

  // 🔥 NEW: Force sync all configurations
  const handleForceSyncAll = async () => {
    setIsForceSyncing(true);
    try {
      const shopId = localStorage.getItem('shop-id');
      
      if (!shopId) {
        console.warn('No shop ID found for force sync');
        window.dispatchEvent(new CustomEvent('show-notification', {
          detail: {
            type: 'warning',
            message: 'Shop profile is still loading. Please try syncing again in a moment.'
          }
        }));
        return;
      }
      
      console.log('🔄 Starting force sync of all configurations...');
      
      const result = await forceSyncAllConfigurations(shopId);
      
      if (result.success) {
        console.log('✅ All configurations synced to database successfully!');
        setSyncStatus({ lastSynced: new Date().toISOString(), syncing: false, error: null });
        
        window.dispatchEvent(new CustomEvent('show-notification', {
          detail: {
            type: 'success',
            message: 'All configurations synced! Web app updated.'
          }
        }));
      } else {
        console.error('❌ Error syncing configurations:', result.error);
        setSyncStatus(prev => ({ ...prev, error: result.error || 'Sync failed' }));
        window.dispatchEvent(new CustomEvent('show-notification', {
          detail: {
            type: 'error',
            message: `Sync failed: ${result.error || 'Please check connection.'}`
          }
        }));
      }
    } catch (error) {
      console.error('❌ Error in force sync:', error);
      window.dispatchEvent(new CustomEvent('show-notification', {
        detail: {
          type: 'error',
          message: 'Error syncing configurations. Please check connection.'
        }
      }));
    } finally {
      setIsForceSyncing(false);
    }
  };

  const handleConfigUpdate = (newConfigs: PrinterConfigItem[]) => {
    setPrinterConfigs(newConfigs);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(newConfigs));
    if (window.electron?.whatsappSetShopConfig) {
      window.electron.whatsappSetShopConfig({ printers: newConfigs }).catch(() => {});
    }
    window.dispatchEvent(new CustomEvent(PRINTER_ROUTING_UPDATED_EVENT));
  };

  const handleCustomSizesUpdate = (newSizes: any[]) => {
    setCustomSizes(newSizes);
    localStorage.setItem(CUSTOM_SIZES_KEY, JSON.stringify(newSizes));
    if (window.electron && window.electron.registerCustomPaperSizes) {
      window.electron.registerCustomPaperSizes(newSizes).catch(console.error);
    }
  };

  const handleCostConfigUpdate = (newCostConfigs: CostConfigItem[]) => {
    setCostConfigs(newCostConfigs);
    localStorage.setItem(COST_CONFIGS_KEY, JSON.stringify(newCostConfigs));
    if (window.electron?.whatsappSetShopConfig) {
      window.electron.whatsappSetShopConfig({ costs: newCostConfigs }).catch(() => {});
    }
  };

  const tabs = [
    {
      id: 'config',
      label: 'Paper Size Config',
      icon: Settings,
      count: printerConfigs.length,
    },
    {
      id: 'cost',
      label: 'Cost Configuration',
      icon: IndianRupee,
      count: costConfigs.length,
    },
    {
      id: 'list',
      label: 'Connected Printers',
      icon: PrinterIcon,
      count: printers.length,
    }
  ];

  const readyCount = printers.filter((p) => !p.isVirtual && p.status === 'Ready').length;
  const notReadyCount = printers.filter((p) => !p.isVirtual && p.status !== 'Ready').length;
  const virtualCount = printers.filter((p) => p.isVirtual).length;

  return (
    <div className="container-max-space animate-fade-in">
      <div className="mb-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 bg-gradient-primary rounded-xl flex items-center justify-center shadow-soft shrink-0">
              <PrinterIcon className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">
                  Printers & Pricing
                </h1>
                {printers.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800/60">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    {readyCount} Ready · {notReadyCount} Not ready · {virtualCount} Virtual
                  </span>
                )}
              </div>
              <p className="text-sm text-gray-600 dark:text-gray-400 mt-0.5">
                Manage connected devices, map paper sizes per printer, and configure ₹ print rates.
              </p>
            </div>
          </div>

          <button
            onClick={handleForceSyncAll}
            disabled={isForceSyncing}
            className="btn-primary shrink-0 inline-flex items-center justify-center px-4 py-2 text-sm disabled:opacity-50"
            title="Push printer and pricing config to your online shop"
          >
            <RefreshCw className={`h-4 w-4 mr-2 ${isForceSyncing ? 'animate-spin' : ''}`} />
            {isForceSyncing ? 'Syncing…' : 'Sync to Web Shop'}
          </button>
        </div>

        {/* Clean Underline Tab Bar */}
        <div className="mt-5 border-b border-gray-200 dark:border-gray-700">
          <nav className="-mb-px flex flex-wrap gap-2 sm:gap-6" role="tablist">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.id as typeof activeTab)}
                  className={`group inline-flex items-center gap-2 py-3 px-1 border-b-2 text-sm font-medium transition-colors cursor-pointer ${
                    isActive
                      ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
                      : 'border-transparent text-gray-500 hover:text-gray-800 hover:border-gray-300 dark:text-gray-400 dark:hover:text-gray-200 dark:hover:border-gray-600'
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-blue-600 dark:text-blue-400' : 'text-gray-400 group-hover:text-gray-600 dark:group-hover:text-gray-300'}`} />
                  <span>{tab.label}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
                    isActive
                      ? 'bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                      : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'
                  }`}>
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      <div className="content-max-space animate-slide-up">
        {activeTab === 'list' && (
          <div className="space-y-6 h-full">
            <PrinterList
              printers={printers}
              isLoading={isLoading}
              onRefresh={loadPrinters}
            />
          </div>
        )}

        {activeTab === 'config' && (
          <div className="h-full">
            <PrinterConfig 
              printers={printers}
              configs={printerConfigs}
              customSizes={customSizes}
              onConfigUpdate={handleConfigUpdate}
              onCustomSizesUpdate={handleCustomSizesUpdate}
            />
          </div>
        )}

        {activeTab === 'cost' && (
          <div className="h-full">
            <CostConfig 
              customSizes={customSizes}
              costConfigs={costConfigs}
              onCostConfigUpdate={handleCostConfigUpdate}
              printers={printers}
            />
          </div>
        )}
      </div>
    </div>
  );
};

export default Printers;