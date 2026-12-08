import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock3,
  Footprints,
  LocateFixed,
  LogIn,
  LockKeyhole,
  MapPin,
  MapPinned,
  Moon,
  Navigation,
  QrCode,
  Route,
  ScanLine,
  ShieldCheck,
  Sun,
  X,
} from "lucide-react";
import crameLogo from "../../assets/crame-logo.png";
import campusOutline from "../../assets/camp-crame-landing-outline.svg";
import campusPreview from "../../assets/camp-navi-landing-preview.svg";
import QRCode from "qrcode";
import AdminPasswordRecovery from "./admin/AdminPasswordRecovery";
import AdminInvitePasswordSetup, { readStaffInviteFromUrl, type StaffInviteToken } from "./admin/AdminInvitePasswordSetup";
import "./admin/admin-password-recovery.css";

interface LandingPageProps {
  isDarkMode: boolean;
  onToggleDarkMode: () => void;
  currentTime: string;
  currentDate: string;
  qrScanning: boolean;
  onStartCivilianDemo: () => void;
  onLoadCivilianDemo: () => void;
  onStartAnonymousCivilianDemo?: () => void;
  civilianDemoError?: string | null;
  adminEmail: string;
  adminPassword: string;
  adminAuthError: string | null;
  adminAuthLoading: boolean;
  onAdminEmailChange: (value: string) => void;
  onAdminPasswordChange: (value: string) => void;
  onAdminLogin: (event: FormEvent) => void;
  onLoadAdminDemo?: () => void;
}

const features = [
  {
    icon: MapPinned,
    title: "Published campus map",
    description: "Facilities and approved entrances come from the latest map published by an administrator.",
  },
  {
    icon: Route,
    title: "Safer walking routes",
    description: "Routes follow the authored pathway network and automatically avoid active restricted areas.",
  },
  {
    icon: LocateFixed,
    title: "Location-aware guidance",
    description: "Device GPS can place visitors on the pathway network while clearly reporting accuracy and fallback states.",
  },
];

const steps = [
  { icon: ScanLine, label: "01", title: "Open civilian access", description: "Scan the access QR code to start a temporary visitor session." },
  { icon: Building2, label: "02", title: "Choose a facility", description: "Search only public destinations and their approved civilian entrances." },
  { icon: Footprints, label: "03", title: "Follow the safe route", description: "Walk along the displayed network and reroute when meaningful movement is detected." },
];

export default function LandingPage(props: LandingPageProps) {
  const landingRef = useRef<HTMLElement>(null);
  const accessTriggerRef = useRef<HTMLButtonElement>(null);
  const recoveryTriggerRef = useRef<HTMLButtonElement>(null);
  const [inviteToken, setInviteToken] = useState<StaffInviteToken | null>(() =>
    typeof window !== "undefined" ? readStaffInviteFromUrl(window.location) : null,
  );
  const [isAccessOpen, setIsAccessOpen] = useState(() => Boolean(inviteToken));
  const [isPasswordRecoveryOpen, setIsPasswordRecoveryOpen] = useState(false);
  const [civilianTestQrImage, setCivilianTestQrImage] = useState<string | null>(null);
  const [civilianTestQrError, setCivilianTestQrError] = useState<string | null>(null);
  const anonymousProviderDisabled = props.civilianDemoError
    ? /anonymous_provider_disabled|anonymous sign-ins?\s+(?:are|is)\s+disabled/i.test(props.civilianDemoError)
    : false;

  const closeAccess = () => {
    setIsAccessOpen(false);
    accessTriggerRef.current?.focus();
  };

  useEffect(() => {
    if (!inviteToken || typeof window === "undefined") return;
    window.history.replaceState(null, "", window.location.pathname);
  }, [inviteToken]);

  useEffect(() => {
    if (!isAccessOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeAccess();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [isAccessOpen]);

  useEffect(() => {
    if (!isAccessOpen || !import.meta.env.DEV) return;
    let disposed = false;
    setCivilianTestQrImage(null);
    setCivilianTestQrError(null);
    const testProfileUrl = new URL("/scan?demo=1", window.location.origin).toString();
    void QRCode.toDataURL(testProfileUrl, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 256,
      color: {
        dark: "#0f172a",
        light: "#ffffff",
      },
    }).then((dataUrl) => {
      if (!disposed) setCivilianTestQrImage(dataUrl);
    }).catch(() => {
      if (!disposed) setCivilianTestQrError("The civilian testing QR could not be generated.");
    });

    return () => {
      disposed = true;
    };
  }, [isAccessOpen]);

  useEffect(() => {
    const root = landingRef.current;
    if (!root) return;

    const revealElements = Array.from(root.querySelectorAll<HTMLElement>("[data-reveal]"));
    const revealAll = () => revealElements.forEach((element) => {
      element.dataset.revealed = "true";
    });

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) {
      revealAll();
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        (entry.target as HTMLElement).dataset.revealed = "true";
        observer.unobserve(entry.target);
      });
    }, { rootMargin: "0px 0px -10% 0px", threshold: 0.12 });

    revealElements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, []);

  return (
    <main ref={landingRef} id="landing_panel" className="relative flex-1 overflow-hidden bg-white text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <img src={campusOutline} alt="" width="1493" height="1076" className="absolute left-1/2 -top-14 sm:-top-20 lg:-top-24 h-auto w-[max(100%,960px)] max-w-none -translate-x-1/2 dark:opacity-40 dark:brightness-0 dark:invert" />
        <div className="absolute -left-1/4 top-6 h-[900px] w-[110%] bg-[radial-gradient(ellipse_at_center,rgba(255,255,255,0.7)_0%,rgba(255,255,255,0.66)_55%,transparent_100%)] dark:bg-[radial-gradient(ellipse_at_center,rgba(2,6,23,0.85)_0%,rgba(2,6,23,0.65)_55%,transparent_100%)] lg:w-[80%]" />
      </div>

      {props.qrScanning && (
        <div className="camp-dialog-backdrop fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm" role="status" aria-live="assertive">
          <div className="camp-dialog-panel w-full max-w-sm rounded-3xl border border-indigo-200 bg-white p-6 text-center shadow-2xl dark:border-indigo-800 dark:bg-slate-900">
            <div className="relative mx-auto flex h-36 w-36 items-center justify-center overflow-hidden rounded-3xl border-2 border-indigo-200 bg-indigo-50 dark:border-indigo-800 dark:bg-indigo-950/60">
              <span className="camp-loading-fade absolute inset-x-3 h-0.5 bg-indigo-500 shadow-[0_0_14px_rgba(99,102,241,0.9)]" />
              <QrCode size={48} className="camp-loading-fade text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
            </div>
            <h2 className="mt-5 text-lg font-extrabold">Starting Civilian Live Visit</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Creating a temporary identity and connecting to the campNavi route guide…</p>
          </div>
        </div>
      )}

      {isAccessOpen && (
        <div
          className="camp-dialog-backdrop fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeAccess();
          }}
        >
          <div
            id="system_access_dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby={inviteToken ? "admin-invite-title" : isPasswordRecoveryOpen ? "admin-recovery-title" : "access-dialog-title"}
            aria-describedby={inviteToken ? "admin-invite-description" : isPasswordRecoveryOpen ? "admin-recovery-description" : "access-dialog-description"}
            className={`camp-dialog-panel max-h-[90dvh] w-full overflow-y-auto rounded-3xl border border-slate-200 p-5 shadow-2xl dark:border-slate-800 ${inviteToken || isPasswordRecoveryOpen ? "max-w-md bg-white sm:p-8 dark:bg-slate-900" : "max-w-6xl bg-slate-50 sm:p-6 dark:bg-slate-950"}`}
            onKeyDown={(event) => {
              if (event.key !== "Tab") return;
              const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'));
              const first = focusable[0];
              const last = focusable.at(-1);
              if (event.shiftKey && (document.activeElement === first || ((inviteToken || isPasswordRecoveryOpen) && (document.activeElement?.id === "admin-recovery-title" || document.activeElement?.id === "admin-invite-title")))) {
                event.preventDefault();
                last?.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first?.focus();
              }
            }}
          >
            {inviteToken ? (
              <AdminInvitePasswordSetup
                invite={inviteToken}
                onComplete={(email) => {
                  if (email) props.onAdminEmailChange(email);
                  props.onAdminPasswordChange("");
                  setInviteToken(null);
                }}
                onBack={() => {
                  setInviteToken(null);
                  props.onAdminPasswordChange("");
                }}
              />
            ) : isPasswordRecoveryOpen ? <AdminPasswordRecovery initialEmail={props.adminEmail} onBack={() => { setIsPasswordRecoveryOpen(false); props.onAdminPasswordChange(""); window.requestAnimationFrame(() => recoveryTriggerRef.current?.focus()); }} /> : <>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-black uppercase tracking-[0.18em] text-indigo-600 dark:text-indigo-400">System access</p>
                <h2 id="access-dialog-title" className="mt-2 text-2xl font-black tracking-tight sm:text-3xl">Choose an access option.</h2>
                <p id="access-dialog-description" className="mt-2 max-w-3xl text-sm text-slate-500 dark:text-slate-400">Civilian access uses a temporary one-visit verification. Sign in to the Staff sign-in to manage visitors and open Map Builder.</p>
              </div>
              <button type="button" onClick={closeAccess} autoFocus className="camp-interactive inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-sm hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800" aria-label="Close system access">
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="mt-6 grid gap-5 lg:grid-cols-2">
              <article className="flex flex-col rounded-3xl border border-indigo-200 bg-indigo-50/70 p-6 dark:border-indigo-900 dark:bg-indigo-950/30">
                <span className="flex size-11 items-center justify-center rounded-xl bg-indigo-600 text-white"><Navigation size={22} /></span>
                <h3 className="mt-5 text-xl font-black">Civilian access</h3>
                <p className="mt-2 flex-1 text-sm leading-6 text-slate-600 dark:text-slate-300">Start the temporary visitor verification: consent, visitor details, ID images, current face photo, destination, and GPS.</p>
                {import.meta.env.DEV && <div className="mt-5 rounded-2xl border border-indigo-200 bg-white/80 p-4 dark:border-indigo-800 dark:bg-slate-900/70">
                  <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
                    <div className="flex size-36 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white p-2 shadow-sm dark:border-slate-700">
                      {civilianTestQrImage ? <img src={civilianTestQrImage} alt="Civilian access testing profile QR code" className="size-full object-contain" /> : <span className="text-center text-[11px] font-semibold leading-4 text-slate-500 dark:text-slate-400">{civilianTestQrError ?? "Preparing QR…"}</span>}
                    </div>
                    <div className="text-center sm:text-left">
                      <p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-600 dark:text-indigo-400">Testing profile QR</p>
                      <p className="mt-2 text-xs leading-5 text-slate-600 dark:text-slate-300">Scan this code on a second device to open the civilian access testing profile.</p>
                      <p className="mt-2 text-[10px] font-semibold leading-4 text-slate-500 dark:text-slate-400">Development-only. A phone must be able to reach this app address.</p>
                    </div>
                  </div>
                </div>}
                <button type="button" onClick={() => { closeAccess(); props.onStartCivilianDemo(); }} disabled={props.qrScanning} className="camp-interactive mt-6 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-bold text-white hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60">{props.qrScanning ? "Opening civilian access…" : "Open civilian access"}<ArrowRight size={16} /></button>
                {import.meta.env.DEV && <button type="button" onClick={() => { closeAccess(); props.onLoadCivilianDemo(); }} className="camp-interactive mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-indigo-300 bg-white px-4 py-2.5 text-sm font-bold text-indigo-700 hover:bg-indigo-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-950/50"><ScanLine size={16} />Load Civilian Demo</button>}
                {props.civilianDemoError && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold leading-5 text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">{props.civilianDemoError}{anonymousProviderDisabled && " Enable Supabase Anonymous Sign-Ins to use live demo telemetry."}</p>}
                {import.meta.env.DEV && props.onStartAnonymousCivilianDemo && <button type="button" onClick={() => { closeAccess(); props.onStartAnonymousCivilianDemo?.(); }} disabled={props.qrScanning} className="camp-interactive mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-indigo-300 bg-white px-4 py-2.5 text-sm font-bold text-indigo-700 hover:bg-indigo-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-950/50"><Navigation size={16} />Load map preview</button>}
              </article>

              <article className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-start justify-between gap-3"><div><h3 className="text-xl font-black">Staff sign-in</h3><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Sign in as an admin, gate officer, or lobby officer.</p></div><span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"><LockKeyhole size={19} /></span></div>
                <form onSubmit={props.onAdminLogin} className="mt-5 space-y-4">
                  <div><label htmlFor="admin-email" className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300">Email or sign-in name</label><input id="admin-email" type="text" required autoComplete="username" value={props.adminEmail} onChange={(event) => props.onAdminEmailChange(event.target.value)} placeholder="admin@example.com" className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-950 dark:focus:ring-indigo-950" /></div>
                  <div><label htmlFor="admin-password" className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300">Password</label><input id="admin-password" type="password" required autoComplete="current-password" value={props.adminPassword} onChange={(event) => props.onAdminPasswordChange(event.target.value)} className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-950 dark:focus:ring-indigo-950" /></div>
                  {props.adminAuthError && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">{props.adminAuthError}</p>}
                  <button ref={recoveryTriggerRef} type="button" disabled={props.adminAuthLoading} onClick={() => { props.onAdminPasswordChange(""); setIsPasswordRecoveryOpen(true); }} className="min-h-11 text-xs font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-300">Forgot password?</button>
                  <button
                    type="submit"
                    disabled={props.adminAuthLoading}
                    className="camp-interactive inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60 dark:bg-indigo-600 dark:hover:bg-indigo-700"
                    id="admin_sign_in_btn"
                  >
                    {props.adminAuthLoading ? "Signing in to Admin…" : "Sign in to Admin Console"}
                    <ArrowRight size={16} />
                  </button>
                  {import.meta.env.DEV && props.onLoadAdminDemo && (
                    <button
                      type="button"
                      onClick={props.onLoadAdminDemo}
                      disabled={props.adminAuthLoading}
                      className="camp-interactive mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                      id="load_admin_demo_btn"
                    >
                      <ShieldCheck size={16} />
                      {props.adminAuthLoading ? "Signing in to Admin…" : "Load Admin Demo"}
                    </button>
                  )}
                </form>
              </article>
            </div>
            </>}
          </div>
        </div>
      )}

      <header className="camp-enter-soft sticky top-0 z-40 border-b border-slate-200/70 bg-white/85 backdrop-blur-xl dark:border-slate-800 dark:bg-slate-950/85">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <a href="#top" className="flex items-center gap-2 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500" aria-label="campNavi home">
            <span className="flex size-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-0.5 shadow-sm dark:border-slate-700 dark:bg-slate-900">
              <img src={crameLogo} alt="" aria-hidden="true" className="size-full object-contain" />
            </span>
            <span className="text-lg font-black tracking-tight">camp<span className="text-indigo-600 dark:text-indigo-400">Navi</span></span>
          </a>
          <nav className="hidden items-center gap-6 text-sm font-semibold text-slate-600 md:flex dark:text-slate-300" aria-label="Landing page sections">
            <button type="button" onClick={props.onStartCivilianDemo} disabled={props.qrScanning} className="transition-colors duration-150 hover:text-indigo-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-wait disabled:opacity-60 dark:hover:text-indigo-400">Civilian sign-in</button>
            <a href="#features" className="transition-colors duration-150 hover:text-indigo-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:hover:text-indigo-400">Features</a>
            <a href="#how-it-works" className="transition-colors duration-150 hover:text-indigo-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:hover:text-indigo-400">How it works</a>
            <a href="#privacy" className="transition-colors duration-150 hover:text-indigo-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:hover:text-indigo-400">Privacy</a>
          </nav>
          <div className="flex items-center gap-2">
            <div className="hidden text-right lg:block">
              <p className="font-mono text-xs font-bold">{props.currentTime}</p>
              <p className="text-[9px] font-semibold tracking-wider text-slate-400">{props.currentDate}</p>
            </div>
            <button ref={accessTriggerRef} type="button" onClick={() => setIsAccessOpen(true)} className="camp-interactive inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-950" aria-haspopup="dialog" aria-expanded={isAccessOpen} aria-controls="system_access_dialog" id="header_access_btn">
              <LogIn size={15} aria-hidden="true" /> 
              <span className="hidden sm:inline">Sign In / Access</span>
            </button>
            <button type="button" onClick={props.onToggleDarkMode} className="camp-interactive inline-flex size-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800" aria-label={props.isDarkMode ? "Switch to light mode" : "Switch to dark mode"} title={props.isDarkMode ? "Switch to light mode" : "Switch to dark mode"} id="login_theme_toggle_btn">
              {props.isDarkMode ? <Sun size={18} className="text-amber-400" /> : <Moon size={18} className="text-indigo-600" />}
            </button>
          </div>
        </div>
      </header>

      <div id="top" className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <section className="grid min-h-[calc(100vh-4rem)] items-center gap-10 py-14 md:py-20 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16">
          <div className="camp-hero-stagger max-w-2xl">
            <h1 className="camp-hero-item text-balance text-4xl font-black tracking-[-0.04em] text-slate-950 sm:text-5xl lg:text-6xl dark:text-white">
              Find your way across Camp Crame with <span className="text-indigo-600 dark:text-indigo-400">clearer, safer guidance.</span>
            </h1>
            <p className="camp-hero-item mt-6 max-w-xl text-pretty text-base leading-7 text-slate-600 sm:text-lg dark:text-slate-300">
              campNavi connects a published facility directory, approved entrances, walkable pathways, and GPS-aware routing in one mobile-friendly map experience.
            </p>
            <div className="camp-hero-item mt-8 flex flex-col gap-3 sm:flex-row">
              <a href="#how-it-works" className="camp-interactive inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-700 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                See how it works
                <ArrowRight size={16} aria-hidden="true" />
              </a>
            </div>
            <div className="camp-hero-item mt-8 flex flex-wrap gap-x-5 gap-y-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1.5"><CheckCircle2 size={14} className="text-emerald-500" /> Published-map source</span>
              <span className="flex items-center gap-1.5"><CheckCircle2 size={14} className="text-emerald-500" /> Restricted-path avoidance</span>
              <span className="flex items-center gap-1.5"><CheckCircle2 size={14} className="text-emerald-500" /> Mobile GPS states</span>
            </div>
          </div>

          <div className="camp-hero-preview relative mx-auto w-full max-w-xl" aria-label="Illustrated camp navigation preview">
            <div className="relative overflow-hidden rounded-[1.75rem] border border-slate-200 bg-white p-3 shadow-xl shadow-indigo-900/10 dark:border-slate-700 dark:bg-slate-900 dark:shadow-black/30">
              <div className="flex items-center justify-between px-2 pb-3 pt-1">
                <div><p className="text-xs font-extrabold">Active campus layout</p><p className="text-[10px] text-slate-400">Civilian-safe preview</p></div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"><span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true" />Published</span>
              </div>
              <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700">
                <img src={campusPreview} width="624" height="424" className="block h-auto w-full" alt="Illustrated route from Gate 2, Santolan Gate, to the PNP Clearance Center. The map also labels NHQ Main, General Hospital, CSG, Crime Lab, Logistics, Administration, and visitor parking." />
              </div>
            </div>
          </div>
        </section>

        <section id="features" data-reveal className="camp-scroll-reveal scroll-mt-24 py-16 sm:py-20" aria-labelledby="features-title">
          <div className="camp-stagger-item max-w-2xl"><p className="text-xs font-black uppercase tracking-[0.18em] text-indigo-600 dark:text-indigo-400">Built for orientation</p><h2 id="features-title" className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">One map, three essential navigation tools.</h2></div>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {features.map(({ icon: Icon, title, description }, index) => <article key={title} className={`camp-interactive camp-stagger-item camp-stagger-${index + 1} rounded-2xl border border-slate-200 bg-white p-5 shadow-sm hover:shadow-lg dark:border-slate-800 dark:bg-slate-900`}><span className="flex size-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400"><Icon size={22} /></span><h3 className="mt-5 text-lg font-extrabold">{title}</h3><p className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">{description}</p></article>)}
          </div>
        </section>

        <section id="how-it-works" data-reveal className="camp-scroll-reveal scroll-mt-24 rounded-[2rem] bg-slate-900 px-5 py-12 text-white sm:px-8 lg:px-12 lg:py-16 dark:bg-slate-900" aria-labelledby="steps-title">
          <div className="camp-stagger-item max-w-2xl"><p className="text-xs font-black uppercase tracking-[0.18em] text-indigo-300">How it works</p><h2 id="steps-title" className="mt-3 text-3xl font-black tracking-tight">From the gate to the right entrance.</h2></div>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {steps.map(({ icon: Icon, label, title, description }, index) => <article key={label} className={`camp-stagger-item camp-stagger-${index + 1} relative rounded-2xl border border-slate-700 bg-slate-800/70 p-5`}><span className="text-xs font-black text-indigo-300">STEP {label}</span><Icon size={25} className="mt-8 text-indigo-300" /><h3 className="mt-4 text-lg font-extrabold">{title}</h3><p className="mt-2 text-sm leading-6 text-slate-300">{description}</p></article>)}
          </div>
        </section>

        <section id="privacy" data-reveal className="camp-scroll-reveal scroll-mt-24 grid gap-8 py-16 sm:py-20 lg:grid-cols-2 lg:items-center">
          <div className="camp-stagger-item"><p className="text-xs font-black uppercase tracking-[0.18em] text-indigo-600 dark:text-indigo-400">Privacy and safety</p><h2 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">Location states are visible, deliberate, and limited.</h2><p className="mt-4 text-sm leading-7 text-slate-600 dark:text-slate-300">Civilian live visits require a real device GPS fix and use the active published map for safety status. Current coordinates are cleared when the visit ends or expires.</p></div>
          <div className="camp-stagger-item camp-stagger-1 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            {[{icon: LockKeyhole,title:"Temporary visitor session",body:"No permanent civilian account or password is created; the QR starts one bounded visit."},{icon: Clock3,title:"Bounded retention",body:"The five-hour average visit is covered by an eight-hour session TTL and explicit checkout/expiry."},{icon: ShieldCheck,title:"Protected verification",body:"ID images, current face photo, and profile access are protected by Storage policies and audit events."}].map(({icon: Icon,title,body}) => <div key={title} className="flex gap-3 border-b border-slate-100 py-4 first:pt-0 last:border-0 last:pb-0 dark:border-slate-800"><span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-400"><Icon size={18} /></span><div><h3 className="text-sm font-extrabold">{title}</h3><p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">{body}</p></div></div>)}
          </div>
        </section>

        <footer data-reveal className="camp-scroll-reveal border-t border-slate-200 pt-12 dark:border-slate-800" aria-labelledby="faq-title">
          <div className="grid gap-8 lg:grid-cols-[0.65fr_1fr]"><div className="camp-stagger-item"><p className="text-xs font-black uppercase tracking-[0.18em] text-indigo-600 dark:text-indigo-400">Common questions</p><h2 id="faq-title" className="mt-3 text-2xl font-black">Before you enter the map</h2></div><div className="camp-stagger-item camp-stagger-1 divide-y divide-slate-200 border-y border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            <details className="camp-disclosure group py-4"><summary className="cursor-pointer list-none rounded-sm pr-8 text-sm font-extrabold marker:hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">How is my location stored?</summary><p className="mt-3 text-sm leading-6 text-slate-500 dark:text-slate-400">The active map marker is refreshed for safety monitoring. Stationary heartbeats do not append history; a history point is stored only for first fix, movement over 10 metres, a zone/safety transition, or an alert state change.</p></details>
            <details className="camp-disclosure group py-4"><summary className="cursor-pointer list-none rounded-sm pr-8 text-sm font-extrabold marker:hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">Who can change the campus map?</summary><p className="mt-3 text-sm leading-6 text-slate-500 dark:text-slate-400">Only authenticated administrators can access the map builder and publication workflow.</p></details>
            <details className="camp-disclosure group py-4"><summary className="cursor-pointer list-none rounded-sm pr-8 text-sm font-extrabold marker:hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">How are restricted areas handled?</summary><p className="mt-3 text-sm leading-6 text-slate-500 dark:text-slate-400">Routing excludes restricted pathways while the civilian interface avoids exposing sensitive restricted-area details.</p></details>
          </div></div>
          <div className="mt-10 flex flex-col gap-3 border-t border-slate-200 py-6 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:text-slate-400"><p>campNavi · Camp Crame Visitor Navigation & Directory</p></div>
        </footer>
      </div>
    </main>
  );
}
