import { useState } from "react";
import { RefreshCw, Search, UserRoundPlus } from "lucide-react";
import { ACTIVITY_TIME_ZONE } from "../../contracts/activityHistory";
import type { IncomingVisitor, VisitorInbox } from "../../lib/staffVisitors";
import AdminTablePagination from "./AdminTablePagination";
import AnalyticsRecordTable, { AnalyticsVisitorAvatar } from "./AnalyticsRecordTable";

const userIcon = new URL("../../assets/analytics/figma-user.svg", import.meta.url).href;
const pinIcon = new URL("../../assets/analytics/figma-pin.svg", import.meta.url).href;

const recentArrivalLimit = 50;
const recentArrivalPageSize = 3;
const arrivalTime = new Intl.DateTimeFormat("en-PH", { timeZone: ACTIVITY_TIME_ZONE, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

interface VisitorArrivalNotificationsProps {
  inbox: VisitorInbox | null;
  error: string | null;
  onOpenProfile: (visitor: IncomingVisitor) => void;
  onOpenInbox: () => void;
  onRefresh: () => void;
}

function ArrivalSummary({ visitor }: { visitor: IncomingVisitor }) {
  return (
    <span className="block truncate text-xs text-slate-700 dark:text-slate-200">
      <span className="font-semibold text-slate-900 dark:text-slate-100">{visitor.name}</span>
      {visitor.destinationName && (
        <span className="text-slate-600 dark:text-slate-300"> · {visitor.destinationName}</span>
      )}
      {visitor.purpose && (
        <span className="text-slate-500 dark:text-slate-400"> · {visitor.purpose}</span>
      )}
    </span>
  );
}

export function VisitorMapArrivalNotice({ inbox, error, onOpenProfile, onOpenInbox, onRefresh }: VisitorArrivalNotificationsProps) {
  const count = inbox?.unreadCount ?? 0;
  const latest = inbox?.items.find(visitor => visitor.unread);
  const status = error ?? (count ? `${count} new visitor ${count === 1 ? "arrival" : "arrivals"}` : "");

  return <>
    <p role="status" className="sr-only">{status}{latest ? `. Latest arrival: ${latest.name}.` : ""}</p>
    {!!status && <section className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-[#cceae3] bg-[#f0faf8] px-3 py-1.5 text-xs dark:border-teal-900 dark:bg-teal-950/40 sm:px-4" aria-label="Visitor arrival notification">
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#dcf4ee] px-2.5 py-0.5 text-[11px] font-semibold text-[#087f78] dark:bg-teal-900/70 dark:text-teal-200">
        <UserRoundPlus size={13} aria-hidden="true" />
        <span>{status}</span>
      </span>
      <div className="min-w-0 flex-1">
        {error ? <p className="truncate text-xs text-rose-700 dark:text-rose-200">{error}</p> : latest && <ArrivalSummary visitor={latest} />}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {error ? <button type="button" className="inline-flex h-7 items-center rounded-md border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200" onClick={onRefresh}>Retry</button> : <>
          {latest && <button type="button" className="inline-flex h-7 items-center rounded-md bg-[#087f78] px-2.5 text-[11px] font-semibold text-white hover:bg-[#066963]" aria-haspopup="dialog" onClick={() => onOpenProfile(latest)}>View profile</button>}
          <button type="button" className="inline-flex h-7 items-center rounded-md border border-[#cbe3de] bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-teal-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800" onClick={onOpenInbox}>All arrivals</button>
        </>}
      </div>
    </section>}
  </>;
}

export function RecentVisitorArrivals({ inbox, error, liveVisitIds, onOpenProfile, onOpenInbox, onLocate, onRefresh }: Omit<VisitorArrivalNotificationsProps, "onOpenInbox"> & {
  liveVisitIds?: ReadonlySet<string>;
  onOpenInbox?: () => void;
  onLocate?: (visitor: IncomingVisitor) => void;
}) {
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("");
  const [page, setPage] = useState(1);
  const count = inbox?.unreadCount ?? 0;
  const search = query.trim().toLowerCase();
  const recent = inbox?.items.slice(0, recentArrivalLimit) ?? [];
  const departments = [...new Map(recent.flatMap(visitor =>
    visitor.destinationId && visitor.destinationName ? [[visitor.destinationId, visitor.destinationName] as const] : [],
  )).entries()].sort(([, first], [, second]) => first.localeCompare(second));
  const filtered = recent.filter(visitor => (!department || visitor.destinationId === department) &&
    [visitor.name, visitor.purpose, visitor.destinationName].some(value => value?.toLowerCase().includes(search)));
  const pageCount = Math.max(1, Math.ceil(filtered.length / recentArrivalPageSize));
  const currentPage = Math.min(page, pageCount);
  const start = (currentPage - 1) * recentArrivalPageSize;
  const visible = filtered.slice(start, start + recentArrivalPageSize);

  return <section className="admin-surface admin-analytics-arrivals flex min-w-0 flex-col" aria-labelledby="recent-visitor-arrivals">
    <header className="admin-arrivals-header">
      <div className="admin-arrivals-heading">
        <h2 id="recent-visitor-arrivals">Recent visitor arrivals</h2>
        <p role="status" className="admin-arrivals-status" data-error={Boolean(error)}>{error ?? (inbox ? `${count} unread` : "Loading arrivals…")}</p>
      </div>
      <div className="admin-arrivals-actions">
        {onOpenInbox && <button type="button" className="admin-arrivals-link" onClick={onOpenInbox}>Open inbox</button>}
        <button type="button" className="admin-arrivals-link" disabled={!inbox && !error} onClick={onRefresh}><RefreshCw size={14} aria-hidden="true" />{error ? "Retry" : "Refresh"}</button>
      </div>
    </header>
    <p className="admin-muted mb-3 text-xs leading-5">Latest check-ins. Open a profile to review an arrival.</p>
    <details className="admin-arrivals-filters">
    <summary>Search &amp; filter arrivals</summary>
    <div className="admin-analytics-toolbar mb-3 flex flex-wrap items-center gap-2.5">
      <label className="admin-control admin-analytics-search flex min-w-0 flex-1 items-center gap-2">
        <Search size={16} aria-hidden="true" className="admin-muted shrink-0" />
        <input type="search" aria-label="Search recent arrivals" placeholder="Search visitor, purpose, or destination"
          className="min-h-[42px] min-w-0 flex-1 bg-transparent outline-none placeholder:text-[var(--admin-muted)]"
          value={query} onChange={event => { setQuery(event.target.value); setPage(1); }} />
      </label>
      <select aria-label="Filter by destination department" className="admin-control max-w-full sm:max-w-64"
        value={department} onChange={event => { setDepartment(event.target.value); setPage(1); }}>
        <option value="">All departments</option>
        {department && !departments.some(([id]) => id === department) && <option value={department}>Previously selected department</option>}
        {departments.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </div>
    </details>
    <div className="admin-analytics-arrival-table flex min-w-0 flex-col">
      {recent.length === 0 ? (
        !inbox && !error ? <>
          <div className="admin-arrival-placeholders" aria-hidden="true">
            <div className="admin-arrival-placeholder-card" />
            <div className="admin-arrival-placeholder-card" />
            <div className="admin-arrival-placeholder-card" />
          </div>
          <p role="status" className="admin-muted py-3 text-center text-xs">Loading arrivals…</p>
        </> : <div className="admin-arrivals-empty" role="status">
          <UserRoundPlus size={24} aria-hidden="true" />
          <h3>{error ? "Visitor arrivals are unavailable" : "No completed visitor check-ins yet."}</h3>
          <p>{error ? "Use Retry above to load the arrival inbox." : "New arrivals will appear here after check-in."}</p>
        </div>
      ) : visible.length === 0 ? (
        <p role="status" className="admin-muted p-4 text-center text-xs">
          No recent arrivals match your search.
        </p>
      ) : (
        <div className="admin-analytics-table-body min-w-0 overflow-x-auto" role="region" aria-label="Recent arrivals table" tabIndex={0} aria-busy={!inbox && !error}>
          <AnalyticsRecordTable records={visible} className="admin-analytics-arrival-cards"
            caption={inbox ? `${filtered.length} of ${recent.length} recent arrivals · Philippine time` : "Recent arrival records"}
            fields={[
              {
                label: "Visitor",
                render: visitor => (
                  <div className="admin-analytics-visitor">
                    <AnalyticsVisitorAvatar name={visitor.name} />
                    <span>
                      <strong>{visitor.name}</strong>
                      {visitor.unread && <span className="admin-tone admin-badge" data-tone="blue">New</span>}
                    </span>
                  </div>
                ),
              },
              { label: "Destination", render: visitor => visitor.destinationName || "Not recorded" },
              { label: "Purpose", render: visitor => visitor.purpose },
              {
                label: "Check-in time",
                render: visitor => (
                  <time dateTime={visitor.createdAt}>{arrivalTime.format(new Date(visitor.createdAt))} PHT</time>
                ),
              },
              {
                label: "Actions",
                render: visitor => (
                  <div className="admin-arrival-card-actions">
                    {onLocate && liveVisitIds?.has(visitor.id) && (
                      <button type="button" onClick={() => onLocate(visitor)} className="admin-arrival-card-btn admin-arrival-card-locate">
                        <img src={pinIcon} alt="" aria-hidden="true" width={12} height={12} />
                        <span>Locate live</span>
                      </button>
                    )}
                    <button type="button" aria-haspopup="dialog" onClick={() => onOpenProfile(visitor)} className="admin-arrival-card-btn">
                      <img src={userIcon} alt="" aria-hidden="true" width={12} height={12} />
                      <span>View profile</span>
                    </button>
                  </div>
                ),
              },
            ]}
          />
        </div>
      )}
      <AdminTablePagination label="Recent arrival pagination" page={currentPage} total={filtered.length} onPageChange={setPage} pageSize={recentArrivalPageSize} />
    </div>
  </section>;
}
