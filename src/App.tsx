import React, { useState } from "react";
import LandingPage from "./components/LandingPage";
import { civilianDemoSupabase, supabase } from "./lib/supabase";
import { getVisitorQrPayload } from "./lib/visitorAccess";
import { fetchVisitorSession } from "./lib/visitorSessionRecovery";
import type { NavigationNetwork } from "./features/network/types";
import type { BuilderSaveState } from "./features/network/establishedMap";
import { canEditMaps, isStaffUser } from "./contracts/staffAccess";
import { adminSignInEmail } from "./contracts/adminAccounts";
import type { CivilianVisitorActivation } from "./contracts/visitorSession";

const AdminDashboard = React.lazy(() => import("./components/AdminDashboard"));
const CivilianVisitorOnboarding = React.lazy(() => import("./components/CivilianVisitorOnboarding"));
const CivilianNavigation = React.lazy(() => import("./components/CivilianNavigation"));
const CampusNavigator = React.lazy(() => import("./components/civilian/CivilianNetworkScreen"));

// DEVELOPMENT ONLY: demo credentials are strictly gated to local development mode.
// In staging and production builds, these are stripped out and evaluate to empty strings.
const DEMO_ADMIN_EMAIL = import.meta.env.DEV
  ? ((import.meta.env.VITE_DEMO_ADMIN_EMAIL as string | undefined) || "")
  : "";
const DEMO_ADMIN_PASSWORD = import.meta.env.DEV
  ? ((import.meta.env.VITE_DEMO_ADMIN_PASSWORD as string | undefined) || "")
  : "";


// Safe storage helpers — sandboxed preview iframes (e.g. AI Studio embeds) throw a
// SecurityError on any localStorage access, which would crash the whole app on render.
const readStoredTheme = (): boolean | null => {
  try {
    const saved = localStorage.getItem("camp_navi_theme");
    return saved === null ? null : saved === "dark";
  } catch {
    return null; // storage unavailable — fall back to light theme
  }
};

const writeStoredTheme = (isDark: boolean) => {
  try {
    localStorage.setItem("camp_navi_theme", isDark ? "dark" : "light");
  } catch {
    // Ignore — storage is unavailable in this context
  }
};

export default function App() {
  // Theme State
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    const saved = readStoredTheme();
    return saved ?? false;
  });

  React.useEffect(() => {
    writeStoredTheme(isDarkMode);
    if (isDarkMode) {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  }, [isDarkMode]);

  const toggleDarkMode = () => setIsDarkMode(prev => !prev);

  // Navigation states. A QR scan opens the onboarding flow directly.
  const [viewState, setViewState] = useState<"landing" | "civilian-onboarding" | "civilian" | "admin" | "camp-map">(
    () => typeof window !== "undefined" && window.location.pathname === "/camp-map" ? "camp-map" : typeof window !== "undefined" && window.location.pathname === "/scan" ? "civilian-onboarding" : "landing",
  );
  const [civilianDemoMode, setCivilianDemoMode] = useState(() => (
    import.meta.env.DEV
    && typeof window !== "undefined"
    && window.location.pathname === "/scan"
    && new URLSearchParams(window.location.search).get("demo") === "1"
  ));
  
  // The same working map survives navigation between the builder and visitor monitor.
  const [mapBuilderNetwork, setMapBuilderNetwork] = useState<NavigationNetwork | null>(null);
  const draftOwner = React.useRef<string | null>(null);
  const [builderSaveState, setBuilderSaveState] = useState<BuilderSaveState>({ identity: "", cloud: false });
  // Login State
  const [userName, setUserName] = useState("");
  const [qrScanning, setQrScanning] = useState(false);
  const [civilianQrToken, setCivilianQrToken] = useState<string | null>(() => {
    try {
      return getVisitorQrPayload();
    } catch {
      return null;
    }
  });
  const [civilianDestinationKey, setCivilianDestinationKey] = useState<string | null>(null);
  const [civilianActivation, setCivilianActivation] = useState<CivilianVisitorActivation | null>(null);
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [adminAuthError, setAdminAuthError] = useState<string | null>(null);
  const [adminAuthLoading, setAdminAuthLoading] = useState(false);
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(false);
  const [isCivilianDemo, setIsCivilianDemo] = useState(false);
  const [civilianDemoError, setCivilianDemoError] = useState<string | null>(null);
  const [isRestoringSession, setIsRestoringSession] = useState(true);
  const [sessionRecoveryError, setSessionRecoveryError] = useState<string | null>(null);
  const [recoveryAttempt, setRecoveryAttempt] = useState(0);

  React.useEffect(() => {
    let disposed = false;
    let signedOut = false;
    const restoreSession = async () => {
      setIsRestoringSession(true);
      setSessionRecoveryError(null);
      const pathname = window.location.pathname;
      const demoScan = import.meta.env.DEV && new URLSearchParams(window.location.search).get("demo") === "1";
      if (!["/", "/scan", "/navigate"].includes(pathname) || demoScan) return;
      const { data } = await supabase.auth.getSession();
      if (disposed || signedOut) return;
      if (!data.session) {
        if (window.location.pathname === "/navigate") window.history.replaceState(null, "", "/");
        return;
      }
      const { data: verified, error } = await supabase.auth.getUser();
      if (disposed || signedOut) return;
      if (error || !verified.user) throw new Error("Unable to verify your saved session. Retry to reconnect.");
      const isAdmin = isStaffUser(verified.user);
      setIsAdminAuthenticated(isAdmin);
      if (isAdmin) {
        draftOwner.current = verified.user.id;
        if (pathname === "/") setViewState("admin");
        return;
      }
      const activation = await fetchVisitorSession(data.session.access_token);
      if (disposed || signedOut) return;
      if (activation) {
        setUserName(activation.userName);
        setCivilianActivation(activation);
        setCivilianDestinationKey(activation.destinationKey);
        setCivilianDemoMode(false);
        window.history.replaceState(null, "", "/navigate");
        setViewState("civilian");
      } else if (pathname === "/navigate") {
        window.history.replaceState(null, "", "/");
        setViewState("landing");
      }
    };
    void restoreSession().catch((error: unknown) => {
      if (!disposed && !signedOut) setSessionRecoveryError(error instanceof Error ? error.message : "Unable to restore your session.");
    }).finally(() => { if (!disposed) setIsRestoringSession(false); });
    const { data: subscription } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        signedOut = true;
        setCivilianActivation(null);
        setSessionRecoveryError(null);
        setIsRestoringSession(false);
      }
      setIsAdminAuthenticated(isStaffUser(session?.user));
      if (!isStaffUser(session?.user)) {
        setViewState((current) => current === "admin" ? "landing" : current);
      }
      if (isStaffUser(session?.user)) {
        if (draftOwner.current && (draftOwner.current !== session.user.id || !canEditMaps(session.user))) { setMapBuilderNetwork(null); setBuilderSaveState({ identity: "", cloud: false }); }
        draftOwner.current = session.user.id;
      }
    });
    return () => { disposed = true; subscription.subscription.unsubscribe(); };
  }, [recoveryAttempt]);

  // Operational real-time clock
  const [currentTime, setCurrentTime] = useState<string>("");
  const [currentDate, setCurrentDate] = useState<string>("");

  React.useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTime(now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }));
      setCurrentDate(now.toLocaleDateString([], { year: "numeric", month: "short", day: "2-digit" }).toUpperCase());
    };
    updateTime();
    const timer = setInterval(updateTime, 1000);
    return () => clearInterval(timer);
  }, []);

  // A real scan reaches /scan with the signed token in the URL fragment. The
  // issuer endpoint is admin/gate-terminal protected, so the landing helper
  // only opens the scan page when no token is already present.
  const startCivilianDemo = () => {
    const scannedPayload = getVisitorQrPayload();
    if (!scannedPayload) {
      window.location.assign("/scan");
      return;
    }
    setCivilianDemoMode(false);
    setCivilianDestinationKey(null);
    setCivilianQrToken(scannedPayload);
    setViewState("civilian-onboarding");
  };

  // DEVELOPMENT ONLY: open the complete six-step onboarding in local demo
  // mode. The real civilian flow remains available through the signed civilian
  // access QR link.
  const loadCivilianDemo = () => {
    if (!import.meta.env.DEV) return;
    void Promise.all([
      supabase.auth.signOut(),
      civilianDemoSupabase.auth.signOut({ scope: "local" }),
    ]).catch((error: unknown) => {
      console.error("Civilian demo sign-out failed:", error);
    }).finally(() => {
      setUserName("Juan Dela Cruz");
      setCivilianActivation(null);
      setCivilianDemoMode(true);
      setCivilianDestinationKey(null);
      setCivilianQrToken(null);
      setViewState("civilian-onboarding");
    });
  };

  // Development preview uses sample navigation without creating a live visit.
  const startAnonymousCivilianDemo = () => {
    if (!import.meta.env.DEV) return;
    setUserName("Juan Dela Cruz");
    setCivilianDemoError(null);
    setCivilianDemoMode(false);
    setCivilianActivation(null);
    setCivilianDestinationKey(null);
    setCivilianQrToken(null);
    setIsCivilianDemo(true);
    setViewState("civilian");
  };

  // DEVELOPMENT ONLY: prefill and log in to the local Supabase admin demo account.
  const loadAdminDemo = async () => {
    if (!import.meta.env.DEV) return;
    const email = (DEMO_ADMIN_EMAIL || (import.meta.env.VITE_DEMO_ADMIN_EMAIL as string) || "").trim();
    const password = DEMO_ADMIN_PASSWORD || (import.meta.env.VITE_DEMO_ADMIN_PASSWORD as string) || "";
    if (!email || !password) {
      setAdminAuthError("Configure VITE_DEMO_ADMIN_EMAIL and VITE_DEMO_ADMIN_PASSWORD in .env.local to use the demo button.");
      return;
    }
    setAdminEmail(email);
    setAdminPassword(password);
    setAdminAuthError(null);
    setAdminAuthLoading(true);

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      setAdminAuthLoading(false);

      if (error) {
        setAdminAuthError(error.message);
        return;
      }
      if (!isStaffUser(data.user)) {
        await supabase.auth.signOut();
        setAdminAuthError("This account is not authorized for the admin console.");
        return;
      }
      setIsAdminAuthenticated(true);
      setAdminPassword("");
      setViewState("admin");
    } catch (err: unknown) {
      setAdminAuthLoading(false);
      setAdminAuthError(err instanceof Error ? err.message : "Failed to sign in as admin.");
    }
  };


  const handleAdminLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    setAdminAuthLoading(true);
    setAdminAuthError(null);
    const { data, error } = await supabase.auth.signInWithPassword({
      email: adminSignInEmail(adminEmail),
      password: adminPassword,
    });
    setAdminAuthLoading(false);

    if (error) {
      setAdminAuthError(error.message);
      return;
    }
    if (!isStaffUser(data.user)) {
      await supabase.auth.signOut();
      setAdminAuthError("This account is not authorized for the admin console.");
      return;
    }
    setIsAdminAuthenticated(true);
    setAdminPassword("");
    setViewState("admin");
  };

  const handleAdminLogout = () => {
    // Remove the protected dashboard from the screen immediately. Supabase
    // sign-out is still completed in the background so network latency does
    // not keep the admin workspace visible.
    setIsAdminAuthenticated(false);
    setViewState("landing");
    setAdminPassword("");

    void supabase.auth.signOut().then(({ error }) => {
      if (error) console.error("Admin logout failed:", error);
    }).catch((error: unknown) => {
      console.error("Admin logout failed:", error);
    });
  };

  if (isRestoringSession || sessionRecoveryError) {
    return <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-800 dark:bg-slate-950 dark:text-slate-100">
      <div className="max-w-md text-center">
        <p role={sessionRecoveryError ? "alert" : "status"}>{sessionRecoveryError || "Restoring your session…"}</p>
        {sessionRecoveryError && <button type="button" className="mt-4 min-h-11 rounded-lg bg-indigo-600 px-5 text-white" onClick={() => setRecoveryAttempt((attempt) => attempt + 1)}>Retry connection</button>}
      </div>
    </main>;
  }

  return (
    <div
      className={`bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 flex flex-col font-sans selection:bg-indigo-500 selection:text-white transition-colors duration-200 ${
        viewState === "landing" ? "min-h-screen" : "h-screen h-dscreen overflow-hidden"
      }`}
      id="main_app_layout"
    >
      {viewState === "landing" && (
        <LandingPage
          isDarkMode={isDarkMode}
          onToggleDarkMode={toggleDarkMode}
          currentTime={currentTime}
          currentDate={currentDate}
          qrScanning={qrScanning}
          onStartCivilianDemo={startCivilianDemo}
          onLoadCivilianDemo={loadCivilianDemo}
          onStartAnonymousCivilianDemo={startAnonymousCivilianDemo}
          civilianDemoError={civilianDemoError}
          adminEmail={adminEmail}
          adminPassword={adminPassword}
          adminAuthError={adminAuthError}
          adminAuthLoading={adminAuthLoading}
          onAdminEmailChange={setAdminEmail}
          onAdminPasswordChange={setAdminPassword}
          onAdminLogin={handleAdminLogin}
          onLoadAdminDemo={loadAdminDemo}
        />
      )}

      {viewState === "civilian-onboarding" && (
        <CivilianVisitorOnboarding
          qrToken={civilianQrToken}
          demoMode={civilianDemoMode}
          demoNetwork={mapBuilderNetwork}
          onLoadDemo={loadCivilianDemo}
          isDarkMode={isDarkMode}
          onToggleDarkMode={toggleDarkMode}
          onCancel={() => {
            window.history.replaceState(null, "", "/");
            setViewState("landing");
            setCivilianDemoMode(false);
            setCivilianDestinationKey(null);
            setCivilianQrToken(null);
          }}
          onActivated={(activation) => {
            setUserName(activation.userName);
            setCivilianDestinationKey(activation.destinationKey);
            if (civilianDemoMode) {
              setCivilianActivation(null);
            } else {
              setCivilianActivation(activation);
              window.history.replaceState(null, "", "/navigate");
            }
            setViewState("civilian");
          }}
        />
      )}

      {viewState === "camp-map" && <React.Suspense fallback={<div className="p-8 text-slate-600">Loading Camp Crame navigation…</div>}><CampusNavigator isDarkMode={isDarkMode} onToggleDarkMode={toggleDarkMode} /></React.Suspense>}

      {/* 2. CIVILIAN MAP / TRACKER FLOW */}
      {viewState === "civilian" && (
        <CivilianNavigation
          userName={civilianActivation?.userName || userName}
          gateCode={civilianActivation?.gateCode || "GATE_BONI_2"}
          visitorVisitId={!civilianDemoMode && !isCivilianDemo ? civilianActivation?.visitorVisitId : undefined}
          initialSession={!civilianDemoMode && !isCivilianDemo && civilianActivation ? {
            id: civilianActivation.sessionId,
            userId: civilianActivation.userId,
            safety: civilianActivation.safety,
          } : undefined}
          initialDestinationKey={civilianActivation?.destinationKey ?? civilianDestinationKey ?? undefined}
          initialDestinationName={civilianActivation?.destinationName}
          demoNetwork={mapBuilderNetwork}
          onLogout={() => {
            window.history.replaceState(null, "", "/");
            setViewState("landing");
            setUserName("");
            setCivilianDemoMode(false);
            setCivilianDestinationKey(null);
            setCivilianActivation(null);
            setCivilianQrToken(null);
            if (isCivilianDemo) void civilianDemoSupabase.auth.signOut({ scope: "local" });
            setIsCivilianDemo(false);
          }}
          isDemo={isCivilianDemo || civilianDemoMode}
          isDarkMode={isDarkMode}
          onToggleDarkMode={toggleDarkMode}
        />
      )}

      {/* 3. ADMIN COMMAND CONTROL PANEL */}
      {viewState === "admin" && isAdminAuthenticated && (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-slate-50 dark:bg-slate-950">
          <React.Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 text-sm font-medium">
                Loading Admin Command Dashboard…
              </div>
            }
          >
            <AdminDashboard
              isDarkMode={isDarkMode}
              onToggleDarkMode={toggleDarkMode}
              onLogout={handleAdminLogout}
              networkDraft={mapBuilderNetwork}
              onNetworkDraftChange={setMapBuilderNetwork}
              networkSaveState={builderSaveState}
              onNetworkSaveStateChange={setBuilderSaveState}
            />
          </React.Suspense>
        </div>
      )}

    </div>
  );
}
