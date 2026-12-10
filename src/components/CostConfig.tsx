import React, { useState, useEffect } from 'react';
import { PaperSize, CostConfigItem, CostTier } from '../types';
import { Plus, Trash2, IndianRupee, Calculator, AlertTriangle, TrendingUp, Target, CheckCircle, Edit3, Save, X, RefreshCw } from 'lucide-react';
import { syncCostConfigs } from '../utils/supabase';
import { getStoredSession } from '../utils/sessionStorage';

interface CostConfigProps {
  customSizes: any[];
  costConfigs: CostConfigItem[];
  onCostConfigUpdate: (configs: CostConfigItem[]) => void;
}

const DEFAULT_PAPER_SIZES: PaperSize[] = ['A3', 'A4', 'A5', 'Letter', 'Legal', 'Executive'];

const CostConfig: React.FC<CostConfigProps> = ({ 
  customSizes, 
  costConfigs, 
  onCostConfigUpdate 
}) => {
  const [selectedSize, setSelectedSize] = useState<PaperSize>('A4');
  const [selectedColorMode, setSelectedColorMode] = useState<'Color' | 'BW'>('BW');
  const [selectedPrintType, setSelectedPrintType] = useState<'Single' | 'Double'>('Single');
  const [newTier, setNewTier] = useState({
    minQuantity: 1,
    maxQuantity: 10,
    pricePerPage: 1.0,
    name: ''
  });
  const [basePricePerPage, setBasePricePerPage] = useState(1.0);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [editingTier, setEditingTier] = useState<string | null>(null);
  const [editingTierData, setEditingTierData] = useState<any>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  const customSizeKeys = customSizes.map((s: any) => typeof s === 'string' ? s : (s.key || s.name));
  const allPaperSizes = [...DEFAULT_PAPER_SIZES, ...customSizeKeys];

  useEffect(() => {
    // Save configs to localStorage for persistence
    localStorage.setItem('cost-configs', JSON.stringify(costConfigs));
  }, [costConfigs]);

  const getConfigForSelection = () => {
    return costConfigs.find(c => 
      c.paperSize === selectedSize && 
      c.colorMode === selectedColorMode && 
      c.printType === selectedPrintType
    );
  };

  // 🔥 ENHANCED: Better sync with detailed logging
  const syncConfigsToDatabase = async (updatedConfigs: CostConfigItem[]) => {
    setIsSyncing(true);
    try {
      const shopId = localStorage.getItem('shop-id');
      const storedSession = await getStoredSession();
      let legacyUser: any = {};
      try {
        legacyUser = JSON.parse(localStorage.getItem('user-session') || '{}');
      } catch {}
      const userId = storedSession?.user?.id || legacyUser.id;
      
      if (shopId && userId) {
        console.log('🔄 Syncing cost configs to database...', {
          shopId,
          configCount: updatedConfigs.length,
          configs: updatedConfigs
        });
        
        const result = await syncCostConfigs(shopId, updatedConfigs);
        
        if (result.success) {
          console.log('✅ Cost configs synced to database successfully!');
          
          // 🔥 NEW: Show success notification
          const event = new CustomEvent('show-notification', {
            detail: {
              type: 'success',
              message: `Cost configurations synced! ${updatedConfigs.length} configs updated.`
            }
          });
          window.dispatchEvent(event);
        } else {
          console.warn('⚠️ Failed to sync cost configs:', result.error);
          
          // Show error notification
          const event = new CustomEvent('show-notification', {
            detail: {
              type: 'error',
              message: 'Failed to sync cost configurations. Please try again.'
            }
          });
          window.dispatchEvent(event);
        }
      } else {
        console.warn('⚠️ Missing shop ID or user session for sync');
      }
    } catch (error) {
      console.error('❌ Error syncing cost configs:', error);
      
      // Show error notification
      const event = new CustomEvent('show-notification', {
        detail: {
          type: 'error',
          message: 'Error syncing configurations. Check your connection.'
        }
      });
      window.dispatchEvent(event);
    } finally {
      setIsSyncing(false);
    }
  };

  const validateTier = (tier: typeof newTier): string[] => {
    const errors: string[] = [];
    
    if (!tier.name.trim()) {
      errors.push('Tier name is required');
    }
    
    if (tier.minQuantity <= 0) {
      errors.push('Minimum quantity must be greater than 0');
    }
    
    if (tier.maxQuantity !== null && tier.maxQuantity <= 0) {
      errors.push('Maximum quantity must be greater than 0');
    }
    
    if (tier.maxQuantity !== null && tier.maxQuantity < tier.minQuantity) {
      errors.push('Maximum quantity cannot be less than minimum quantity');
    }
    
    if (tier.pricePerPage <= 0) {
      errors.push('Price per page must be greater than 0');
    }
    
    const config = getConfigForSelection();
    if (config) {
      const overlapping = config.tiers.some(existingTier => {
        if (editingTier && existingTier.id === editingTier) return false;
        
        const newMin = tier.minQuantity;
        const newMax = tier.maxQuantity || Infinity;
        const existingMin = existingTier.minQuantity;
        const existingMax = existingTier.maxQuantity || Infinity;
        
        return (newMin <= existingMax && newMax >= existingMin);
      });
      
      if (overlapping) {
        errors.push('Quantity range overlaps with existing tier');
      }
    }
    
    return errors;
  };

  const selectCombination = (size: PaperSize, colorMode: 'Color' | 'BW', printType: 'Single' | 'Double') => {
    setSelectedSize(size);
    setSelectedColorMode(colorMode);
    setSelectedPrintType(printType);
    setValidationErrors([]);
    setEditingTier(null);
    setEditingTierData(null);

    const existingConfig = costConfigs.find(c =>
      c.paperSize === size &&
      c.colorMode === colorMode &&
      c.printType === printType
    );

    if (existingConfig) {
      setBasePricePerPage(existingConfig.basePricePerPage);
    }
  };

  const handleSetConfigForSize = (size: PaperSize, colorMode: 'Color' | 'BW', printType: 'Single' | 'Double') => {
    selectCombination(size, colorMode, printType);
  };

  const handleAddOrUpdateConfig = async () => {
    const existingConfigIndex = costConfigs.findIndex(c => 
      c.paperSize === selectedSize && 
      c.colorMode === selectedColorMode && 
      c.printType === selectedPrintType
    );

    const newConfig: CostConfigItem = {
      paperSize: selectedSize,
      colorMode: selectedColorMode,
      printType: selectedPrintType,
      basePricePerPage: basePricePerPage,
      tiers: []
    };

    let updatedConfigs = [...costConfigs];
    if (existingConfigIndex >= 0) {
      updatedConfigs[existingConfigIndex] = { ...updatedConfigs[existingConfigIndex], basePricePerPage };
    } else {
      updatedConfigs.push(newConfig);
    }

    onCostConfigUpdate(updatedConfigs);
    
    // 🔥 ENHANCED: Immediate sync with better error handling
    await syncConfigsToDatabase(updatedConfigs);
  };

  const handleAddTier = async () => {
    const errors = validateTier(newTier);
    
    if (errors.length > 0) {
      setValidationErrors(errors);
      return;
    }
    
    setValidationErrors([]);

    const tierWithId: CostTier = {
      id: Date.now().toString(),
      minQuantity: newTier.minQuantity,
      maxQuantity: newTier.maxQuantity || null,
      pricePerPage: newTier.pricePerPage,
      name: newTier.name
    };

    const config = getConfigForSelection();
    const updatedConfigs: CostConfigItem[] = config
      ? costConfigs.map(c => {
          if (c.paperSize === selectedSize &&
              c.colorMode === selectedColorMode &&
              c.printType === selectedPrintType) {
            return {
              ...c,
              tiers: [...c.tiers, tierWithId].sort((a, b) => a.minQuantity - b.minQuantity)
            };
          }
          return c;
        })
      : [
          ...costConfigs,
          {
            paperSize: selectedSize,
            colorMode: selectedColorMode,
            printType: selectedPrintType,
            basePricePerPage,
            tiers: [tierWithId]
          }
        ];

    onCostConfigUpdate(updatedConfigs);
    setNewTier({ minQuantity: 1, maxQuantity: 10, pricePerPage: 1.0, name: '' });
    
    // Immediate sync
    await syncConfigsToDatabase(updatedConfigs);
  };

  const handleEditTier = (tier: CostTier) => {
    setEditingTier(tier.id);
    setEditingTierData({
      name: tier.name,
      minQuantity: tier.minQuantity,
      maxQuantity: tier.maxQuantity,
      pricePerPage: tier.pricePerPage
    });
    setValidationErrors([]);
  };

  const handleSaveEditTier = async () => {
    if (!editingTier || !editingTierData) return;

    const errors = validateTier(editingTierData);
    
    if (errors.length > 0) {
      setValidationErrors(errors);
      return;
    }
    
    setValidationErrors([]);

    const updatedConfigs = costConfigs.map(c => {
      if (c.paperSize === selectedSize && 
          c.colorMode === selectedColorMode && 
          c.printType === selectedPrintType) {
        return {
          ...c,
          tiers: c.tiers.map(t => 
            t.id === editingTier 
              ? { ...t, ...editingTierData }
              : t
          ).sort((a, b) => a.minQuantity - b.minQuantity)
        };
      }
      return c;
    });

    onCostConfigUpdate(updatedConfigs);
    setEditingTier(null);
    setEditingTierData(null);
    
    // 🔥 ENHANCED: Immediate sync
    await syncConfigsToDatabase(updatedConfigs);
  };

  const handleCancelEdit = () => {
    setEditingTier(null);
    setEditingTierData(null);
    setValidationErrors([]);
  };

  const handleRemoveTier = async (tierId: string) => {
    const updatedConfigs = costConfigs.map(c => {
      if (c.paperSize === selectedSize && 
          c.colorMode === selectedColorMode && 
          c.printType === selectedPrintType) {
        return {
          ...c,
          tiers: c.tiers.filter(t => t.id !== tierId)
        };
      }
      return c;
    });

    onCostConfigUpdate(updatedConfigs);
    
    // 🔥 ENHANCED: Immediate sync
    await syncConfigsToDatabase(updatedConfigs);
  };

  const handleRemoveConfig = async (size: PaperSize, colorMode: 'Color' | 'BW', printType: 'Single' | 'Double') => {
    const updatedConfigs = costConfigs.filter(c => 
      !(c.paperSize === size && c.colorMode === colorMode && c.printType === printType)
    );
    onCostConfigUpdate(updatedConfigs);
    
    // 🔥 ENHANCED: Immediate sync
    await syncConfigsToDatabase(updatedConfigs);
  };

  // 🔥 NEW: Force sync all cost configs
  const handleForceSyncConfigs = async () => {
    setIsSyncing(true);
    try {
      const shopId = localStorage.getItem('shop-id');
      if (!shopId) {
        console.warn('No shop ID found for sync');
        window.dispatchEvent(new CustomEvent('show-notification', {
          detail: {
            type: 'warning',
            message: 'Shop profile not loaded yet. Try syncing again shortly.'
          }
        }));
        return;
      }
      
      console.log('🔄 Force syncing all cost configs...');
      const result = await syncCostConfigs(shopId, costConfigs);
      
      if (result.success) {
        console.log('✅ All cost configs synced successfully!');
        window.dispatchEvent(new CustomEvent('show-notification', {
          detail: {
            type: 'success',
            message: `All cost configurations synced! ${costConfigs.length} configs updated.`
          }
        }));
      } else {
        console.warn('⚠️ Failed to sync cost configs:', result.error);
        window.dispatchEvent(new CustomEvent('show-notification', {
          detail: {
            type: 'error',
            message: `Failed to sync pricing: ${result.error || 'Please try again.'}`
          }
        }));
      }
    } catch (error) {
      console.error('❌ Error syncing cost configs:', error);
      window.dispatchEvent(new CustomEvent('show-notification', {
        detail: {
          type: 'error',
          message: 'Error syncing pricing configurations.'
        }
      }));
    } finally {
      setIsSyncing(false);
    }
  };

  const currentConfig = getConfigForSelection();

  return (
    <div className="space-y-5">
      {/* Slim Action Toolbar */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3">
          <div>
            <h2 className="text-base font-semibold text-gray-900 dark:text-white">Per-Page Pricing & Tiers</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Set base ₹ rates by paper size, color, and side, plus bulk quantity discounts
            </p>
          </div>
          {isSyncing && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300">
              <span className="w-3 h-3 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
              Syncing…
            </span>
          )}
        </div>
        {!isSyncing && costConfigs.length > 0 && (
          <button
            onClick={handleForceSyncConfigs}
            className="btn-secondary text-sm py-2 px-3.5 shrink-0"
          >
            <RefreshCw className="h-4 w-4 mr-1.5" />
            Sync All Pricing
          </button>
        )}
      </div>

      {/* Selection Controls */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5 shadow-sm">
        <h3 className="text-base font-semibold text-gray-900 dark:text-white mb-4 flex items-center">
          <Target className="h-4 w-4 mr-2 text-blue-600 dark:text-blue-400" />
          Pricing Setup
        </h3>
        
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-5">
          <div className="form-group">
            <label className="form-label">Paper Size</label>
            <select
              value={selectedSize}
              onChange={(e) => selectCombination(e.target.value as PaperSize, selectedColorMode, selectedPrintType)}
              className="input cursor-pointer"
            >
              {allPaperSizes.map(size => (
                <option key={size} value={size}>{size}</option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label className="form-label">Color Mode</label>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-gray-100 dark:bg-gray-700/70 border border-gray-200 dark:border-gray-600">
              {([
                { id: 'BW', label: 'B & W' },
                { id: 'Color', label: 'Color' }
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => selectCombination(selectedSize, opt.id, selectedPrintType)}
                  className={`py-2 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    selectedColorMode === opt.id
                      ? 'bg-white dark:bg-gray-800 text-blue-600 dark:text-blue-400 shadow-sm'
                      : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Print Sides</label>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-gray-100 dark:bg-gray-700/70 border border-gray-200 dark:border-gray-600">
              {([
                { id: 'Single', label: 'Single Side' },
                { id: 'Double', label: 'Double Side' }
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => selectCombination(selectedSize, selectedColorMode, opt.id)}
                  className={`py-2 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    selectedPrintType === opt.id
                      ? 'bg-white dark:bg-gray-800 text-blue-600 dark:text-blue-400 shadow-sm'
                      : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-3">
            <div className="form-group">
              <label className="form-label">Base Price per Page (₹)</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-500 font-semibold">₹</span>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={basePricePerPage}
                  onChange={(e) => setBasePricePerPage(parseFloat(e.target.value) || 0)}
                  className="input pl-8 cursor-visible"
                  placeholder="1.00"
                />
              </div>
              <p className="form-help">Default price when no bulk tiers apply</p>
            </div>
          </div>

          <div className="flex items-end">
            <button
              onClick={handleAddOrUpdateConfig}
              disabled={isSyncing}
              className="w-full btn-primary py-2.5 disabled:opacity-50"
            >
              <Save className="h-4 w-4 mr-2" />
              {currentConfig ? 'Update Base Price' : 'Set Base Price'}
            </button>
          </div>
        </div>
      </div>

      {/* Current Configuration Display */}
      {currentConfig && (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5 shadow-sm">
          <div className="flex flex-col lg:flex-row lg:justify-between lg:items-center mb-6 gap-4">
            <div>
              <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center">
                <TrendingUp className="h-5 w-5 mr-2" />
                {selectedSize} - {selectedColorMode} - {selectedPrintType}
              </h3>
              <p className="text-gray-600 dark:text-gray-400 mt-1">
                Base Price: <span className="font-bold text-blue-600 dark:text-blue-400">₹{currentConfig.basePricePerPage.toFixed(2)}</span> per page
              </p>
            </div>
            <button
              onClick={() => handleRemoveConfig(selectedSize, selectedColorMode, selectedPrintType)}
              disabled={isSyncing}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 px-3 py-2 rounded-lg transition-colors disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remove Plan
            </button>
          </div>

          {/* Bulk Pricing Tiers */}
          <div className="space-y-4">
            <h4 className="font-semibold text-sm text-gray-900 dark:text-white flex items-center">
              <Calculator className="h-4 w-4 mr-2 text-blue-600 dark:text-blue-400" />
              Bulk Pricing Tiers
            </h4>
            
            {currentConfig.tiers.length > 0 ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                {currentConfig.tiers.map((tier) => (
                  <div key={tier.id} className="bg-white dark:bg-gray-800/80 rounded-xl border border-gray-200 dark:border-gray-700 hover:border-blue-300 dark:hover:border-blue-600 p-4 transition-colors">
                    {editingTier === tier.id ? (
                      <div className="space-y-3" onClick={(e) => e.stopPropagation()}>
                        <div className="form-group">
                          <label className="form-label">Tier Name</label>
                          <input
                            type="text"
                            value={editingTierData?.name || ''}
                            onChange={(e) => setEditingTierData(prev => ({ ...prev, name: e.target.value }))}
                            className="input cursor-visible"
                            onClick={(e) => e.stopPropagation()}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div className="form-group">
                            <label className="form-label">Min Quantity</label>
                            <input
                              type="number"
                              min="1"
                              value={editingTierData?.minQuantity || 1}
                              onChange={(e) => setEditingTierData(prev => ({ ...prev, minQuantity: parseInt(e.target.value) || 1 }))}
                              className="input cursor-visible"
                              onClick={(e) => e.stopPropagation()}
                            />
                          </div>
                          <div className="form-group">
                            <label className="form-label">Max Quantity</label>
                            <input
                              type="number"
                              value={editingTierData?.maxQuantity || ''}
                              onChange={(e) => setEditingTierData(prev => ({ ...prev, maxQuantity: e.target.value ? parseInt(e.target.value) : null }))}
                              className="input cursor-visible"
                              placeholder="Unlimited"
                              onClick={(e) => e.stopPropagation()}
                            />
                          </div>
                        </div>
                        <div className="form-group">
                          <label className="form-label">Price per Page (₹)</label>
                          <input
                            type="number"
                            step="0.1"
                            min="0.1"
                            value={editingTierData?.pricePerPage || 0}
                            onChange={(e) => setEditingTierData(prev => ({ ...prev, pricePerPage: parseFloat(e.target.value) || 0 }))}
                            className="input cursor-visible"
                            onClick={(e) => e.stopPropagation()}
                          />
                        </div>
                        <div className="flex gap-2">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSaveEditTier();
                            }}
                            disabled={isSyncing}
                            className="btn-primary flex-1 disabled:opacity-50"
                          >
                            <Save className="h-3 w-3 mr-2" />
                            Save
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCancelEdit();
                            }}
                            className="btn-secondary flex-1"
                          >
                            <X className="h-3 w-3 mr-2" />
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="cursor-pointer" onClick={() => handleEditTier(tier)}>
                        <div className="flex justify-between items-start gap-2 mb-3">
                          <div className="min-w-0 flex-1">
                            <h5 className="font-semibold text-sm text-gray-900 dark:text-white truncate">{tier.name}</h5>
                            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                              {tier.minQuantity} – {tier.maxQuantity || '∞'} pages
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleEditTier(tier);
                              }}
                              className="p-1.5 text-gray-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-lg transition-colors"
                              title="Edit tier"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRemoveTier(tier.id);
                              }}
                              disabled={isSyncing}
                              className="p-1.5 text-gray-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg transition-colors disabled:opacity-50"
                              title="Delete tier"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                        
                        <div className="bg-slate-50 dark:bg-gray-900/50 border border-gray-100 dark:border-gray-700 rounded-lg px-3 py-2.5 flex items-center justify-between">
                          <div>
                            <span className="text-base font-bold text-gray-900 dark:text-white tabular-nums">₹{tier.pricePerPage.toFixed(2)}</span>
                            <span className="text-xs text-gray-500 dark:text-gray-400 ml-1">/ page</span>
                          </div>
                          {currentConfig.basePricePerPage > tier.pricePerPage && (
                            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
                              Save ₹{(currentConfig.basePricePerPage - tier.pricePerPage).toFixed(2)}/p
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-8 bg-gray-50 dark:bg-gray-700 rounded-lg">
                <Calculator className="h-12 w-12 text-gray-400 mx-auto mb-3" />
                <p className="text-gray-500 dark:text-gray-400 font-medium">No bulk pricing tiers configured</p>
                <p className="text-gray-400 dark:text-gray-500 text-sm">Add tiers below to offer volume discounts</p>
              </div>
            )}

            {/* Validation Errors */}
            {validationErrors.length > 0 && (
              <div className="alert-error animate-scale-in">
                <AlertTriangle className="h-4 w-4 mr-2" />
                <div>
                  <strong>Please fix the following errors:</strong>
                  <ul className="list-disc list-inside mt-2 space-y-1">
                    {validationErrors.map((error, index) => (
                      <li key={index}>{error}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {/* Add New Tier Form */}
            <div className="bg-slate-50/80 dark:bg-gray-900/40 rounded-xl border border-gray-200 dark:border-gray-700 p-5">
              <h5 className="font-semibold text-sm text-gray-900 dark:text-white mb-4 flex items-center">
                <Plus className="h-4 w-4 mr-2 text-blue-600 dark:text-blue-400" />
                Add New Bulk Pricing Tier
              </h5>
              
              <div className="space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="form-group">
                    <label className="form-label">Tier Name</label>
                    <input
                      type="text"
                      placeholder="e.g., Small Bulk, Large Order"
                      value={newTier.name}
                      onChange={(e) => setNewTier({ ...newTier, name: e.target.value })}
                      className="input cursor-visible"
                      autoComplete="off"
                      spellCheck="false"
                    />
                  </div>
                  
                  <div className="form-group">
                    <label className="form-label">Price per Page (₹)</label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-500 font-semibold">₹</span>
                      <input
                        type="number"
                        step="0.1"
                        min="0.1"
                        placeholder="0.50"
                        value={newTier.pricePerPage}
                        onChange={(e) => setNewTier({ ...newTier, pricePerPage: parseFloat(e.target.value) || 0 })}
                        className="input pl-8 cursor-visible"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  <div className="form-group">
                    <label className="form-label">Min Quantity</label>
                    <input
                      type="number"
                      min="1"
                      placeholder="1"
                      value={newTier.minQuantity}
                      onChange={(e) => setNewTier({ ...newTier, minQuantity: parseInt(e.target.value) || 1 })}
                      className="input cursor-visible"
                    />
                  </div>
                  
                  <div className="form-group">
                    <label className="form-label">Max Quantity (optional)</label>
                    <input
                      type="number"
                      min={newTier.minQuantity}
                      placeholder="Leave empty for unlimited"
                      value={newTier.maxQuantity || ''}
                      onChange={(e) => setNewTier({ ...newTier, maxQuantity: e.target.value ? parseInt(e.target.value) : null })}
                      className="input cursor-visible"
                    />
                  </div>
                  
                  <div className="flex items-end">
                    <button
                      onClick={handleAddTier}
                      disabled={!newTier.name.trim() || isSyncing}
                      className="w-full btn-primary py-2.5 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Plus className="h-4 w-4 mr-2" />
                      Add Tier
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* All Configurations Overview */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5 shadow-sm">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-base font-semibold text-gray-900 dark:text-white">Saved Price Plans</h3>
          
          {costConfigs.length > 0 && (
            <button
              onClick={handleForceSyncConfigs}
              disabled={isSyncing}
              className="btn-secondary text-sm py-2 px-3.5 disabled:opacity-50"
            >
              {isSyncing ? (
                <div className="flex items-center">
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin mr-2"></div>
                  Syncing...
                </div>
              ) : (
                <div className="flex items-center">
                  <RefreshCw className="h-4 w-4 mr-2" />
                  Force Sync All Pricing
                </div>
              )}
            </button>
          )}
        </div>
        
        {costConfigs.length > 0 ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
            {costConfigs.map((config) => (
              <div 
                key={`${config.paperSize}-${config.colorMode}-${config.printType}`} 
                className={`rounded-xl p-4 cursor-pointer transition-colors border ${
                  selectedSize === config.paperSize && selectedColorMode === config.colorMode && selectedPrintType === config.printType
                    ? 'border-blue-400 dark:border-blue-500 bg-blue-50/40 dark:bg-blue-950/20'
                    : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/70 hover:border-blue-300 dark:hover:border-blue-600'
                }`}
                onClick={() => handleSetConfigForSize(config.paperSize, config.colorMode, config.printType)}
              >
                <div className="flex justify-between items-start mb-3">
                  <div className="flex items-center min-w-0 flex-1">
                    <div className="w-9 h-9 bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg flex items-center justify-center mr-3 shrink-0" title={config.paperSize}>
                      <span className="text-blue-700 dark:text-blue-300 font-bold text-xs">
                        {config.paperSize.length > 4 ? config.paperSize.slice(0, 4) : config.paperSize}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-bold text-gray-900 dark:text-white truncate" title={config.paperSize}>{config.paperSize}</h4>
                      <p className="text-xs text-gray-600 dark:text-gray-400">{config.colorMode} • {config.printType}</p>
                    </div>
                  </div>
                  
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRemoveConfig(config.paperSize, config.colorMode, config.printType);
                    }}
                    disabled={isSyncing}
                    className="p-1 text-red-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-900/30 rounded transition-all duration-200 disabled:opacity-50"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
                
                <div className="space-y-2">
                  <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-3">
                    <div className="flex justify-between items-center">
                      <span className="text-gray-600 dark:text-gray-400 text-sm">Base Price:</span>
                      <span className="font-bold text-blue-600 dark:text-blue-400">₹{config.basePricePerPage.toFixed(2)}/page</span>
                    </div>
                  </div>
                  
                  {config.tiers.length > 0 && (
                    <div className="bg-blue-50 dark:bg-blue-900/30 rounded-lg p-3">
                      <div className="flex justify-between items-center">
                        <span className="text-blue-600 dark:text-blue-400 text-sm">Bulk Tiers:</span>
                        <span className="font-bold text-blue-600 dark:text-blue-400">{config.tiers.length} tier{config.tiers.length > 1 ? 's' : ''}</span>
                      </div>
                    </div>
                  )}
                </div>
                
                <div className="mt-3 text-center">
                  <span className="text-xs text-blue-600 dark:text-blue-400 font-medium">Click to configure</span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-12">
            <IndianRupee className="h-16 w-16 text-gray-400 mx-auto mb-4" />
            <h4 className="text-lg font-bold text-gray-500 dark:text-gray-400 mb-3">No cost configurations set up yet</h4>
            <p className="text-gray-400 dark:text-gray-500 mb-6">Select a paper size, color mode, and print type above to get started</p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 max-w-lg mx-auto">
              <div className="p-3 bg-blue-50 dark:bg-blue-900/30 rounded-lg">
                <Target className="h-6 w-6 text-blue-600 mx-auto mb-2" />
                <p className="text-xs font-medium text-blue-800 dark:text-blue-300">Set Base Prices</p>
              </div>
              <div className="p-3 bg-blue-50 dark:bg-blue-900/30 rounded-lg">
                <TrendingUp className="h-6 w-6 text-blue-600 mx-auto mb-2" />
                <p className="text-xs font-medium text-blue-800 dark:text-blue-300">Add Bulk Tiers</p>
              </div>
              <div className="p-3 bg-blue-50 dark:bg-blue-900/30 rounded-lg">
                <Calculator className="h-6 w-6 text-blue-600 mx-auto mb-2" />
                <p className="text-xs font-medium text-blue-800 dark:text-blue-300">Preview Costs</p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Sync Status Footnote */}
      <div className="bg-slate-50 dark:bg-gray-800/70 rounded-xl border border-gray-200 dark:border-gray-700 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600 dark:text-gray-300">
        <div className="flex items-center gap-2 font-medium">
          <CheckCircle className="h-4 w-4 text-emerald-500 shrink-0" />
          <span>Rates & bulk discounts sync directly to your web shop and WhatsApp order quotes.</span>
        </div>
        <span className="text-gray-400 dark:text-gray-500">Live rate calculation</span>
      </div>
    </div>
  );
};

export default CostConfig;