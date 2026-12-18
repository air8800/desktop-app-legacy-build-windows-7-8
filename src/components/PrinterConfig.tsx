import React, { useState, useEffect, useMemo } from 'react';
import { Printer, PaperSize, PrinterConfigItem, PrinterColorProfile, PrinterColorRole, HybridRoutingMode } from '../types';
import { Trash2, Plus, X, CheckCircle, Monitor, FileText, FileImage, Sparkles, Palette } from 'lucide-react';
import { PrinterGroupNav, VirtualPrinterFold } from './PrinterGroupNav';
import { PrinterGroup, countPrinterGroups, preferredPrinterGroup, printerGroup, printersInGroup } from '../utils/printerGroups';
import { syncPrinterConfigs } from '../utils/supabase';
import { getStoredSession } from '../utils/sessionStorage';
import {
  loadPrinterColorProfiles,
  savePrinterColorProfiles,
  getEffectivePrinterProfile,
} from '../utils/printerRouting';

interface PrinterConfigProps {
  printers: Printer[];
  configs: PrinterConfigItem[];
  customSizes: any[];
  onConfigUpdate: (configs: PrinterConfigItem[]) => void;
  onCustomSizesUpdate: (sizes: any[]) => void;
}

const DEFAULT_PAPER_SIZES: PaperSize[] = ['A3', 'A4', 'A5', 'Letter', 'Legal', 'Executive'];

export const getFriendlyPaperSizeName = (size: string) => {
  const map: Record<string, string> = {
    'ISOA0': 'A0',
    'ISOA1': 'A1',
    'ISOA2': 'A2',
    'ISOA3': 'A3',
    'ISOA4': 'A4',
    'ISOA5': 'A5',
    'ISOA6': 'A6',
    'NorthAmericaLetter': 'Letter',
    'NorthAmericaLegal': 'Legal',
    'NorthAmericaExecutive': 'Executive',
    'NorthAmericaTabloid': 'Tabloid',
    'JISB4': 'B4',
    'JISB5': 'B5',
    'ISOA3Extra': 'A3 Extra',
    'ISOA4Extra': 'A4 Extra',
    'ISOA4Rotated': 'A4 (Rotated)',
    'ISOA5Rotated': 'A5 (Rotated)',
    'ISOA6Rotated': 'A6 (Rotated)',
  };
  
  // Replace envelope and common extra strings to look nicer
  let friendlyName = map[size] || size;
  if (!map[size]) {
    friendlyName = friendlyName.replace('Envelope', ' Envelope').replace('Extra', ' Extra').trim();
  }
  return friendlyName;
};

const PrinterConfig: React.FC<PrinterConfigProps> = ({ 
  printers, 
  configs, 
  customSizes,
  onConfigUpdate,
  onCustomSizesUpdate 
}) => {
  const [selectedSize, setSelectedSize] = useState<PaperSize>('A4');
  const [selectedPrinter, setSelectedPrinter] = useState<string>('');
  
  // Custom Size Form State
  const [customSizeName, setCustomSizeName] = useState('');
  const [customSizeWidth, setCustomSizeWidth] = useState<number | ''>('');
  const [customSizeHeight, setCustomSizeHeight] = useState<number | ''>('');
  const [customSizeUnit, setCustomSizeUnit] = useState<'mm' | 'in'>('mm');
  const [showCustomSizeInput, setShowCustomSizeInput] = useState(false);
  
  const [draggedItem, setDraggedItem] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [testingPrinter, setTestingPrinter] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<{[key: string]: {success: boolean, message?: string, error?: string}}>({});
  const [availablePaperSizes, setAvailablePaperSizes] = useState<any[]>([]);
  const [showTestPrintPanel, setShowTestPrintPanel] = useState(false);
  const [testPrintSize, setTestPrintSize] = useState<PaperSize>('A4');
  const [testPrintPrinter, setTestPrintPrinter] = useState<string>('');
  const [isCreatingTestFile, setIsCreatingTestFile] = useState(false);
  const [testFilePath, setTestFilePath] = useState<string | null>(null);

  // Smart Popup State
  const [showSmartPopup, setShowSmartPopup] = useState(false);
  const [showPrinterSelectModal, setShowPrinterSelectModal] = useState(false);
  const [configuringPrinter, setConfiguringPrinter] = useState<Printer | null>(null);
  const [smartPopupSelectedSizes, setSmartPopupSelectedSizes] = useState<Set<string>>(new Set());
  const [sizeSearchQuery, setSizeSearchQuery] = useState('');

  // Printer Color Role & Hybrid Auto-Routing Profiles
  const [colorProfiles, setColorProfiles] = useState<Record<string, PrinterColorProfile>>(() =>
    loadPrinterColorProfiles()
  );
  const [printerGroupTab, setPrinterGroupTab] = useState<PrinterGroup>('ready');
  const [printerGroupTouched, setPrinterGroupTouched] = useState(false);

  useEffect(() => {
    if (printerGroupTouched || printers.length === 0) return;
    setPrinterGroupTab(preferredPrinterGroup(printers));
  }, [printers, printerGroupTouched]);

  const printerGroupCounts = countPrinterGroups(printers);
  const visiblePrinters = useMemo(
    () => printersInGroup(printers, printerGroupTab),
    [printers, printerGroupTab]
  );

  const updatePrinterProfile = (
    printerName: string,
    patch: Partial<PrinterColorProfile>
  ) => {
    setColorProfiles((prev) => {
      const current = getEffectivePrinterProfile(printerName, prev, printers);
      const nextProfile: PrinterColorProfile = {
        ...current,
        ...patch,
        printerName,
      };
      const nextMap = { ...prev, [printerName]: nextProfile };
      savePrinterColorProfiles(nextMap);
      return nextMap;
    });
  };

  // Unconfirmed Windows-detected color/hybrid printers prompting shop confirmation
  const unconfirmedDetectedHybrids = useMemo(() => {
    return visiblePrinters.filter((p) => {
      if (p.isVirtual) return false;
      const profile = getEffectivePrinterProfile(p.name, colorProfiles, printers);
      return Boolean(p.supportsColor) && !profile.hybridConfirmed && !colorProfiles[p.name];
    });
  }, [visiblePrinters, printers, colorProfiles]);

  const manageablePrinters = useMemo(() => {
    const assignedNames = new Set<string>();
    configs.forEach((c) => c.printers.forEach((p) => assignedNames.add(p)));
    const list: string[] = [];
    visiblePrinters.forEach((p) => list.push(p.name));
    assignedNames.forEach((name) => {
      if (list.includes(name)) return;
      const printer = printers.find((p) => p.name === name);
      if (!printer) {
        if (printerGroupTab === 'ready') list.push(name);
        return;
      }
      if (printerGroup(printer) === printerGroupTab) list.push(name);
    });
    return list;
  }, [visiblePrinters, printers, configs, printerGroupTab]);

  const customSizeKeys = customSizes.map(s => s.key || s);
  const allPaperSizes = [...DEFAULT_PAPER_SIZES, ...customSizeKeys];
  
  // For the Drag & Drop view, only show default sizes and sizes that actually have printers assigned
  const sizesWithPrinters = configs.filter(c => c.printers.length > 0).map(c => c.paperSize);
  const displayPaperSizes = Array.from(new Set([...DEFAULT_PAPER_SIZES, ...sizesWithPrinters])).sort();

  // 🔥 NEW: Load available paper sizes from system
  useEffect(() => {
    const loadPaperSizes = async () => {
      if (window.electron) {
        try {
          const result = await window.electron.getAvailablePaperSizes();
          if (result.success && result.paperSizes) {
            setAvailablePaperSizes(result.paperSizes);
            
            // Merge any system paper sizes safely without overwriting existing saved customSizes
            const existingKeys = new Set(customSizes.map(s => typeof s === 'string' ? s : (s.key || s.name)));
            const newCustomSizes = result.paperSizes.filter((sizeObj: any) =>
              !DEFAULT_PAPER_SIZES.includes(sizeObj.key as PaperSize) &&
              !existingKeys.has(sizeObj.key)
            ).map((sizeObj: any) => ({
              key: sizeObj.key,
              name: sizeObj.name || sizeObj.key,
              width: Number(sizeObj.width) || 210,
              height: Number(sizeObj.height) || 297,
              unit: sizeObj.unit === 'in' ? 'in' : 'mm'
            }));
            
            if (newCustomSizes.length > 0) {
              onCustomSizesUpdate([...customSizes, ...newCustomSizes]);
            }
          }
        } catch (error) {
          console.error('Failed to load paper sizes:', error);
        }
      }
    };
    
    loadPaperSizes();
  }, []);

  useEffect(() => {
    // Save configs to localStorage for persistence
    localStorage.setItem('printer-configs', JSON.stringify(configs));
  }, [configs]);

  const getConfigForSize = (size: PaperSize) => {
    return configs.find(c => c.paperSize === size) || { paperSize: size, printers: [] };
  };

  // 🔥 ENHANCED: Test printer function with paper size
  const testPrinter = async (printerName: string, size: string) => {
    if (!window.electron) {
      alert('Print functionality is only available in the desktop app');
      return;
    }

    const testKey = `${size}-${printerName}`;
    setTestingPrinter(testKey);

    try {
      console.log('🧪 Testing printer with paper size:', { printerName, paperSize: size });
      const result = await window.electron.testPrint(printerName, size);
      
      console.log('🧪 Test result:', result);
      
      if (result.success) {
        // Show success notification
        const event = new CustomEvent('show-notification', {
          detail: {
            type: 'success',
            message: `Test print sent to ${printerName} with ${size} paper successfully!`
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
      
      setTestResults(prev => ({
        ...prev,
        [testKey]: {
          success: result.success,
          message: result.success ? `Test print successful with ${size} paper!` : undefined,
          error: result.error
        }
      }));
    } catch (error) {
      console.error('❌ Test print error:', error);
      
      setTestResults(prev => ({
        ...prev,
        [testKey]: {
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

  // 🔥 NEW: Create and print test image
  const createAndPrintTestImage = async () => {
    if (!window.electron || !testPrintPrinter) {
      alert('Print functionality is only available in the desktop app');
      return;
    }

    setIsCreatingTestFile(true);

    try {
      // First create a test image file
      const imageResult = await window.electron.createTestImage(testPrintSize);
      
      if (!imageResult.success) {
        throw new Error(imageResult.error || 'Failed to create test image');
      }
      
      setTestFilePath(imageResult.filePath);
      
      // Now print it
      const printResult = await window.electron.directPrintWindows(
        imageResult.filePath,
        testPrintPrinter,
        testPrintSize,
        1
      );
      
      if (printResult.success) {
        // Show success notification
        const event = new CustomEvent('show-notification', {
          detail: {
            type: 'success',
            message: `Test image printed on ${testPrintSize} paper successfully!`
          }
        });
        window.dispatchEvent(event);
      } else {
        throw new Error(printResult.error || 'Failed to print test image');
      }
    } catch (error) {
      console.error('❌ Test image print error:', error);
      
      // Show error notification
      const event = new CustomEvent('show-notification', {
        detail: {
          type: 'error',
          message: `Test image print error: ${error instanceof Error ? error.message : 'Unknown error'}`
        }
      });
      window.dispatchEvent(event);
    } finally {
      setIsCreatingTestFile(false);
    }
  };

  // 🔥 NEW: Create and print test PDF
  const createAndPrintTestPdf = async () => {
    if (!window.electron || !testPrintPrinter) {
      alert('Print functionality is only available in the desktop app');
      return;
    }

    setIsCreatingTestFile(true);

    try {
      // First create a test PDF file
      const pdfResult = await window.electron.createTestPdf(testPrintSize);
      
      if (!pdfResult.success) {
        throw new Error(pdfResult.error || 'Failed to create test PDF');
      }
      
      setTestFilePath(pdfResult.filePath);
      
      // Now print it
      const printResult = await window.electron.directPrintWindows(
        pdfResult.filePath,
        testPrintPrinter,
        testPrintSize,
        1
      );
      
      if (printResult.success) {
        // Show success notification
        const event = new CustomEvent('show-notification', {
          detail: {
            type: 'success',
            message: `Test PDF printed on ${testPrintSize} paper successfully!`
          }
        });
        window.dispatchEvent(event);
      } else {
        throw new Error(printResult.error || 'Failed to print test PDF');
      }
    } catch (error) {
      console.error('❌ Test PDF print error:', error);
      
      // Show error notification
      const event = new CustomEvent('show-notification', {
        detail: {
          type: 'error',
          message: `Test PDF print error: ${error instanceof Error ? error.message : 'Unknown error'}`
        }
      });
      window.dispatchEvent(event);
    } finally {
      setIsCreatingTestFile(false);
    }
  };

  // 🔥 NEW: Sync configurations to Supabase database
  const syncConfigsToDatabase = async (updatedConfigs: PrinterConfigItem[]) => {
    setIsSyncing(true);
    try {
      const shopId = localStorage.getItem('shop-id');
      const storedSession = await getStoredSession();
      const legacyUser = JSON.parse(localStorage.getItem('user-session') || '{}');
      const userId = storedSession?.user?.id || legacyUser.id;
      
      if (shopId && userId) {
        console.log('🔄 Syncing printer configs to database...', updatedConfigs);
        
        const result = await syncPrinterConfigs(shopId, updatedConfigs);
        
        if (result.success) {
          console.log('✅ Printer configs synced to database successfully!');
          
          // Show success notification
          const event = new CustomEvent('show-notification', {
            detail: {
              type: 'success',
              message: `Printer configurations synced! ${updatedConfigs.length} configs updated.`
            }
          });
          window.dispatchEvent(event);
        } else {
          console.warn('⚠️ Failed to sync printer configs:', result.error);
          
          // Show error notification
          const event = new CustomEvent('show-notification', {
            detail: {
              type: 'error',
              message: 'Failed to sync printer configurations. Please try again.'
            }
          });
          window.dispatchEvent(event);
        }
      }
    } catch (error) {
      console.error('❌ Error syncing printer configs:', error);
      
      // Show error notification
      const event = new CustomEvent('show-notification', {
        detail: {
          type: 'error',
          message: 'Error syncing printer configurations. Check your connection.'
        }
      });
      window.dispatchEvent(event);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleAddCustomSize = async () => {
    if (customSizeName && customSizeWidth && customSizeHeight) {
      const formattedKey = customSizeName.trim().toUpperCase().replace(/\s+/g, '_');
      if (!allPaperSizes.includes(formattedKey)) {
        const newSizeConfig = {
          key: formattedKey,
          name: customSizeName.trim(),
          width: Number(customSizeWidth),
          height: Number(customSizeHeight),
          unit: customSizeUnit,
          description: `${customSizeWidth} × ${customSizeHeight} ${customSizeUnit}`,
          isCustom: true
        };
        const newSizes = [...customSizes, newSizeConfig];
        onCustomSizesUpdate(newSizes);
        
        // Reset form
        setCustomSizeName('');
        setCustomSizeWidth('');
        setCustomSizeHeight('');
        setShowCustomSizeInput(false);
        
        // 🔥 NEW: Sync to database after adding custom size
        await syncConfigsToDatabase(configs);
      }
    }
  };

  const handleRemoveSize = async (size: PaperSize) => {
    if (!DEFAULT_PAPER_SIZES.includes(size)) {
      onCustomSizesUpdate(customSizes.filter(s => (s.key || s) !== size));
      const updatedConfigs = configs.filter(c => c.paperSize !== size);
      onConfigUpdate(updatedConfigs);
      
      // 🔥 NEW: Sync to database after removing size
      await syncConfigsToDatabase(updatedConfigs);
    }
  };

  const handleAddPrinterQuick = async () => {
    if (!selectedPrinter || !selectedSize) return;

    const newConfigs = [...configs];
    const configIndex = newConfigs.findIndex(c => c.paperSize === selectedSize);

    if (configIndex >= 0) {
      if (!newConfigs[configIndex].printers.includes(selectedPrinter)) {
        newConfigs[configIndex] = {
          ...newConfigs[configIndex],
          printers: [...newConfigs[configIndex].printers, selectedPrinter]
        };
      }
    } else {
      newConfigs.push({
        paperSize: selectedSize,
        printers: [selectedPrinter]
      });
    }

    onConfigUpdate(newConfigs);
    setSelectedPrinter('');
    
    // Sync to database
    await syncConfigsToDatabase(newConfigs);
  };

  const handleAddPrinter = async () => {
    if (!configuringPrinter) return;

    let newConfigs = [...configs];

    // For all allPaperSizes (or specifically the sizes in smartPopupSelectedSizes and previously configured ones)
    // Actually, we iterate through smartPopupSelectedSizes and add/remove as needed.
    
    // First, remove the printer from sizes that were UNCHECKED in the popup
    newConfigs = newConfigs.map(c => {
      if (!smartPopupSelectedSizes.has(c.paperSize)) {
        return {
          ...c,
          printers: c.printers.filter(p => p !== configuringPrinter.name)
        };
      }
      return c;
    });

    // Then, add the printer to sizes that are CHECKED
    smartPopupSelectedSizes.forEach(size => {
      const configIndex = newConfigs.findIndex(c => c.paperSize === size);
      if (configIndex >= 0) {
        if (!newConfigs[configIndex].printers.includes(configuringPrinter.name)) {
          newConfigs[configIndex] = {
            ...newConfigs[configIndex],
            printers: [...newConfigs[configIndex].printers, configuringPrinter.name]
          };
        }
      } else {
        newConfigs.push({
          paperSize: size,
          printers: [configuringPrinter.name]
        });
      }
    });

    // Clean up configs with 0 printers if they are not DEFAULT_PAPER_SIZES
    newConfigs = newConfigs.filter(c => c.printers.length > 0 || DEFAULT_PAPER_SIZES.includes(c.paperSize));

    onConfigUpdate(newConfigs);
    setShowSmartPopup(false);
    setConfiguringPrinter(null);
    
    // 🔥 NEW: Sync to database after assigning sizes
    await syncConfigsToDatabase(newConfigs);
  };

  const handleRemovePrinter = async (size: PaperSize, printerName: string) => {
    const newConfigs = configs.map(config => {
      if (config.paperSize === size) {
        return {
          ...config,
          printers: config.printers.filter(p => p !== printerName)
        };
      }
      return config;
    });
    onConfigUpdate(newConfigs);
    
    // 🔥 NEW: Sync to database after removing printer
    await syncConfigsToDatabase(newConfigs);
  };

  // COMPLETELY FIXED: Drag and drop removed in favor of a stable UI.
  // The UI is now much simpler and native, avoiding React 18 StrictMode crashes.

  // Get paper size description
  const getPaperSizeDescription = (size: string) => {
    const paperSize = availablePaperSizes.find(s => s.key === size);
    return paperSize ? paperSize.description : size;
  };

  return (
    <div className="space-y-5 h-full">
      {/* Slim Toolbar Strip (replaces redundant gradient banner) */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3">
          <div>
            <h2 className="text-base font-semibold text-gray-900 dark:text-white">
              Paper Size Routing
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Assign which printer handles each paper size automatically
            </p>
          </div>
          {isSyncing && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300">
              <span className="w-3 h-3 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
              Syncing…
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setShowTestPrintPanel(!showTestPrintPanel)}
            className="btn-secondary text-sm py-2 px-3.5"
          >
            <FileText className="h-4 w-4 mr-1.5" />
            Test Print
          </button>
          <button
            onClick={() => setShowCustomSizeInput(true)}
            className="btn-primary text-sm py-2 px-3.5"
          >
            <Plus className="h-4 w-4 mr-1.5" />
            Add Custom Size
          </button>
        </div>
      </div>

      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 px-4 pt-2 shadow-sm">
        <PrinterGroupNav
          value={printerGroupTab}
          counts={printerGroupCounts}
          onChange={(next) => {
            setPrinterGroupTouched(true);
            setPrinterGroupTab(next);
          }}
        />
        <p className="text-xs text-gray-500 dark:text-gray-400 py-3">
          Paper assignment uses the printers in this group. Virtual queues stay in one list so a custom name is not dropped.
        </p>
      </div>

      {/* Test Print Panel */}
      {showTestPrintPanel && (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-emerald-200 dark:border-emerald-800/70 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-gray-900 dark:text-white flex items-center">
              <FileText className="h-4 w-4 mr-2 text-emerald-600 dark:text-emerald-400" />
              Test Print Paper Sizes
            </h3>
            <button
              onClick={() => setShowTestPrintPanel(false)}
              className="p-2 hover:bg-green-100 dark:hover:bg-green-800 rounded-lg transition-colors"
            >
              <X className="h-5 w-5 text-green-600 dark:text-green-400" />
            </button>
          </div>
          
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div className="form-group">
                <label className="form-label text-green-800 dark:text-green-300">Select Paper Size</label>
                <select
                  value={testPrintSize}
                  onChange={(e) => setTestPrintSize(e.target.value as PaperSize)}
                  className="input cursor-pointer border-green-300 dark:border-green-600 focus:ring-green-500"
                >
                  {allPaperSizes.map(size => (
                    <option key={size} value={size}>
                      {getFriendlyPaperSizeName(size)} {availablePaperSizes.find(s => s.key === size)?.description ? `(${getPaperSizeDescription(size)})` : ''}
                    </option>
                  ))}
                </select>
              </div>
              
              <div className="form-group">
                <label className="form-label text-green-800 dark:text-green-300">Select Printer</label>
                <select
                  value={testPrintPrinter}
                  onChange={(e) => setTestPrintPrinter(e.target.value)}
                  className="input cursor-pointer border-green-300 dark:border-green-600 focus:ring-green-500"
                >
                  <option value="">Select a printer</option>
                  {visiblePrinters.map(printer => (
                    <option key={printer.name} value={printer.name}>
                      {printer.name}{printer.isVirtual ? ' (Virtual)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            
            <div className="space-y-4">
              <div className="flex flex-col gap-4">
                <button
                  onClick={createAndPrintTestImage}
                  disabled={!testPrintPrinter || isCreatingTestFile}
                  className="btn-primary py-2.5 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isCreatingTestFile ? (
                    <div className="flex items-center justify-center">
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin mr-2"></div>
                      Printing Test Image...
                    </div>
                  ) : (
                    <div className="flex items-center justify-center">
                      <FileImage className="h-4 w-4 mr-2" />
                      Print Test Image on {testPrintSize}
                    </div>
                  )}
                </button>
                
                <button
                  onClick={createAndPrintTestPdf}
                  disabled={!testPrintPrinter || isCreatingTestFile}
                  className="btn-secondary py-2.5 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isCreatingTestFile ? (
                    <div className="flex items-center justify-center">
                      <div className="w-5 h-5 border-2 border-gray-600 border-t-transparent rounded-full animate-spin mr-3"></div>
                      Printing Test PDF...
                    </div>
                  ) : (
                    <div className="flex items-center justify-center">
                      <FileText className="h-5 w-5 mr-3" />
                      Print Test PDF on {testPrintSize}
                    </div>
                  )}
                </button>
              </div>
              
              {testFilePath && (
                <div className="p-3 bg-green-100 dark:bg-green-900/30 rounded-lg text-sm text-green-800 dark:text-green-300">
                  <div className="font-medium mb-1">Test file created:</div>
                  <div className="font-mono text-xs break-all">{testFilePath}</div>
                </div>
              )}
            </div>
          </div>
          
          <div className="mt-4 p-4 bg-white dark:bg-gray-800 rounded-lg border border-green-200 dark:border-green-700">
            <p className="text-sm text-gray-600 dark:text-gray-400">
              <strong className="text-green-800 dark:text-green-300">How to use:</strong> Select a paper size and printer, then click one of the test print buttons. 
              This will create a test file and send it to your printer with the selected paper size. 
              Check if the printer uses the correct paper size for the print job.
            </p>
          </div>
        </div>
      )}

      {/* Custom Size Input Modal */}
      {showCustomSizeInput && (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-blue-200 dark:border-blue-800/70 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-gray-900 dark:text-white flex items-center">
              <Plus className="h-4 w-4 mr-2 text-blue-600 dark:text-blue-400" />
              Add Custom Paper Size
            </h3>
            <button
              onClick={() => setShowCustomSizeInput(false)}
              className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"
            >
              <X className="h-4 w-4 text-gray-500 dark:text-gray-400" />
            </button>
          </div>
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="form-group md:col-span-2">
                <label className="form-label">Custom Paper Size Name</label>
                <input
                  type="text"
                  value={customSizeName}
                  onChange={(e) => setCustomSizeName(e.target.value)}
                  placeholder="e.g., Envelope C5, Custom Card"
                  className="input cursor-text border-blue-300 dark:border-blue-600 focus:ring-blue-500"
                  autoComplete="off"
                  spellCheck="false"
                />
              </div>
              <div className="form-group">
                <label className="form-label text-blue-800 dark:text-blue-300">Width</label>
                <input
                  type="number"
                  value={customSizeWidth}
                  onChange={(e) => setCustomSizeWidth(e.target.value === '' ? '' : Number(e.target.value))}
                  placeholder="e.g., 162"
                  className="input cursor-text border-blue-300 dark:border-blue-600 focus:ring-blue-500"
                />
              </div>
              <div className="form-group">
                <label className="form-label text-blue-800 dark:text-blue-300">Height</label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    value={customSizeHeight}
                    onChange={(e) => setCustomSizeHeight(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="e.g., 229"
                    className="input cursor-text flex-1 border-blue-300 dark:border-blue-600 focus:ring-blue-500"
                  />
                  <select
                    value={customSizeUnit}
                    onChange={(e) => setCustomSizeUnit(e.target.value as 'mm' | 'in')}
                    className="input w-24 border-blue-300 dark:border-blue-600 focus:ring-blue-500 cursor-pointer"
                  >
                    <option value="mm">mm</option>
                    <option value="in">inches</option>
                  </select>
                </div>
              </div>
            </div>
            
            <div className="flex gap-3">
              <button
                onClick={handleAddCustomSize}
                disabled={!customSizeName.trim() || !customSizeWidth || !customSizeHeight || isSyncing}
                className="btn-primary flex-1 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <CheckCircle className="h-4 w-4 mr-2" />
                Add Custom Size
              </button>
              <button
                onClick={() => setShowCustomSizeInput(false)}
                className="btn-secondary flex-1"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Detected Hybrid Printer Confirmation Prompt */}
      {unconfirmedDetectedHybrids.length > 0 && (
        <div className="bg-indigo-50/90 dark:bg-indigo-950/40 rounded-xl border border-indigo-200 dark:border-indigo-800/70 p-4 space-y-3 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0 mt-0.5">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold text-indigo-950 dark:text-indigo-100">
                Hybrid Printer Detected (Color + B&amp;W)
              </h3>
              <p className="text-xs text-indigo-800/80 dark:text-indigo-300 mt-0.5">
                Confirm whether this printer supports both Color &amp; Black-and-White so Auto Routing can balance jobs using cost, queue wait, and large-PDF load.
              </p>
            </div>
          </div>
          <div className="space-y-2">
            {unconfirmedDetectedHybrids.map((printer) => (
              <div
                key={printer.name}
                className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-gray-800 rounded-lg border border-indigo-100 dark:border-indigo-900/60 px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{printer.name}</p>
                  <p className="text-[11px] text-indigo-600 dark:text-indigo-400">Detected Windows Color + B&amp;W support</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      updatePrinterProfile(printer.name, {
                        colorRole: 'hybrid',
                        hybridMode: 'auto',
                        hybridConfirmed: true,
                        detectedHybrid: true,
                      })
                    }
                    className="btn-primary text-xs py-1.5 px-3"
                  >
                    <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                    Confirm Hybrid + Turn Auto ON
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updatePrinterProfile(printer.name, {
                        colorRole: 'color',
                        hybridConfirmed: true,
                      })
                    }
                    className="btn-secondary text-xs py-1.5 px-3"
                  >
                    Color Only
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updatePrinterProfile(printer.name, {
                        colorRole: 'bw',
                        hybridConfirmed: true,
                      })
                    }
                    className="btn-secondary text-xs py-1.5 px-3"
                  >
                    B&amp;W Only
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Printer Color Capabilities & Hybrid Auto-Routing */}
      {manageablePrinters.length > 0 && (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <Palette className="h-4 w-4 text-purple-600 dark:text-purple-400" />
              <h3 className="text-base font-semibold text-gray-900 dark:text-white">
                Printer Color Roles &amp; Hybrid Auto-Routing
              </h3>
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Parallel ready slots match jobs by paper size + color capability
            </p>
          </div>

          {(() => {
            const roleCards = (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {manageablePrinters.map((printerName) => {
              const printerObj = printers.find((p) => p.name === printerName);
              const profile = getEffectivePrinterProfile(printerName, colorProfiles, printers);
              const isConfirmedHybrid = profile.colorRole === 'hybrid' && profile.hybridConfirmed;
              const isUnconfirmedHybrid = profile.colorRole === 'hybrid' && !profile.hybridConfirmed;
              const isAutoOn = isConfirmedHybrid && profile.hybridMode === 'auto';

              return (
                <div
                  key={printerName}
                  className="rounded-xl border border-gray-200 dark:border-gray-700 bg-slate-50/60 dark:bg-gray-900/40 p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            printerObj?.isVirtual
                              ? 'bg-purple-500'
                              : printerObj?.status === 'Ready'
                                ? 'bg-emerald-500'
                                : 'bg-amber-500'
                          }`}
                        />
                        <p className="text-sm font-medium text-gray-900 dark:text-white truncate" title={printerName}>
                          {printerName}
                        </p>
                      </div>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 pl-4">
                        {printerObj?.supportsColor ? 'Windows: Color + B&W capable' : 'Windows: Monochrome / Standard'}
                      </p>
                    </div>

                    {/* Segmented Color Role Picker */}
                    <div className="inline-flex rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-0.5 shrink-0">
                      {(['bw', 'color', 'hybrid'] as PrinterColorRole[]).map((role) => {
                        const active = profile.colorRole === role;
                        const label = role === 'bw' ? 'B&W' : role === 'color' ? 'Color' : 'Hybrid';
                        return (
                          <button
                            key={role}
                            type="button"
                            onClick={() =>
                              updatePrinterProfile(printerName, {
                                colorRole: role,
                                hybridConfirmed: true,
                                hybridMode:
                                  role === 'hybrid' && !profile.hybridMode
                                    ? 'auto'
                                    : profile.hybridMode || 'auto',
                              })
                            }
                            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                              active
                                ? role === 'color'
                                  ? 'bg-purple-600 text-white'
                                  : role === 'hybrid'
                                    ? 'bg-indigo-600 text-white'
                                    : 'bg-gray-800 text-white dark:bg-gray-200 dark:text-gray-900'
                                : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Hybrid Confirmation / Auto Control Bar */}
                  {(isConfirmedHybrid || isUnconfirmedHybrid) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-200/80 dark:border-gray-700/70">
                      {isUnconfirmedHybrid ? (
                        <>
                          <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                            Confirm Hybrid to unlock Auto Color/B&amp;W switching
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              updatePrinterProfile(printerName, {
                                colorRole: 'hybrid',
                                hybridMode: 'auto',
                                hybridConfirmed: true,
                              })
                            }
                            className="px-2.5 py-1 rounded-md text-xs font-medium bg-indigo-600 hover:bg-indigo-700 text-white transition-colors"
                          >
                            Confirm Hybrid &amp; Enable Auto
                          </button>
                        </>
                      ) : (
                        <>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                updatePrinterProfile(printerName, {
                                  hybridMode: isAutoOn ? 'prefer_color' : 'auto',
                                })
                              }
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                                isAutoOn
                                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                  : 'bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-gray-600'
                              }`}
                              title="When Auto is ON, the app balances Color vs B&W using order value, wait time, and large PDF detection"
                            >
                              <Sparkles className="h-3 w-3" />
                              Auto: {isAutoOn ? 'ON' : 'OFF'}
                            </button>
                            {isAutoOn && (
                              <span className="text-[11px] text-gray-500 dark:text-gray-400">
                                Balances value, queue wait &amp; large PDFs
                              </span>
                            )}
                          </div>

                          {!isAutoOn && (
                            <div className="inline-flex rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-0.5">
                              {(
                                [
                                  { id: 'prefer_color', label: 'Color First' },
                                  { id: 'prefer_bw', label: 'B&W First' },
                                ] as { id: HybridRoutingMode; label: string }[]
                              ).map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() =>
                                    updatePrinterProfile(printerName, { hybridMode: opt.id })
                                  }
                                  className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                                    profile.hybridMode === opt.id
                                      ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/50 dark:text-indigo-200'
                                      : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
            );
            return printerGroupTab === 'virtual'
              ? <VirtualPrinterFold count={manageablePrinters.length}>{roleCards}</VirtualPrinterFold>
              : roleCards;
          })()}
        </div>
      )}

      {/* Configuration Controls */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5 shadow-sm">
        <h3 className="text-base font-semibold text-gray-900 dark:text-white mb-4 flex items-center">
          <Monitor className="h-4 w-4 mr-2 text-blue-600 dark:text-blue-400" />
          Quick Assignment
        </h3>
        
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-3">
            <div className="form-group">
              <label className="form-label">Select Printer</label>
              <select
                value={selectedPrinter}
                onChange={(e) => {
                  setSelectedPrinter(e.target.value);
                  const p = printers.find(pr => pr.name === e.target.value);
                  if (p && p.supportedPaperSizes && p.supportedPaperSizes.length > 0) {
                    const PRIORITY_SIZES = ['ISOA4', 'NorthAmericaLetter', 'ISOA3', 'NorthAmericaLegal', 'ISOA5'];
                    const topSizes = PRIORITY_SIZES.filter(s => p.supportedPaperSizes!.includes(s));
                    setSelectedSize((topSizes.length > 0 ? topSizes[0] : p.supportedPaperSizes[0]) as PaperSize);
                  } else {
                    setSelectedSize('A4' as PaperSize);
                  }
                }}
                className="input cursor-pointer"
              >
                <option value="">Select a printer...</option>
                {visiblePrinters.map(printer => (
                  <option key={printer.name} value={printer.name}>
                    {printer.name}{printer.isVirtual ? ' (Virtual)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-3">
            <div className="form-group">
              <label className="form-label">Assign Size to {selectedPrinter || 'Printer'}</label>
              <div className="flex gap-3">
                <select
                  value={selectedSize}
                  onChange={(e) => {
                    const value = e.target.value;
                    if (value === 'ALL_SIZES') {
                      const printer = printers.find(p => p.name === selectedPrinter);
                      if (printer) {
                        setConfiguringPrinter(printer);
                        const currentAssignedSizes = new Set<string>();
                        configs.forEach(c => {
                          if (c.printers.includes(printer.name)) {
                            currentAssignedSizes.add(c.paperSize);
                          }
                        });
                        setSmartPopupSelectedSizes(currentAssignedSizes);
                        setSizeSearchQuery('');
                        setShowSmartPopup(true);
                        
                        const supported = printer.supportedPaperSizes || DEFAULT_PAPER_SIZES;
                        const PRIORITY_SIZES = ['ISOA4', 'NorthAmericaLetter', 'ISOA3', 'NorthAmericaLegal', 'ISOA5'];
                        const topSizes = PRIORITY_SIZES.filter(s => supported.includes(s));
                        setSelectedSize((topSizes.length > 0 ? topSizes[0] : supported[0]) as PaperSize);
                      }
                    } else {
                      setSelectedSize(value as PaperSize);
                    }
                  }}
                  className="input flex-1 cursor-pointer"
                  disabled={!selectedPrinter}
                >
                  {selectedPrinter ? (
                    (() => {
                      const p = printers.find(pr => pr.name === selectedPrinter);
                      const supported = p?.supportedPaperSizes || DEFAULT_PAPER_SIZES;
                      const PRIORITY_SIZES = ['ISOA4', 'NorthAmericaLetter', 'ISOA3', 'NorthAmericaLegal', 'ISOA5', 'NorthAmericaExecutive', 'JISB4', 'JISB5', 'ISOA6'];
                      let displaySizes = PRIORITY_SIZES.filter(s => supported.includes(s)).slice(0, 5);
                      if (displaySizes.length < 5) {
                        const remaining = supported.filter(s => !displaySizes.includes(s)).slice(0, 5 - displaySizes.length);
                        displaySizes = [...displaySizes, ...remaining];
                      }
                      
                      return (
                        <>
                          {displaySizes.map(size => (
                            <option key={size} value={size as string}>
                              {getFriendlyPaperSizeName(size as string)} {availablePaperSizes.find(s => s.key === size)?.description ? `(${getPaperSizeDescription(size as string)})` : ''}
                            </option>
                          ))}
                          <option value="ALL_SIZES" className="font-semibold text-gray-700">
                            --- Configure All Sizes ---
                          </option>
                        </>
                      );
                    })()
                  ) : (
                    <option value="">Select a printer first</option>
                  )}
                </select>
                <button
                  onClick={handleAddPrinterQuick}
                  disabled={!selectedPrinter || !selectedSize || isSyncing}
                  className="btn-primary px-5 disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                >
                  <Plus className="h-4 w-4 mr-1.5" />
                  Assign
                </button>
                <button
                  type="button"
                  disabled={!selectedPrinter}
                  onClick={() => {
                    const printer = printers.find(p => p.name === selectedPrinter);
                    if (!printer) return;
                    setConfiguringPrinter(printer);
                    const currentAssignedSizes = new Set<string>();
                    configs.forEach(c => {
                      if (c.printers.includes(printer.name)) currentAssignedSizes.add(c.paperSize);
                    });
                    setSmartPopupSelectedSizes(currentAssignedSizes);
                    setSizeSearchQuery('');
                    setShowSmartPopup(true);
                  }}
                  className="btn-secondary px-3.5 text-xs whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                  title="Pick multiple paper sizes at once for this printer"
                >
                  All Sizes
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
      
      {/* Printer Selector Modal removed - using inline selection instead */}
      
      {/* Smart Configuration Popup Modal */}
      {showSmartPopup && configuringPrinter && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-2xl bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-2xl flex flex-col max-h-[85vh]">
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 dark:border-gray-700 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 bg-gradient-to-br from-blue-500 to-indigo-600 rounded-lg flex items-center justify-center shadow-soft">
                  <Monitor className="h-4 w-4 text-white" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-gray-900 dark:text-white">Configure Sizes</h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400">{configuringPrinter.name}</p>
                </div>
              </div>
              <button
                onClick={() => setShowSmartPopup(false)}
                className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"
              >
                <X className="h-5 w-5 text-gray-400" />
              </button>
            </div>

            {/* Search bar */}
            <div className="px-6 pt-4 pb-2 shrink-0">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
                Select the paper sizes you want to map to this printer.
              </p>
              <div className="relative">
                <svg className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
                <input
                  type="text"
                  placeholder="Search sizes..."
                  value={sizeSearchQuery}
                  onChange={(e) => setSizeSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-4 py-2 text-sm border border-gray-200 dark:border-gray-600 rounded-lg bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>
            </div>
            
            {/* Size Grid */}
            <div className="px-6 pb-4 overflow-y-auto flex-1">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {Array.from(new Set([...DEFAULT_PAPER_SIZES, ...(configuringPrinter.supportedPaperSizes || [])])).sort()
                  .filter(size => size.toLowerCase().includes(sizeSearchQuery.toLowerCase()))
                  .map(size => {
                    const isSelected = smartPopupSelectedSizes.has(size);
                    return (
                      <button
                        key={size}
                        onClick={() => {
                          const newSet = new Set(smartPopupSelectedSizes);
                          if (isSelected) newSet.delete(size);
                          else newSet.add(size);
                          setSmartPopupSelectedSizes(newSet);
                        }}
                        className={`px-3 py-2.5 rounded-lg text-sm font-medium text-center transition-all duration-150 border ${
                          isSelected
                            ? 'bg-green-500 border-green-500 text-white shadow-sm'
                            : 'bg-white dark:bg-gray-700 border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:border-green-400 hover:bg-green-50 dark:hover:bg-green-900/20'
                        }`}
                      >
                        {getFriendlyPaperSizeName(size)}
                      </button>
                    );
                  })
                }
              </div>
              {Array.from(new Set([...DEFAULT_PAPER_SIZES, ...(configuringPrinter.supportedPaperSizes || [])])).filter(s => s.toLowerCase().includes(sizeSearchQuery.toLowerCase())).length === 0 && (
                <div className="text-center py-8 text-sm text-gray-400">
                  No sizes match "{sizeSearchQuery}"
                </div>
              )}
            </div>

            {/* Selected count + actions */}
            <div className="px-6 py-4 border-t border-gray-100 dark:border-gray-700 flex items-center justify-between shrink-0">
              <span className="text-sm text-gray-500 dark:text-gray-400">
                {smartPopupSelectedSizes.size} size{smartPopupSelectedSizes.size !== 1 ? 's' : ''} selected
              </span>
              <div className="flex gap-3">
                <button
                  onClick={() => setShowSmartPopup(false)}
                  className="btn-secondary"
                >
                  Cancel
                </button>
                <button
                  onClick={handleAddPrinter}
                  className="btn-primary px-6"
                >
                  Save Configuration
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Stable Native UI System (Replaces Buggy Drag & Drop) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 flex-1">
        {displayPaperSizes.map((size) => {
          const sizeConfig = getConfigForSize(size);
          return (
            <div 
              key={size} 
              className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 hover:border-blue-300 dark:hover:border-blue-600 p-4 transition-colors flex flex-col h-full min-h-[185px] shadow-sm"
            >
              {/* Card Header */}
              <div className="flex justify-between items-start mb-3 flex-shrink-0">
                <div className="flex items-center min-w-0 flex-1">
                  <div className="w-8 h-8 bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg flex items-center justify-center mr-2.5 flex-shrink-0">
                    <span className="text-blue-700 dark:text-blue-300 font-bold text-xs">{size.length > 4 ? size.substring(0, 4) : size}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold text-gray-900 dark:text-white text-sm truncate" title={size}>
                      {getFriendlyPaperSizeName(size)} {availablePaperSizes.find(s => s.key === size)?.description ? `(${getPaperSizeDescription(size)})` : ''}
                    </h3>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400">
                      {(() => {
                        if (sizeConfig.printers.length === 0) return '0 printers';
                        let bw = 0, color = 0, hybrid = 0;
                        sizeConfig.printers.forEach((pName) => {
                          const prof = getEffectivePrinterProfile(pName, colorProfiles, printers);
                          if (prof.colorRole === 'color' || (prof.colorRole === 'hybrid' && !prof.hybridConfirmed)) color++;
                          else if (prof.colorRole === 'hybrid') hybrid++;
                          else bw++;
                        });
                        const parts: string[] = [];
                        if (bw > 0) parts.push(`${bw} B&W`);
                        if (color > 0) parts.push(`${color} Color`);
                        if (hybrid > 0) parts.push(`${hybrid} Hybrid`);
                        return parts.join(' · ') || `${sizeConfig.printers.length} printer${sizeConfig.printers.length !== 1 ? 's' : ''}`;
                      })()}
                    </p>
                  </div>
                </div>
                
                {!DEFAULT_PAPER_SIZES.includes(size as PaperSize) && (
                  <button
                    onClick={() => handleRemoveSize(size as PaperSize)}
                    className="p-1 text-red-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-900/30 rounded transition-colors flex-shrink-0 ml-2"
                    title="Remove custom size"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              
              {/* Printers List */}
              <div className="flex-1 flex flex-col justify-between p-2.5 rounded-lg border border-gray-100 dark:border-gray-700 bg-slate-50/70 dark:bg-gray-900/40">
                {sizeConfig.printers.length === 0 ? (
                  <div className="text-center py-3 flex-1 flex flex-col justify-center">
                    <p className="font-medium text-xs text-gray-400 dark:text-gray-500">No printer assigned</p>
                  </div>
                ) : (
                  <div className="space-y-1.5 flex-1">
                    {sizeConfig.printers.map((printerName) => {
                      const printer = printers.find(p => p.name === printerName);
                      const profile = getEffectivePrinterProfile(printerName, colorProfiles, printers);
                      const selectValue =
                        profile.colorRole === 'hybrid' && !profile.hybridConfirmed
                          ? 'confirm_needed'
                          : profile.colorRole === 'hybrid'
                            ? `hybrid:${profile.hybridMode}`
                            : profile.colorRole;

                      return (
                        <div
                          key={`${size}-${printerName}`} 
                          className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700"
                        >
                          <div className="flex items-center flex-1 min-w-0">
                            <div className={`w-2 h-2 rounded-full mr-2 flex-shrink-0 ${
                              printer?.isVirtual ? 'bg-purple-500' : printer?.status === 'Ready' ? 'bg-emerald-500' : 'bg-amber-500'
                            }`} />
                            <div className="flex-1 min-w-0">
                              <p className="font-medium text-gray-900 dark:text-white text-xs truncate" title={printerName}>
                                {printerName}
                              </p>
                              <p className="text-[10px] text-gray-500 dark:text-gray-400 truncate">
                                {printer?.isVirtual ? 'Virtual' : (printer?.status || 'Unknown')}
                                {printer?.default && ' · Default'}
                              </p>
                            </div>
                          </div>

                          {/* Color Role & Hybrid Auto Selector directly inside Paper Size card */}
                          <select
                            value={selectValue}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === 'bw') {
                                updatePrinterProfile(printerName, { colorRole: 'bw', hybridConfirmed: true });
                              } else if (val === 'color') {
                                updatePrinterProfile(printerName, { colorRole: 'color', hybridConfirmed: true });
                              } else if (val === 'hybrid:auto') {
                                updatePrinterProfile(printerName, { colorRole: 'hybrid', hybridMode: 'auto', hybridConfirmed: true });
                              } else if (val === 'hybrid:prefer_color') {
                                updatePrinterProfile(printerName, { colorRole: 'hybrid', hybridMode: 'prefer_color', hybridConfirmed: true });
                              } else if (val === 'hybrid:prefer_bw') {
                                updatePrinterProfile(printerName, { colorRole: 'hybrid', hybridMode: 'prefer_bw', hybridConfirmed: true });
                              }
                            }}
                            title="Set printer Color mode for this paper size"
                            className={`text-[11px] font-medium px-2 py-1 rounded-md border cursor-pointer shrink-0 focus:outline-none ${
                              profile.colorRole === 'color'
                                ? 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-900/30 dark:text-purple-300 dark:border-purple-800'
                                : profile.colorRole === 'hybrid'
                                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-900/30 dark:text-indigo-300 dark:border-indigo-800'
                                  : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-gray-700 dark:text-gray-200 dark:border-gray-600'
                            }`}
                          >
                            {selectValue === 'confirm_needed' && (
                              <option value="confirm_needed" disabled>Color (Confirm Hybrid?)</option>
                            )}
                            <option value="bw">B&amp;W Only</option>
                            <option value="color">Color Only</option>
                            <option value="hybrid:auto">Hybrid · Auto</option>
                            <option value="hybrid:prefer_color">Hybrid · Color 1st</option>
                            <option value="hybrid:prefer_bw">Hybrid · B&amp;W 1st</option>
                          </select>
                          
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemovePrinter(size as PaperSize, printerName);
                            }}
                            className="p-1 text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 rounded transition-colors flex-shrink-0"
                            title="Remove printer"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
                
                {/* Inline Add Printer */}
                <div className="mt-3 pt-3 border-t border-gray-200 dark:border-gray-700">
                  <select 
                    className="w-full text-xs bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded p-2 focus:outline-none focus:border-blue-500 text-gray-700 dark:text-gray-200 cursor-pointer"
                    value=""
                    onChange={(e) => {
                      if (e.target.value) {
                        const printerToAdd = e.target.value;
                        const newConfigs = [...configs];
                        let configIndex = newConfigs.findIndex(c => c.paperSize === size);
                        if (configIndex === -1) {
                          newConfigs.push({ paperSize: size as PaperSize, printers: [printerToAdd] });
                        } else {
                          if (!newConfigs[configIndex].printers.includes(printerToAdd)) {
                            newConfigs[configIndex] = {
                              ...newConfigs[configIndex],
                              printers: [...newConfigs[configIndex].printers, printerToAdd]
                            };
                          }
                        }
                        onConfigUpdate(newConfigs);
                        syncConfigsToDatabase(newConfigs);
                      }
                    }}
                  >
                    <option value="" disabled hidden>+ Assign Printer...</option>
                    {visiblePrinters.filter(p => !sizeConfig.printers.includes(p.name)).length === 0 ? (
                      <option disabled>No printers in this group</option>
                    ) : (
                      visiblePrinters.filter(p => !sizeConfig.printers.includes(p.name)).map(p => (
                        <option key={p.name} value={p.name}>{p.name}{p.isVirtual ? ' (Virtual)' : ''}</option>
                      ))
                    )}
                  </select>
                </div>
              </div>
                

              </div>
          );
        })}
      </div>

      {/* Sync Footnote */}
      <div className="bg-slate-50 dark:bg-gray-800/70 rounded-xl border border-gray-200 dark:border-gray-700 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600 dark:text-gray-300">
        <div className="flex items-center gap-2 font-medium">
          <CheckCircle className="h-4 w-4 text-emerald-500 shrink-0" />
          <span>Paper-size changes automatically sync to your customer web app and printer routing.</span>
        </div>
        <span className="text-gray-400 dark:text-gray-500">Instant availability updates</span>
      </div>
    </div>
  );
};

export default PrinterConfig;