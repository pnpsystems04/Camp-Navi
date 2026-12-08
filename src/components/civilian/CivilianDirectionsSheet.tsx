import type { MouseEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronUp,
  Clock,
  Footprints,
  Car,
  PanelLeftClose,
  PanelLeftOpen,
  MapPin,
  Navigation,
  Plus,
  RotateCcw,
  ShieldAlert,
  Users,
  X,
} from "lucide-react";
import crameLogo from "../../../assets/crame-logo.png";
import TravelModePicker from "../network/TravelModePicker";
import type { CivilianActiveTripSummary, CivilianHud } from "../../features/navigation/civilianHud";
import type { CivilianDestinationOption, CivilianGateOption } from "../../features/navigation/publishedNavigation";
import type { RouteGuidanceState } from "../../features/navigation/routeGuidance";
import type { RoadblockAdvisory } from "../../features/navigation/civilianOperations";
import type { FacilityCongestionInfo } from "../../contracts/runtimeOperations";

import type { TravelMode } from "../../features/network/types";

interface CivilianDirectionsSheetProps {
  travelMode?: TravelMode;
  travelModeChosen?: boolean;
  onTravelModeChange?: (mode: TravelMode) => void;
  hud: Exclude<CivilianHud, { mode: "explore" }>;
  activeTripSummary: CivilianActiveTripSummary | null;
  onCancelStart: () => void;
  onRetryPreview: () => void;
  isExpanded: boolean;
  onToggle: () => void;
  facilityCongestion?: FacilityCongestionInfo | null;
  selectedLocation: CivilianDestinationOption | null;
  returningToGate: boolean;
  civilianGate: CivilianGateOption | null;
  displayGateCode: string;
  onStartRoute: () => void;
  simulationStart?: { enabled: boolean; label: string };
  onRequestEndRoute?: () => void;
  isRouteActive?: boolean;
  hasArrived?: boolean;
  onConfirmArrival?: () => void;
  estimatedWalkMinutes: number;
  routeState: { status: RouteGuidanceState["status"]; result: object | null };
  originLabel?: string;
  originDescription?: string;
  originStatus?: string;
  onLocate?: () => void;
  routeSteps: string[];
  routeLoading: boolean;
  routeError: string | null;
  routeReason: string | null;
  roadblockAdvisory: RoadblockAdvisory;
  p95DurationMs: number | null;
  onFocusRoute: () => void;
  onClearDirections: () => void;
  onRetryRoute: () => void;
  onReturnToGate: () => void;
  onSosHelp?: () => void;
  onExitNow?: () => void;
  missionStops?: CivilianDestinationOption[];
  onAddStop?: () => void;
  onRemoveStop?: (index: number) => void;
  currentStopIndex?: number;
  onAdvanceToNextStop?: () => void;
}

export default function CivilianDirectionsSheet({
  hud,
  travelMode = "walk",
  travelModeChosen = true,
  onTravelModeChange,
  activeTripSummary,
  onCancelStart,
  onRetryPreview,
  isExpanded,
  onToggle,
  facilityCongestion,
  selectedLocation,
  returningToGate,
  civilianGate,
  onStartRoute,
  simulationStart,
  onRequestEndRoute,
  isRouteActive = false,
  hasArrived = false,
  onConfirmArrival,
  estimatedWalkMinutes,
  routeState,
  originLabel = "My Location",
  originDescription,
  originStatus,
  onLocate,
  routeSteps,
  routeLoading,
  routeError,
  routeReason,
  roadblockAdvisory,
  onFocusRoute,
  onClearDirections,
  onRetryRoute,
  onReturnToGate,
  onSosHelp,
  onExitNow,
  missionStops = [],
  onAddStop,
  onRemoveStop,
  currentStopIndex = 0,
  onAdvanceToNextStop,
}: CivilianDirectionsSheetProps) {
  const vehicle = travelMode === "vehicle";
  const walking = vehicle ? "vehicle" : "walking", Walking = vehicle ? "Vehicle" : "Walking", walk = vehicle ? "drive" : "walk";
  const TripIcon = vehicle ? Car : Footprints;
  const destinationName = returningToGate
    ? civilianGate?.name ?? "Approved civilian gate unavailable"
    : selectedLocation?.name ?? "Select a destination";
  const destinationCode = returningToGate
    ? civilianGate?.code ?? "UNAVAILABLE"
    : selectedLocation?.code ?? "DESTINATION";
  const routeReady = routeState.status === "ready" && routeState.result !== null;
  const routeHasRoadblock = roadblockAdvisory.kind === "route_conflict";
  const activeEstimatedMinutes = estimatedWalkMinutes;
  const canRequestGps = originLabel === "My Location" && routeState.status === "idle" && !routeError;
  const canStartPreview = travelModeChosen && hud.mode === "preview" && Boolean(selectedLocation || returningToGate) && (routeReady || canRequestGps) && !routeLoading && !routeHasRoadblock && !hud.pending && (simulationStart?.enabled ?? true);
  const compactPreview = hud.mode === "preview" && !hud.pending && !hud.canRetry && !hud.message && hud.minutes !== null && hud.distanceM !== null;
  const startRoute = onStartRoute;
  const railTripSummary = hud.mode === "active"
    ? activeTripSummary?.arrived ? "Arrived" : activeTripSummary ? `${activeTripSummary.remainingMinutes} min · ${activeTripSummary.remainingDistanceM} m` : hud.paused ? "Paused" : "Updating"
    : hud.minutes === null || hud.distanceM === null ? "Waiting" : `${hud.minutes} min · ${hud.distanceM} m`;
  const railTripDescription = hud.mode === "active"
    ? activeTripSummary?.arrived ? "Arrived at destination" : activeTripSummary ? `${activeTripSummary.remainingDistanceM} metres remaining; ${activeTripSummary.remainingMinutes} minutes; arrive ${activeTripSummary.arrivalTime}` : hud.paused ?? "Waiting for a current trip estimate"
    : hud.message ?? (hud.minutes === null || hud.distanceM === null ? `${Walking} route estimate unavailable` : `${hud.distanceM} metres ${walking}; ${hud.minutes} minutes`);
  const requestEndRoute = (event: MouseEvent<HTMLButtonElement>) => {
    event.currentTarget.focus();
    if (onRequestEndRoute) onRequestEndRoute();
    else onClearDirections();
  };
  const activeTripMetrics = hud.mode === "active" && (
    <div className="civilian-trip-summary" role={hud.paused ? "status" : undefined}>
      {hud.paused ? (
        <p className="civilian-trip-status civilian-trip-paused">Trip estimate paused · {hud.paused}</p>
      ) : activeTripSummary?.arrived ? (
        <p className="civilian-trip-status font-bold tabular-nums">Arrived · 0 m remaining</p>
      ) : activeTripSummary ? (
        <>
          <p className="civilian-trip-estimate"><strong>{activeTripSummary.remainingMinutes} min</strong><span>{activeTripSummary.remainingDistanceM} m remaining</span></p>
          <p className="civilian-trip-caption tabular-nums">Arrive {activeTripSummary.arrivalTime} · PHT</p>
        </>
      ) : (
        <p className="civilian-trip-status">Confirming your location at the mapped entrance.</p>
      )}
    </div>
  );

  return (
    <div
      className={`civilian-directions-sheet absolute bottom-0 left-0 right-0 z-[1000] mx-auto w-full max-w-xl overflow-visible px-2 pointer-events-auto transition-[height,width,transform] duration-300 ease-out @min-[768px]/civilian:top-0 @min-[768px]/civilian:right-auto @min-[768px]/civilian:mx-0 @min-[768px]/civilian:max-w-none @min-[768px]/civilian:px-0 ${isExpanded ? "h-[min(82cqh,720px)] @min-[768px]/civilian:h-auto @min-[768px]/civilian:w-[min(30rem,calc(100cqw-2rem))]" : "h-14 @min-[768px]/civilian:h-full @min-[768px]/civilian:w-16"}`}
      data-peek-mode={hud.mode}
      data-compact-preview={compactPreview}
      id="civilian_directions_sheet"
    >
      <section
        className={`civilian-glass-sheet civilian-directions-rail relative h-full overflow-hidden border border-white/30 dark:border-white/10 @min-[768px]/civilian:shadow-2xl @min-[768px]/civilian:rounded-none @min-[768px]/civilian:border-y-0 @min-[768px]/civilian:border-l-0 ${isExpanded ? "rounded-t-[1.5rem] border-b-0" : "rounded-t-[1.25rem]"}`}
        aria-label={isExpanded ? "Civilian directions panel" : `${hud.mode === "preview" ? `${Walking} route preview` : `Active ${walking} trip`} drawer`}
      >
        {isExpanded && (
          <div className="flex h-full min-h-0 flex-col overflow-hidden">
            {/* Mobile-only Minimize Drag Handle Indicator */}
            <div className="flex w-full justify-center pt-2 pb-1 shrink-0 @min-[768px]/civilian:hidden">
              <button
                type="button"
                onClick={onToggle}
                className="flex h-3.5 w-full items-center justify-center cursor-pointer group"
                title="Minimize directions"
                aria-label="Minimize directions" disabled={!travelModeChosen}
              >
                <span className="h-1.5 w-12 rounded-full bg-slate-300 transition-all group-hover:bg-slate-400 dark:bg-slate-600 dark:group-hover:bg-slate-500 group-hover:w-14" />
              </button>
            </div>

            {/* Scrollable Content Container */}
            <div className="civilian-directions-content flex-1 min-h-0 overflow-y-auto px-4 pb-4 pt-1 @min-[640px]/civilian:px-5 space-y-4 scrollbar-thin">
              <header className="civilian-directions-heading pt-1 @min-[768px]/civilian:pt-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="min-w-0 flex-1">
                      <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white">Directions</h2>
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{!travelModeChosen ? "Choose travel mode" : isRouteActive ? `Your ${walking} trip` : `Plan your ${walk}`} · Camp Crame</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {/* Desktop Native Minimize / Collapse Button */}
                    <button
                      type="button"
                      onClick={onToggle}
                      className="hidden @min-[768px]/civilian:inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white/80 px-2.5 py-1 text-xs font-bold text-slate-700 shadow-xs transition-all hover:bg-slate-100 hover:text-slate-900 hover:border-slate-300 dark:border-white/10 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                      title="Minimize directions (Collapse sidebar)"
                      aria-label="Minimize directions" disabled={!travelModeChosen}
                      id="desktop_minimize_directions_btn"
                    >
                      <PanelLeftClose size={15} className="text-slate-500 dark:text-slate-400" aria-hidden="true" />
                      <span className="text-[11px] font-semibold">Minimize</span>
                    </button>
                  </div>
                </div>
              </header>

              {!isRouteActive && onTravelModeChange && <section aria-label="Choose travel mode" className="space-y-2">
                <h3 className="text-base font-semibold">How are you traveling?</h3>
                <TravelModePicker mode={travelModeChosen ? travelMode : null} onChange={onTravelModeChange} />
                <p className="text-sm text-slate-600 dark:text-slate-300">{travelModeChosen ? "Changing mode recalculates the route using permitted paths." : "Choose Walk or Vehicle before we calculate your route."}</p>
              </section>}
              {!travelModeChosen ? <section className="space-y-3" aria-label="Route planning">
                <dl className="divide-y divide-slate-300/70 rounded-xl border border-slate-300/70 bg-white/55 px-3 text-sm dark:divide-white/15 dark:border-white/15 dark:bg-slate-950/35">
                  <div className="grid grid-cols-[3rem_minmax(0,1fr)] gap-2 py-2.5">
                    <dt className="text-slate-600 dark:text-slate-300">From</dt>
                    <dd className="m-0 break-words font-semibold">{originLabel === "My Location" ? "Current GPS location" : originLabel}</dd>
                  </div>
                  <div className="grid grid-cols-[3rem_minmax(0,1fr)] gap-2 py-2.5">
                    <dt className="text-slate-600 dark:text-slate-300">To</dt>
                    <dd className="m-0 break-words font-semibold">{destinationName}</dd>
                  </div>
                </dl>
                <p role="status" className="text-sm text-slate-600 dark:text-slate-300">Select how you are traveling to see the route. Only permitted paths and entrances will be used.</p>
                <button type="button" className="min-h-11 rounded-xl border border-slate-400 px-4 text-sm font-semibold" onClick={onClearDirections}>Cancel route planning</button>
              </section> : <>
              {activeTripMetrics}

              <div className="flex min-h-11 items-center gap-3 text-sm font-semibold" aria-label={`${Walking} route`}>
                <TripIcon size={19} aria-hidden="true" />
                <span>{vehicle ? "Vehicle" : "Walk"}</span>
                <span className="text-xs font-normal text-slate-600 dark:text-slate-300">{estimatedWalkMinutes > 0 ? `${estimatedWalkMinutes} min` : vehicle ? "Permitted vehicle roads" : "Visitor walkways"}</span>
              </div>

              <div className="civilian-route-card relative">
                <div className="relative flex min-h-16 items-center gap-3">
                  <span className="civilian-route-origin flex size-8 shrink-0 items-center justify-center">
                    <Navigation size={16} aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-bold tracking-normal text-slate-500">From</p>
                    <p className="break-words text-sm font-semibold text-slate-900 dark:text-white">{originLabel}</p>
                    {originDescription && <p className="text-xs text-slate-500 dark:text-slate-400">{originDescription}</p>}
                  </div>
                </div>

                {onLocate && <div className="relative mb-2 ml-11">
                  <button type="button" className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-blue-700 dark:border-slate-600 dark:bg-slate-900 dark:text-blue-300" onClick={onLocate}>Refresh GPS location</button>
                  {originStatus && <p role="status" className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{originStatus}</p>}
                </div>}

                <div className="relative mt-3 flex min-h-16 items-center gap-3">
                  <span className="civilian-route-destination flex size-8 shrink-0 items-center justify-center">
                    <MapPin size={16} aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-bold tracking-normal text-slate-500">To</p>
                    <p className="break-words text-sm font-semibold text-slate-900 dark:text-white">{destinationName}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      {!returningToGate && <span className="text-xs text-slate-500 dark:text-slate-400">{destinationCode}</span>}
                      {selectedLocation?.operatingHours && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold border ${
                            selectedLocation.isOpenNow
                              ? "border-emerald-200/80 bg-emerald-50 text-emerald-700 dark:border-emerald-800/80 dark:bg-emerald-950/60 dark:text-emerald-300"
                              : "border-amber-200/80 bg-amber-50 text-amber-700 dark:border-amber-800/80 dark:bg-amber-950/60 dark:text-amber-300"
                          }`}
                        >
                          <span className={`size-1.5 rounded-full ${selectedLocation.isOpenNow ? "bg-emerald-700" : "bg-amber-500"}`} />
                          {selectedLocation.isOpenNow ? "Open" : "Closed"} · {selectedLocation.operatingHours}
                        </span>
                      )}
                      {selectedLocation?.accessLevel && selectedLocation.accessLevel !== "public" && (
                        <span className="inline-flex items-center rounded-full border border-rose-200/80 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:border-rose-800/80 dark:bg-rose-950/60 dark:text-rose-300">
                          {selectedLocation.accessLevel === "personnel" ? "Personnel Only" : "Official ID Required"}
                        </span>
                      )}
                      {facilityCongestion && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold border ${
                            facilityCongestion.level === "light"
                              ? "border-emerald-200/80 bg-emerald-50 text-emerald-700 dark:border-emerald-800/80 dark:bg-emerald-950/60 dark:text-emerald-300"
                              : facilityCongestion.level === "moderate"
                              ? "border-amber-200/80 bg-amber-50 text-amber-700 dark:border-amber-800/80 dark:bg-amber-950/60 dark:text-amber-300"
                              : "border-rose-200/80 bg-rose-50 text-rose-700 dark:border-rose-800/80 dark:bg-rose-950/60 dark:text-rose-300"
                          }`}
                          title={`Estimated wait: ~${facilityCongestion.estimatedWaitMinutes} min`}
                        >
                          <span
                            className={`size-1.5 rounded-full ${
                              facilityCongestion.level === "light"
                                ? "bg-emerald-700"
                                : facilityCongestion.level === "moderate"
                                ? "bg-amber-500"
                                : "bg-rose-500"
                            }`}
                          />
                          <Users size={10} className="shrink-0" aria-hidden="true" />
                          <span>{facilityCongestion.label}</span>
                          <span className="opacity-75 font-normal">· ~{facilityCongestion.estimatedWaitMinutes}m wait</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {missionStops.length > 1 && (
                  <div className="space-y-2 mt-2 ml-4">
                    {missionStops.map((stop, index) => {
                      const isCompleted = index < currentStopIndex;
                      const isCurrent = index === currentStopIndex;
                      return (
                        <div
                          key={`stop-${index}-${stop.key}`}
                          className={`flex items-center gap-3 rounded-xl border p-2.5 transition-all ${
                            isCurrent
                              ? "border-blue-500 bg-blue-50/80 dark:border-blue-500/40 dark:bg-blue-950/40"
                              : isCompleted
                              ? "border-slate-200 bg-slate-50 opacity-60 dark:border-white/5 dark:bg-white/5"
                              : "border-slate-200/80 bg-white/70 dark:border-white/10 dark:bg-white/5"
                          }`}
                        >
                          <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-700 dark:bg-slate-900/60 dark:text-slate-300">
                            {isCompleted ? <CheckCircle2 size={14} aria-hidden="true" /> : index + 1}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="break-words text-sm font-semibold text-slate-900 dark:text-white">
                              {stop.name}
                            </p>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400">
                              Stop {index + 1} · {stop.code}
                            </p>
                          </div>
                          {onRemoveStop && (
                            <button
                              type="button"
                              onClick={() => onRemoveStop(index)}
                              className="flex size-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-200 hover:text-slate-600 dark:hover:bg-white/10 dark:hover:text-white cursor-pointer"
                              title="Remove stop"
                              aria-label={`Remove stop ${stop.name}`}
                            >
                              <X size={14} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {onAddStop && missionStops.length < 4 && (
                  <button
                    type="button"
                    onClick={onAddStop}
                    className="ml-11 mt-1 flex min-h-11 items-center gap-2 text-sm font-bold text-blue-700 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 cursor-pointer"
                    id="add_route_stop_btn"
                  >
                    <Plus size={18} aria-hidden="true" />
                    <span>Add stop</span>
                  </button>
                )}
                <p className="civilian-route-policy mt-4 flex items-start gap-2 text-xs leading-5"><ShieldAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" /><span>{vehicle ? "Use authorized vehicle roads and drop-off points. Follow posted directions and yield at pedestrian crossings." : "Follow authorized visitor walkways. Avoid restricted areas."}</span></p>
              </div>


              {/* Ready to Start (GO) / Route Info - Scrollable Action Card */}
              {!isRouteActive && (selectedLocation || returningToGate) && (
                <div id="directions_bottom_actions" className="pt-0.5">
                  <div className="civilian-start-summary flex w-full min-w-0 items-center justify-between gap-3 rounded-xl px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                        {routeReady
                          ? `${activeEstimatedMinutes} min ${walk}`
                          : routeLoading
                            ? "Calculating route…"
                            : `${Walking} route`}
                      </p>
                      <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                        {hud.mode === "preview" && hud.message && hud.message !== originStatus ? hud.message : routeReady && routeReason ? routeReason : destinationName}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={startRoute}
                      disabled={!canStartPreview}
                      aria-busy={routeLoading || (hud.mode === "preview" && hud.pending)}
                      aria-label={routeHasRoadblock ? "Navigation unavailable because a temporary closure intersects the route" : hud.mode === "preview" && hud.pending ? "Waiting for a fresh location" : routeLoading ? "Calculating route" : simulationStart?.label ?? (canRequestGps ? `Get location and start navigation to ${destinationName}` : `Start navigation to ${destinationName}`)}
                      className="group relative inline-flex shrink-0 rounded-xl focus:outline-none disabled:cursor-not-allowed cursor-pointer"
                      id="go_route_btn"
                    >
                      <span className={`flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold group-disabled:opacity-50 ${routeHasRoadblock ? "bg-rose-700 text-white" : "bg-emerald-700 text-white group-hover:bg-emerald-800"}`}>
                        <TripIcon size={15} aria-hidden="true" />
                        <span>{routeHasRoadblock ? "Closed" : hud.mode === "preview" && hud.pending ? "Waiting…" : routeLoading ? "…" : simulationStart?.label ?? (canRequestGps ? "Get GPS & start" : vehicle ? "Start drive" : "Start walk")}</span>
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {routeHasRoadblock && roadblockAdvisory.message && (
                <div role="alert" className="rounded-2xl border border-rose-400 bg-rose-50 p-3 text-sm text-rose-950 shadow-sm dark:border-rose-700 dark:bg-rose-950/70 dark:text-rose-100">
                  <div className="flex items-start gap-2">
                    <ShieldAlert size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="font-semibold">Temporary closure intersects this route</p>
                      <p className="mt-1 text-xs leading-relaxed">{roadblockAdvisory.message}</p>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" onClick={onFocusRoute} className="min-h-11 rounded-xl bg-rose-700 px-4 text-xs font-bold text-white">Review on map</button>
                    {!returningToGate && civilianGate && <button type="button" onClick={onReturnToGate} className="min-h-11 rounded-xl border border-rose-400 bg-white px-4 text-xs font-bold text-rose-700 dark:bg-slate-950 dark:text-rose-200">Return to Gate 2</button>}
                  </div>
                </div>
              )}

              {hud.mode === "preview" && hud.message && hud.message !== originStatus && !routeError && !routeHasRoadblock && (
                <div className="rounded-2xl border border-amber-300 bg-amber-50/90 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100">
                  <p role="status" className="text-xs leading-5">{hud.message}</p>
                  {(hud.pending || hud.canRetry) && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" onClick={onRetryPreview} className="min-h-11 rounded-xl bg-blue-700 px-4 text-xs font-bold text-white">Retry</button>
                      {hud.pending && <button type="button" onClick={onCancelStart} className="min-h-11 rounded-xl border border-amber-500 px-4 text-xs font-bold">Cancel start</button>}
                    </div>
                  )}
                </div>
              )}

              {routeReady && !routeHasRoadblock && (
                <div className="civilian-route-steps rounded-2xl text-sm text-slate-700 dark:text-slate-200">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold tracking-normal text-blue-700 dark:text-blue-300">
                      <Clock size={15} aria-hidden="true" /> Step-by-step directions
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                      type="button"
                      onClick={onFocusRoute}
                      className="flex items-center gap-1 text-[11px] font-bold text-blue-700 hover:text-blue-800 dark:text-blue-400 cursor-pointer"
                    >
                      <Navigation size={13} aria-hidden="true" />
                      <span>Focus map</span>
                    </button>
                    </div>
                  </div>
                  <ol className="mt-2.5 divide-y divide-slate-300/70 border-t border-slate-300/70 dark:divide-white/15 dark:border-white/15">
                    {routeSteps.map((step, index) => (
                      <li key={`${step}-${index}`} className="flex items-start gap-2 py-2.5 leading-5">
                        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-blue-500 text-[10px] font-semibold text-white">{index + 1}</span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {routeError && (
                <div role="alert" className="civilian-route-error rounded-xl border border-rose-500 bg-rose-50 p-3 text-sm text-rose-950 dark:bg-rose-950/60 dark:text-rose-100">
                  <p className="font-bold">{routeError}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" onClick={onRetryRoute} className="min-h-11 rounded-xl bg-rose-700 px-4 font-bold text-white">Retry route</button>
                    {!returningToGate && civilianGate && <button type="button" onClick={onReturnToGate} className="min-h-11 rounded-xl border border-rose-500 px-4 font-semibold">Return to Gate 2</button>}
                    <button type="button" onClick={onClearDirections} className="min-h-11 rounded-xl border border-slate-500 px-4 font-semibold">Clear route</button>
                  </div>
                </div>
              )}


              {/* Route Completion & Cancellation (Google Maps / Apple Maps style) */}
              {isRouteActive && routeReady && (
                <div className="pt-2 pb-1 space-y-2">
                  {hasArrived ? (
                    <div className="camp-enter rounded-2xl border-2 border-emerald-500 bg-emerald-50/95 dark:bg-emerald-950/80 p-3.5 text-center shadow-md">
                      <div className="mx-auto mb-1.5 flex size-10 items-center justify-center rounded-full bg-emerald-700 text-white shadow-xs">
                        <CheckCircle2 size={20} aria-hidden="true" />
                      </div>
                      <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-100">
                        {missionStops && currentStopIndex < missionStops.length ? `Arrived at Stop ${currentStopIndex + 1}!` : "You have arrived!"}
                      </p>
                      <p className="mt-0.5 text-[11px] text-emerald-700 dark:text-emerald-300">
                        {missionStops && currentStopIndex < missionStops.length ? missionStops[currentStopIndex].name : `Welcome to ${destinationName}`}
                      </p>
                      {missionStops && currentStopIndex < missionStops.length && onAdvanceToNextStop ? (
                        <button
                          type="button"
                          onClick={onAdvanceToNextStop}
                          className="mt-2.5 w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-800 text-white font-semibold text-xs rounded-xl shadow-md transition-all active:scale-95 cursor-pointer"
                          id="proceed_next_stop_btn"
                        >
                          Proceed to Next Stop ({currentStopIndex + 1 === missionStops.length ? destinationName : missionStops[currentStopIndex + 1]?.name})
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={onConfirmArrival ?? requestEndRoute}
                          className="mt-2.5 w-full py-2.5 px-4 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-xs rounded-xl shadow-md transition-all active:scale-95 cursor-pointer"
                          id="sheet_arrival_done_btn"
                        >
                          Finish directions
                        </button>
                      )}
                      {onExitNow && !returningToGate && <>
                        <button type="button" onClick={onExitNow} className="mt-2 min-h-11 w-full rounded-xl border border-emerald-700 px-4 text-sm font-semibold text-emerald-900 dark:text-emerald-100">Exit Now</button>
                        <p className="mt-2 text-xs text-emerald-900 dark:text-emerald-100">Get directions to Gate 2 from your current location. Your visit stays active.</p>
                      </>}
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={onConfirmArrival ?? requestEndRoute}
                        className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50/90 py-2.5 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-700 hover:text-white dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-700 dark:hover:text-white transition-all cursor-pointer shadow-xs active:scale-98"
                        title="Mark arrived at building (Google / Apple Maps style Done)"
                        id="sheet_arrived_done_btn"
                      >
                        <CheckCircle2 size={16} aria-hidden="true" />
                        <span>Done / Arrived</span>
                      </button>
                      <button
                        type="button"
                        onClick={requestEndRoute}
                        className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/80 py-2.5 px-3 text-xs font-bold text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:border-rose-800 dark:hover:bg-rose-950/50 dark:hover:text-rose-300 transition-all cursor-pointer shadow-xs active:scale-98"
                        title="End or cancel active route"
                        id="sheet_end_route_btn"
                      >
                        <X size={15} aria-hidden="true" />
                        <span>End directions</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {isRouteActive && !routeReady && (
                <div className="mt-2 rounded-2xl border border-amber-300 bg-amber-50/90 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100">
                  <p role="status" className="text-xs leading-5">
                    {routeLoading ? `Updating the ${walking} route from your location…` : routeError || `Guidance is paused until a current ${walking} route is ready.`}
                  </p>
                  <button
                    type="button"
                    onClick={requestEndRoute}
                    className="mt-2 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-rose-700 px-3 text-xs font-bold text-white shadow-sm hover:bg-rose-800 focus-visible:ring-2 focus-visible:ring-rose-500"
                    aria-label={`End ${walking} route to ${destinationName}`}
                    id="sheet_end_route_btn"
                  >
                    <X size={15} aria-hidden="true" /> End directions
                  </button>
                </div>
              )}

              </>}
            </div>
          </div>
        )}

        {!isExpanded && (
          <>
            <div className={`civilian-drawer-peek flex h-full w-full flex-col gap-1 px-3 pt-1 pb-1 @min-[768px]/civilian:hidden ${compactPreview ? "justify-center" : ""}`}>
              <div className="civilian-drawer-header flex min-h-11 items-center">
                <button
                  type="button"
                  onClick={onToggle}
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl px-1 text-left focus-visible:ring-2 focus-visible:ring-amber-500"
                  aria-label={`Expand ${hud.mode === "preview" ? "route preview" : "active trip"} drawer`}
                  aria-expanded={false}
                  aria-controls="civilian_directions_sheet"
                  title="Show route details"
                >
                  <span className={`flex shrink-0 items-center justify-center p-0.5 ${compactPreview ? "size-7" : "size-9"}`}>
                    <img src={crameLogo} alt="" className="size-full object-contain" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold text-slate-900 dark:text-white">
                      {hud.destination}
                    </span>
                    {compactPreview ? <span className="civilian-peek-estimate block truncate text-xs text-slate-600 dark:text-slate-300 tabular-nums"><strong className="font-semibold">{hud.minutes} min</strong> · {hud.distanceM} m {walk}</span> : <span className="block truncate text-[10px] text-slate-500 dark:text-slate-400">
                      {hud.mode === "preview" ? hud.origin : hud.paused ? "Guidance paused" : `Active ${walking} trip`}
                    </span>}
                  </span>
                  <ChevronUp size={17} className="shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                </button>

                {hud.mode === "preview" && (
                  <button
                    type="button"
                    onClick={startRoute}
                    disabled={!canStartPreview}
                    aria-busy={hud.pending || routeLoading}
                    aria-label={hud.pending ? "Waiting for a fresh location" : routeLoading ? `Calculating ${walking} route` : simulationStart?.label ?? (canRequestGps ? `Get location and start ${walking} navigation to ${hud.destination}` : `Start ${walking} navigation to ${hud.destination}`)}
                    className="civilian-drawer-go min-h-11 min-w-14 px-3 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {hud.pending ? "WAIT" : routeLoading ? "…" : simulationStart?.label ?? "GO"}
                  </button>
                )}

                {hud.mode === "active" && hud.arrived && onConfirmArrival ? (
                  <button
                    type="button"
                    onClick={onConfirmArrival}
                    className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 focus-visible:ring-2 focus-visible:ring-emerald-500"
                    aria-label={`Confirm arrival at ${hud.destination}`}
                  >
                    <CheckCircle2 size={16} aria-hidden="true" /> Done
                  </button>
                ) : hud.mode === "active" && onRequestEndRoute && !simulationStart ? (
                  <button
                    type="button"
                    onClick={requestEndRoute}
                    className="min-h-11 shrink-0 rounded-xl bg-rose-700 px-3 text-xs font-semibold text-white shadow-sm hover:bg-rose-800 focus-visible:ring-2 focus-visible:ring-rose-500"
                    aria-label={`End ${walking} route to ${hud.destination}`}
                  >
                    End directions
                  </button>
                ) : null}
              </div>

              {hud.mode === "preview" && !compactPreview && (
                <div className="civilian-route-summary min-h-0 flex-1" data-recovery={hud.pending || hud.canRetry}>
                  <p role="status" className="civilian-trip-status line-clamp-3">{hud.message || routeError || (hud.pending || hud.canRetry ? `${Walking} estimate unavailable. Retry to update the route.` : `${Walking} estimate unavailable. Expand for route details.`)}</p>
                  {hud.pending ? (
                    <div className="civilian-route-recovery-actions">
                      <button type="button" onClick={onRetryPreview}>Retry</button>
                      <button type="button" onClick={onCancelStart}>Cancel start</button>
                    </div>
                  ) : hud.canRetry && (
                    <div className="civilian-route-recovery-actions"><button type="button" onClick={onRetryPreview}>Retry</button></div>
                  )}
                </div>
              )}

              {hud.mode === "active" && (
                <div className="min-h-0 flex-1 [&>div]:h-full">{activeTripMetrics}</div>
              )}
            </div>

            {/* Desktop View: Collapsed Sidebar Rail */}
            <div className="hidden h-full flex-col items-center justify-between p-2 @min-[768px]/civilian:flex @min-[768px]/civilian:pt-4 @min-[768px]/civilian:pb-4 w-full">
              <div className="flex flex-col items-center gap-3 w-full">
                {/* Primary Expand Directions Button */}
                <button
                  type="button"
                  onClick={onToggle}
                  className="group relative flex w-full flex-col items-center justify-center rounded-xl border border-slate-200/90 bg-slate-50/90 py-2.5 px-1 text-slate-700 shadow-xs transition-all hover:scale-[1.03] hover:bg-slate-100 hover:border-slate-300 dark:border-slate-800/90 dark:bg-slate-950/70 dark:text-slate-300 dark:hover:bg-slate-900/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 cursor-pointer"
                  title={selectedLocation ? `Expand directions: ${selectedLocation.name}` : "Expand directions sidebar"}
                  aria-label={selectedLocation ? `Expand directions: ${selectedLocation.name}` : "Expand directions sidebar"}
                  aria-expanded={false}
                  aria-controls="civilian_directions_sheet"
                  id="desktop_expand_directions_btn"
                >
                  <PanelLeftOpen size={18} className="transition-transform group-hover:translate-x-0.5 text-slate-600 dark:text-slate-400" aria-hidden="true" />
                  <span className="mt-1 text-[9px] font-semibold uppercase tracking-tight">Open</span>
                </button>

                {/* SOS help stays separate from gate navigation. */}
                {onSosHelp && (
                  <button
                    type="button"
                    onClick={onSosHelp}
                    className="group relative flex w-full flex-col items-center justify-center rounded-xl border border-rose-300/80 bg-rose-50/90 py-2 px-1 text-rose-700 shadow-xs transition-all hover:scale-[1.03] hover:bg-rose-700 hover:text-white hover:border-rose-600 dark:border-rose-800/80 dark:bg-rose-950/60 dark:text-rose-300 dark:hover:bg-rose-700 dark:hover:text-white cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                    title="Open SOS help"
                    aria-label="Open SOS help"
                    id="desktop_rail_sos_btn"
                  >
                    <AlertTriangle size={17} className="transition-transform group-hover:scale-110 text-rose-600 group-hover:text-white dark:text-rose-400" aria-hidden="true" />
                    <span className="mt-1 text-[9px] font-semibold uppercase tracking-tight">SOS</span>
                  </button>
                )}
                {onExitNow && <button type="button" onClick={onExitNow} className="flex min-h-11 w-full flex-col items-center justify-center gap-1 rounded-xl bg-white/40 px-1 py-2 text-slate-700 dark:bg-white/10 dark:text-slate-200" title="Start navigation to Gate 2" aria-label="Exit Now: start navigation to Gate 2"><Navigation size={17} aria-hidden="true" /><span className="text-[10px]">Exit</span></button>}

                {/* Active Route Indicator when collapsed */}
                  <button
                    type="button"
                    onClick={onToggle}
                    className="group flex w-full flex-col items-center gap-1.5 rounded-xl bg-emerald-50/70 px-1 py-2 text-center transition-colors hover:bg-emerald-100/80 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/60 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                    title={`${hud.mode === "active" ? "Active trip" : `${Walking} route`} to ${destinationName}: ${railTripDescription}. Click to expand.`}
                    aria-label={`${hud.mode === "active" ? "Active trip" : `${Walking} route`} to ${destinationName}, ${railTripDescription}. Click to expand directions.`}
                    aria-expanded={false}
                    aria-controls="civilian_directions_sheet"
                  >
                    <span className="flex size-7 items-center justify-center rounded-lg bg-emerald-700 text-white shadow-xs">
                      <TripIcon size={14} aria-hidden="true" />
                    </span>
                    <span className="max-w-full text-[9px] font-semibold leading-tight text-emerald-800 dark:text-emerald-300">
                      {railTripSummary.split(" · ").map((line) => <span key={line} className="block whitespace-nowrap">{line}</span>)}
                    </span>
                  </button>
                {hud.mode === "preview" && (
                  <>
                    {hud.message && (
                      <button type="button" onClick={onToggle} title={hud.message} aria-label={`Open route details. ${hud.message}`} className="flex min-h-11 w-full flex-col items-center justify-center rounded-xl border border-amber-300 bg-amber-50 px-1 text-[9px] font-bold leading-tight text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100">
                        <ShieldAlert size={15} aria-hidden="true" />
                        <span>{hud.pending ? "GPS wait" : routeHasRoadblock ? "Closed" : "Route status"}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={startRoute}
                      disabled={!canStartPreview}
                      aria-busy={hud.pending || routeLoading}
                      aria-label={hud.pending ? "Waiting for a fresh location" : routeLoading ? `Calculating ${walking} route` : simulationStart?.label ?? (canRequestGps ? `Get location and start ${walking} navigation to ${destinationName}` : `Start ${walking} navigation to ${destinationName}`)}
                      title={canRequestGps ? "Get a fresh GPS location and start when ready" : hud.message || (simulationStart?.label ?? `Start ${walking} navigation to ${destinationName}`)}
                      className="flex min-h-11 w-full items-center justify-center rounded-xl bg-emerald-700 px-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {hud.pending ? "WAIT" : routeLoading ? "…" : routeHasRoadblock ? "CLOSED" : simulationStart?.label ?? "GO"}
                    </button>
                    {(hud.canRetry || hud.pending) && (
                      <button type="button" onClick={onRetryPreview} title="Retry route or location" aria-label={`Retry ${walking} route or location`} className="flex min-h-11 w-full items-center justify-center rounded-xl border border-slate-300 text-slate-700 dark:border-white/20 dark:text-slate-100">
                        <RotateCcw size={16} aria-hidden="true" />
                      </button>
                    )}
                    {hud.pending && (
                      <button type="button" onClick={onCancelStart} title="Cancel start" aria-label="Cancel start and stop waiting for GPS" className="flex min-h-11 w-full items-center justify-center rounded-xl border border-slate-300 text-slate-700 dark:border-white/20 dark:text-slate-100">
                        <X size={16} aria-hidden="true" />
                      </button>
                    )}
                  </>
                )}

                {hud.mode === "active" && (hud.arrived && onConfirmArrival ? (
                  <button type="button" onClick={onConfirmArrival} title="Confirm arrival" aria-label={`Confirm arrival at ${destinationName}`} className="flex min-h-11 w-full items-center justify-center rounded-xl bg-emerald-700 px-1 text-[10px] font-bold text-white">
                    <CheckCircle2 size={16} aria-hidden="true" />
                  </button>
                ) : onRequestEndRoute && !simulationStart ? (
                  <button type="button" onClick={requestEndRoute} title={`End ${walking} route`} aria-label={`End ${walking} route to ${destinationName}`} className="flex min-h-11 w-full items-center justify-center rounded-xl bg-rose-700 px-1 text-[10px] font-bold text-white">
                    End
                  </button>
                ) : null)}
              </div>

            </div>
          </>
        )}
      </section>

    </div>
  );
}
