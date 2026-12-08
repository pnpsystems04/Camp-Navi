import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, ChevronRight, Clock, EllipsisVertical, LocateFixed, MapPin, Maximize2, MonitorSmartphone, Moon, Navigation2, Pause, Play, Search, Sun, X } from "lucide-react";
import type { CivilianDestinationOption } from "../../features/navigation/publishedNavigation";
import type { CivilianActiveTripSummary } from "../../features/navigation/civilianHud";
import CivilianDirectionsSheet from "./CivilianDirectionsSheet";
import type { CivilianHud } from "../../features/navigation/civilianHud";
import CivilianNavigationHud, { CivilianCategoryChips } from "./CivilianNavigationHud";
import type { TravelMode } from "../../features/network/types";
import {
  buildSosRecipientUnits,
  parseVisitorSosDispatchResult,
  sosSkipReasonMessage,
  summarizeSosDispatch,
  type SosGroupStatus,
  type VisitorSosDispatchResult,
  type VisitorSosUnit,
} from "../../lib/visitorSos";

export type CivilianPanel = "search" | "directions" | "actions" | "sos" | null;

/** Readable live-session status; clearing a notice resets dismissal before retry. */
export interface SessionNotice { key: string; title: string; detail: string; actionLabel: string | null }

export interface CivilianNavigationViewProps {
  travelMode?: TravelMode; travelModeChosen?: boolean; onTravelModeChange?: (mode: TravelMode) => void;
  hud: CivilianHud; onOverview: () => void; onRetryGuidance: () => void; onCancelStart: () => void;
  activeTripSummary: CivilianActiveTripSummary | null;
  map: ReactNode; viewToggle: ReactNode;
  routeControls?: ReactNode;
  simulationPlayback?: { playing: boolean; canStart: boolean; onToggle: () => void };
  onFitCampus?: () => void;
  directions: Omit<ComponentProps<typeof CivilianDirectionsSheet>, "isExpanded" | "onToggle" | "hud" | "activeTripSummary" | "onCancelStart" | "onRetryPreview" | "onSosHelp"> & { isDarkMode: boolean; onToggleDarkMode?: () => void };
  query: string; onQueryChange: (value: string) => void;
  panel: CivilianPanel; onPanelChange: (panel: CivilianPanel) => void;
  results: CivilianDestinationOption[]; onSelect: (place: CivilianDestinationOption) => void;
  amenity: string | null; onAmenityChange: (value: string | null) => void;
  gpsMessage: string; onLocate: () => void;
  destinationSearch?: boolean; locateLabel?: string;
  headingControl?: { active: boolean; busy: boolean; heading: number | null; message: string | null; onToggle: () => void; onDismiss: () => void };
  notice?: string | null; mapMessage?: string | null; onRefresh?: () => void; demo?: boolean;
  sessionNotice?: SessionNotice | null; onRetrySession?: () => void;
  onSendSos?: () => Promise<VisitorSosDispatchResult>;
  sosContext?: {
    destinationName?: string | null;
    nearestFacilityName?: string | null;
    gateCode?: string | null;
    onRouteToHealthService?: () => void;
  };
}

const sosUnitDotColor = {
  health_service: "bg-rose-600",
  destination: "bg-[#087f78]",
  nearest: "bg-amber-500",
  gate: "bg-indigo-600",
} as const;

export type SosSendState = "idle" | "sending" | "sent" | "error";

const sosGroupBadgeStyle: Record<SosGroupStatus, string> = {
  queued: "bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-200",
  acknowledged: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  skipped: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  unavailable: "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200",
};

const sosGroupBadgeLabel: Record<SosGroupStatus, string> = {
  queued: "Queued",
  acknowledged: "Acknowledged",
  skipped: "Skipped",
  unavailable: "Unavailable",
};

export async function executeSosSend(
  onSendSos: () => Promise<VisitorSosDispatchResult>,
  setState: (state: SosSendState) => void,
  setDispatch: (dispatch: VisitorSosDispatchResult | null) => void,
): Promise<boolean> {
  setDispatch(null);
  setState("sending");
  try {
    const result = parseVisitorSosDispatchResult(await onSendSos());
    setDispatch(result);
    setState("sent");
    return true;
  } catch {
    setDispatch(null);
    setState("error");
    return false;
  }
}

export function CivilianSosHelpPanel({
  sosState,
  sosDispatch,
  sosUnits,
  canSendSos,
  onSend,
  onClose,
  onRouteToHealthService,
  onReturnToGate,
  helpHeadingRef,
}: {
  sosState: SosSendState;
  sosDispatch: VisitorSosDispatchResult | null;
  sosUnits: VisitorSosUnit[];
  canSendSos: boolean;
  onSend: () => void;
  onClose: () => void;
  onRouteToHealthService?: () => void;
  onReturnToGate: () => void;
  helpHeadingRef?: { current: HTMLHeadingElement | null };
}) {
  const summary = sosState === "sent" && sosDispatch ? summarizeSosDispatch(sosDispatch) : null;
  const headerBadgeLabel = summary
    ? summary.acknowledgedCount === summary.totalGroups
      ? "SOS Acknowledged"
      : summary.partial
        ? "Partial SOS"
        : "SOS Queued"
    : "Immediate dispatch";
  const headerBadgeClass = summary
    ? summary.acknowledgedCount === summary.totalGroups
      ? "bg-emerald-700 text-white"
      : summary.partial
        ? "bg-amber-600 text-white"
        : "bg-rose-700 text-white"
    : "border border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200";

  return (
    <section className="civilian-sos-help civilian-glass-navbar rounded-2xl p-4" aria-label="SOS help">
      <div className="flex items-center gap-2">
        <AlertTriangle size={20} className="shrink-0 text-rose-700 dark:text-rose-300" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 ref={helpHeadingRef} tabIndex={-1} className="text-base font-semibold outline-none">SOS help</h2>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase ${headerBadgeClass}`}>
              {headerBadgeLabel}
            </span>
          </div>
        </div>
        <button type="button" className="civilian-map-action" aria-label="Close SOS help" onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <p className="mt-2 text-sm leading-5">
        {summary
          ? "Your SOS alert has been recorded. Stay visible where you are if safe while responders locate you."
          : "For urgent help, contact the nearest PNP personnel or alert all 4 campus response units right away."}
      </p>
      <div className="mt-3 rounded-xl border border-slate-900/10 bg-white/55 p-3 dark:border-white/10 dark:bg-white/5">
        <p className="text-[10px] font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
          {summary ? summary.headerLabel : "Target response groups (live GPS & selfie included when available)"}
        </p>
        <ul className="mt-2 space-y-2">
          {sosUnits.map((unit) => {
            const outcome = summary ? sosDispatch?.groups.find((group) => group.kind === unit.kind) : undefined;
            const reasonText = outcome && (outcome.status === "skipped" || outcome.status === "unavailable")
              ? sosSkipReasonMessage(outcome.kind, outcome.reason)
              : null;
            return (
              <li key={unit.kind} className="flex items-start gap-2.5 text-xs">
                <span className={`mt-1 size-2.5 shrink-0 rounded-full ${sosUnitDotColor[unit.kind]}`} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <strong className="block truncate font-semibold text-slate-900 dark:text-slate-100">{unit.label}</strong>
                  <span className="block truncate text-[11px] text-slate-600 dark:text-slate-300">{unit.detail}</span>
                  {reasonText && (
                    <span className="mt-0.5 block text-[11px] font-medium text-amber-800 dark:text-amber-300">
                      {reasonText}
                    </span>
                  )}
                </span>
                {outcome && (
                  <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${sosGroupBadgeStyle[outcome.status]}`}>
                    {outcome.status === "acknowledged" ? <CheckCircle2 size={11} aria-hidden="true" />
                      : outcome.status === "queued" ? <Clock size={11} aria-hidden="true" /> : null}
                    {sosGroupBadgeLabel[outcome.status]}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      {!canSendSos && (
        <p className="mt-2 text-xs leading-5 text-slate-600 dark:text-slate-300">
          SOS sending is unavailable in this view.
        </p>
      )}
      {summary && (
        <p className={`mt-2 text-xs font-semibold ${summary.partial ? "text-amber-900 dark:text-amber-300" : "text-emerald-800 dark:text-emerald-300"}`} role="status">
          {summary.summaryText}
        </p>
      )}
      {sosState === "error" && (
        <p className="mt-2 text-xs font-medium text-rose-700 dark:text-rose-300" role="alert">
          SOS could not be sent. Try again or alert a nearby staff member.
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {canSendSos && sosState !== "sent" && (
          <button type="button" className="min-h-11 flex-1 rounded-full bg-rose-700 px-5 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-60" onClick={onSend} disabled={sosState === "sending"}>
            {sosState === "sending" ? "Sending SOS…" : "Send SOS"}
          </button>
        )}
        {onRouteToHealthService && (
          <button type="button" className="min-h-11 rounded-full bg-[#087f78] px-4 text-sm font-semibold text-white hover:bg-[#066963]" onClick={onRouteToHealthService}>
            Route to PNP General Hospital
          </button>
        )}
        <button type="button" className="min-h-11 rounded-full bg-white/60 px-4 text-sm font-semibold dark:bg-white/10" onClick={onReturnToGate}>
          Show Gate 2 route
        </button>
      </div>
    </section>
  );
}

/** Civilian presentation stays independent of the authoring and review screens. */
export default function CivilianNavigationView({ hud, onOverview, onRetryGuidance, onCancelStart, activeTripSummary, map, viewToggle, routeControls, simulationPlayback, onFitCampus, directions, query, onQueryChange, panel, onPanelChange, results, onSelect, amenity, onAmenityChange, gpsMessage, onLocate, headingControl, notice, mapMessage, onRefresh, demo, sessionNotice, onRetrySession, onSendSos, sosContext, travelMode = "walk", travelModeChosen = true, onTravelModeChange, destinationSearch = false, locateLabel = "Use my GPS location" }: CivilianNavigationViewProps) {
  const [dismissedSession, setDismissedSession] = useState<string | null>(null);
  const [sosState, setSosState] = useState<SosSendState>("idle");
  const [sosDispatch, setSosDispatch] = useState<VisitorSosDispatchResult | null>(null);
  useEffect(() => { if (!sessionNotice) setDismissedSession(null); }, [sessionNotice]);
  const showSession = sessionNotice && sessionNotice.key !== dismissedSession;
  const searchArea = useRef<HTMLDivElement>(null);
  const actionsArea = useRef<HTMLDivElement>(null);
  const routeSearchTrigger = useRef<HTMLButtonElement>(null);
  const suppressSearchFocus = useRef(false);
  const actionsTrigger = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const helpHeading = useRef<HTMLHeadingElement>(null);
  const [activeResultKey, setActiveResultKey] = useState<string | null>(null);
  const searchOpen = panel === "search";
  const activeResultIndex = results.findIndex((place) => place.key === activeResultKey);
  const resultId = (key: string) => `civilian_search_result_${encodeURIComponent(key)}`;
  function restoreSearchFocus() {
    suppressSearchFocus.current = true;
    (routeSearchTrigger.current ?? searchInput.current ?? actionsTrigger.current)?.focus();
    suppressSearchFocus.current = false;
  }
  useEffect(() => {
    if (searchOpen && activeResultKey) document.getElementById(resultId(activeResultKey))?.scrollIntoView({ block: "nearest" });
  }, [activeResultKey, searchOpen]);
  const overview = () => {
    onOverview();
    requestAnimationFrame(restoreSearchFocus);
  };
  useEffect(() => { if (panel === "search") searchInput.current?.focus(); }, [panel]);
  useEffect(() => { if (panel === "sos") helpHeading.current?.focus(); }, [panel]);
  useEffect(() => {
    if (panel !== "search" && panel !== "actions" && panel !== "sos") return;
    const closePanel = (event: PointerEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && (event.key !== "Escape" || event.defaultPrevented)) return;
      const area = panel === "actions" ? actionsArea.current : searchArea.current;
      if (event instanceof KeyboardEvent || !area?.contains(event.target as Node)) {
        onPanelChange(null);
        if (event instanceof KeyboardEvent) {
          event.preventDefault();
          requestAnimationFrame(() => { if (panel === "actions" || panel === "sos") actionsTrigger.current?.focus(); else restoreSearchFocus(); });
        }
      }
    };
    document.addEventListener("pointerdown", closePanel);
    document.addEventListener("keydown", closePanel);
    return () => { document.removeEventListener("pointerdown", closePanel); document.removeEventListener("keydown", closePanel); };
  }, [panel, onPanelChange]);
  const command = (action: () => void) => () => {
    onPanelChange(null);
    actionsTrigger.current?.focus();
    action();
  };
  async function sendSos() {
    if (!onSendSos || sosState === "sending") return;
    await executeSosSend(onSendSos, setSosState, setSosDispatch);
  }
  const sosUnits = buildSosRecipientUnits({
    destinationName: sosDispatch?.destinationName ?? sosContext?.destinationName,
    nearestFacilityName: sosDispatch?.nearestFacilityName ?? sosContext?.nearestFacilityName,
    gateCode: sosDispatch?.gate ?? sosContext?.gateCode,
  });
  const actions = <div ref={actionsArea} className="relative shrink-0">
            <button ref={actionsTrigger} id="civilian_more_trigger" type="button" className="civilian-map-action" aria-label="More navigation actions" aria-expanded={panel === "actions"} aria-controls="civilian_navigation_actions" onClick={() => onPanelChange(panel === "actions" ? null : "actions")}><EllipsisVertical size={20} aria-hidden="true" /></button>
            {panel === "actions" && <div id="civilian_navigation_actions" className="civilian-map-popover civilian-more-actions absolute right-0 top-full mt-2" role="group" aria-label="Navigation actions" data-map-occlusion>
              {hud.mode === "active" && <button type="button" onClick={command(() => onPanelChange("search"))}><Search size={18} aria-hidden="true" />Change destination</button>}
              {onFitCampus && <button type="button" onClick={command(onFitCampus)}><Maximize2 size={18} aria-hidden="true" />Show whole campus</button>}
              {directions.onToggleDarkMode && <button type="button" onClick={command(directions.onToggleDarkMode)}>{directions.isDarkMode ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}{directions.isDarkMode ? "Switch to light mode" : "Switch to dark mode"}</button>}
              {directions.onExitNow && <button type="button" onClick={command(directions.onExitNow)}><Navigation2 size={18} aria-hidden="true" />Exit Now</button>}
              <button type="button" className="text-rose-700 dark:text-rose-300" onClick={() => onPanelChange("sos")}><AlertTriangle size={18} aria-hidden="true" />SOS</button>
              {demo && <p className="border-t border-slate-300/60 px-2 pt-3 text-xs text-slate-500 dark:border-slate-600 dark:text-slate-400">Preview mode · Demo campus map</p>}
            </div>}
          </div>;
  return <div className="civilian-navigation relative h-full w-full overflow-hidden bg-slate-100 dark:bg-black" data-theme={directions.isDarkMode ? "dark" : "light"} data-hud-mode={hud.mode} data-directions-expanded={hud.mode !== "explore" && (panel === "directions" || !travelModeChosen)} data-open-panel={panel ?? "none"} data-notice-visible={Boolean(notice)} id="civilian_navigation_viewport">
    <div className="civilian-map-area absolute inset-0" aria-label="Civilian campus map">
      {map}
      <div ref={searchArea} className="civilian-topbar absolute inset-x-3 z-10 mx-auto max-w-2xl space-y-2" data-map-occlusion>
        {hud.mode === "explore" || searchOpen ? <div className="civilian-search-row civilian-glass-navbar flex items-center gap-1 rounded-2xl p-1">
          <label className="flex min-w-0 flex-1 items-center gap-2 pl-3"><Search size={18} aria-hidden="true" className="shrink-0 text-slate-500 dark:text-slate-400" /><input ref={searchInput} id="civilian_search_input" autoComplete="off" className="h-11 min-w-0 w-full bg-transparent text-base placeholder:text-slate-500 dark:placeholder:text-slate-400" role="combobox" aria-autocomplete="list" aria-expanded={searchOpen} aria-controls={searchOpen ? "civilian_facility_results" : undefined} aria-activedescendant={searchOpen && activeResultIndex >= 0 ? resultId(results[activeResultIndex].key) : undefined} aria-label={destinationSearch ? "To: Search campus facilities" : "Search campus facilities"} placeholder={`${destinationSearch ? "To · " : ""}${amenity ? `Search ${amenity.toLowerCase()}…` : "Search facilities or Gate 2…"}`} value={query} onFocus={() => { if (!suppressSearchFocus.current) onPanelChange("search"); }} onClick={() => onPanelChange("search")} onChange={(event) => { setActiveResultKey(null); onQueryChange(event.target.value); onPanelChange("search"); }} onKeyDown={(event) => {
            if ((event.key === "ArrowDown" || event.key === "ArrowUp") && results.length) {
              event.preventDefault();
              onPanelChange("search");
              const next = activeResultIndex < 0 ? (event.key === "ArrowDown" ? 0 : results.length - 1) : (activeResultIndex + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length;
              setActiveResultKey(results[next].key);
            } else if (event.key === "Enter" && activeResultIndex >= 0) {
              event.preventDefault();
              onSelect(results[activeResultIndex]);
              setActiveResultKey(null);
            }
          }} /></label>
          {query && <button type="button" className="civilian-map-action" aria-label="Clear facility search" onClick={() => { setActiveResultKey(null); onQueryChange(""); searchInput.current?.focus(); }}><X size={18} aria-hidden="true" /></button>}
          {actions}
        </div> : <CivilianNavigationHud travelMode={travelMode} hud={hud} actions={actions} searchTrigger={routeSearchTrigger} onSearch={() => onPanelChange("search")} onClear={directions.onClearDirections} onRetry={hud.mode === "preview" && !hud.pending ? directions.onRetryRoute : onRetryGuidance} />}
        {searchOpen && <section id="civilian_facility_search" className="civilian-facility-search civilian-glass-navbar flex flex-col overflow-hidden rounded-2xl" aria-label="Facility search results">
          <div className="civilian-search-heading flex shrink-0 items-center justify-between gap-2 px-4 py-1"><div className="min-w-0"><h2 className="text-sm font-semibold">{amenity ?? "Destinations"}</h2><p className="text-xs text-slate-600 dark:text-slate-300">{results.length} {results.length === 1 ? "place" : "places"}{query.trim() ? " found" : " in Camp Crame"}</p></div><button type="button" className="civilian-map-action" aria-label="Close facility search" onClick={() => { setActiveResultKey(null); onPanelChange(null); requestAnimationFrame(restoreSearchFocus); }}><X size={18} aria-hidden="true" /></button></div>
          {routeControls}
          <div className="civilian-search-categories"><CivilianCategoryChips selected={amenity} onChange={(value) => { setActiveResultKey(null); onAmenityChange(value); }} /></div>
          <div id="civilian_facility_results" className="civilian-search-results min-h-0 overflow-y-auto overscroll-contain" role="listbox" aria-label="Public facilities">{results.map((place, index) => <button id={resultId(place.key)} type="button" role="option" tabIndex={-1} aria-selected={directions.selectedLocation?.key === place.key} data-highlighted={index === activeResultIndex} key={place.key} className="civilian-search-result flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left" onClick={() => { setActiveResultKey(null); onSelect(place); }}><MapPin size={18} aria-hidden="true" className="civilian-result-pin shrink-0" /><span className="min-w-0 flex-1"><strong className="block break-words text-sm font-semibold leading-5">{place.name}</strong><small className="mt-0.5 block text-xs text-slate-600 dark:text-slate-300">{place.kind === "civilian_gate" ? "Visitor entrance" : place.code}</small></span><ChevronRight size={17} aria-hidden="true" className="shrink-0" /></button>)}</div>
          {!results.length && <div className="civilian-search-empty px-4 py-6"><MapPin size={24} aria-hidden="true" className="mb-3 text-slate-500" /><h3 className="text-sm font-semibold">No destinations found</h3><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Try a shorter name{amenity ? " or clear the category filter" : ", office code, or Gate 2"}.</p><button type="button" className="mt-3 min-h-11 rounded-xl border border-slate-500 px-3 text-sm font-semibold" onClick={() => { setActiveResultKey(null); onQueryChange(""); onAmenityChange(null); searchInput.current?.focus(); }}>Reset search</button></div>}
        </section>}
        {panel === "sos" && (
          <CivilianSosHelpPanel
            sosState={sosState}
            sosDispatch={sosDispatch}
            sosUnits={sosUnits}
            canSendSos={Boolean(onSendSos)}
            onSend={() => void sendSos()}
            onClose={() => { onPanelChange(null); actionsTrigger.current?.focus(); }}
            onRouteToHealthService={
              sosContext?.onRouteToHealthService && !/(hospital|health\s*service)/i.test(directions.selectedLocation?.name ?? "")
                ? command(sosContext.onRouteToHealthService)
                : undefined
            }
            onReturnToGate={command(directions.onReturnToGate)}
            helpHeadingRef={helpHeading}
          />
        )}
        {mapMessage && <div role="status" className="rounded-xl border border-amber-400 bg-amber-50 px-3 py-2 text-xs text-amber-950">{mapMessage}{onRefresh && <button type="button" className="ml-3 min-h-9 font-bold underline" onClick={onRefresh}>Retry map</button>}</div>}
        {headingControl?.message && !panel && <div role="status" className="civilian-heading-message civilian-glass-navbar flex items-center gap-2 rounded-xl pl-3 text-xs"><p className="flex-1 py-2">{headingControl.message}</p><button type="button" className="civilian-map-action" aria-label="Dismiss phone direction message" onClick={headingControl.onDismiss}><X size={18} aria-hidden="true" /></button></div>}
        {notice && <p role="alert" className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900">{notice}</p>}
        {showSession && !searchOpen && panel !== "actions" && panel !== "sos" && <div role="status" aria-live="polite" className="civilian-session-pill civilian-glass-navbar mx-auto flex w-fit max-w-full items-center gap-1 rounded-full py-1 pl-3 pr-1 text-xs" title={sessionNotice.detail}>
          <MonitorSmartphone size={15} aria-hidden="true" className="shrink-0 text-amber-600 dark:text-amber-400" />
          <span className="min-w-0 truncate font-semibold">{sessionNotice.title}</span>
          <span className="sr-only">. {sessionNotice.detail}</span>
          {sessionNotice.actionLabel && onRetrySession && <><span aria-hidden="true" className="text-slate-400">·</span><button type="button" className="min-h-11 shrink-0 rounded-full px-2 font-bold text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-950" onClick={onRetrySession}>{sessionNotice.actionLabel}</button></>}
          <button type="button" className="flex size-11 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800" aria-label="Dismiss live tracking status" onClick={() => setDismissedSession(sessionNotice.key)}><X size={15} aria-hidden="true" /></button>
        </div>}
      </div>
      <div className="civilian-map-control-group" role="group" aria-label={hud.mode === "active" ? "Guidance controls" : "Map controls"} data-controls-mode={hud.mode === "active" ? "active" : "browse"} data-map-occlusion>
        {hud.mode === "active" ? <>
          {simulationPlayback && !hud.arrived && (simulationPlayback.playing || simulationPlayback.canStart) && (
            <button type="button" className="civilian-map-action" onClick={simulationPlayback.onToggle}
              aria-label={simulationPlayback.playing ? "Pause simulation" : "Resume simulation"}
              title={simulationPlayback.playing ? "Pause simulation" : "Resume simulation"}>
              {simulationPlayback.playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
            </button>
          )}
          <button type="button" className="civilian-map-action" aria-label="Pause guidance and show route overview" title="Overview" onClick={overview}><Maximize2 size={20} aria-hidden="true" /></button>
        </> : <>
          <button type="button" className="civilian-map-action" aria-label={locateLabel} title={locateLabel} onClick={onLocate}><LocateFixed size={20} aria-hidden="true" /></button>
          {viewToggle}
          {headingControl && <button type="button" className="civilian-map-action civilian-heading-control" aria-label={headingControl.active ? "Stop following phone direction and reset north" : "Align map with phone direction"} title={headingControl.active ? "Return to north-up" : "Face the same direction as your phone"}
            aria-pressed={headingControl.active} aria-busy={headingControl.busy} aria-description={headingControl.heading === null ? undefined : `Phone direction ${headingControl.heading} degrees`} disabled={headingControl.busy} onClick={headingControl.onToggle}><Navigation2 size={20} aria-hidden="true" /></button>}
        </>}
      </div>
    </div>
    {hud.mode !== "explore" && <CivilianDirectionsSheet {...directions} travelModeChosen={travelModeChosen} onTravelModeChange={onTravelModeChange} hud={hud} activeTripSummary={activeTripSummary} onCancelStart={onCancelStart}
      onRetryPreview={hud.mode === "preview" && !hud.pending ? directions.onRetryRoute : onRetryGuidance} isExpanded={panel === "directions" || !travelModeChosen} onSosHelp={() => onPanelChange("sos")}
      onToggle={() => onPanelChange(panel === "directions" ? null : "directions")} originStatus={gpsMessage} onLocate={onLocate} />}
  </div>;
}
