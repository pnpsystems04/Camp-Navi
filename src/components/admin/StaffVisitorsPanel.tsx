import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Building2,
  Check,
  Clock,
  Inbox,
  MapPin,
  RefreshCw,
  Search,
  UserRound,
  UserRoundCheck,
  Users,
} from "lucide-react";
import { ACTIVITY_TIME_ZONE } from "../../contracts/activityHistory";
import { loadVisitorInbox, type IncomingVisitor, type VisitorInbox } from "../../lib/staffVisitors";
import AdminTablePagination, { adminTablePageSize } from "./AdminTablePagination";
import { AnalyticsVisitorAvatar } from "./AnalyticsRecordTable";

const arrivalTime = new Intl.DateTimeFormat("en-PH", {
  timeZone: ACTIVITY_TIME_ZONE,
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

type ArrivalStatusFilter = "all" | "unread" | "viewed";
type LiveFeedState = "live" | "waiting" | "unavailable";

function departmentKey(visitor: IncomingVisitor): string {
  return visitor.destinationId || visitor.destinationName || "";
}

export default function StaffVisitorsPanel({
  onOpenProfile,
  refreshKey,
  initialFilter = "all",
  initialInbox = null,
  liveVisitIds,
  onLocate,
  liveFeedState = "live",
  onBack,
  backLabel = "Analytics",
}: {
  onOpenProfile: (visitor: IncomingVisitor) => void;
  refreshKey: string;
  initialFilter?: ArrivalStatusFilter;
  initialInbox?: VisitorInbox | null;
  liveVisitIds?: ReadonlySet<string>;
  onLocate?: (visitor: IncomingVisitor) => void;
  liveFeedState?: LiveFeedState;
  onBack: () => void;
  backLabel?: string;
}) {
  const [rows, setRows] = useState<IncomingVisitor[]>(() => initialInbox?.items.slice(0, 50) ?? []);
  const [hasMore, setHasMore] = useState(() => (initialInbox?.items.length ?? 0) > 50);
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(() => !initialInbox);
  const [revision, setRevision] = useState(0);
  const [filter, setFilter] = useState<ArrivalStatusFilter>(initialFilter);
  const [unreadCount, setUnreadCount] = useState<number | null>(() => initialInbox?.unreadCount ?? null);
  const [page, setPage] = useState(1);
  const pageGeneration = useRef(0);
  const busy = useRef(false);

  useEffect(() => {
    pageGeneration.current += 1;
    let cancelled = false;
    setLoading(true);
    setError("");
    void loadVisitorInbox()
      .then((inbox) => {
        if (!cancelled) {
          setRows(inbox.items.slice(0, 50));
          setHasMore(inbox.items.length > 50);
          setUnreadCount(inbox.unreadCount);
          setPage(1);
        }
      })
      .catch((failure) => {
        if (!cancelled) {
          setRows([]);
          setHasMore(false);
          setUnreadCount(null);
          setError(failure.message);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      pageGeneration.current += 1;
    };
  }, [revision, refreshKey]);

  async function more() {
    if (busy.current) return;
    busy.current = true;
    const generation = pageGeneration.current;
    setLoading(true);
    setError("");
    try {
      const inbox = await loadVisitorInbox(rows.at(-1));
      if (generation === pageGeneration.current) {
        setRows((current) => [...current, ...inbox.items.slice(0, 50)]);
        setHasMore(inbox.items.length > 50);
        setUnreadCount(inbox.unreadCount);
      }
    } catch (failure) {
      if (generation === pageGeneration.current) setError((failure as Error).message);
    } finally {
      busy.current = false;
      if (generation === pageGeneration.current) setLoading(false);
    }
  }

  function resetFilters() {
    setQuery("");
    setDepartment("");
    setFilter("all");
    setPage(1);
  }

  const departments = [
    ...new Map(
      rows.flatMap((visitor) => {
        const key = departmentKey(visitor);
        const label = visitor.destinationName || visitor.destinationId;
        return key && label ? [[key, label] as const] : [];
      }),
    ).entries(),
  ].sort(([, first], [, second]) => first.localeCompare(second));

  const search = query.trim().toLowerCase();
  const loadedUnreadCount = rows.filter((item) => item.unread).length;
  const loadedViewedCount = rows.length - loadedUnreadCount;
  const distinctDestinationCount = departments.length;

  const matching = rows.filter((item) => {
    if (filter === "unread" && !item.unread) return false;
    if (filter === "viewed" && item.unread) return false;
    if (department && departmentKey(item) !== department) return false;
    if (!search) return true;
    return [item.name, item.purpose, item.destinationName].some((value) =>
      value?.toLowerCase().includes(search),
    );
  });

  const currentPage = Math.min(page, Math.max(1, Math.ceil(matching.length / adminTablePageSize)));
  const pageStart = (currentPage - 1) * adminTablePageSize;
  const visible = matching.slice(pageStart, pageStart + adminTablePageSize);

  const hasActiveFilters = Boolean(search || department || filter !== "all");
  const syncBadgeLabel =
    liveFeedState === "live" ? "Live sync" : liveFeedState === "waiting" ? "Connecting…" : "Offline";

  return (
    <section
      id="admin_arrivals_workspace"
      className="admin-workspace admin-arrivals-workspace flex min-h-0 flex-1 flex-col overflow-y-auto"
      aria-labelledby="staff-visitors-title"
    >
      <header className="admin-arrivals-header">
        <div className="admin-arrivals-heading">
          <h1 id="staff-visitors-title">Visitor arrivals</h1>
          <p className="admin-arrivals-subtitle">
            Review completed check-ins and inspect audited visitor credentials.
          </p>
        </div>

        <div className="admin-arrivals-header-actions">
          <span className="admin-analytics-live-status" data-live={liveFeedState === "live"}>
            {syncBadgeLabel}
          </span>
          <button
            type="button"
            disabled={loading}
            onClick={() => setRevision((value) => value + 1)}
            className="admin-control admin-arrivals-btn inline-flex items-center gap-2"
          >
            <RefreshCw size={15} aria-hidden="true" />
            <span>{error ? "Retry" : "Refresh"}</span>
          </button>
          <button
            type="button"
            className="admin-control admin-arrivals-btn inline-flex items-center gap-2"
            onClick={onBack}
          >
            <ArrowLeft size={15} aria-hidden="true" />
            <span>Back to {backLabel}</span>
          </button>
        </div>
      </header>

      <div className="admin-page admin-arrivals-page">
        <section className="admin-arrivals-kpis" aria-label="Arrival inbox summary">
          <article
            className="admin-arrivals-kpi"
            data-card="unread"
            data-has-unread={Boolean(unreadCount && unreadCount > 0)}
          >
            <div className="admin-arrivals-kpi-head">
              <h2>Unread arrivals</h2>
              <span className="admin-arrivals-kpi-chip" aria-hidden="true">
                <Inbox size={15} />
              </span>
            </div>
            <p className="admin-arrivals-kpi-value tabular-nums">
              {unreadCount === null ? (loading ? "…" : "—") : unreadCount}
            </p>
            <p className="admin-arrivals-kpi-detail">
              {unreadCount === null
                ? loading
                  ? "Loading unread count…"
                  : "Unread count unavailable"
                : unreadCount > 0
                  ? "Awaiting staff profile review"
                  : "All loaded arrivals reviewed"}
            </p>
          </article>

          <article className="admin-arrivals-kpi" data-card="loaded">
            <div className="admin-arrivals-kpi-head">
              <h2>Loaded arrivals</h2>
              <span className="admin-arrivals-kpi-chip" aria-hidden="true">
                <Users size={15} />
              </span>
            </div>
            <p className="admin-arrivals-kpi-value tabular-nums">{rows.length}</p>
            <p className="admin-arrivals-kpi-detail">
              {rows.length > 0
                ? hasMore
                  ? "50 per batch · Load earlier for more"
                  : "Latest 50-record batch · Philippine time"
                : "Waiting for completed check-ins"}
            </p>
          </article>

          <article className="admin-arrivals-kpi" data-card="reviewed">
            <div className="admin-arrivals-kpi-head">
              <h2>{rows.length > 0 ? "Reviewed in batch" : "Inbox sync"}</h2>
              <span className="admin-arrivals-kpi-chip" aria-hidden="true">
                <Check size={15} />
              </span>
            </div>
            <p className="admin-arrivals-kpi-value tabular-nums">
              {rows.length > 0
                ? loadedViewedCount
                : liveFeedState === "live"
                  ? "Live"
                  : liveFeedState === "waiting"
                    ? "Syncing"
                    : "Offline"}
            </p>
            <p className="admin-arrivals-kpi-detail">
              {rows.length > 0
                ? distinctDestinationCount > 0
                  ? `Across ${distinctDestinationCount} Camp Crame ${distinctDestinationCount === 1 ? "destination" : "destinations"}`
                  : "Viewed arrivals in loaded batch"
                : liveFeedState === "live"
                  ? "Realtime updates active · Philippine time"
                  : "Use Refresh to check for new arrivals"}
            </p>
          </article>
        </section>

        <section className="admin-surface admin-arrivals-inbox" aria-labelledby="arrival-inbox-title">
          <header className="admin-arrivals-inbox-header">
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
              <h2 id="arrival-inbox-title">Arrival inbox</h2>
              <span
                className="admin-arrivals-unread-pill"
                role="status"
                data-unread={Boolean(unreadCount && unreadCount > 0)}
              >
                <span className="admin-arrivals-unread-dot" aria-hidden="true" />
                <span>
                  {unreadCount === null
                    ? loading
                      ? "Loading arrivals…"
                      : "Unread count unavailable"
                    : `${unreadCount} unread`}
                </span>
              </span>
            </div>
            <p id="arrival-inbox-scope" className="admin-arrivals-scope">
              Unread means profile not yet viewed · Filters apply to loaded arrivals
              {hasMore ? "; load earlier to include older records" : ""}
            </p>
          </header>

          <div className="admin-arrivals-inbox-toolbar">
            <label className="admin-control admin-arrivals-inbox-search flex min-w-0 items-center gap-2">
              <Search size={16} aria-hidden="true" className="admin-muted shrink-0" />
              <input
                type="search"
                className="min-h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[var(--admin-muted)]"
                aria-label="Search loaded visitors by name, purpose, or destination"
                aria-describedby="arrival-inbox-scope"
                placeholder="Search visitor name, purpose, or destination…"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(1);
                }}
              />
            </label>

            <div className="admin-arrivals-dept-wrap">
              <Building2 size={15} aria-hidden="true" className="admin-muted shrink-0" />
              <select
                aria-label="Filter by destination department"
                className="admin-arrivals-dept-select"
                value={department}
                onChange={(event) => {
                  setDepartment(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">All departments</option>
                {department && !departments.some(([key]) => key === department) && (
                  <option value={department}>Previously selected department</option>
                )}
                {departments.map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className="admin-arrivals-inbox-filters" role="group" aria-label="Arrival read status">
              {(
                [
                  { value: "all", label: `All arrivals (${rows.length})` },
                  { value: "unread", label: `Unread (${loadedUnreadCount})` },
                  { value: "viewed", label: `Viewed (${loadedViewedCount})` },
                ] as const
              ).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={filter === option.value}
                  onClick={() => {
                    setFilter(option.value);
                    setPage(1);
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <p role="alert" className="admin-tone mx-5 mb-4 rounded-lg p-3 text-sm" data-tone="rose">
              {error}
            </p>
          )}

          {loading && rows.length === 0 && (
            <p role="status" className="admin-muted px-5 py-10 text-center text-sm">
              Loading visitors…
            </p>
          )}

          {!loading && !error && visible.length === 0 && (
            <div role="status" className="admin-arrivals-empty">
              <div className="admin-arrivals-empty-icon" aria-hidden="true">
                <UserRoundCheck size={26} />
              </div>
              <h3>
                {query.trim() || department
                  ? "No arrivals match your filters"
                  : filter === "unread"
                    ? "No unread arrivals in loaded records"
                    : filter === "viewed"
                      ? "No viewed arrivals in loaded records"
                      : "No visitor arrivals yet"}
              </h3>
              <p>
                {hasMore
                  ? "Load earlier arrivals to check older records, or adjust your filters."
                  : query.trim() || department
                    ? "Try another visitor name, purpose, destination, or reset your active filters."
                    : filter === "unread"
                      ? "You have reviewed every loaded arrival. Choose All arrivals to inspect them again."
                      : filter === "viewed"
                        ? "Viewed arrivals appear here after opening a visitor profile."
                        : "Completed visitor check-ins will appear here automatically. Open any arrival profile to inspect submitted information and audited ID credentials."}
              </p>

              {rows.length === 0 && !hasActiveFilters ? (
                <>
                  <ol className="admin-arrivals-flow-strip" aria-label="Check-in workflow">
                    <li>
                      <span aria-hidden="true">1</span>Gate QR check-in
                    </li>
                    <li className="admin-arrivals-flow-arrow" aria-hidden="true">
                      →
                    </li>
                    <li>
                      <span aria-hidden="true">2</span>ID &amp; selfie submitted
                    </li>
                    <li className="admin-arrivals-flow-arrow" aria-hidden="true">
                      →
                    </li>
                    <li>
                      <span aria-hidden="true">3</span>Ready for audited review
                    </li>
                  </ol>
                  <div className="admin-arrivals-empty-actions">
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => setRevision((value) => value + 1)}
                      className="admin-control admin-primary admin-arrivals-primary-btn inline-flex items-center gap-2"
                    >
                      <RefreshCw size={15} aria-hidden="true" />
                      <span>Refresh inbox</span>
                    </button>
                    <button
                      type="button"
                      onClick={onBack}
                      className="admin-control admin-arrivals-btn inline-flex items-center gap-2"
                    >
                      <ArrowLeft size={15} aria-hidden="true" />
                      <span>Back to {backLabel}</span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="admin-arrivals-empty-actions">
                  {hasActiveFilters && (
                    <button type="button" onClick={resetFilters} className="admin-control admin-arrivals-btn">
                      Reset filters
                    </button>
                  )}
                  {hasMore && (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void more()}
                      className="admin-control admin-primary admin-arrivals-primary-btn"
                    >
                      Load earlier arrivals
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {visible.length > 0 && (
            <div
              className="admin-arrivals-table-wrap min-w-0 overflow-x-auto"
              role="region"
              aria-label="Visitor arrivals table"
              tabIndex={0}
              aria-busy={loading}
            >
              <table className="admin-arrivals-table w-full min-w-[780px] text-left text-sm">
                <caption className="sr-only">
                  {matching.length} matching arrivals · {rows.length} loaded · Philippine time
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Visitor</th>
                    <th scope="col">Destination</th>
                    <th scope="col">Purpose</th>
                    <th scope="col">Check-in (PHT)</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="text-right">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((visitor) => {
                    const isLive = Boolean(liveVisitIds?.has(visitor.id));
                    return (
                      <tr key={visitor.id} data-unread={visitor.unread ? "true" : undefined}>
                        <td>
                          <div className="admin-arrivals-visitor-cell">
                            <AnalyticsVisitorAvatar name={visitor.name} />
                            <strong className="admin-arrivals-visitor-name">{visitor.name}</strong>
                          </div>
                        </td>
                        <td>
                          <div className="admin-arrivals-dest-cell">
                            <Building2 size={14} aria-hidden="true" className="shrink-0" />
                            <span>{visitor.destinationName || "Not recorded"}</span>
                          </div>
                        </td>
                        <td className="admin-arrivals-purpose">{visitor.purpose}</td>
                        <td>
                          <div className="admin-arrivals-time-cell">
                            <time dateTime={visitor.createdAt}>
                              {arrivalTime.format(new Date(visitor.createdAt))} PHT
                            </time>
                            {isLive && <span className="admin-arrivals-live-tag">Live GPS</span>}
                          </div>
                        </td>
                        <td>
                          <span
                            className="admin-arrivals-status-pill"
                            data-unread={visitor.unread ? "true" : "false"}
                          >
                            {visitor.unread && <span className="admin-arrivals-unread-dot" aria-hidden="true" />}
                            <span>{visitor.unread ? "Unread" : "Viewed"}</span>
                          </span>
                        </td>
                        <td>
                          <div className="admin-arrivals-row-actions">
                            {onLocate && isLive && (
                              <button
                                type="button"
                                className="admin-arrivals-locate-btn"
                                onClick={() => onLocate(visitor)}
                                aria-label={`Locate ${visitor.name} on Visitor Map`}
                              >
                                <MapPin size={13} aria-hidden="true" />
                                <span>Locate live</span>
                              </button>
                            )}
                            <button
                              type="button"
                              className="admin-control admin-arrivals-profile-btn"
                              aria-haspopup="dialog"
                              onClick={() => onOpenProfile(visitor)}
                              aria-label={`View profile for ${visitor.name}`}
                            >
                              <UserRound size={13} aria-hidden="true" />
                              <span>View profile</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <AdminTablePagination
            label="Arrival inbox pagination"
            page={currentPage}
            total={matching.length}
            onPageChange={setPage}
          />

          <footer className="admin-arrivals-inbox-footer">
            <div className="admin-arrivals-footer-meta">
              <Clock size={14} aria-hidden="true" />
              <span>
                {visible.length > 0
                  ? `Showing ${pageStart + 1}–${pageStart + visible.length} of ${matching.length} matching · ${rows.length} loaded · Philippine time (UTC+8)`
                  : "Check-in times shown in Philippine time (UTC+8) · One arrival per visit"}
              </span>
            </div>
            {hasMore ? (
              <button
                type="button"
                disabled={loading}
                onClick={() => void more()}
                className="admin-control admin-arrivals-btn"
              >
                Load earlier arrivals
              </button>
            ) : (
              <span className="admin-muted text-xs">
                {rows.length === 0 ? "0 loaded records" : "One arrival per visit"}
              </span>
            )}
          </footer>
        </section>
      </div>

    </section>
  );
}
