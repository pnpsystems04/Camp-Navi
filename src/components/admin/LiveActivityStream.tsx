import { useMemo, useState, type ComponentProps, type ReactNode } from "react";
import type { ActiveSession, AlertNotification } from "../../types";
import { activityDay, ACTIVITY_TIME_ZONE } from "../../contracts/activityHistory";
import { activityCsv, dailyActivityLogs, filterActivityLogs, type LiveActivityCategory, type LiveActivityLog } from "../../features/live/activityLog";
import type { VisitorLedgerEntry } from "../../features/live/visitorLedger";
import { useActivityHistory, type ActivityPageLoader, type ActivityHistoryState } from "../../hooks/useActivityHistory";
import type { ActivitySummaryState } from "../../hooks/useActivitySummary";
import ActivityDailySummary from "./ActivityDailySummary";
import AdminTablePagination, { adminTablePageSize } from "./AdminTablePagination";
import AnalyticsRecordTable, { AnalyticsVisitorAvatar } from "./AnalyticsRecordTable";

const calendarIcon = new URL("../../assets/analytics/figma-calendar.svg", import.meta.url).href;
const chevronDownIcon = new URL("../../assets/analytics/figma-chevron-down.svg", import.meta.url).href;
const downloadWhiteIcon = new URL("../../assets/analytics/figma-download-white.svg", import.meta.url).href;
const searchIcon = new URL("../../assets/analytics/figma-search.svg", import.meta.url).href;
const refreshIcon = new URL("../../assets/analytics/figma-refresh.svg", import.meta.url).href;
const downloadTealIcon = new URL("../../assets/analytics/figma-download-teal.svg", import.meta.url).href;
const pinIcon = new URL("../../assets/analytics/figma-pin.svg", import.meta.url).href;
const clockIcon = new URL("../../assets/analytics/figma-clock.svg", import.meta.url).href;
const chevronSmIcon = new URL("../../assets/analytics/figma-chevron-sm.svg", import.meta.url).href;
const historyIcon = new URL("../../assets/analytics/history.svg", import.meta.url).href;

export type { LiveActivityCategory, LiveActivityLog } from "../../features/live/activityLog";

interface LiveActivityStreamProps {
  sharedHistory?: ActivityHistoryState;
  reportDay?: string;
  onReportDayChange?: (day: string) => void;
  dailyReport?: ActivitySummaryState;
  expectedVisitors?: ComponentProps<typeof ActivityDailySummary>["expectedVisitors"];
  alerts: AlertNotification[];
  sessions: ActiveSession[];
  nowMs?: number;
  loadPage: ActivityPageLoader;
  logSearch: string;
  onLogSearchChange: (value: string) => void;
  logCategory: LiveActivityCategory;
  onLogCategoryChange: (value: LiveActivityCategory) => void;
  onLocate: (log: LiveActivityLog) => void;
  onOpenVisitor?: (log: LiveActivityLog) => void;
  activityVisits?: ReadonlyMap<string, VisitorLedgerEntry>;
  visitorRecordsError?: string | null;
  visitorArrivals?: ReactNode;
  liveAnalytics?: ReactNode;
  onExportSnapshot?: () => void;
  onRefreshVisitorRecords?: () => void;
  onOpenNotifications?: () => void;
  onOpenVisitorQr?: () => void;
  liveFeedState?: "live" | "waiting" | "unavailable";
}

export default function LiveActivityStream({
  alerts,
  sessions,
  nowMs = Date.now(),
  loadPage,
  logSearch,
  onLogSearchChange,
  logCategory,
  onLogCategoryChange,
  onLocate,
  onOpenVisitor,
  activityVisits,
  visitorRecordsError,
  visitorArrivals,
  liveAnalytics,
  onExportSnapshot,
  onRefreshVisitorRecords,
  liveFeedState = "live",
  reportDay,
  onReportDayChange,
  dailyReport,
  expectedVisitors,
  sharedHistory,
}: LiveActivityStreamProps) {
  const today = activityDay(nowMs);
  const [localDay, setLocalDay] = useState(today);
  const [page, setPage] = useState(1);
  const day = reportDay ?? localDay;
  const setDay = onReportDayChange ?? setLocalDay;
  const localHistory = useActivityHistory(day, loadPage, !sharedHistory);
  const history = sharedHistory ?? localHistory;
  const allLogs = useMemo(
    () => dailyActivityLogs(history.items, day === today ? alerts : [], day, "", "all"),
    [history.items, alerts, day, today],
  );
  const logs = useMemo(
    () =>
      filterActivityLogs(allLogs, logSearch, logCategory, (sessionId) => {
        const visit = activityVisits?.get(sessionId);
        return [
          visit?.name,
          visit?.record?.purpose,
          visit?.record?.destination_name,
          visit?.record?.status,
          visit?.visitId,
          visit?.sessionId,
        ];
      }),
    [allLogs, logSearch, logCategory, activityVisits],
  );
  const currentPage = Math.min(page, Math.max(1, Math.ceil(logs.length / adminTablePageSize)));
  const pageStart = (currentPage - 1) * adminTablePageSize;
  const visibleLogs = logs.slice(pageStart, pageStart + adminTablePageSize);
  const dailyTotal = dailyReport?.data?.day === day ? dailyReport.data.total : undefined;
  const eventCounts = [
    dailyTotal === undefined ? null : `${dailyTotal} events recorded`,
    logs.length === allLogs.length ? null : `${logs.length} shown`,
    dailyTotal === allLogs.length ? null : `${allLogs.length} loaded`,
  ]
    .filter(Boolean)
    .join(" · ");
  const liveIds = new Set(sessions.map((session) => session.sessionId));
  const dayLabel = new Date(`${day}T12:00:00+08:00`).toLocaleDateString("en-PH", {
    timeZone: ACTIVITY_TIME_ZONE,
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const ledgerStatus =
    day !== today
      ? "Saved history"
      : liveFeedState === "live"
        ? "Today · live feed"
        : liveFeedState === "waiting"
          ? "Waiting for live feed"
          : "Live feed unavailable";

  function exportShown() {
    const url = URL.createObjectURL(new Blob(["\uFEFF", activityCsv(logs)], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `camp-navi-activity-${day}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  return (
    <section id="admin_live_activity_stream" aria-labelledby="activity_stream_title">
      <header className="admin-analytics-header">
        <div className="admin-analytics-heading">
          <h1 id="activity_stream_title">Analytics</h1>
          <p className="admin-analytics-subtitle">
            Live visitor telemetry, facility occupancy, and campus audit trail
          </p>
        </div>

        <div className="admin-analytics-header-actions">
          <p id="activity-selected-date-title" className="sr-only">
            The selected date applies to the daily totals and activity ledger. Selected day: {dayLabel}.
          </p>
          <div className="admin-analytics-date-picker">
            <img src={calendarIcon} alt="" aria-hidden="true" width={18} height={18} />
            <label htmlFor="admin_activity_date" className="admin-analytics-date-prefix">
              Selected date:
            </label>
            <input
              id="admin_activity_date"
              type="date"
              aria-label="Activity date"
              aria-describedby="activity-selected-date-title"
              value={day}
              max={today}
              onChange={(event) => {
                if (event.target.value && event.target.validity.valid) {
                  setDay(event.target.value);
                  setPage(1);
                }
              }}
              className="admin-control admin-activity-date [color-scheme:light] dark:[color-scheme:dark]"
            />
            <img
              src={chevronDownIcon}
              alt=""
              aria-hidden="true"
              width={15}
              height={15}
              className="admin-analytics-date-chevron"
            />
          </div>

          {onExportSnapshot && (
            <>
              <p id="snapshot_export_scope" className="sr-only">
                Export the dashboard’s loaded sessions and activity events across dates.
              </p>
              <button
                type="button"
                onClick={onExportSnapshot}
                aria-describedby="snapshot_export_scope"
                className="admin-control admin-primary admin-snapshot-button inline-flex items-center gap-2"
              >
                <img src={downloadWhiteIcon} alt="" aria-hidden="true" width={18} height={18} />
                <span>Export current snapshot</span>
              </button>
            </>
          )}
        </div>
      </header>

      <div className="admin-page admin-activity-page">
        <div className="admin-analytics-top-grid" data-has-arrivals={Boolean(visitorArrivals)}>
          {liveAnalytics}
          {visitorArrivals}
        </div>

        {dailyReport && (
          <ActivityDailySummary
            report={dailyReport}
            expectedVisitors={expectedVisitors}
            dayLabel={day === today ? "Today" : dayLabel}
          />
        )}

        <section
          className="admin-surface admin-analytics-activity flex min-w-0 flex-col"
          aria-labelledby="admin-activity-title"
        >
          <header className="admin-analytics-activity-header">
            <div>
              <h2 id="admin-activity-title">Activity</h2>
              <p className="admin-muted mt-2 text-xs leading-5">Check-ins, check-outs, and safety events for the selected date.</p>
            </div>
            <span className="admin-analytics-live-status" data-live={day === today && liveFeedState === "live"}>
              {ledgerStatus}
            </span>
          </header>

          <div
            className="admin-analytics-toolbar admin-ledger-toolbar"
            role="group"
            aria-label="Activity filters and actions"
          >
            <div className="admin-control admin-analytics-search admin-ledger-search flex min-w-0 items-center gap-2">
              <img src={searchIcon} alt="" aria-hidden="true" width={16} height={16} />
              <input
                id="admin_logs_search_input"
                type="search"
                value={logSearch}
                onChange={(event) => {
                  onLogSearchChange(event.target.value);
                  setPage(1);
                }}
                aria-label="Search activity records"
                aria-describedby="activity_search_hint"
                placeholder="Search visits or events..."
                className="min-h-[34px] w-full min-w-0 bg-transparent outline-none placeholder:text-[var(--admin-muted)]"
              />
              <span id="activity_search_hint" className="sr-only">
                Search by visitor name, purpose, destination, event details, or Philippine time such as 3:25 PM or 15:25.
              </span>
            </div>

            <div className="admin-ledger-categories" role="group" aria-label="Activity category">
              {(
                [
                  { value: "all", label: "All events" },
                  { value: "visit", label: "Check-ins & check-outs" },
                  { value: "safety", label: "Safety events" },
                ] as const
              ).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={logCategory === option.value}
                  onClick={() => {
                    onLogCategoryChange(option.value);
                    setPage(1);
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <select
              id="admin_log_category_select"
              aria-label="Activity log category"
              value={logCategory}
              onChange={(event) => {
                onLogCategoryChange(event.target.value as LiveActivityCategory);
                setPage(1);
              }}
              className="admin-control admin-ledger-category-select max-w-full"
            >
              <option value="all">All events</option>
              <option value="visit">Check-ins &amp; check-outs</option>
              <option value="safety">Safety events</option>
            </select>

            <button
              type="button"
              className="admin-control admin-ledger-refresh inline-flex items-center gap-2"
              disabled={history.loading}
              onClick={() => {
                history.refresh();
                dailyReport?.refresh();
                onRefreshVisitorRecords?.();
              }}
            >
              <img src={refreshIcon} alt="" aria-hidden="true" width={16} height={16} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              disabled={!logs.length}
              onClick={exportShown}
              aria-describedby="activity_export_scope"
              className="admin-control admin-analytics-export inline-flex items-center gap-2"
            >
              <img src={downloadTealIcon} alt="" aria-hidden="true" width={16} height={16} />
              <span>Export filtered activity</span>
            </button>
          </div>

          {history.error && (
            <div
              role="alert"
              className="m-3 flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
            >
              <span>{history.error}</span>
              <button
                type="button"
                className="min-h-11 px-2 font-semibold underline"
                disabled={history.loading}
                onClick={history.hasMore ? () => void history.loadMore() : history.refresh}
              >
                Retry
              </button>
            </div>
          )}

          {visitorRecordsError && (
            <p role="status" className="admin-muted px-4 py-3 text-sm">
              {visitorRecordsError}
            </p>
          )}

          <div className="admin-analytics-table flex min-w-0 flex-col overflow-hidden">
            <div
              id="admin_live_activity_content"
              className="admin-analytics-table-body min-w-0 overflow-x-auto"
              role="region"
              aria-label="Visitor activity records"
              tabIndex={0}
              aria-busy={history.loading}
            >
              <AnalyticsRecordTable
                records={visibleLogs}
                caption={`${eventCounts} · Philippine time`}
                fields={[
                  {
                    label: "Time",
                    render: (log) => (
                      <time className="text-xs tabular-nums" dateTime={log.timestamp}>
                        {new Date(log.timestamp).toLocaleTimeString("en-PH", {
                          timeZone: ACTIVITY_TIME_ZONE,
                          hour: "2-digit",
                          minute: "2-digit",
                          second: "2-digit",
                        })}
                      </time>
                    ),
                  },
                  {
                    label: "Visitor",
                    render: (log) => (
                      <div className="admin-analytics-visitor">
                        <AnalyticsVisitorAvatar name={log.userName} />
                        {onOpenVisitor && log.rawObj.sessionId ? (
                          <button
                            type="button"
                            aria-haspopup="dialog"
                            onClick={() => onOpenVisitor(log)}
                            className="min-h-11 text-left font-semibold text-indigo-700 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-indigo-600 dark:text-indigo-300"
                          >
                            {log.userName}
                          </button>
                        ) : (
                          <strong>{log.userName}</strong>
                        )}
                      </div>
                    ),
                  },
                  {
                    label: "Event",
                    render: (log) => {
                      const tone =
                        log.severity === "critical"
                          ? "rose"
                          : log.category === "safety" || log.severity === "warning"
                            ? "amber"
                            : log.rawObj.kind === "checkin"
                              ? "teal"
                              : log.rawObj.kind === "exit" || log.rawObj.kind === "checkout"
                                ? "blue"
                                : "indigo";
                      return (
                        <span className="admin-tone admin-badge" data-tone={tone}>
                          {log.badgeText}
                        </span>
                      );
                    },
                  },
                  { label: "Activity details", render: (log) => log.message },
                  {
                    label: "Location",
                    render: (log) => (
                      <div className="admin-ledger-row-actions">
                        {day === today && liveIds.has(log.rawObj.sessionId) ? (
                          <button
                            type="button"
                            onClick={() => onLocate(log)}
                            className="admin-control admin-analytics-locate"
                          >
                            <img src={pinIcon} alt="" aria-hidden="true" width={13} height={13} />
                            <span>Locate live</span>
                          </button>
                        ) : (
                          <span className="admin-muted text-xs">No live location</span>
                        )}
                        {onOpenVisitor && activityVisits?.has(log.rawObj.sessionId) && (
                          <button
                            type="button"
                            aria-haspopup="dialog"
                            onClick={() => onOpenVisitor(log)}
                            className="admin-control admin-analytics-locate"
                          >
                            <img src={historyIcon} alt="" aria-hidden="true" width={13} height={13} />
                            Visit history
                          </button>
                        )}
                      </div>
                    ),
                  },
                ]}
              />

              {!logs.length &&
                (history.error || allLogs.length > 0 ? (
                  <p role="status" className="admin-muted p-6 text-center text-sm">
                    {history.error ? "Saved history is unavailable" : "No matching activity"}
                  </p>
                ) : (
                  <>
                    {history.loading && <div className="admin-activity-placeholders" aria-hidden="true">
                      <div className="admin-activity-placeholder-row" />
                      <div className="admin-activity-placeholder-row" />
                      <div className="admin-activity-placeholder-row" />
                      <div className="admin-activity-placeholder-row" />
                      <div className="admin-activity-placeholder-row" />
                    </div>}
                    <p role="status" className="admin-muted p-6 text-center text-sm">
                      {history.loading ? "Loading saved activity…" : "No activity records for this date"}
                    </p>
                  </>
                ))}
            </div>

            <AdminTablePagination
              label="Activity pagination"
              page={currentPage}
              total={logs.length}
              onPageChange={setPage}
            />

            <footer className="admin-analytics-activity-footer">
              <div className="admin-analytics-retention-note">
                <img src={clockIcon} alt="" aria-hidden="true" width={14} height={14} />
                <span>Philippine standard time · 30-day record retention</span>
                <span id="activity_export_scope" className="sr-only">
                  Philippine time · 30-day retention. Export includes loaded events matching this date, search, and event filter. Load older records to include more.
                </span>
              </div>
              <button
                type="button"
                className="admin-control admin-analytics-load-more"
                disabled={history.loading || !history.hasMore}
                onClick={() => void history.loadMore()}
              >
                <span>{history.loading ? "Loading…" : "Load older records"}</span>
                <img src={chevronSmIcon} alt="" aria-hidden="true" width={13} height={13} />
              </button>
            </footer>
          </div>
        </section>
      </div>

    </section>
  );
}
