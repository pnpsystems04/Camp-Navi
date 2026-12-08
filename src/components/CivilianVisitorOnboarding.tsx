import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  IdCard,
  LocateFixed,
  Lock,
  RotateCcw,
  ShieldCheck,
  X,
} from "lucide-react";
import type { CivilianVisitorActivation } from "../contracts/visitorSession";
import type { NavigationNetwork } from "../features/network/types";
import { builderDemoDestinations } from "../features/network/establishedMap";
import { createCrameCampusNetwork } from "../features/network/crameCampusNetwork";
import type { CivilianDestinationOption } from "../features/navigation/publishedNavigation";
import { loadNavigationNetwork } from "../lib/navigationNetwork";
import {
  activateVisitorNavigation,
  createVisitorDraft,
  getVisitorQrPayload,
  startTemporaryVisitorSession,
  updateVisitorDetails,
  uploadVisitorMedia,
  type VisitorMediaKind,
} from "../lib/visitorAccess";
import VisitorPrivacyNotice, { VisitorTerms } from "./civilian/VisitorPrivacyNotice";
import { hasReachedConsentEnd } from "./civilian/consentScroll";
import type { VisitorIdScanResult } from "../lib/visitorScanning";
import SearchablePicker from "./SearchablePicker";
export type { CivilianVisitorActivation } from "../contracts/visitorSession";

const crameLogo = new URL("../../assets/crame-logo.png", import.meta.url).href;
const locationMapIllustration = new URL(
  "../assets/civilian/location-map-illustration.svg",
  import.meta.url,
).href;

const VisitorCameraCapture = lazy(
  () => import("./civilian/VisitorCameraCapture"),
);
export type Step = "terms" | "location" | "details" | "media" | "review";
export type ConsentDocument = "terms" | "privacy";
export type LocationPermissionStatus = "idle" | "granted" | "denied";

interface Props {
  demoNetwork?: NavigationNetwork | null;
  qrToken?: string | null;
  demoMode?: boolean;
  onLoadDemo?: () => void;
  onActivated: (activation: CivilianVisitorActivation) => void;
  onCancel: () => void;
  isDarkMode?: boolean;
  onToggleDarkMode?: () => void;
  initialStep?: Step;
  initialConsentDocument?: ConsentDocument;
  initialLocationStatus?: LocationPermissionStatus;
}
const steps: Array<{ id: Step; label: string }> = [
  { id: "terms", label: "Consent" },
  { id: "location", label: "Location" },
  { id: "details", label: "Details" },
  { id: "media", label: "Photos" },
  { id: "review", label: "Review" },
];
const mediaLabels: Record<VisitorMediaKind, string> = {
  id_front: "ID front",
  id_back: "ID back",
  current_photo: "Face photo",
};
const kinds: VisitorMediaKind[] = ["id_front", "id_back", "current_photo"];
const control =
  "mt-2 block min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 py-3 text-base font-normal focus-visible:outline-2 focus-visible:outline-[#087f78] dark:border-slate-700 dark:bg-slate-950";
const primary =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#087f78] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#066963] focus-visible:outline-2 focus-visible:outline-[#087f78] disabled:opacity-50";
const secondary =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-[#087f78] disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";

export function requestVisitorPosition(): Promise<GeolocationPosition> {
  if (!navigator.geolocation)
    return Promise.reject(
      new Error(
        "Location access is not supported. Ask the gate officer for assistance.",
      ),
    );
  return new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(
      resolve,
      (failure) =>
        reject(
          new Error(
            failure.code === 1
              ? "Allow location access in browser settings, then retry."
              : "Your location is unavailable. Check device location services and retry.",
          ),
        ),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 3000 },
    ),
  );
}
function validateName(name: string) {
  if (
    name.trim().length < 2 ||
    name.trim().length > 80 ||
    /[\u0000-\u001f\u007f]/.test(name)
  )
    throw new Error(
      "Enter your full name as shown on your ID (2–80 characters).",
    );
}
function validateVisitDetails(
  purpose: string,
  destination: CivilianDestinationOption | undefined,
) {
  if (purpose.trim().length < 5 || purpose.trim().length > 500)
    throw new Error("Describe your purpose of visit in 5–500 characters.");
  if (!destination) throw new Error("Choose the facility you are visiting.");
}
export default function CivilianVisitorOnboarding({
  qrToken: tokenProp,
  demoMode = false,
  demoNetwork,
  onLoadDemo,
  onActivated,
  onCancel,
  initialStep,
  initialConsentDocument,
  initialLocationStatus,
}: Props) {
  const demo = Boolean(demoMode && import.meta.env?.DEV);
  const [step, setStep] = useState<Step>(initialStep ?? "terms"),
    [token] = useState(() => tokenProp ?? getVisitorQrPayload());
  const [accepted, setAccepted] = useState(false),
    [consent, setConsent] = useState(false),
    [termsRead, setTermsRead] = useState(false),
    [privacyRead, setPrivacyRead] = useState(false),
    [consentDocument, setConsentDocument] = useState<ConsentDocument>(
      initialConsentDocument ?? "terms",
    ),
    [locationStatus, setLocationStatus] = useState<LocationPermissionStatus>(
      initialLocationStatus ?? "idle",
    ),
    [locationAllowed, setLocationAllowed] = useState(
      initialLocationStatus === "granted",
    ),
    [locationError, setLocationError] = useState(""),
    [gateHelpOpen, setGateHelpOpen] = useState(false);
  const [name, setName] = useState(demo ? "Juan Dela Cruz" : ""),
    [purpose, setPurpose] = useState(
      demo ? "Development-only visitor flow preview" : "",
    );
  const [visitId, setVisitId] = useState<string | null>(null),
    [destinations, setDestinations] = useState<CivilianDestinationOption[]>([]),
    [destinationKey, setDestinationKey] = useState("");
  const [media, setMedia] = useState<
      Partial<
        Record<VisitorMediaKind, { previewUrl: string; uploaded: boolean }>
      >
    >({}),
    [capture, setCapture] = useState<VisitorMediaKind | null>(null);
  const [ocrLines, setOcrLines] = useState<string[]>([]),
    [idDetails, setIdDetails] = useState<{
      idType: string;
      idNumber: string;
      summary: string;
    } | null>(null),
    [working, setWorking] = useState(false),
    [error, setError] = useState("");
  const pending = useRef(false),
    alive = useRef(true),
    urls = useRef(new Set<string>()),
    heading = useRef<HTMLHeadingElement>(null),
    termsPanel = useRef<HTMLDivElement>(null),
    privacyPanel = useRef<HTMLDivElement>(null),
    focusConsentPanel = useRef(false);
  const selected = destinations.find((item) => item.key === destinationKey),
    mediaReady = kinds.every((kind) => media[kind]?.uploaded);
  const activeStepIndex = steps.findIndex((item) => item.id === step);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      for (const url of urls.current) URL.revokeObjectURL(url);
    };
  }, []);
  useEffect(() => {
    heading.current?.focus();
    setError("");
  }, [step]);
  useEffect(() => {
    if (step !== "terms") return;
    const panel = consentDocument === "terms" ? termsPanel.current : privacyPanel.current;
    if (!panel) return;
    if (focusConsentPanel.current) {
      panel.focus();
      focusConsentPanel.current = false;
    }
    const read = consentDocument === "terms" ? termsRead : privacyRead;
    if (read) return;
    const checkEnd = () => {
      if (!hasReachedConsentEnd(panel)) return;
      if (consentDocument === "terms") setTermsRead(true);
      else setPrivacyRead(true);
    };
    checkEnd();
    const observer = new ResizeObserver(checkEnd);
    observer.observe(panel);
    if (panel.firstElementChild) observer.observe(panel.firstElementChild);
    return () => observer.disconnect();
  }, [step, consentDocument, termsRead, privacyRead]);
  function showConsentDocument(document: ConsentDocument) {
    if (document === consentDocument) return;
    focusConsentPanel.current = true;
    setConsentDocument(document);
    setError("");
  }
  async function run(operation: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setWorking(true);
    setError("");
    try {
      await operation();
    } catch (failure) {
      if (alive.current)
        setError(
          failure instanceof Error
            ? failure.message
            : "Unable to continue. Please retry.",
        );
    } finally {
      pending.current = false;
      if (alive.current) setWorking(false);
    }
  }
  function proceedToLocation() {
    if (!termsRead || !privacyRead) {
      setError("Scroll to the end of the visitor terms and privacy notice first.");
      return;
    }
    if (!accepted || !consent) {
      setError("Agree to the visitor terms and give consent to continue.");
      return;
    }
    setError("");
    setStep("location");
  }
  function enableLocation() {
    void run(async () => {
      setGateHelpOpen(false);
      setLocationError("");
      if (demo) {
        setLocationAllowed(true);
        setLocationStatus("granted");
        return;
      }
      try {
        await requestVisitorPosition();
        if (!alive.current) return;
        setLocationAllowed(true);
        setLocationStatus("granted");
      } catch (failure) {
        if (!alive.current) return;
        setLocationAllowed(false);
        setLocationStatus("denied");
        setLocationError(
          failure instanceof Error
            ? failure.message
            : "Allow location in your browser settings, then tap Retry. Need help? Ask the gate officer.",
        );
      }
    });
  }
  function begin() {
    void run(async () => {
      if (!termsRead || !privacyRead) throw new Error("Scroll to the end of the visitor terms and privacy notice first.");
      if (!accepted || !consent) throw new Error("Agree to the visitor terms and give consent to continue.");
      if (!demo && !locationAllowed) throw new Error("Allow location to continue.");
      if (!demo && !token)
        throw new Error(
          "Scan the complete visitor QR link supplied by a gate officer.",
        );
      const network = demo
        ? (demoNetwork ?? createCrameCampusNetwork())
        : (await loadNavigationNetwork(false))?.network;
      if (!network)
        throw new Error(
          "No visitor map is published. Ask an administrator to publish the reviewed map before signing in.",
        );
      const options = builderDemoDestinations(network);
      if (!options.length)
        throw new Error(
          "The visitor map has no approved facility entrances. Ask the gate officer for assistance.",
        );
      let id = visitId;
      if (!demo && !id) {
        await startTemporaryVisitorSession();
        id = (await createVisitorDraft(token!)).visitId;
      }
      if (!alive.current) return;
      setVisitId(id);
      setDestinations(options);
      setStep("details");
    });
  }
  function continueDetails() {
    void run(async () => {
      validateVisitDetails(purpose, selected);
      if (!demo) {
        if (!visitId)
          throw new Error("Your visitor draft is missing. Restart sign-in.");
        // Keep the deployed draft RPC satisfied while deferring real name entry to ID scan in Step 4.
        await updateVisitorDetails(
          visitId,
          name.trim() || "Pending ID Scan",
          purpose,
        );
      }
      if (alive.current) setStep("media");
    });
  }
  async function acceptCapture(file: File, scan?: VisitorIdScanResult) {
    if (!capture) throw new Error("Choose a photo to capture.");
    const kind = capture;
    setMedia((current) => ({
      ...current,
      [kind]: current[kind]
        ? { ...current[kind]!, uploaded: false }
        : undefined,
    }));
    if (!demo) {
      if (!visitId) throw new Error("Your draft is missing. Restart sign-in.");
      await uploadVisitorMedia(visitId, kind, file);
    }
    if (!alive.current) return;
    const url = URL.createObjectURL(file);
    urls.current.add(url);
    setMedia((current) => {
      const old = current[kind]?.previewUrl;
      if (old) {
        URL.revokeObjectURL(old);
        urls.current.delete(old);
      }
      return { ...current, [kind]: { previewUrl: url, uploaded: true } };
    });
    if (kind === "id_front") {
      if (scan?.fullName) {
        setName(scan.fullName);
      }
      if (scan && (scan.idType || scan.idNumber || scan.summary)) {
        setIdDetails({
          idType: scan.idType,
          idNumber: scan.idNumber,
          summary: scan.summary,
        });
      } else {
        setIdDetails(null);
      }
      if (scan?.candidates.length) {
        setOcrLines((current) =>
          [...new Set([...scan.candidates, ...current])].slice(0, 60),
        );
      }
    }
  }
  function continueFromMedia() {
    void run(async () => {
      if (!mediaReady)
        throw new Error("Capture all three photos before continuing.");
      validateName(name);
      validateVisitDetails(purpose, selected);
      if (!demo) {
        if (!visitId)
          throw new Error("Your visitor draft is missing. Restart sign-in.");
        await updateVisitorDetails(visitId, name.trim(), purpose);
      }
      if (alive.current) setStep("review");
    });
  }
  function activate() {
    void run(async () => {
      validateName(name);
      validateVisitDetails(purpose, selected);
      if (!mediaReady)
        throw new Error("Capture all three photos before continuing.");
      if (demo) {
        onActivated({
          userName: name.trim(),
          visitorVisitId: "demo-visitor-visit",
          sessionId: "demo-live-session",
          userId: "demo-user",
          destinationKey: selected!.key,
          destinationName: selected!.name,
          safety: {
            is_within_geofence: true,
            is_in_restricted_zone: false,
            zone_id: null,
            map_canvas_id: "demo-map",
            map_version: 1,
          },
        });
        return;
      }
      if (!visitId)
        throw new Error("Your visitor draft is missing. Restart sign-in.");
      const position = await requestVisitorPosition();
      const activation = await activateVisitorNavigation(
        visitId,
        selected!.key,
        position.coords.latitude,
        position.coords.longitude,
        name,
        purpose,
      );
      if (alive.current) onActivated(activation);
    });
  }
  const nameField = (
    <label className="block text-sm font-semibold">
      Full name as shown on your ID
      <input
        className={control}
        autoComplete="name"
        minLength={2}
        maxLength={80}
        required
        value={name}
        onChange={(event) => setName(event.target.value)}
        list={ocrLines.length ? "visitor-ocr-name-options" : undefined}
      />
      {ocrLines.length > 0 && (
        <>
          <datalist id="visitor-ocr-name-options">
            {ocrLines.map((line) => (
              <option key={line} value={line} />
            ))}
          </datalist>
          <span className="mt-1 block text-xs font-normal leading-5 text-slate-600 dark:text-slate-300">
            Extracted automatically from your ID. Verify or edit your full name if needed.
          </span>
        </>
      )}
    </label>
  );
  const currentDocumentRead = consentDocument === "terms" ? termsRead : privacyRead;

  return (
    <main className="min-h-dvh overflow-y-auto bg-[#f4f7f8] px-4 py-5 text-slate-900 dark:bg-slate-950 dark:text-slate-100 sm:py-8">
      <div className="mx-auto max-w-md sm:max-w-xl">
        <div className="overflow-hidden rounded-[24px] border border-[#e0e8ec] bg-white shadow-[0_14px_30px_rgba(15,33,51,0.08)] dark:border-slate-800 dark:bg-slate-900">
          <header className="flex h-14 items-center justify-between gap-3 border-b border-[#edf1f4] px-5 dark:border-slate-800">
            <div className="flex min-w-0 items-center gap-2.5">
              <img src={crameLogo} alt="" className="h-7 w-6 shrink-0 object-contain" />
              <h1 className="truncate text-[13px] font-semibold text-[#214557] dark:text-slate-100">
                Camp-Navi Visitor Sign-In
              </h1>
            </div>
            <button
              type="button"
              disabled={working}
              onClick={onCancel}
              aria-label="Cancel visitor sign-in"
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg border border-[#e2e8f0] bg-[#f8fafc] text-slate-600 transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-[#087f78] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <X size={14} />
            </button>
          </header>

          <ol
            aria-label="Sign-in progress"
            className="grid grid-cols-5 border-b border-[#f1f5f9] bg-white px-4 py-3 text-center text-[10px] dark:border-slate-800 dark:bg-slate-900"
          >
            {steps.map((item, index) => {
              const completed = index < activeStepIndex;
              const current = index === activeStepIndex;
              return (
                <li
                  key={item.id}
                  aria-current={current ? "step" : undefined}
                  className="relative flex flex-col items-center gap-1"
                >
                  {index > 0 && (
                    <span
                      aria-hidden="true"
                      className={`absolute top-[9px] right-1/2 left-[-50%] h-[2px] ${
                        index <= activeStepIndex
                          ? "bg-[#8cd2bc] dark:bg-teal-700"
                          : "bg-[#e2e8f0] dark:bg-slate-700"
                      }`}
                    />
                  )}
                  <span
                    className={`relative z-10 inline-flex size-5 items-center justify-center rounded-full text-[10px] font-bold ${
                      completed
                        ? "bg-[#43876d] text-white"
                        : current
                          ? "bg-[#087f78] text-white"
                          : "border border-[#cbd5e1] bg-[#f8fafc] text-[#9aaaba] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400"
                    }`}
                  >
                    {completed ? <CheckCircle2 size={12} aria-hidden="true" /> : index + 1}
                  </span>
                  <span
                    className={
                      completed
                        ? "font-medium text-[#43876d] dark:text-emerald-300"
                        : current
                          ? "font-semibold text-[#087f78] dark:text-teal-300"
                          : "font-medium text-[#9aaaba] dark:text-slate-400"
                    }
                  >
                    <span className="sr-only">{index + 1}. </span>
                    {item.label}
                  </span>
                </li>
              );
            })}
          </ol>

          <section className="px-5 py-5 sm:px-6" aria-busy={working}>
            {demo && (
              <p
                role="status"
                className="mb-4 rounded-lg border border-teal-200 bg-teal-50 p-3 text-xs leading-5 text-teal-900 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-100"
              >
                Development preview — photos stay in this browser. No visit or
                location is sent to staff.
              </p>
            )}

            {step === "terms" && (
              <>
                <h2
                  ref={heading}
                  tabIndex={-1}
                  className="text-xl font-bold text-[#0f172a] outline-none dark:text-slate-100"
                >
                  Before you begin
                </h2>
                <p className="mt-1.5 text-xs leading-5 text-[#64748b] dark:text-slate-300">
                  {consentDocument === "terms"
                    ? "Review the visitor terms and privacy notice for Camp General Rafael T. Crame."
                    : "Review how Camp-Navi processes your visit data under Republic Act No. 10173."}
                </p>

                {consentDocument === "terms" && (
                  <div className="mt-4">
                    <p className="text-[10px] font-bold tracking-[0.6px] text-[#64748b] uppercase dark:text-slate-400">
                      WHAT YOU'LL NEED
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d3e4e3] bg-[#f2f8f8] px-2.5 py-1 text-[11px] font-medium text-[#214557] dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-200">
                        <IdCard size={12} aria-hidden="true" className="text-[#087f78] dark:text-teal-300" />
                        Valid ID
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d3e4e3] bg-[#f2f8f8] px-2.5 py-1 text-[11px] font-medium text-[#214557] dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-200">
                        <Camera size={12} aria-hidden="true" className="text-[#087f78] dark:text-teal-300" />
                        Camera
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d3e4e3] bg-[#f2f8f8] px-2.5 py-1 text-[11px] font-medium text-[#214557] dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-200">
                        <LocateFixed size={12} aria-hidden="true" className="text-[#087f78] dark:text-teal-300" />
                        Location
                      </span>
                    </div>
                  </div>
                )}

                <nav
                  aria-label="Consent documents"
                  className="mt-4 grid grid-cols-2 gap-1 rounded-[10px] border border-[#e2e8f0] bg-[#f1f5f9] p-1 dark:border-slate-700 dark:bg-slate-950"
                >
                  <button
                    type="button"
                    aria-current={consentDocument === "terms" ? "step" : undefined}
                    disabled={working}
                    onClick={() => showConsentDocument("terms")}
                    className={`relative flex min-h-11 w-full items-center justify-center gap-1.5 rounded-[7px] px-2.5 py-2 text-center text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#087f78] ${
                      consentDocument === "terms"
                        ? "bg-white text-[#087f78] shadow-2xs dark:bg-slate-900 dark:text-teal-300"
                        : "text-slate-600 enabled:hover:bg-white/60 dark:text-slate-300 dark:enabled:hover:bg-slate-800"
                    }`}
                  >
                    <span>1. Visitor terms</span>
                    {accepted && (
                      <CheckCircle2 size={14} className="shrink-0 text-[#087f78] dark:text-teal-300" aria-label="Agreed" />
                    )}
                    {consentDocument === "terms" && (
                      <span aria-hidden="true" className="absolute right-2 bottom-0 left-2 h-[2.5px] rounded-full bg-[#087f78]" />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-current={consentDocument === "privacy" ? "step" : undefined}
                    disabled={!accepted || working}
                    onClick={() => showConsentDocument("privacy")}
                    className={`relative flex min-h-11 w-full items-center justify-center gap-1.5 rounded-[7px] px-2.5 py-2 text-center text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#087f78] disabled:cursor-not-allowed disabled:text-slate-400 dark:disabled:text-slate-500 ${
                      consentDocument === "privacy"
                        ? "bg-white text-[#087f78] shadow-2xs dark:bg-slate-900 dark:text-teal-300"
                        : "text-slate-600 enabled:hover:bg-white/60 dark:text-slate-300 dark:enabled:hover:bg-slate-800"
                    }`}
                  >
                    {!accepted && <Lock size={12} aria-hidden="true" className="shrink-0" />}
                    <span>2. Privacy notice</span>
                    {consent && (
                      <CheckCircle2 size={14} className="shrink-0 text-[#087f78] dark:text-teal-300" aria-label="Consented" />
                    )}
                    {consentDocument === "privacy" && (
                      <span aria-hidden="true" className="absolute right-2 bottom-0 left-2 h-[2.5px] rounded-full bg-[#087f78]" />
                    )}
                  </button>
                </nav>

                <div className="mt-3 rounded-[10px] border border-[#e2e8f0] bg-[#f8fafc] p-3.5 dark:border-slate-700 dark:bg-slate-950">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#0f172a] dark:text-slate-100">
                      {consentDocument === "terms"
                        ? "Civilian visitor terms"
                        : "Privacy notice — Civilian visitor sign-in"}
                    </span>
                    <span className="text-[10px] font-medium text-[#64748b] dark:text-slate-400">
                      {consentDocument === "terms" ? "Tab 1 of 2" : "Tab 2 of 2"}
                    </span>
                  </div>

                  <div hidden={consentDocument !== "terms"}>
                    <div
                      ref={termsPanel}
                      role="region"
                      aria-label="Civilian visitor terms"
                      aria-describedby="visitor-terms-hint"
                      tabIndex={0}
                      className="max-h-[38dvh] overflow-y-auto overscroll-contain rounded-lg bg-white p-3 focus-visible:outline-2 focus-visible:outline-[#087f78] dark:bg-slate-900"
                      onScroll={(event) => {
                        if (hasReachedConsentEnd(event.currentTarget)) setTermsRead(true);
                      }}
                    >
                      <VisitorTerms />
                    </div>
                  </div>

                  <div hidden={consentDocument !== "privacy"}>
                    <div
                      ref={privacyPanel}
                      role="region"
                      aria-label="Data privacy notice"
                      aria-describedby="visitor-privacy-hint"
                      tabIndex={0}
                      className="max-h-[38dvh] overflow-y-auto overscroll-contain rounded-lg bg-white p-3 focus-visible:outline-2 focus-visible:outline-[#087f78] dark:bg-slate-900"
                      onScroll={(event) => {
                        if (hasReachedConsentEnd(event.currentTarget)) setPrivacyRead(true);
                      }}
                    >
                      <VisitorPrivacyNotice />
                    </div>
                  </div>

                  <div className="mt-2.5 border-t border-[#e2e8f0] pt-2.5 dark:border-slate-800">
                    <div className="h-[3px] w-full overflow-hidden rounded-full bg-[#e2e8f0] dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full bg-[#087f78] transition-all ${
                          currentDocumentRead ? "w-full" : "w-1/3"
                        }`}
                      />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px]">
                      <span className="text-[#64748b] dark:text-slate-400">
                        Scroll to end to unlock
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#e6f5f3] px-2 py-0.5 font-semibold text-[#087f78] dark:bg-teal-950 dark:text-teal-300">
                        {consentDocument === "terms"
                          ? termsRead
                            ? "Ready to agree"
                            : "Scroll required"
                          : privacyRead
                            ? "Ready to consent"
                            : "Scroll required"}
                      </span>
                    </div>
                  </div>
                </div>

                {consentDocument === "terms" ? (
                  <label className="mt-3 flex min-h-11 items-start gap-3 text-sm font-semibold leading-5">
                    <input
                      type="checkbox"
                      checked={accepted}
                      disabled={!termsRead || working}
                      aria-labelledby="visitor-terms-checkbox-label"
                      aria-describedby="visitor-terms-hint"
                      onChange={(event) => setAccepted(event.target.checked)}
                      className="mt-0.5 size-5 shrink-0 accent-[#087f78]"
                    />
                    <span className="min-w-0">
                      <span id="visitor-terms-checkbox-label" className="block text-xs sm:text-sm">
                        I agree to the civilian visitor terms.
                      </span>
                      <span
                        id="visitor-terms-hint"
                        aria-live="polite"
                        className={`mt-0.5 block text-xs leading-5 ${
                          !termsRead
                            ? "font-medium text-red-700 dark:text-red-300"
                            : accepted
                              ? "font-medium text-green-700 dark:text-green-300"
                              : "font-medium text-amber-700 dark:text-amber-300"
                        }`}
                      >
                        {accepted
                          ? "Agreed."
                          : termsRead
                            ? "You may now agree."
                            : "Scroll to the end to unlock the checkbox."}
                      </span>
                    </span>
                  </label>
                ) : (
                  <label className="mt-3 flex min-h-11 items-start gap-3 text-sm font-semibold leading-5">
                    <input
                      type="checkbox"
                      checked={consent}
                      disabled={!privacyRead || working}
                      aria-labelledby="visitor-privacy-checkbox-label"
                      aria-describedby="visitor-privacy-hint"
                      onChange={(event) => setConsent(event.target.checked)}
                      className="mt-0.5 size-5 shrink-0 accent-[#087f78]"
                    />
                    <span className="min-w-0">
                      <span id="visitor-privacy-checkbox-label" className="block text-xs sm:text-sm">
                        I give specific consent to the collection and processing described in the privacy notice.
                      </span>
                      <span
                        id="visitor-privacy-hint"
                        aria-live="polite"
                        className={`mt-0.5 block text-xs leading-5 ${
                          !privacyRead
                            ? "font-medium text-red-700 dark:text-red-300"
                            : consent
                              ? "font-medium text-green-700 dark:text-green-300"
                              : "font-medium text-amber-700 dark:text-amber-300"
                        }`}
                      >
                        {consent
                          ? "Consent given."
                          : privacyRead
                            ? "You may now give consent."
                            : "Scroll to the end to unlock the checkbox."}
                      </span>
                    </span>
                  </label>
                )}

                {!token && !demo && (
                  <p
                    role="alert"
                    className="mt-4 text-sm leading-6 text-amber-800 dark:text-amber-200"
                  >
                    A visitor QR link is required. Scan the complete link supplied
                    by a gate officer.
                    {import.meta.env?.DEV && onLoadDemo && (
                      <button
                        type="button"
                        className="ml-2 min-h-11 font-semibold underline"
                        onClick={onLoadDemo}
                      >
                        Load Civilian Demo
                      </button>
                    )}
                  </p>
                )}
              </>
            )}

            {step === "location" && (
              <>
                {locationStatus === "idle" && (
                  <div className="py-3 text-center">
                    <img
                      src={locationMapIllustration}
                      alt=""
                      aria-hidden="true"
                      width={148}
                      height={120}
                      className="mx-auto block h-[120px] w-[148px]"
                    />
                    <h2
                      ref={heading}
                      tabIndex={-1}
                      className="mt-4 text-center text-[21px] leading-[27px] font-bold text-[#0f172a] outline-none dark:text-slate-100"
                    >
                      Turn on location for camp guidance
                    </h2>
                    <p className="mx-auto mt-2.5 max-w-xs text-center text-[13px] leading-5 text-[#64748b] dark:text-slate-300">
                      Camp-Navi uses live GPS during your active visit for turn-by-turn routes and perimeter safety. Location tracking stops automatically when you check out.
                    </p>
                    <div className="mx-auto mt-4 inline-flex items-center gap-1.5 rounded-full border border-[#cbeae6] bg-[#f0f9f8] px-3 py-1.5 text-[11px] font-semibold text-[#087f78] dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
                      <ShieldCheck size={13} aria-hidden="true" />
                      <span>Required for active campus visits · Purged on checkout</span>
                    </div>

                    <div className="mt-6 space-y-2">
                      <button
                        type="button"
                        disabled={working}
                        onClick={enableLocation}
                        className={`${primary} w-full min-h-12 rounded-[10px]`}
                      >
                        <LocateFixed size={17} aria-hidden="true" />
                        <span>{working ? "Checking location…" : "Enable location"}</span>
                      </button>
                      <div className="flex items-center justify-between pt-1 text-xs font-medium text-[#64748b] dark:text-slate-300">
                        <button
                          type="button"
                          disabled={working}
                          onClick={() => setStep("terms")}
                          className="inline-flex min-h-9 items-center gap-1 px-2 hover:text-slate-900 dark:hover:text-slate-100"
                        >
                          <ChevronLeft size={14} aria-hidden="true" />
                          Back to consent
                        </button>
                        <button
                          type="button"
                          disabled={working}
                          onClick={onCancel}
                          className="min-h-9 px-2 hover:text-slate-900 dark:hover:text-slate-100"
                        >
                          Cancel sign-in
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {locationStatus === "granted" && (
                  <>
                    <p className="text-[10px] font-bold tracking-[0.7px] text-[#087f78] uppercase dark:text-teal-300">
                      PERMISSION OUTCOME STATES
                    </p>
                    <h2
                      ref={heading}
                      tabIndex={-1}
                      className="mt-1 text-[19px] font-bold text-[#0f172a] outline-none dark:text-slate-100"
                    >
                      Location permission check
                    </h2>
                    <p className="mt-1 text-xs text-[#64748b] dark:text-slate-300">
                      Live GPS access is ready before starting visit registration.
                    </p>

                    <div className="mt-4 rounded-[14px] border border-[#bce4d7] bg-[#f2f9f6] p-4 dark:border-teal-800 dark:bg-teal-950/40">
                      <div className="flex items-start gap-3">
                        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-[#ddf4ec] text-[#087f78] dark:bg-teal-900 dark:text-teal-300">
                          <CheckCircle2 size={18} aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-bold text-[#0f172a] dark:text-slate-100">
                              Location enabled
                            </p>
                            <span className="rounded-full bg-[#dff4e9] px-2 py-0.5 text-[10px] font-bold tracking-[0.4px] text-[#087f78] dark:bg-teal-900 dark:text-teal-200">
                              VERIFIED
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-[#355c6d] dark:text-slate-300">
                            Live GPS ready for Gate 2 navigation
                          </p>
                        </div>
                      </div>
                      <div className="mt-3 flex items-center gap-1.5 rounded-[7px] bg-[#e4f5eb] px-2.5 py-1.5 text-[11px] font-medium text-[#218365] dark:bg-teal-900/50 dark:text-teal-200">
                        <LocateFixed size={12} aria-hidden="true" />
                        <span>High-accuracy GPS active · Santolan Gate</span>
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        disabled={working}
                        onClick={() => setStep("terms")}
                        className={secondary}
                      >
                        <ChevronLeft size={17} aria-hidden="true" />
                        Back to consent
                      </button>
                      <button
                        type="button"
                        disabled={working}
                        onClick={begin}
                        className={`${primary} flex-1`}
                      >
                        <span>{working ? "Preparing sign-in…" : "Continue to visit details"}</span>
                        <ChevronRight size={17} aria-hidden="true" />
                      </button>
                    </div>
                  </>
                )}

                {locationStatus === "denied" && (
                  <>
                    <p className="text-[10px] font-bold tracking-[0.7px] text-[#087f78] uppercase dark:text-teal-300">
                      PERMISSION OUTCOME STATES
                    </p>
                    <h2
                      ref={heading}
                      tabIndex={-1}
                      className="mt-1 text-[19px] font-bold text-[#0f172a] outline-none dark:text-slate-100"
                    >
                      Location permission check
                    </h2>
                    <p className="mt-1 text-xs text-[#64748b] dark:text-slate-300">
                      Campus navigation requires live GPS access during your visit.
                    </p>

                    <div className="mt-4 rounded-[14px] border border-[#fecdd3] bg-[#fff5f6] p-4 dark:border-rose-800 dark:bg-rose-950/40">
                      <div className="flex items-start gap-3">
                        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-[#ffe4e6] text-[#be123c] dark:bg-rose-900 dark:text-rose-200">
                          <AlertCircle size={18} aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-bold text-[#881337] dark:text-rose-100">
                              Location access blocked
                            </p>
                            <span className="rounded-full bg-[#ffe4e6] px-2 py-0.5 text-[10px] font-bold tracking-[0.4px] text-[#be123c] dark:bg-rose-900 dark:text-rose-200">
                              DENIED
                            </span>
                          </div>
                          <p className="mt-1 text-xs leading-5 text-[#9f1239] dark:text-rose-200">
                            {locationError ||
                              "Allow location in your browser settings, then tap Retry. Need help? Ask the gate officer."}
                          </p>
                        </div>
                      </div>
                      <div className="mt-3 rounded-lg border border-[#fde68a] bg-[#fffaf0] px-2.5 py-2 text-[11px] font-medium text-[#92400e] dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                        Tip: Open site permissions in your address bar → Location → Allow.
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2.5">
                        <button
                          type="button"
                          disabled={working}
                          onClick={enableLocation}
                          className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#be123c] px-3 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                        >
                          <RotateCcw size={13} aria-hidden="true" />
                          <span>{working ? "Retrying…" : "Retry location"}</span>
                        </button>
                        <button
                          type="button"
                          disabled={working}
                          onClick={() => setGateHelpOpen((open) => !open)}
                          className="inline-flex min-h-10 items-center justify-center rounded-lg border border-[#fecdd3] bg-white px-3 py-2 text-xs font-semibold text-[#9f1239] hover:bg-rose-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-200"
                        >
                          Ask gate officer
                        </button>
                      </div>
                      {gateHelpOpen && (
                        <p role="status" className="mt-3 rounded-lg bg-white/80 p-2.5 text-xs leading-5 text-[#881337] dark:bg-slate-900/70 dark:text-rose-200">
                          Present your valid ID to the Gate 2 duty officer for assisted registration or device location setup.
                        </p>
                      )}
                    </div>

                    <p className="mt-3 text-center text-[11px] text-[#94a3b8] dark:text-slate-400">
                      Visit details unlock only after live campus location is enabled.
                    </p>
                    <div className="mt-3 flex justify-between">
                      <button
                        type="button"
                        disabled={working}
                        onClick={() => setStep("terms")}
                        className={secondary}
                      >
                        <ChevronLeft size={17} aria-hidden="true" />
                        Back to consent
                      </button>
                      <button
                        type="button"
                        disabled={working}
                        onClick={onCancel}
                        className={secondary}
                      >
                        Cancel sign-in
                      </button>
                    </div>
                  </>
                )}
              </>
            )}

            {step === "details" && (
              <>
                <h2
                  ref={heading}
                  tabIndex={-1}
                  className="text-xl font-bold text-[#0f172a] outline-none dark:text-slate-100"
                >
                  Tell us about your visit
                </h2>
                <p className="mt-1.5 text-xs leading-5 text-[#64748b] dark:text-slate-300">
                  Tell us your purpose of visit and official destination. Your name will be read from your ID on the next step.
                </p>
                <form
                  className="mt-5"
                  onSubmit={(event) => {
                    event.preventDefault();
                    continueDetails();
                  }}
                >
                  <fieldset disabled={working} className="space-y-4">
                    <label className="block text-sm font-semibold">
                      Purpose of visit
                      <textarea
                        className={control}
                        rows={3}
                        minLength={5}
                        maxLength={500}
                        required
                        value={purpose}
                        onChange={(event) => setPurpose(event.target.value)}
                        placeholder="For example: submit documents at the clearance office"
                      />
                    </label>
                    <SearchablePicker
                      label="Facility you are visiting"
                      listLabel="Visitor facilities"
                      placeholder="Search facilities"
                      clearLabel="Clear facility"
                      emptyMessage="No facilities match your search."
                      value={destinationKey}
                      options={destinations}
                      onChange={setDestinationKey}
                      required
                      theme="visitor"
                    />
                    <div className="rounded-lg border border-[#cde8d7] bg-[#eef8f2] px-3 py-2 text-xs font-semibold text-[#1f6a4a] dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-200">
                      Entry via Gate 2 (Santolan Gate)
                    </div>
                    <p className="text-xs leading-5 text-slate-600 dark:text-slate-300">
                      Only facilities with approved visitor entrances appear here.
                    </p>
                    <div className="flex justify-between gap-3 pt-1">
                      <button
                        type="button"
                        className={secondary}
                        onClick={() => setStep("location")}
                      >
                        <ChevronLeft size={17} />
                        Back to location
                      </button>
                      <button type="submit" className={primary}>
                        Continue to photos
                        <ChevronRight size={17} />
                      </button>
                    </div>
                  </fieldset>
                </form>
              </>
            )}

            {step === "media" && (
              <>
                <h2
                  ref={heading}
                  tabIndex={-1}
                  className="text-xl font-bold text-[#0f172a] outline-none dark:text-slate-100"
                >
                  Take clear photos
                </h2>
                <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
                  Use your camera for each photo. Capturing your ID front automatically extracts your name and ID details. Your face photo is taken live with a timestamp.
                </p>
                <ul className="mt-5 divide-y divide-slate-200 border-y border-slate-200 dark:divide-slate-700 dark:border-slate-700">
                  {kinds.map((kind) => (
                    <li
                      key={kind}
                      className="flex flex-wrap items-center gap-4 py-4"
                    >
                      {media[kind] && (
                        <img
                          className="h-16 w-24 rounded-lg bg-slate-100 object-contain dark:bg-slate-950"
                          src={media[kind]!.previewUrl}
                          alt={`${mediaLabels[kind]} preview`}
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold">
                          {mediaLabels[kind]}
                        </p>
                        <p className="mt-1 flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
                          {media[kind]?.uploaded ? (
                            <>
                              <CheckCircle2 size={14} className="text-[#087f78] dark:text-teal-300" />
                              Photo ready
                            </>
                          ) : (
                            "Camera photo required"
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={working}
                        className={secondary}
                        onClick={() => setCapture(kind)}
                      >
                        <Camera size={17} />
                        {media[kind] ? "Retake" : "Take photo"}
                      </button>
                    </li>
                  ))}
                </ul>
                {media.id_front?.uploaded && (
                  <div className="mt-5 space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-700 dark:bg-slate-950/60">
                    {idDetails?.summary && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#cde8d7] bg-[#eef8f2] px-3 py-2 text-xs font-semibold text-[#1f6a4a] dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-200">
                        <span>ID details detected</span>
                        <span>{idDetails.summary}</span>
                      </div>
                    )}
                    {nameField}
                  </div>
                )}
                <div className="mt-6 flex gap-3">
                  <button
                    type="button"
                    className={secondary}
                    disabled={working}
                    onClick={() => setStep("details")}
                  >
                    <ChevronLeft size={17} />
                    Back
                  </button>
                  <button
                    type="button"
                    className={`${primary} flex-1`}
                    disabled={!mediaReady || working}
                    onClick={continueFromMedia}
                  >
                    Review visit
                    <ChevronRight size={17} />
                  </button>
                </div>
              </>
            )}

            {step === "review" && (
              <>
                <h2
                  ref={heading}
                  tabIndex={-1}
                  className="text-xl font-bold text-[#0f172a] outline-none dark:text-slate-100"
                >
                  Review and start your visit
                </h2>
                <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
                  Check your name and visit details. Starting your visit activates
                  GPS monitoring and notifies the lobby at your destination.
                </p>
                <fieldset disabled={working} className="mt-5 space-y-5">
                  {nameField}
                  <dl className="divide-y divide-slate-200 border-y border-slate-200 text-sm dark:divide-slate-700 dark:border-slate-700">
                    {idDetails?.summary && (
                      <div className="py-4">
                        <dt className="text-slate-600 dark:text-slate-300">
                          ID details
                        </dt>
                        <dd className="mt-1 font-semibold">
                          {idDetails.summary}
                        </dd>
                      </div>
                    )}
                    <div className="py-4">
                      <dt className="text-slate-600 dark:text-slate-300">
                        Purpose
                      </dt>
                      <dd className="mt-1 break-words font-semibold">
                        {purpose}
                      </dd>
                    </div>
                    <div className="py-4">
                      <dt className="text-slate-600 dark:text-slate-300">
                        Facility
                      </dt>
                      <dd className="mt-1 font-semibold">{selected?.name}</dd>
                    </div>
                  </dl>
                  <div className="grid grid-cols-3 gap-3">
                    {kinds.map((kind) => (
                      <div key={kind}>
                        {media[kind] && (
                          <img
                            className="aspect-[4/3] w-full rounded-lg bg-slate-100 object-contain dark:bg-slate-950"
                            src={media[kind]!.previewUrl}
                            alt={mediaLabels[kind]}
                          />
                        )}
                        <p className="mt-2 text-xs font-medium">
                          {mediaLabels[kind]}
                        </p>
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-3">
                    <button
                      type="button"
                      className={secondary}
                      onClick={() => setStep("media")}
                    >
                      <ChevronLeft size={17} />
                      Back
                    </button>
                    <button
                      type="button"
                      className={`${primary} flex-1`}
                      onClick={activate}
                    >
                      {working
                        ? "Starting your visit…"
                        : demo
                          ? "Open demo map"
                          : "Start visit and open map"}
                      <ChevronRight size={17} />
                    </button>
                  </div>
                </fieldset>
              </>
            )}

            {error && (
              <p
                role="alert"
                className="mt-4 rounded-lg bg-rose-50 p-3.5 text-sm leading-6 text-rose-800 dark:bg-rose-950 dark:text-rose-200"
              >
                {error}
              </p>
            )}
          </section>

          {step === "terms" && (
            <footer className="flex items-stretch justify-between gap-2.5 border-t border-[#e2e8f0] bg-white px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900">
              {consentDocument === "terms" ? (
                <>
                  <button type="button" className={secondary} disabled={working} onClick={onCancel}>
                    Not now
                  </button>
                  <button
                    type="button"
                    className={`${primary} flex-1`}
                    disabled={!termsRead || !accepted || working}
                    onClick={() => showConsentDocument("privacy")}
                  >
                    Continue to Privacy Notice <ChevronRight size={17} />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className={secondary}
                    disabled={working}
                    onClick={() => showConsentDocument("terms")}
                  >
                    <ChevronLeft size={17} /> Back
                  </button>
                  <button
                    type="button"
                    className={`${primary} flex-1`}
                    disabled={!termsRead || !privacyRead || !accepted || !consent || working}
                    onClick={proceedToLocation}
                  >
                    Continue to Location
                    <ChevronRight size={17} />
                  </button>
                </>
              )}
            </footer>
          )}
        </div>

        <p className="mt-4 flex items-center justify-center gap-2 text-center text-xs text-slate-600 dark:text-slate-300">
          <ShieldCheck size={15} className="shrink-0 text-[#087f78] dark:text-teal-300" />
          Private one-visit registration. No permanent civilian account is
          created.
        </p>

        {capture && (
          <Suspense fallback={<p role="status">Opening camera…</p>}>
            <VisitorCameraCapture
              kind={capture}
              onClose={() => setCapture(null)}
              onCapture={acceptCapture}
            />
          </Suspense>
        )}
      </div>
    </main>
  );
}
