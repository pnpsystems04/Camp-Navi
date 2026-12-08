import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Bell, ChevronDown, CircleHelp, Construction, MapPin, Phone, QrCode, ShieldAlert, Users, UserRoundCheck } from "lucide-react";
import { establishedBuilderNetwork } from "../../features/network/establishedMap";
import { visitorMapMarkers } from "../../features/network/visitorMarkers";
import type { ActiveSession } from "../../types";
import type { Coordinate, NavigationNetwork, NetworkView } from "../../features/network/types";
import NetworkMap from "./NetworkMap";
import { NetworkMonitorViewPicker } from "./NetworkViewPicker";
import { useCampusMapOperations } from "../../hooks/useCampusMapOperations";
import { defaultNetworkView } from "../../features/network/viewMode";

const dateFormatter = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", day: "numeric", month: "short", year: "numeric" });
const timeFormatter = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

function OperationsClock({ connected }: { connected: boolean }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return <time className="admin-monitor-clock" dateTime={new Date(now).toISOString()}>
    <span className="admin-monitor-live-dot" data-connected={connected} aria-hidden="true" />
    <span>{dateFormatter.format(now)} · {timeFormatter.format(now)} PHT</span>
  </time>;
}

function MetricCard({ icon, label, value, detail, tone, active = false, onClick }: {
  icon: ReactNode; label: string; value: string | number; detail: string;
  tone: "teal" | "rose" | "amber" | "blue"; active?: boolean; onClick?: () => void;
}) {
  const content = <>
    <span className="admin-monitor-metric-icon" data-tone={tone} aria-hidden="true">{icon}</span>
    <span className="admin-monitor-metric-content">
      <span className="admin-monitor-metric-label">{label}</span>
      <span className="admin-monitor-metric-value">{value}</span>
      <span className="admin-monitor-metric-detail">{detail}</span>
    </span>
  </>;
  return onClick
    ? <button type="button" className="admin-monitor-metric" data-tone={tone} data-active={active || undefined} title={detail} onClick={onClick}>{content}</button>
    : <div className="admin-monitor-metric" data-tone={tone} data-active={active || undefined} title={detail}>{content}</div>;
}

export default function NetworkVisitorMap({
  network, loading, error, sessions, locate, onSelectVisitor, onOpenLobby, onOpenRoadblocks,
  onOpenVisitorQr, onOpenNotifications, onOpenActivity, onOpenArrivals, arrivalMetric,
  totalToday, routeNoticeCount, hasLiveSnapshot, connected, selectedOverlay,
  dark = false, renderLayout,
}: {
  network: NavigationNetwork | null; loading: boolean; error: string | null;
  sessions: ActiveSession[]; locate: Coordinate | null; onSelectVisitor: (id: string) => void; dark?: boolean;
  onOpenLobby: () => void; onOpenRoadblocks: () => void; onOpenVisitorQr: () => void;
  onOpenNotifications: () => void; onOpenActivity: () => void; onOpenArrivals: () => void;
  arrivalMetric: { label: string; count?: number; status: "loading" | "ready" | "unavailable" } | null;
  totalToday: number; routeNoticeCount: number; hasLiveSnapshot: boolean;
  connected: boolean; selectedOverlay?: ReactNode;
  renderLayout: (map: ReactNode) => ReactNode;
}) {
  const [view, setView] = useState<NetworkView>(() => defaultNetworkView("admin"));
  const [showFacilities, setShowFacilities] = useState(true);
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(timer); }, []);
  const operations = useCampusMapOperations();
  const displayed = useMemo(() => establishedBuilderNetwork(network, null, null), [network]);
  const visitors = useMemo(() => visitorMapMarkers(sessions), [sessions, now]);
  const activeRoadblocks = operations.roadblocks.filter(block => block.isActive && Date.parse(block.startsAt) <= now && Date.parse(block.expiresAt) > now);
  const restrictedCount = sessions.filter(session => session.isInRestrictedZone).length;
  const outsideCount = sessions.filter(session => !session.isGeofenced).length;
  const theme = dark ? "dark" : "light";
  const feedReady = connected && hasLiveSnapshot;
  const feedMessage = connected ? "Waiting for live feed" : "Live feed unavailable";
  const totalDetail = feedReady ? "Check-ins today · PHT" : feedMessage;
  const hasUnreadNotice = (feedReady && routeNoticeCount > 0) || (arrivalMetric?.label === "Unread arrivals" && (arrivalMetric.count ?? 0) > 0);
  const actionControls = <div className="admin-monitor-map-controls" role="group" aria-label="Visitor map actions">
    <button type="button" className="network-button admin-monitor-btn-primary" onClick={onOpenVisitorQr}><QrCode size={15} aria-hidden="true" />Visitor QR</button>
    <button type="button" className="network-button admin-monitor-btn" onClick={onOpenLobby}><Phone size={15} aria-hidden="true" />Lobby</button>
    <button type="button" className="network-button admin-monitor-btn admin-monitor-btn-toggle" aria-pressed={showFacilities} title="Show facility names and mapped outlines. Zoom in to reveal crowded names." onClick={() => setShowFacilities(value => !value)}><MapPin size={15} aria-hidden="true" />Facilities</button>
    <button type="button" className="network-button admin-monitor-btn admin-monitor-btn-notif" aria-label="Notification" title="Notification" data-unread={hasUnreadNotice || undefined} onClick={onOpenNotifications}><Bell size={15} aria-hidden="true" /><span className="admin-monitor-notif-label">Notification</span>{hasUnreadNotice && <span className="admin-monitor-unread-dot" aria-hidden="true" />}</button>
    <NetworkMonitorViewPicker view={view} onChange={setView} />
  </div>;

  return <>
    <header className="network-workspace network-monitor-header network-monitor-toolbar" data-theme={theme}>
      <div className="admin-monitor-topline">
        <div className="network-monitor-heading">
          <div className="network-monitor-title">
            <h2>Visitor map</h2>
            <details className="network-monitor-help"><summary aria-label="About visitor locations" title="Location accuracy and map help"><CircleHelp size={14} aria-hidden="true" /></summary><p>Reported positions may be approximate. A hollow dot shows a last known location. Select a dot for visitor details. Zoom in to reveal more facility names.</p></details>
          </div>
          <OperationsClock connected={connected} />
        </div>
      </div>
      <section className="admin-monitor-metrics" aria-label="Visitor map overview">
        <MetricCard icon={<Users size={15} />} label="All visitors" value={feedReady ? totalToday : "—"}
          detail={totalDetail} tone="teal" active={feedReady && totalToday > 0} />
        <MetricCard icon={<ShieldAlert size={15} />} label="Route notices" value={feedReady ? routeNoticeCount : "—"}
          detail={feedReady ? `${restrictedCount} restricted · ${outsideCount} outside boundary` : feedMessage}
          tone="rose" active={feedReady && routeNoticeCount > 0} onClick={onOpenActivity} />
        {arrivalMetric && <MetricCard icon={<UserRoundCheck size={15} />} label={arrivalMetric.label} value={arrivalMetric.count ?? "—"}
          detail={arrivalMetric.status === "loading" ? "Loading arrivals…" : arrivalMetric.status === "unavailable" ? "Count unavailable" : arrivalMetric.label === "Expected visitors" ? "Active visits · assigned facilities" : "Unread arrival notifications"}
          tone="amber" active={(arrivalMetric.count ?? 0) > 0} onClick={onOpenArrivals} />}
        <MetricCard icon={<Construction size={15} />} label="Active roadblocks" value={activeRoadblocks.length || "—"}
          detail={operations.roadblockError ? "Closure status unavailable" : activeRoadblocks.length ? "Currently active" : "View roadblocks"}
          tone="blue" active={activeRoadblocks.length > 0} onClick={onOpenRoadblocks} />
      </section>
      <div className="network-monitor-actions">
        <div className="admin-monitor-desktop-actions">{actionControls}</div>
        <details className="admin-monitor-mobile-actions" onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
        }} onKeyDown={event => {
          if (event.key !== "Escape" || event.defaultPrevented || !event.currentTarget.open) return;
          event.preventDefault();
          event.currentTarget.open = false;
          event.currentTarget.querySelector("summary")?.focus();
        }}>
          <summary>Actions <ChevronDown size={15} aria-hidden="true" /></summary>
          {actionControls}
        </details>
      </div>
    </header>
    {renderLayout(
      <section className="network-workspace network-monitor" data-theme={theme} aria-label="Civilian location monitoring">
        {loading && <p role="status" className="network-notice">Loading campus context…</p>}
        {error && <p role="status" className="network-notice">{error}</p>}
        {operations.roadblockError && <p role="status" className="network-notice">{operations.roadblockError}</p>}
        <div className="network-visitor-map">
          <NetworkMap audience="monitor" network={displayed} view={view} route={null} dark={dark} locate={locate} visitors={visitors} onSelectVisitor={onSelectVisitor} showRestrictedAreas showFacilities={showFacilities} roadblocks={activeRoadblocks} />
          {visitors.length === 0 && <div className="network-monitor-empty" role="status"><strong>No civilian locations to display</strong><span>Dots appear when an active visit sends a valid GPS position.</span></div>}
          <ul className="network-monitor-key admin-monitor-legend" aria-label="Civilian location legend" data-map-occlusion>
            <li title="Recent GPS reports below the stationary threshold"><i data-kind="fresh" aria-hidden="true" />Active GPS</li>
            <li title="GPS reports have stayed within 20 metres of the same point for at least 5 minutes."><i data-kind="stationary" aria-hidden="true" />Stationary (5m+)</li>
            <li title="GPS reported a position in a restricted area"><i data-kind="restricted" aria-hidden="true" />Restricted area</li>
            <li title="GPS reported a position outside Camp Crame"><i data-kind="outside" aria-hidden="true" />Outside Crame</li>
          </ul>
          {selectedOverlay}
        </div>
      </section>
    )}
  </>;
}
