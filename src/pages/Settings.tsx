import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Settings as SettingsIcon, User, Building, CreditCard, QrCode, Shield, Database, CheckCircle, AlertTriangle, RefreshCw, Save, Eye, EyeOff, Copy, ExternalLink, Clock, MapPin, Link2, FileText, Info, ArrowRight, Scale, ShieldCheck, HelpCircle, Lock, Download, SlidersHorizontal } from 'lucide-react';
import QRUploader from '../components/QRUploader';
import DownloadManager from '../components/DownloadManager';
import { loadUniversalMargin, saveUniversalMargin, type MarginSetting } from '../utils/printPreferences';
import { loadPrintOrderIdSetting, savePrintOrderIdSetting } from '../utils/orderIdentification';
// REMOVED: Web App settings tab and client cloud-disconnect / endpoint override code removed because shop owners do not need it and it risks letting them remove themselves from the cloud.
import { testConnection, syncShopInfoToDatabase, syncPaymentInfo, syncBusinessDetails, syncShopTiming, fetchShopSettingsFromDatabase } from '../utils/supabase';
import { DEFAULT_SHOP_TIMING, type ShopTiming } from '../utils/defaultShopHours';
import {
  generateGoogleMapsLinkFromAddress,
  extractAddressFromMapsLink as extractAddressFromLink,
  extractCoordinatesFromMapsLink as extractCoordsFromLink,
  detectCurrentLocationFull,
  getExpandUrlFn,
} from '../utils/locationHelpers';

interface SettingsProps {
  currentUser?: any;
  jobs?: any[];
}

interface ShopInfo {
  name: string;
  address: string;
  phone: string;
  email: string;
  googleMapsLink: string;
  latitude: string;
  longitude: string;
  /** Shop web QR image URL from database (Settings → QR), used on print slip */
  qr_code_url?: string;
}

interface PaymentInfo {
  upiId: string;
  bankName: string;
  accountNumber: string;
  ifscCode: string;
  accountHolderName: string;
  qrCodeImage: string;
}

interface BusinessDetails {
  businessType: string;
  gstNumber: string;
  panNumber: string;
  registrationNumber: string;
  ownerName: string;
  establishedYear: string;
}

const Settings: React.FC<SettingsProps> = ({ currentUser, jobs = [] }) => {
  const [activeTab, setActiveTab] = useState<'profile' | 'shop' | 'timing' | 'payment' | 'business' | 'qr' | 'preferences' | 'legal'>('profile');
  const [universalMargin, setUniversalMargin] = useState<MarginSetting>(() => loadUniversalMargin());
  const [printOrderIdOnPaper, setPrintOrderIdOnPaper] = useState<boolean>(() => loadPrintOrderIdSetting());
  const [showDownloadManager, setShowDownloadManager] = useState(false);
  const [shopInfo, setShopInfo] = useState<ShopInfo>({
    name: '',
    address: '',
    phone: '',
    email: '',
    googleMapsLink: '',
    latitude: '',
    longitude: ''
  });
  
  const [paymentInfo, setPaymentInfo] = useState<PaymentInfo>({
    upiId: '',
    bankName: '',
    accountNumber: '',
    ifscCode: '',
    accountHolderName: '',
    qrCodeImage: ''
  });
  
  const [businessDetails, setBusinessDetails] = useState<BusinessDetails>({
    businessType: '',
    gstNumber: '',
    panNumber: '',
    registrationNumber: '',
    ownerName: '',
    establishedYear: ''
  });

  const [shopTiming, setShopTiming] = useState<ShopTiming>(DEFAULT_SHOP_TIMING);

  const [isSaving, setIsSaving] = useState(false);
  const [isExtractingAddress, setIsExtractingAddress] = useState(false);
  const [isExtractingCoords, setIsExtractingCoords] = useState(false);
  const [isDetectingLocation, setIsDetectingLocation] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<{
    isConnected: boolean;
    testing: boolean;
    error: string | null;
  }>({
    isConnected: false,
    testing: false,
    error: null
  });
  const [showSensitiveData, setShowSensitiveData] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    // Ensure legacy endpoint override config is never active on customer devices
    try { localStorage.removeItem('webapp-config'); } catch {}
    void loadSettings();
    testSupabaseConnection();
  }, []);

  const loadSettings = async () => {
    const emptyShopInfo: ShopInfo = {
      name: '',
      address: '',
      phone: '',
      email: '',
      googleMapsLink: '',
      latitude: '',
      longitude: '',
    };

    let mergedShopInfo = { ...emptyShopInfo };
    let mergedBusinessDetails = { ...businessDetails };
    let mergedShopTiming = { ...shopTiming };

    const parseJson = <T,>(raw: string | null): Partial<T> | null => {
      if (!raw) return null;
      try {
        return JSON.parse(raw) as Partial<T>;
      } catch {
        return null;
      }
    };

    const savedShopInfo = parseJson<ShopInfo>(localStorage.getItem('shop-info'));
    if (savedShopInfo) {
      mergedShopInfo = { ...mergedShopInfo, ...savedShopInfo };
    }

    const savedBusinessDetails = parseJson<BusinessDetails>(localStorage.getItem('business-details'));
    if (savedBusinessDetails) {
      mergedBusinessDetails = { ...mergedBusinessDetails, ...savedBusinessDetails };
    }

    const savedShopTiming = parseJson<ShopTiming>(localStorage.getItem('shop-timing'));
    if (savedShopTiming) {
      mergedShopTiming = { ...mergedShopTiming, ...savedShopTiming };
    }

    const savedPaymentInfo = parseJson<PaymentInfo>(localStorage.getItem('payment-info'));
    let mergedPaymentInfo = savedPaymentInfo ? { ...paymentInfo, ...savedPaymentInfo } : { ...paymentInfo };

    const shopId = localStorage.getItem('shop-id');
    if (shopId) {
      const dbResult = await fetchShopSettingsFromDatabase(shopId);
      if (dbResult.success) {
        mergedShopInfo = { ...mergedShopInfo, ...dbResult.shopInfo };
        mergedBusinessDetails = { ...mergedBusinessDetails, ...dbResult.businessDetails };
        mergedShopTiming = dbResult.shopTiming;
        if (dbResult.paymentInfo) {
          mergedPaymentInfo = { ...mergedPaymentInfo, ...dbResult.paymentInfo };
          localStorage.setItem('payment-info', JSON.stringify(mergedPaymentInfo));
        }

        localStorage.setItem('shop-info', JSON.stringify(mergedShopInfo));
        localStorage.setItem('business-details', JSON.stringify(mergedBusinessDetails));
        localStorage.setItem('shop-timing', JSON.stringify(mergedShopTiming));
      }
    }

    setShopInfo(mergedShopInfo);
    setBusinessDetails(mergedBusinessDetails);
    setShopTiming(mergedShopTiming);
    setPaymentInfo(mergedPaymentInfo);
  };

  const testSupabaseConnection = async () => {
    setConnectionStatus(prev => ({ ...prev, testing: true, error: null }));
    
    try {
      console.log('🔍 Testing Supabase connection...');
      const result = await testConnection();
      
      if (result.success) {
        console.log('✅ Supabase connection successful!');
        setConnectionStatus({
          isConnected: true,
          testing: false,
          error: null
        });
        
        // Show success notification
        const event = new CustomEvent('show-notification', {
          detail: {
            type: 'success',
            message: 'Successfully connected to Supabase database!'
          }
        });
        window.dispatchEvent(event);
      } else {
        console.error('❌ Supabase connection failed:', result.error);
        setConnectionStatus({
          isConnected: false,
          testing: false,
          error: result.error || 'Connection failed'
        });
      }
    } catch (error) {
      console.error('❌ Connection test error:', error);
      setConnectionStatus({
        isConnected: false,
        testing: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  };

  const saveShopInfo = async () => {
    setIsSaving(true);
    try {
      localStorage.setItem('shop-info', JSON.stringify(shopInfo));
      
      const shopId = localStorage.getItem('shop-id');
      if (shopId) {
        const result = await syncShopInfoToDatabase(shopId, shopInfo, currentUser?.id);
        if (result.success) {
          setConnectionStatus(prev => ({ ...prev, isConnected: true, error: null }));
        } else {
          notify('warning', 'Shop info saved locally, but cloud sync failed.');
          return;
        }
      }
      
      notify('success', 'Shop information saved successfully!');
    } catch (error) {
      console.error('Error saving shop info:', error);
      notify('error', 'Failed to save shop information.');
    } finally {
      setIsSaving(false);
    }
  };

  const savePaymentInfo = async () => {
    setIsSaving(true);
    try {
      localStorage.setItem('payment-info', JSON.stringify(paymentInfo));
      
      const shopId = localStorage.getItem('shop-id');
      if (shopId) {
        const result = await syncPaymentInfo(shopId, paymentInfo);
        if (result.success) {
          setConnectionStatus(prev => ({ ...prev, isConnected: true, error: null }));
        } else {
          notify('warning', 'Payment info saved locally, but cloud sync failed.');
          return;
        }
      }
      
      notify('success', 'Payment information saved successfully!');
    } catch (error) {
      console.error('Error saving payment info:', error);
      notify('error', 'Failed to save payment information.');
    } finally {
      setIsSaving(false);
    }
  };

  const saveBusinessDetails = async () => {
    setIsSaving(true);
    try {
      localStorage.setItem('business-details', JSON.stringify(businessDetails));
      
      const shopId = localStorage.getItem('shop-id');
      if (shopId) {
        const result = await syncBusinessDetails(shopId, businessDetails);
        if (result.success) {
          setConnectionStatus(prev => ({ ...prev, isConnected: true, error: null }));
        } else {
          notify('warning', 'Business details saved locally, but cloud sync failed.');
          return;
        }
      }
      
      notify('success', 'Business details saved successfully!');
    } catch (error) {
      console.error('Error saving business details:', error);
      notify('error', 'Failed to save business details.');
    } finally {
      setIsSaving(false);
    }
  };

  const copyToClipboard = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(null), 2000);
    } catch (error) {
      console.error('Failed to copy:', error);
    }
  };

  const expandUrl = getExpandUrlFn();

  const notify = (type: 'success' | 'error' | 'warning' | 'info', message: string) => {
    window.dispatchEvent(new CustomEvent('show-notification', { detail: { type, message } }));
  };

  const generateGoogleMapsLink = () => {
    if (!shopInfo.address) {
      notify('warning', 'Please enter an address first.');
      return;
    }
    const mapsLink = generateGoogleMapsLinkFromAddress(shopInfo.address);
    setShopInfo(prev => ({ ...prev, googleMapsLink: mapsLink }));
    notify('success', 'Google Maps link generated from address!');
  };

  const extractAddressFromMapsLink = async () => {
    if (!shopInfo.googleMapsLink) {
      notify('warning', 'Please enter a Google Maps link first.');
      return;
    }
    setIsExtractingAddress(true);
    try {
      const address = await extractAddressFromLink(shopInfo.googleMapsLink, expandUrl);
      setShopInfo(prev => ({ ...prev, address }));
      notify('success', 'Address extracted successfully!');
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Invalid Google Maps link format');
    } finally {
      setIsExtractingAddress(false);
    }
  };

  const extractCoordinatesFromMapsLink = async () => {
    if (!shopInfo.googleMapsLink) {
      notify('warning', 'Please enter a Google Maps link first.');
      return;
    }
    setIsExtractingCoords(true);
    try {
      const coords = await extractCoordsFromLink(shopInfo.googleMapsLink, expandUrl);
      setShopInfo(prev => ({ ...prev, latitude: coords.latitude, longitude: coords.longitude }));
      notify('success', 'Coordinates extracted successfully!');
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Invalid link format');
    } finally {
      setIsExtractingCoords(false);
    }
  };

  const detectCurrentLocation = async () => {
    setIsDetectingLocation(true);
    try {
      const patch = await detectCurrentLocationFull();
      setShopInfo(prev => ({
        ...prev,
        latitude: patch.latitude || prev.latitude,
        longitude: patch.longitude || prev.longitude,
        address: patch.address || prev.address,
        googleMapsLink: patch.googleMapsLink || prev.googleMapsLink,
      }));
      notify('success', 'Location detected successfully!');
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Failed to detect location.');
    } finally {
      setIsDetectingLocation(false);
    }
  };

  const saveShopTiming = async () => {
    setIsSaving(true);
    try {
      localStorage.setItem('shop-timing', JSON.stringify(shopTiming));

      const shopId = localStorage.getItem('shop-id');
      if (shopId) {
        const result = await syncShopTiming(shopId, shopTiming);
        if (result.success) {
          setConnectionStatus(prev => ({ ...prev, isConnected: true, error: null }));
        } else {
          notify('warning', 'Saved locally, but cloud sync for shop timing failed.');
          return;
        }
      }

      notify('success', 'Shop timing saved successfully!');
    } catch (error) {
      console.error('Error saving shop timing:', error);
      notify('error', 'Failed to save shop timing.');
    } finally {
      setIsSaving(false);
    }
  };

  const tabs = [
    {
      id: 'profile',
      label: 'Profile',
      group: 'Account & Store',
      icon: User,
      description: 'Account credentials and profile details'
    },
    {
      id: 'shop',
      label: 'Shop Info',
      group: 'Account & Store',
      icon: Building,
      description: 'Shop address, contact details, and Maps pin'
    },
    {
      id: 'timing',
      label: 'Shop Timing',
      group: 'Account & Store',
      icon: Clock,
      description: 'Weekly opening hours and closed days'
    },
    {
      id: 'payment',
      label: 'Payment',
      group: 'Payments & Branding',
      icon: CreditCard,
      description: 'UPI ID and bank settlement accounts'
    },
    {
      id: 'business',
      label: 'Business',
      group: 'Payments & Branding',
      icon: Shield,
      description: 'Business registration, GST, and PAN details'
    },
    {
      id: 'qr',
      label: 'QR Codes',
      group: 'Payments & Branding',
      icon: QrCode,
      locked: true,
      description: 'Shop QR poster and store sharing links (Locked for future update)'
    },
    // REMOVED: 'webapp' tab removed because customers do not need Web App sync controls and must not be able to disconnect/remove themselves from the cloud.
    {
      id: 'preferences',
      label: 'Downloads & Margin',
      group: 'System & Legal',
      icon: SlidersHorizontal,
      description: 'Universal print margin default and downloaded files manager'
    },
    {
      id: 'legal',
      label: 'Legal',
      group: 'System & Legal',
      icon: Scale,
      description: 'Terms, privacy policy, and partner support'
    },
  ];

  const tabGroups = ['Account & Store', 'Payments & Branding', 'System & Legal'];
  const activeTabMeta = tabs.find(t => t.id === activeTab);

  return (
    <div className="container-max-space animate-fade-in">
      {/* Compact Header */}
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 bg-gradient-primary rounded-xl flex items-center justify-center shadow-soft shrink-0">
            <SettingsIcon className="h-5 w-5 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Settings</h1>
            <p className="text-sm text-gray-600 dark:text-gray-400 mt-0.5">
              Configure your shop profile, operating hours, payouts, and storefront integrations.
            </p>
          </div>
        </div>

        {/* Cloud Connection Status Pill + Check */}
        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          <div
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border ${
              connectionStatus.isConnected
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800/60'
                : 'bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-300 dark:border-red-800/60'
            }`}
          >
            {connectionStatus.testing ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : connectionStatus.isConnected ? (
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
            ) : (
              <Database className="h-3.5 w-3.5" />
            )}
            <span>
              {connectionStatus.testing ? 'Checking sync...' : connectionStatus.isConnected ? 'Cloud Connected' : 'Offline Mode'}
            </span>
          </div>

          <button
            onClick={testSupabaseConnection}
            disabled={connectionStatus.testing}
            className="btn-secondary text-sm py-1.5 px-3 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${connectionStatus.testing ? 'animate-spin' : ''}`} />
            Test Sync
          </button>
        </div>
      </div>

      {/* Connection Error */}
      {connectionStatus.error && (
        <div className="mb-5 p-3.5 rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/60 flex items-start gap-2.5 text-sm">
          <AlertTriangle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          <div>
            <strong className="font-semibold text-red-800 dark:text-red-200">Database Connection Issue: </strong>
            <span className="text-red-700 dark:text-red-300">{connectionStatus.error}</span>
          </div>
        </div>
      )}

      {/* Left Sidebar Navigation Rail + Focused Right Content */}
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Mobile/Tablet Compact Pill Strip */}
        <div className="lg:hidden w-full overflow-x-auto pb-1">
          <div className="inline-flex gap-1.5 p-1 rounded-xl bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 min-w-full sm:min-w-0">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              const isLocked = Boolean((tab as any).locked);
              return (
                <button
                  key={tab.id}
                  type="button"
                  disabled={isLocked}
                  onClick={() => {
                    if (!isLocked) setActiveTab(tab.id as any);
                  }}
                  title={isLocked ? 'Locked for a future update' : undefined}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                    isLocked
                      ? 'text-gray-400 dark:text-gray-500 opacity-60 cursor-not-allowed'
                      : isActive
                        ? 'bg-white dark:bg-gray-700 text-blue-600 dark:text-blue-400 shadow-sm'
                        : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{tab.label}</span>
                  {isLocked && <Lock className="h-3 w-3 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Desktop Sticky Navigation Rail */}
        <aside className="hidden lg:block w-60 xl:w-64 shrink-0 sticky top-4">
          <nav className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-2.5 space-y-4 shadow-sm" aria-label="Settings sections">
            {tabGroups.map((group) => (
              <div key={group}>
                <p className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                  {group}
                </p>
                <div className="space-y-0.5">
                  {tabs
                    .filter((t) => t.group === group)
                    .map((tab) => {
                      const Icon = tab.icon;
                      const isActive = activeTab === tab.id;
                      const isLocked = Boolean((tab as any).locked);
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          disabled={isLocked}
                          onClick={() => {
                            if (!isLocked) setActiveTab(tab.id as any);
                          }}
                          title={isLocked ? 'Locked for a future update' : undefined}
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors text-left ${
                            isLocked
                              ? 'text-gray-400 dark:text-gray-500 opacity-65 cursor-not-allowed'
                              : isActive
                                ? 'bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300 cursor-pointer'
                                : 'text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50 hover:text-gray-900 dark:hover:text-white cursor-pointer'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <Icon
                              className={`h-4 w-4 shrink-0 ${
                                isActive && !isLocked ? 'text-blue-600 dark:text-blue-400' : 'text-gray-400 dark:text-gray-500'
                              }`}
                            />
                            <span className="truncate">{tab.label}</span>
                          </span>
                          {isLocked && <Lock className="h-3.5 w-3.5 text-gray-400 dark:text-gray-500 shrink-0" />}
                        </button>
                      );
                    })}
                </div>
              </div>
            ))}
          </nav>
        </aside>

        {/* Right Tab Content Workspace */}
        <div className="flex-1 w-full min-w-0 space-y-5 animate-slide-up">
          {activeTabMeta && (
            <div className="px-1">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
                {activeTabMeta.label}
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                {activeTabMeta.description}
              </p>
            </div>
          )}

        {activeTab === 'profile' && (
          <div className="space-y-5">
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6 shadow-sm">
              {currentUser ? (
                <div className="space-y-6">
                  {/* Identity Banner */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-gray-100 dark:border-gray-700">
                    <div className="flex items-center gap-3.5">
                      <div className="w-12 h-12 rounded-full bg-gradient-primary flex items-center justify-center text-white font-bold text-lg shrink-0">
                        {(currentUser.name || currentUser.email || 'U').charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-base font-semibold text-gray-900 dark:text-white truncate">
                          {currentUser.name || 'Shop Owner'}
                        </h3>
                        <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                          {currentUser.email || 'No email linked'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 self-start sm:self-auto">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800/60">
                        <CheckCircle className="h-3.5 w-3.5" />
                        Active Account
                      </span>
                      <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-700 dark:bg-gray-700 dark:text-gray-200">
                        {currentUser.role || 'Owner'}
                      </span>
                    </div>
                  </div>

                  {/* Clean Read-Only Details Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-gray-400 dark:text-gray-500">Full Name</p>
                      <p className="text-sm font-semibold text-gray-900 dark:text-white mt-1">{currentUser.name || '—'}</p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-gray-400 dark:text-gray-500">Email Address</p>
                      <p className="text-sm font-semibold text-gray-900 dark:text-white mt-1 truncate">{currentUser.email || '—'}</p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-gray-400 dark:text-gray-500">Member Since</p>
                      <p className="text-sm font-semibold text-gray-900 dark:text-white mt-1">
                        {currentUser.createdAt ? new Date(currentUser.createdAt).toLocaleDateString() : 'Unknown'}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-gray-400 dark:text-gray-500">Last Login</p>
                      <p className="text-sm font-semibold text-gray-900 dark:text-white mt-1">
                        {currentUser.lastLogin ? new Date(currentUser.lastLogin).toLocaleString() : 'Current session'}
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-center py-10">
                  <User className="h-10 w-10 text-gray-300 dark:text-gray-600 mx-auto mb-3" />
                  <p className="text-sm font-medium text-gray-500 dark:text-gray-400">No user information available</p>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'shop' && (
          <div className="space-y-5">
            {/* Section 1: Basic Contact Info */}
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5 pb-4 border-b border-gray-100 dark:border-gray-700">
                <div>
                  <h3 className="text-base font-semibold text-gray-900 dark:text-white flex items-center">
                    <Building className="h-4 w-4 mr-2 text-blue-600 dark:text-blue-400" />
                    Shop Contact Details
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    Shown on customer slips, receipts, and your online storefront
                  </p>
                </div>
                <button
                  onClick={saveShopInfo}
                  disabled={isSaving}
                  className="btn-primary text-sm py-2 px-4 disabled:opacity-50 self-start sm:self-auto"
                >
                  {isSaving ? (
                    <span className="flex items-center">
                      <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                      Saving...
                    </span>
                  ) : (
                    <span className="flex items-center">
                      <Save className="h-4 w-4 mr-2" />
                      Save Changes
                    </span>
                  )}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="form-group">
                  <label className="form-label">Shop Name *</label>
                  <input
                    type="text"
                    value={shopInfo.name}
                    onChange={(e) => setShopInfo(prev => ({ ...prev, name: e.target.value }))}
                    placeholder="Your shop name"
                    className="input cursor-visible"
                    autoComplete="off"
                    spellCheck="false"
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Phone Number *</label>
                  <input
                    type="tel"
                    value={shopInfo.phone}
                    onChange={(e) => setShopInfo(prev => ({ ...prev, phone: e.target.value }))}
                    placeholder="+91 9876543210"
                    className="input cursor-visible"
                    autoComplete="off"
                    spellCheck="false"
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Email Address</label>
                  <input
                    type="email"
                    value={shopInfo.email}
                    onChange={(e) => setShopInfo(prev => ({ ...prev, email: e.target.value }))}
                    placeholder="shop@example.com"
                    className="input cursor-visible"
                    autoComplete="off"
                    spellCheck="false"
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Address & Google Maps Coordinates */}
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5 pb-4 border-b border-gray-100 dark:border-gray-700">
                <div>
                  <h3 className="text-base font-semibold text-gray-900 dark:text-white flex items-center">
                    <MapPin className="h-4 w-4 mr-2 text-blue-600 dark:text-blue-400" />
                    Address & Store Map Pin
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    Helps nearby customers find and navigate to your print shop
                  </p>
                </div>

                <button
                  type="button"
                  onClick={detectCurrentLocation}
                  disabled={isDetectingLocation}
                  className="btn-secondary text-xs py-2 px-3 inline-flex items-center gap-1.5 self-start sm:self-auto disabled:opacity-50"
                >
                  {isDetectingLocation ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-600" />
                  ) : (
                    <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                  )}
                  <span>{isDetectingLocation ? 'Detecting GPS...' : 'Auto-Detect Location'}</span>
                </button>
              </div>

              <div className="space-y-4">
                <div className="form-group">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <label className="form-label m-0">Shop Address *</label>
                    <button
                      type="button"
                      onClick={extractAddressFromMapsLink}
                      disabled={!shopInfo.googleMapsLink || isExtractingAddress}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-40 disabled:no-underline"
                    >
                      <MapPin className="h-3 w-3" />
                      {isExtractingAddress ? 'Extracting...' : 'Fill Address from Maps Link'}
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={shopInfo.address}
                    onChange={(e) => setShopInfo(prev => ({ ...prev, address: e.target.value }))}
                    placeholder="Complete shop address with landmark & pincode"
                    className="input resize-none cursor-visible"
                    autoComplete="off"
                    spellCheck="false"
                  />
                </div>

                <div className="form-group">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <label className="form-label m-0">Google Maps Link</label>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={generateGoogleMapsLink}
                        disabled={!shopInfo.address}
                        className="inline-flex items-center gap-1 text-xs font-medium text-gray-600 dark:text-gray-300 hover:text-blue-600 disabled:opacity-40"
                      >
                        <Link2 className="h-3 w-3" />
                        Generate from Address
                      </button>
                      {shopInfo.googleMapsLink ? (
                        <button
                          type="button"
                          onClick={extractCoordinatesFromMapsLink}
                          disabled={isExtractingCoords}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50"
                        >
                          {isExtractingCoords ? 'Extracting...' : 'Extract Coordinates'}
                        </button>
                      ) : (
                        <a
                          href="https://www.google.com/maps"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Open Google Maps
                        </a>
                      )}
                    </div>
                  </div>
                  <input
                    type="url"
                    value={shopInfo.googleMapsLink}
                    onChange={(e) => setShopInfo(prev => ({ ...prev, googleMapsLink: e.target.value }))}
                    placeholder="https://maps.google.com/..."
                    className="input cursor-visible"
                    autoComplete="off"
                    spellCheck="false"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="form-group">
                    <label className="form-label">Latitude</label>
                    <input
                      type="text"
                      value={shopInfo.latitude || ''}
                      onChange={(e) => setShopInfo(prev => ({ ...prev, latitude: e.target.value }))}
                      placeholder="e.g. 18.5204"
                      className="input cursor-visible"
                      autoComplete="off"
                      spellCheck="false"
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Longitude</label>
                    <input
                      type="text"
                      value={shopInfo.longitude || ''}
                      onChange={(e) => setShopInfo(prev => ({ ...prev, longitude: e.target.value }))}
                      placeholder="e.g. 73.8567"
                      className="input cursor-visible"
                      autoComplete="off"
                      spellCheck="false"
                    />
                  </div>
                </div>

                {shopInfo.latitude && shopInfo.longitude && (
                  <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800/60 text-xs text-emerald-700 dark:text-emerald-300">
                    <CheckCircle className="w-4 h-4 shrink-0" />
                    <span>Map coordinates pinned ({shopInfo.latitude}, {shopInfo.longitude})</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'timing' && (
          <div className="space-y-6">
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6 shadow-sm">
              <div className="flex items-center justify-between mb-5">
                <h3 className="text-base font-semibold text-gray-900 dark:text-white flex items-center">
                  <Clock className="h-4 w-4 mr-2 text-blue-600 dark:text-blue-400" />
                  Shop Operating Hours
                </h3>
                <button
                  onClick={saveShopTiming}
                  disabled={isSaving}
                  className="btn-primary text-sm py-2 px-4 disabled:opacity-50"
                >
                  {isSaving ? (
                    <div className="flex items-center">
                      <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                      Saving...
                    </div>
                  ) : (
                    <div className="flex items-center">
                      <Save className="h-4 w-4 mr-2" />
                      Save Timing
                    </div>
                  )}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
                <div className="bg-slate-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-xl p-3.5 flex items-center gap-3">
                  <div className="w-9 h-9 bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-lg flex items-center justify-center shrink-0">
                    <Clock className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-gray-900 dark:text-white">Weekly Schedule</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">Set open/close time per day</p>
                  </div>
                </div>
                <div className="bg-slate-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-xl p-3.5 flex items-center gap-3">
                  <div className="w-9 h-9 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 rounded-lg flex items-center justify-center shrink-0">
                    <CheckCircle className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-gray-900 dark:text-white">Synced to Web App</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">Customers see live hours online</p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-gray-100 dark:border-gray-700">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const mon = shopTiming.monday;
                      setShopTiming(prev => ({
                        ...prev,
                        tuesday: { ...mon },
                        wednesday: { ...mon },
                        thursday: { ...mon },
                        friday: { ...mon },
                        saturday: { ...mon },
                      }));
                    }}
                    className="btn-secondary text-xs py-1.5 px-3"
                  >
                    Copy Monday to Mon–Sat
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const std = { open: '09:00', close: '21:00', closed: false };
                      setShopTiming({
                        monday: { ...std },
                        tuesday: { ...std },
                        wednesday: { ...std },
                        thursday: { ...std },
                        friday: { ...std },
                        saturday: { ...std },
                        sunday: { open: '10:00', close: '18:00', closed: true },
                      });
                    }}
                    className="btn-secondary text-xs py-1.5 px-3"
                  >
                    Preset 9 AM – 9 PM (Sun Closed)
                  </button>
                </div>
                <span className="text-xs font-medium text-gray-500 dark:text-gray-400">
                  {Object.values(shopTiming).filter(t => !t.closed).length} / 7 days open
                </span>
              </div>

              <div className="divide-y divide-gray-100 dark:divide-gray-700 border border-gray-200 dark:border-gray-700 rounded-xl overflow-hidden">
                {Object.entries(shopTiming).map(([day, timing]) => (
                  <div
                    key={day}
                    className={`px-4 py-3 flex flex-wrap items-center justify-between gap-3 transition-colors ${
                      timing.closed
                        ? 'bg-gray-50/70 dark:bg-gray-900/40'
                        : 'bg-white dark:bg-gray-800'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-[140px]">
                      <span className={`w-2 h-2 rounded-full ${timing.closed ? 'bg-gray-400' : 'bg-emerald-500'}`} />
                      <span className="text-sm font-semibold text-gray-900 dark:text-white capitalize">
                        {day}
                      </span>
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                          timing.closed
                            ? 'bg-gray-200/70 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
                            : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                        }`}
                      >
                        {timing.closed ? 'Closed' : 'Open'}
                      </span>
                    </div>

                    <div className="flex items-center gap-4">
                      {!timing.closed ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="time"
                            value={timing.open}
                            onChange={(e) => setShopTiming(prev => ({
                              ...prev,
                              [day]: { ...prev[day as keyof ShopTiming], open: e.target.value }
                            }))}
                            className="text-xs font-semibold text-gray-900 dark:text-white bg-slate-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                          <span className="text-xs text-gray-400">to</span>
                          <input
                            type="time"
                            value={timing.close}
                            onChange={(e) => setShopTiming(prev => ({
                              ...prev,
                              [day]: { ...prev[day as keyof ShopTiming], close: e.target.value }
                            }))}
                            className="text-xs font-semibold text-gray-900 dark:text-white bg-slate-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                      ) : (
                        <span className="text-xs text-gray-400 dark:text-gray-500 italic">
                          Not accepting orders
                        </span>
                      )}

                      <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          checked={!timing.closed}
                          onChange={(e) => setShopTiming(prev => ({
                            ...prev,
                            [day]: { ...prev[day as keyof ShopTiming], closed: !e.target.checked }
                          }))}
                          className="sr-only peer"
                        />
                        <div className="w-10 h-5 bg-gray-300 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-blue-500/40 rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-5 peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all dark:border-gray-600 peer-checked:bg-blue-600"></div>
                      </label>
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-4 flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                <Info className="h-4 w-4 text-blue-500 shrink-0" />
                <span>Saved hours sync straight to your online shop page so customers know when you are open.</span>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'payment' && (
          <div className="space-y-6">
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6 shadow-sm">
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-base font-semibold text-gray-900 dark:text-white flex items-center">
                  <CreditCard className="h-4 w-4 mr-2 text-blue-600 dark:text-blue-400" />
                  Payment Information
                </h3>
                <button
                  onClick={savePaymentInfo}
                  disabled={isSaving}
                  className="btn-primary text-sm py-2 px-4 disabled:opacity-50"
                >
                  {isSaving ? (
                    <div className="flex items-center">
                      <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                      Saving...
                    </div>
                  ) : (
                    <div className="flex items-center">
                      <Save className="h-4 w-4 mr-2" />
                      Save Payment Info
                    </div>
                  )}
                </button>
              </div>
              
              <div className="space-y-5">
                {/* UPI Section */}
                <div className="p-4 rounded-xl bg-slate-50/80 dark:bg-gray-900/40 border border-gray-200 dark:border-gray-700">
                  <div className="form-group mb-0">
                    <label className="form-label">Merchant / Personal UPI ID</label>
                    <div className="relative">
                      <input
                        type="text"
                        value={paymentInfo.upiId}
                        onChange={(e) => setPaymentInfo(prev => ({ ...prev, upiId: e.target.value }))}
                        placeholder="yourname@okaxis / yourname@paytm"
                        className="input cursor-visible pr-10"
                        autoComplete="off"
                        spellCheck="false"
                      />
                      {paymentInfo.upiId && (
                        <button
                          type="button"
                          onClick={() => copyToClipboard(paymentInfo.upiId, 'upi')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                          title="Copy UPI ID"
                        >
                          {copied === 'upi' ? <CheckCircle className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                        </button>
                      )}
                    </div>
                    <p className="form-help">Customers pay directly using this UPI ID or the QR uploaded below.</p>
                  </div>
                </div>

                {/* Bank Settlement Details */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="form-group">
                    <label className="form-label">Bank Name</label>
                    <input
                      type="text"
                      value={paymentInfo.bankName}
                      onChange={(e) => setPaymentInfo(prev => ({ ...prev, bankName: e.target.value }))}
                      placeholder="State Bank of India"
                      className="input cursor-visible"
                      autoComplete="off"
                      spellCheck="false"
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">Account Holder Name</label>
                    <input
                      type="text"
                      value={paymentInfo.accountHolderName}
                      onChange={(e) => setPaymentInfo(prev => ({ ...prev, accountHolderName: e.target.value }))}
                      placeholder="Full name as per bank records"
                      className="input cursor-visible"
                      autoComplete="off"
                      spellCheck="false"
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">Account Number</label>
                    <div className="relative">
                      <input
                        type={showSensitiveData ? 'text' : 'password'}
                        value={paymentInfo.accountNumber}
                        onChange={(e) => setPaymentInfo(prev => ({ ...prev, accountNumber: e.target.value }))}
                        placeholder="Bank account number"
                        className="input cursor-visible pr-20"
                        autoComplete="off"
                        spellCheck="false"
                      />
                      <div className="absolute right-2 top-1/2 -translate-y-1/2 flex gap-1">
                        <button
                          type="button"
                          onClick={() => setShowSensitiveData(!showSensitiveData)}
                          className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                        >
                          {showSensitiveData ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                        {paymentInfo.accountNumber && (
                          <button
                            type="button"
                            onClick={() => copyToClipboard(paymentInfo.accountNumber, 'account')}
                            className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                          >
                            {copied === 'account' ? <CheckCircle className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="form-group">
                    <label className="form-label">IFSC Code</label>
                    <div className="relative">
                      <input
                        type="text"
                        value={paymentInfo.ifscCode}
                        onChange={(e) => setPaymentInfo(prev => ({ ...prev, ifscCode: e.target.value.toUpperCase() }))}
                        placeholder="SBIN0001234"
                        className="input cursor-visible pr-10"
                        autoComplete="off"
                        spellCheck="false"
                      />
                      {paymentInfo.ifscCode && (
                        <button
                          type="button"
                          onClick={() => copyToClipboard(paymentInfo.ifscCode, 'ifsc')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                        >
                          {copied === 'ifsc' ? <CheckCircle className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
            
            <QRUploader />
          </div>
        )}

        {activeTab === 'business' && (
          <div className="space-y-6">
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6 shadow-sm">
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-base font-semibold text-gray-900 dark:text-white flex items-center">
                  <Shield className="h-4 w-4 mr-2 text-blue-600 dark:text-blue-400" />
                  Business Details
                </h3>
                <button
                  onClick={saveBusinessDetails}
                  disabled={isSaving}
                  className="btn-primary text-sm py-2 px-4 disabled:opacity-50"
                >
                  {isSaving ? (
                    <div className="flex items-center">
                      <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                      Saving...
                    </div>
                  ) : (
                    <div className="flex items-center">
                      <Save className="h-4 w-4 mr-2" />
                      Save Business Details
                    </div>
                  )}
                </button>
              </div>
              
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <div className="form-group">
                    <label className="form-label">Business Type</label>
                    <select
                      value={businessDetails.businessType}
                      onChange={(e) => setBusinessDetails(prev => ({ ...prev, businessType: e.target.value }))}
                      className="input cursor-pointer"
                    >
                      <option value="">Select business type</option>
                      <option value="sole_proprietorship">Sole Proprietorship</option>
                      <option value="partnership">Partnership</option>
                      <option value="private_limited">Private Limited Company</option>
                      <option value="llp">Limited Liability Partnership</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  
                  <div className="form-group">
                    <label className="form-label">Owner Name</label>
                    <input
                      type="text"
                      value={businessDetails.ownerName}
                      onChange={(e) => setBusinessDetails(prev => ({ ...prev, ownerName: e.target.value }))}
                      placeholder="Business owner full name"
                      className="input cursor-visible"
                      autoComplete="off"
                      spellCheck="false"
                    />
                  </div>
                  
                  <div className="form-group">
                    <label className="form-label">Established Year</label>
                    <input
                      type="number"
                      min="1900"
                      max={new Date().getFullYear()}
                      value={businessDetails.establishedYear}
                      onChange={(e) => setBusinessDetails(prev => ({ ...prev, establishedYear: e.target.value }))}
                      placeholder="2020"
                      className="input cursor-visible"
                    />
                  </div>
                </div>
                
                <div className="space-y-4">
                  <div className="form-group">
                    <label className="form-label">GST Number</label>
                    <div className="relative">
                      <input
                        type="text"
                        value={businessDetails.gstNumber}
                        onChange={(e) => setBusinessDetails(prev => ({ ...prev, gstNumber: e.target.value.toUpperCase() }))}
                        placeholder="22AAAAA0000A1Z5"
                        className="input cursor-visible pr-10"
                        autoComplete="off"
                        spellCheck="false"
                      />
                      {businessDetails.gstNumber && (
                        <button
                          type="button"
                          onClick={() => copyToClipboard(businessDetails.gstNumber, 'gst')}
                          className="absolute right-2 top-1/2 transform -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                        >
                          {copied === 'gst' ? <CheckCircle className="h-4 w-4 text-green-500" /> : <Copy className="h-4 w-4" />}
                        </button>
                      )}
                    </div>
                  </div>
                  
                  <div className="form-group">
                    <label className="form-label">PAN Number</label>
                    <div className="relative">
                      <input
                        type="text"
                        value={businessDetails.panNumber}
                        onChange={(e) => setBusinessDetails(prev => ({ ...prev, panNumber: e.target.value.toUpperCase() }))}
                        placeholder="AAAAA0000A"
                        className="input cursor-visible pr-10"
                        autoComplete="off"
                        spellCheck="false"
                      />
                      {businessDetails.panNumber && (
                        <button
                          type="button"
                          onClick={() => copyToClipboard(businessDetails.panNumber, 'pan')}
                          className="absolute right-2 top-1/2 transform -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                        >
                          {copied === 'pan' ? <CheckCircle className="h-4 w-4 text-green-500" /> : <Copy className="h-4 w-4" />}
                        </button>
                      )}
                    </div>
                  </div>
                  
                  <div className="form-group">
                    <label className="form-label">Registration Number</label>
                    <input
                      type="text"
                      value={businessDetails.registrationNumber}
                      onChange={(e) => setBusinessDetails(prev => ({ ...prev, registrationNumber: e.target.value }))}
                      placeholder="Business registration number"
                      className="input cursor-visible"
                      autoComplete="off"
                      spellCheck="false"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'qr' && (
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-8 text-center shadow-sm">
            <div className="w-12 h-12 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400 flex items-center justify-center mx-auto mb-3">
              <Lock className="h-5 w-5" />
            </div>
            <h3 className="text-base font-semibold text-gray-900 dark:text-white">QR Codes Locked</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 max-w-sm mx-auto">
              This section is currently locked and reserved for a future update.
            </p>
          </div>
        )}

        {/* REMOVED: Web App tab removed so customers cannot alter cloud settings or remove themselves from the cloud */}

        {activeTab === 'preferences' && (
          <div className="space-y-5">
            {/* Print Order ID on Paper Card */}
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <h3 className="text-base font-semibold text-gray-900 dark:text-white flex items-center gap-2">
                    <FileText className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    Print Order ID on Paper
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    Prints a small pickup Order ID label at the corner of each page. Automatically stays OFF for important documents (agreements, licenses, IDs, certificates), and can also be switched ON/OFF inside PDF Preview.
                  </p>
                </div>

                <div className="inline-flex items-center bg-gray-100 dark:bg-gray-900 rounded-full p-1 border border-gray-200 dark:border-gray-700 shrink-0">
                  {([
                    { val: true, label: 'On' },
                    { val: false, label: 'Off' },
                  ] as const).map((opt) => {
                    const active = printOrderIdOnPaper === opt.val;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => {
                          setPrintOrderIdOnPaper(opt.val);
                          savePrintOrderIdSetting(opt.val);
                        }}
                        className={`px-4 py-1.5 text-xs font-semibold rounded-full transition-all cursor-pointer ${
                          active
                            ? opt.val
                              ? 'bg-gradient-to-r from-blue-500 to-indigo-600 text-white shadow-sm'
                              : 'bg-gray-700 text-white shadow-sm'
                            : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Universal Print Margin Card */}
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <h3 className="text-base font-semibold text-gray-900 dark:text-white flex items-center gap-2">
                    <SlidersHorizontal className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    Universal Print Margin
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    Applied by default to all incoming print jobs. You can still override the margin for an individual PDF inside Preview.
                  </p>
                </div>

                <div className="inline-flex items-center bg-gray-100 dark:bg-gray-900 rounded-full p-1 border border-gray-200 dark:border-gray-700 shrink-0">
                  {([
                    { id: 'off', label: 'Off' },
                    { id: 'low', label: 'Low' },
                    { id: 'normal', label: 'Normal' },
                  ] as const).map((opt) => {
                    const active = universalMargin === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setUniversalMargin(opt.id);
                          saveUniversalMargin(opt.id);
                        }}
                        className={`px-4 py-1.5 text-xs font-semibold rounded-full transition-all cursor-pointer ${
                          active
                            ? 'bg-gradient-to-r from-blue-500 to-indigo-600 text-white shadow-sm'
                            : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5 pt-4 border-t border-gray-100 dark:border-gray-700">
                <div className={`rounded-lg border p-3 ${universalMargin === 'off' ? 'border-blue-300 bg-blue-50/60 dark:border-blue-700 dark:bg-blue-950/30' : 'border-gray-200 dark:border-gray-700 bg-slate-50/60 dark:bg-gray-900/40'}`}>
                  <p className="text-xs font-semibold text-gray-900 dark:text-white">Off (100%)</p>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">Edge-to-edge fill with no border padding.</p>
                </div>
                <div className={`rounded-lg border p-3 ${universalMargin === 'low' ? 'border-blue-300 bg-blue-50/60 dark:border-blue-700 dark:bg-blue-950/30' : 'border-gray-200 dark:border-gray-700 bg-slate-50/60 dark:bg-gray-900/40'}`}>
                  <p className="text-xs font-semibold text-gray-900 dark:text-white">Low (97%)</p>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">Minimal white border for full-page prints.</p>
                </div>
                <div className={`rounded-lg border p-3 ${universalMargin === 'normal' ? 'border-blue-300 bg-blue-50/60 dark:border-blue-700 dark:bg-blue-950/30' : 'border-gray-200 dark:border-gray-700 bg-slate-50/60 dark:bg-gray-900/40'}`}>
                  <p className="text-xs font-semibold text-gray-900 dark:text-white">Normal (92%)</p>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">Safe border for standard office printers.</p>
                </div>
              </div>
            </div>

            {/* Downloads Manager Card */}
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                    <Download className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-gray-900 dark:text-white">Downloaded Files</h3>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      View download progress, pause/resume active transfers, or clear cached print files from this PC.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowDownloadManager(true)}
                  className="btn-primary text-sm px-4 py-2 shrink-0"
                >
                  <Download className="h-4 w-4 mr-2" />
                  Open Downloads
                </button>
              </div>
            </div>

            <DownloadManager
              isOpen={showDownloadManager}
              onClose={() => setShowDownloadManager(false)}
              jobs={jobs}
            />
          </div>
        )}

        {activeTab === 'legal' && (
          <div className="space-y-6">
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6 shadow-sm">
              <h3 className="text-base font-semibold text-gray-900 dark:text-white mb-5 flex items-center">
                <Scale className="h-4 w-4 mr-2 text-blue-600 dark:text-blue-400" />
                Legal & Policies
              </h3>
              
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {(() => {
                  const colorClasses: Record<string, string> = {
                    blue: 'bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400',
                    indigo: 'bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400',
                    green: 'bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400',
                    orange: 'bg-orange-100 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400',
                    purple: 'bg-purple-100 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400',
                    rose: 'bg-rose-100 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400',
                  };
                  return [
                    { to: '/about', label: 'About Us', desc: 'Learn more about PrintGet', icon: Info, color: 'blue' },
                    { to: '/terms', label: 'Terms & Conditions', desc: 'Usage rules for shop owners', icon: FileText, color: 'indigo' },
                    { to: '/privacy', label: 'Privacy Policy', desc: 'How we handle your data', icon: ShieldCheck, color: 'green' },
                    { to: '/refund-policy', label: 'Refund Policy', desc: 'Guidelines for customer refunds', icon: RefreshCw, color: 'orange' },
                    { to: '/cookie-policy', label: 'Cookie Policy', desc: 'Local storage and cache usage', icon: Database, color: 'purple' },
                    { to: '/contact', label: 'Partner Support', desc: 'Get help with your shop', icon: HelpCircle, color: 'rose' },
                  ].map((item) => (
                    <Link 
                      key={item.to}
                      to={item.to} 
                      className="flex items-center justify-between p-4 bg-gray-50 dark:bg-gray-800/50 hover:bg-white dark:hover:bg-gray-800 border border-gray-100 dark:border-gray-700 rounded-xl transition-all group shadow-sm hover:shadow-md hover:-translate-y-0.5"
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-lg flex items-center justify-center group-hover:scale-110 transition-transform ${colorClasses[item.color] || colorClasses.blue}`}>
                          <item.icon className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-semibold text-gray-900 dark:text-white text-sm truncate">{item.label}</h4>
                          <p className="text-[10px] text-gray-500 dark:text-gray-400 truncate">{item.desc}</p>
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-gray-400 group-hover:translate-x-1 transition-transform flex-shrink-0" />
                    </Link>
                  ));
                })()}
              </div>
            </div>
          </div>
        )}

        </div>
      </div>
    </div>
  );
};

export default Settings;