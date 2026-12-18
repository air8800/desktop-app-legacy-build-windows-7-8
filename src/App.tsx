import React, { useState, useEffect } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AppRouter as Router, resetAppRoute } from './utils/appRouter';
import AppShell from './layouts/AppShell';
import Dashboard from './pages/Dashboard';
import Printers from './pages/Printers';
import Settings from './pages/Settings';
import ConnectPage from './pages/ConnectPage';
import Login from './pages/Login';
import AuthCallback from './pages/AuthCallback';

import AboutPage from './pages/AboutPage';
import ContactPage from './pages/ContactPage';
import CookiePolicyPage from './pages/CookiePolicyPage';
import PrivacyPage from './pages/PrivacyPage';
import RefundPolicyPage from './pages/RefundPolicyPage';
import TermsPage from './pages/TermsPage';

import { ThemeProvider } from './context/ThemeContext';
import { ensureValidSupabaseSession, initializeAuth, logout, completeOAuthFromTokens } from './utils/auth';
import { getStoredSession, clearStoredSession } from './utils/sessionStorage';
import { reportShopUpdateTelemetry, mapUpdaterEventToStatus } from './utils/shopUpdateTracker';
import { parseOAuthCallbackUrl } from './utils/partnerAuthApi';
import { getCachedPrinters } from './utils/printerCache';
import { supabase, getPrintJobs, subscribeToNewJobs } from './utils/supabase';
import { setShopDesktopLive } from './utils/shopLiveStatus';
import ShopCloseModal from './components/ShopCloseModal';
import { PrintJob } from './types';

function App() {
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [jobs, setJobs] = useState<PrintJob[]>([]);
  const [printers, setPrinters] = useState<any[]>([]);
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [isClosingApp, setIsClosingApp] = useState(false);
  const [authError, setAuthError] = useState('');
  const [isOAuthLoading, setIsOAuthLoading] = useState(false);

  const markShopLive = async (isLive: boolean) => {
    const shopId = localStorage.getItem('shop-id');
    if (!shopId) return;
    await setShopDesktopLive(shopId, isLive);
  };

  const toggleSidebar = () => setIsSidebarOpen(!isSidebarOpen);

  useEffect(() => {
    let unsubscribeJobs: { unsubscribe?: () => void } | undefined;

    const loadData = async () => {
      if (isAuthenticated && !needsOnboarding) {
        try {
          const sync = await ensureValidSupabaseSession();
          if (!sync.ok && sync.authExpired) {
            return;
          }

          let shopId = localStorage.getItem('shop-id');

          // Recover shop-id from Supabase session if missing from localStorage
          if (!shopId) {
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
                  localStorage.setItem('shop-id', shopId);
                  console.log('✅ [App] Recovered shop-id:', shopId);
                }
              }
            } catch (e) { console.warn('Could not recover shop-id', e); }
          }

          if (shopId) {
            const { data: sessionData } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
            const activeSession = sessionData?.session;
            window.electron?.whatsappSetShopConfig?.({
              shopId,
              ownerId: currentUser?.id || '',
              userEmail: currentUser?.email || '',
              ...(activeSession?.access_token && activeSession?.refresh_token
                ? {
                    authSession: {
                      access_token: activeSession.access_token,
                      refresh_token: activeSession.refresh_token,
                    }
                  }
                : {}),
            }).catch(() => {});

            let result = await getPrintJobs(shopId);
            if (result.error || (Array.isArray(result.data) && result.data.length === 0)) {
              const retrySync = await ensureValidSupabaseSession(true);
              if (retrySync.ok) {
                result = await getPrintJobs(shopId);
              }
            }
            if (result.data) {
              window.electron?.whatsappSyncPaidJobs?.(result.data).catch(() => {});
              const printHistory = JSON.parse(localStorage.getItem('printHistory') || '{}');
              const enriched = result.data.map((job: any) => {
                const history = printHistory[job.id];
                return history ? { ...job, ...history } : job;
              });
              setJobs(enriched);
            }

            if (!unsubscribeJobs) {
              unsubscribeJobs = subscribeToNewJobs(shopId, () => {
                getPrintJobs(shopId!).then((res) => {
                  if (res.data) {
                    window.electron?.whatsappSyncPaidJobs?.(res.data).catch(() => {});
                    const printHistory = JSON.parse(localStorage.getItem('printHistory') || '{}');
                    const enriched = res.data.map((job: any) => {
                      const history = printHistory[job.id];
                      return history ? { ...job, ...history } : job;
                    });
                    setJobs(enriched);
                  }
                });
              });
            }
          }

          const cachedPrinters = await getCachedPrinters();
          if (cachedPrinters) setPrinters(cachedPrinters);
        } catch (error) {
          console.error('Error loading data:', error);
        }
      }
    };

    loadData();
    const interval = setInterval(loadData, 30000);
    return () => {
      clearInterval(interval);
      if (unsubscribeJobs?.unsubscribe) unsubscribeJobs.unsubscribe();
    };
  }, [isAuthenticated, needsOnboarding, currentUser?.id, currentUser?.email]);

  // Mark shop live while the app is open — don't block UI
  useEffect(() => {
    if (isAuthenticated && !needsOnboarding) {
      markShopLive(true).catch(() => {});
    }
  }, [isAuthenticated, needsOnboarding]);

  // Electron: intercept window close and show in-app confirmation
  useEffect(() => {
    if (!window.electron?.onAppCloseRequested) return undefined;

    const unsubscribe = window.electron.onAppCloseRequested(() => {
      if (isAuthenticated && !needsOnboarding) {
        setShowCloseModal(true);
      } else if (window.electron?.confirmAppQuit) {
        window.electron.confirmAppQuit();
      }
    });

    return unsubscribe;
  }, [isAuthenticated, needsOnboarding]);

  const handleConfirmAppClose = async () => {
    setIsClosingApp(true);
    try {
      await markShopLive(false);
      if (window.electron?.confirmAppQuit) {
        await window.electron.confirmAppQuit();
      }
    } finally {
      setIsClosingApp(false);
      setShowCloseModal(false);
    }
  };

  useEffect(() => {
    const boot = async () => {
      try {
        // ⚡ FAST PATH: Read session from local cache (no network call)
        // This makes the "Initializing..." screen disappear instantly.
        const stored = await getStoredSession();
        if (stored?.accessToken && stored.user) {
          const shopId = stored.shopId || stored.user.shopId;

          // FIX: In Electron, the session is stored in electron-store, NOT
          // localStorage. So we trust shopId from the stored session directly
          // instead of double-checking localStorage (which would always be empty
          // in Electron, causing needsOnboarding=true → registration screen).
          const hasShop = !!shopId;

          // Sync shopId to localStorage so the rest of the app can find it
          if (shopId) {
            localStorage.setItem('shop-id', shopId);
          }

          setIsAuthenticated(true);
          setCurrentUser({ ...stored.user, shopId });
          setNeedsOnboarding(!hasShop);

          // Immediately start session restoration/refresh so Dashboard & polling share this in-flight promise (no 500ms race)
          void ensureValidSupabaseSession().catch((e) =>
            console.warn('Immediate session rehydration failed:', e)
          );
        }
      } catch (error) {
        console.error('Auth check error:', error);
        await clearStoredSession();
      }
      setIsLoading(false);
    };
    boot();
    const { unsubscribe } = initializeAuth();
    return () => unsubscribe();
  }, []);


  const handleLogin = (userData: any) => {
    setAuthError('');
    setIsAuthenticated(true);
    setCurrentUser(userData);
    setNeedsOnboarding(!!userData.needsOnboarding && !userData.shopId);
    setShowCloseModal(false);
    if (!userData.needsOnboarding || userData.shopId) {
      resetAppRoute('/');
    }
  };

  const oauthInFlightRef = React.useRef(false);

  const handleOAuthCallback = React.useCallback(async (url: string) => {
    if (oauthInFlightRef.current) return;
    oauthInFlightRef.current = true;

    try {
      const { accessToken, refreshToken, error: oauthError } = parseOAuthCallbackUrl(url);

      if (oauthError) {
        setAuthError(oauthError);
        window.electron?.stopOAuthRedirect?.();
        return;
      }
      if (!accessToken) {
        setAuthError('Google sign-in failed. Please try again.');
        window.electron?.stopOAuthRedirect?.();
        return;
      }

      const result = await completeOAuthFromTokens(accessToken, refreshToken);
      window.electron?.stopOAuthRedirect?.();

      if (!result.success || !result.user) {
        setAuthError(result.error || 'Google sign-in failed');
        return;
      }

      await new Promise((resolve) => setTimeout(resolve, 350));

      setAuthError('');
      if (result.needsOnboarding) {
        setIsAuthenticated(true);
        setCurrentUser(result.user);
        setNeedsOnboarding(true);
      } else {
        handleLogin({
          ...result.user,
          token: result.token,
          needsOnboarding: false,
        });
      }
    } finally {
      oauthInFlightRef.current = false;
      setIsOAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!window.electron?.onOAuthCallback) return undefined;
    return window.electron.onOAuthCallback(handleOAuthCallback);
  }, [handleOAuthCallback]);

  const handleLogout = async () => {
    try {
      setShowCloseModal(false);
      await markShopLive(false);
      await window.electron?.whatsappLogoutAccount?.();
      await logout();
      setJobs([]);
      setPrinters([]);
      setIsAuthenticated(false);
      setCurrentUser(null);
      setNeedsOnboarding(false);
      resetAppRoute('/');
    } catch (error) {
      console.error('Logout error:', error);
    }
  };

  useEffect(() => {
    if (!isAuthenticated || needsOnboarding || !window.electron?.getAppVersion) return undefined;

    let cancelled = false;
    let appVersion = '';

    const syncUpdateEvent = async (data: any, overrideLog = false) => {
      if (cancelled) return;
      const shopId = currentUser?.shopId || localStorage.getItem('shop-id');
      if (!shopId || !appVersion) return;

      const mapped = mapUpdaterEventToStatus(String(data?.event || ''));
      if (!mapped) return;

      const sync = await ensureValidSupabaseSession();
      if (!sync.ok || cancelled) return;

      await reportShopUpdateTelemetry({
        shopId,
        appVersion,
        status: mapped,
        targetVersion: data?.version || null,
        progress: typeof data?.percent === 'number' ? data.percent : 0,
        errorReason: mapped === 'error' ? (data?.rawMessage || data?.message || 'Update failed') : null,
        logEvent: overrideLog,
      });
    };

    const bootTelemetry = async () => {
      try {
        const verRes = await window.electron?.getAppVersion?.();
        appVersion = verRes?.version || '';
        if (!appVersion || cancelled) return;

        const completed = await window.electron?.getUpdateCompletedStatus?.().catch(() => false);
        const snap = await window.electron?.getUpdaterStatus?.().catch(() => null);

        if (completed) {
          await syncUpdateEvent({ event: 'completed', version: appVersion }, true);
        } else if (snap && snap.event && snap.event !== 'idle') {
          await syncUpdateEvent(snap);
        } else {
          await syncUpdateEvent({ event: 'not-available', version: appVersion });
        }
      } catch {
        /* non-fatal */
      }
    };

    void bootTelemetry();
    const unsubUpdater = window.electron?.onUpdaterEvent?.((evData: any) => {
      void syncUpdateEvent(evData);
    });

    return () => {
      cancelled = true;
      unsubUpdater?.();
    };
  }, [isAuthenticated, needsOnboarding, currentUser?.shopId]);

  useEffect(() => {
    const onSessionExpired = async () => {
      if (!isAuthenticated) return;
      try {
        await markShopLive(false);
        await logout();
      } catch {
        /* ignore */
      }
      setJobs([]);
      setPrinters([]);
      setIsAuthenticated(false);
      setCurrentUser(null);
      setNeedsOnboarding(false);
      setAuthError('Your login session expired. Please sign in again.');
      resetAppRoute('/');
    };
    window.addEventListener('pg:session-expired', onSessionExpired);
    return () => window.removeEventListener('pg:session-expired', onSessionExpired);
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      resetAppRoute('/');
    }
  }, [isAuthenticated, isLoading]);

  if (isLoading) {
    return (
      <ThemeProvider>
        <div className="min-h-screen bg-gradient-to-br from-gray-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900 flex items-center justify-center">
          <div className="text-center">
            <div className="w-16 h-16 border-4 border-blue-200 dark:border-blue-800 rounded-full animate-spin mb-4 mx-auto border-t-blue-600" />
            <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">PrintGet</h2>
            <p className="text-gray-600 dark:text-gray-400">Initializing...</p>
          </div>
        </div>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider>
      <ShopCloseModal
        isOpen={showCloseModal}
        onStayOpen={() => setShowCloseModal(false)}
        onConfirmClose={handleConfirmAppClose}
        isProcessing={isClosingApp}
      />
      <Router>
        <Routes>
          <Route path="/auth/callback" element={<AuthCallback onLogin={handleLogin} />} />

          {isAuthenticated && !needsOnboarding ? (
            <Route
              element={
                <AppShell
                  isSidebarOpen={isSidebarOpen}
                  toggleSidebar={toggleSidebar}
                  currentUser={currentUser}
                  onLogout={handleLogout}
                  jobs={jobs}
                  printers={printers}
                />
              }
            >
              <Route index element={<Dashboard />} />
              <Route path="printers" element={<Printers />} />
              <Route path="settings" element={<Settings currentUser={currentUser} jobs={jobs} />} />
              <Route path="connect" element={<ConnectPage currentUser={currentUser} />} />
              <Route path="about" element={<AboutPage />} />
              <Route path="contact" element={<ContactPage />} />
              <Route path="cookie-policy" element={<CookiePolicyPage />} />
              <Route path="privacy" element={<PrivacyPage />} />
              <Route path="refund-policy" element={<RefundPolicyPage />} />
              <Route path="terms" element={<TermsPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          ) : (
            <Route
              path="*"
              element={
                <Login
                  onLogin={handleLogin}
                  forceOnboarding={isAuthenticated && needsOnboarding}
                  authError={authError}
                  onClearAuthError={() => setAuthError('')}
                  isOAuthLoading={isOAuthLoading}
                  onOAuthStart={() => setIsOAuthLoading(true)}
                />
              }
            />
          )}
        </Routes>
      </Router>
    </ThemeProvider>
  );
}

export default App;
