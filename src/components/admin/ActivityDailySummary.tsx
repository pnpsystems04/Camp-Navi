import { LogIn, LogOut, ShieldAlert, UserRoundPlus } from "lucide-react";
import type { ActivitySummaryState } from "../../hooks/useActivitySummary";

const metrics = [
  { key: "checkins", label: "Check-ins", tone: "teal", Icon: LogIn },
  { key: "checkouts", label: "Check-outs", tone: "rose", Icon: LogOut },
  { key: "safety", label: "Safety events", tone: "amber", Icon: ShieldAlert },
] as const;

export default function ActivityDailySummary({
  report,
  expectedVisitors,
  dayLabel,
}: {
  report: ActivitySummaryState;
  expectedVisitors?: { count?: number; status: "loading" | "ready" | "unavailable" };
  dayLabel?: string;
}) {
  return (
    <section
      className="admin-analytics-daily-card shrink-0"
      aria-label="Daily activity totals"
      aria-busy={report.loading}
    >
      {report.error && (
        <p role="alert" className="px-1 pb-3 text-xs font-medium text-rose-700 dark:text-rose-300">
          {report.error}
        </p>
      )}
      <div className="admin-analytics-daily-strip" data-columns={expectedVisitors ? 4 : 3}>
        {metrics.map(({ key, label, tone, Icon }) => (
          <article key={key} data-tone={tone} className="admin-tone admin-daily-metric">
            <div className="admin-daily-metric-body">
              <p className="admin-daily-metric-label">{label}</p>
              <div className="admin-daily-metric-row">
                <p className="admin-daily-metric-value tabular-nums">
                  {report.data ? report.data[key] : "—"}
                </p>
                <span className="admin-daily-metric-sub">{dayLabel ?? "Today"}</span>
              </div>
            </div>
            <span className="admin-metric-icon" aria-hidden="true">
              <Icon size={18} aria-hidden="true" />
            </span>
          </article>
        ))}

        {expectedVisitors && (
          <article className="admin-tone admin-daily-metric" data-tone="blue">
            <div className="admin-daily-metric-body">
              <p className="admin-daily-metric-label">Expected visitors</p>
              <p className="admin-daily-metric-value tabular-nums">
                {expectedVisitors.count ?? "—"}
              </p>
              <p className="admin-daily-metric-sub">
                {expectedVisitors.status === "ready"
                  ? "Active now · assigned facilities"
                  : expectedVisitors.status === "loading"
                    ? "Loading current visits…"
                    : "Count unavailable"}
              </p>
            </div>
            <span className="admin-metric-icon" aria-hidden="true">
              <UserRoundPlus size={18} aria-hidden="true" />
            </span>
          </article>
        )}
      </div>
    </section>
  );
}
