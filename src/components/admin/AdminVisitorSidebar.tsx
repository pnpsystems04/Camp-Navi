import { MapPin } from "lucide-react";
import { connectionStatusForSession } from "../../features/live/liveOperationsState";
import type { VisitorMovementCounts, VisitorMovementFilter as MovementFilter } from "../../features/live/visitorMovement";
import type { ActiveSession } from "../../types";
import VisitorMovementFilter from "../network/VisitorMovementFilter";

const searchIcon = new URL("../../assets/visitor-roster/search.svg", import.meta.url).href;
const attentionIcon = new URL("../../assets/visitor-roster/attention.svg", import.meta.url).href;
const locationIcon = new URL("../../assets/visitor-roster/location.svg", import.meta.url).href;

export const liveConnectionLabel = { fresh: "Active", stale: "Awaiting update", offline: "Offline", expired: "Expired" };

export default function AdminVisitorSidebar({
  visibleOnPhone,
  activeCount,
  attentionCount,
  hasLiveSnapshot,
  connected,
  sessions,
  search,
  onSearch,
  now,
  selectedId,
  onOpen,
  movementCounts,
  movementFilter = "all",
  onMovementFilterChange,
  onViewAlerts,
  onViewAll,
}: {
  visibleOnPhone: boolean;
  activeCount: number;
  attentionCount: number;
  hasLiveSnapshot: boolean;
  connected: boolean;
  sessions: ActiveSession[];
  search: string;
  onSearch: (value: string) => void;
  now: number;
  selectedId?: string;
  movementCounts: VisitorMovementCounts;
  movementFilter?: MovementFilter;
  onMovementFilterChange: (filter: MovementFilter) => void;
  onOpen: (session: ActiveSession) => void;
  onViewAlerts?: () => void;
  onViewAll?: () => void;
}) {
  const orderedSessions = [...sessions].sort((first, second) => {
    const firstNeedsAttention = first.isInRestrictedZone || !first.isGeofenced;
    const secondNeedsAttention = second.isInRestrictedZone || !second.isGeofenced;
    return Number(secondNeedsAttention) - Number(firstNeedsAttention);
  });

  return <aside aria-label="Visitor list" className={`admin-map-sidebar ${visibleOnPhone ? "flex flex-1" : "hidden lg:flex"}`}>
    <section className="admin-surface admin-map-visitor-panel">
      <header className="admin-map-roster-header">
        <div className="min-w-0">
          <div className="admin-map-roster-title-row">
            <h2>Live visitors</h2>
            <span className="admin-map-roster-count">{activeCount}</span>
          </div>
          <p>Monitor movement across the campus</p>
        </div>
        <span className="admin-map-roster-state" data-connected={connected && hasLiveSnapshot}>
          {hasLiveSnapshot ? connected ? "Connected" : "Disconnected" : "Waiting"}
        </span>
      </header>
      <div className="admin-map-roster-search">
        <label className="admin-control admin-map-search flex min-w-0 items-center gap-2">
          <img src={searchIcon} alt="" aria-hidden="true" />
          <input type="search" aria-label="Search active visitors" placeholder="Search name or visitor ID" value={search}
            onChange={event => onSearch(event.target.value)} className="w-full min-w-0 bg-transparent outline-none placeholder:text-[var(--admin-muted)]" />
        </label>
      </div>
      <div className="admin-map-roster-filters">
        <VisitorMovementFilter value={movementFilter} counts={movementCounts} ready={connected && hasLiveSnapshot} onChange={onMovementFilterChange} />
      </div>
      {attentionCount > 0 && <div className="admin-map-attention" role="status">
        <span className="admin-map-attention-text">
          <img src={attentionIcon} alt="" aria-hidden="true" />
          <span>{attentionCount} {attentionCount === 1 ? "visitor needs" : "visitors need"} attention{!connected && " · last reported"}</span>
        </span>
        {onViewAlerts && <button type="button" onClick={onViewAlerts} className="admin-map-attention-link">
          View alerts ↗
        </button>}
      </div>}
      {sessions.length > 0 && <div className="admin-map-list-heading"><span>Priority first</span><span>{sessions.length} shown</span></div>}
      {sessions.length ? <ul className="admin-map-visitor-list">
        {orderedSessions.map(session => {
          const status = connectionStatusForSession(session, now);
          const attention = session.isInRestrictedZone ? "restricted" : !session.isGeofenced ? "outside" : "none";
          const activityTime = new Date(session.lastActive);
          const connectionLabel = !connected ? "Last reported" : liveConnectionLabel[status];
          return <li key={session.sessionId}>
            <button type="button" aria-haspopup="dialog" data-selected={selectedId === session.sessionId}
              data-attention={attention} onClick={() => onOpen(session)} className="admin-map-visitor-row">
              <span className="admin-map-visitor-heading">
                <span className="admin-map-visitor-name">{session.userName}</span>
                <span className="admin-tone admin-badge" data-tone={attention === "restricted" ? "rose" : attention === "outside" ? "amber" : !connected || status !== "fresh" ? "blue" : "teal"}>
                  {attention === "restricted" ? "Restricted area" : attention === "outside" ? "Outside boundary" : connectionLabel}
                </span>
              </span>
              <span className="admin-map-visitor-meta">{attention !== "none" && (!connected || status !== "fresh") ? `${connectionLabel} · ` : ""}Last activity {Number.isFinite(activityTime.getTime())
                ? <time dateTime={session.lastActive}>{activityTime.toLocaleTimeString("en-PH", { timeZone: "Asia/Manila", hour: "2-digit", minute: "2-digit" })} PHT</time>
                : "unavailable"}</span>
              <span className="admin-map-visitor-gate">
                <img src={locationIcon} alt="" aria-hidden="true" />Entrance: {session.gateCode || "Unavailable"}
              </span>
            </button>
          </li>;
        })}
      </ul> : <div className="admin-map-visitor-empty" role="status">
        <span className="admin-map-empty-icon"><MapPin size={22} aria-hidden="true" /></span>
        <div>
          <p className="text-sm font-semibold">{!hasLiveSnapshot ? "Waiting for live feed" : !connected ? "Live feed unavailable" : movementFilter !== "all" ? `No ${movementFilter} visitors shown` : activeCount ? "No matching visitors" : "No current visitors"}</p>
          <p className="admin-muted mt-1 text-xs">{!hasLiveSnapshot || !connected ? "Visitor information appears when the feed connects." : movementFilter !== "all" ? "Try All visitors or change the search. Some visitors may be unclassified." : activeCount ? "Try a different name or gate code." : "Visitor cards appear here when active sessions report to the live feed."}</p>
        </div>
      </div>}
      {(sessions.length > 0 || activeCount > 0) && <footer className="admin-map-roster-footer">
        <p>Showing {sessions.length} of {activeCount} on-campus visitors</p>
        {onViewAll && <button type="button" onClick={onViewAll} className="admin-map-roster-view-all">
          View all visitors →
        </button>}
      </footer>}
    </section>
  </aside>;
}
