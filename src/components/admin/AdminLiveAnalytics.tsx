import type { AnalyticsFacilityArea } from "../../types";

const liveRingIcon = new URL("../../assets/analytics/figma-live-ring.svg", import.meta.url).href;
const liveCoreIcon = new URL("../../assets/analytics/figma-live-core.svg", import.meta.url).href;
const checkIcon = new URL("../../assets/analytics/figma-check.svg", import.meta.url).href;
const noticeIcon = new URL("../../assets/analytics/figma-notice.svg", import.meta.url).href;
const buildingIcon = new URL("../../assets/analytics/figma-building.svg", import.meta.url).href;
const MAX_FACILITY_AREAS = 9;

export default function AdminLiveAnalytics({
  activeCount,
  civilianCount,
  outsideCount,
  routeNoticeCount,
  facilityAreas,
  feedState = "live",
}: {
  activeCount: number;
  civilianCount: number;
  outsideCount: number;
  routeNoticeCount: number;
  facilityAreas: AnalyticsFacilityArea[];
  feedState?: "live" | "waiting" | "unavailable";
}) {
  const feedReady = feedState === "live";
  const feedLabel = feedReady ? "Live" : feedState === "waiting" ? "Waiting for live feed" : "Live feed unavailable";
  const civilianDetail = `${civilianCount} civilian ${civilianCount === 1 ? "visitor" : "visitors"}`;
  const visibleFacilityAreas = facilityAreas.slice(0, MAX_FACILITY_AREAS);

  return (
    <section aria-labelledby="admin-live-analytics-title" className="admin-surface admin-analytics-live">
      <header className="admin-analytics-panel-header">
        <h2 id="admin-live-analytics-title">Live now</h2>
        <span role="status" className="admin-analytics-live-status" data-live={feedReady}>
          {feedLabel}
        </span>
      </header>

      <div className="admin-analytics-kpis">
        <article data-card="active" className="admin-analytics-kpi">
          <div className="admin-analytics-kpi-heading">
            <h3>Active campus visitors</h3>
            <span className="admin-analytics-kpi-live-badge" aria-hidden="true">
              <img src={liveRingIcon} alt="" width={20} height={20} />
              <img src={liveCoreIcon} alt="" width={8} height={8} className="admin-analytics-kpi-live-core" />
            </span>
          </div>
          <p className="admin-analytics-kpi-value tabular-nums">{feedReady ? activeCount : "—"}</p>
          <p className="admin-analytics-kpi-detail">{feedReady ? civilianDetail : feedLabel}</p>
        </article>

        <article
          data-card="outside"
          data-alert={feedReady && outsideCount > 0 ? "true" : undefined}
          className="admin-analytics-kpi"
        >
          <div className="admin-analytics-kpi-heading">
            <h3>Outside boundary</h3>
            <span className="admin-analytics-kpi-circle" data-variant="outside" aria-hidden="true">
              <img src={checkIcon} alt="" width={14} height={14} />
            </span>
          </div>
          <p className="admin-analytics-kpi-value tabular-nums">{feedReady ? outsideCount : "—"}</p>
          <p className="admin-analytics-kpi-detail">{feedReady ? "visitors beyond campus boundary" : feedLabel}</p>
        </article>

        <article data-card="route" className="admin-analytics-kpi">
          <div className="admin-analytics-kpi-heading">
            <h3>Route notices</h3>
            <span className="admin-analytics-kpi-circle" data-variant="route" aria-hidden="true">
              <img src={noticeIcon} alt="" width={14} height={14} />
            </span>
          </div>
          <p className="admin-analytics-kpi-value tabular-nums">{feedReady ? routeNoticeCount : "—"}</p>
          <p className="admin-analytics-kpi-detail">{feedReady ? "route guidance notices" : feedLabel}</p>
        </article>
      </div>

      <section aria-labelledby="admin-facility-areas-title" className="admin-analytics-facilities">
        <div className="admin-analytics-facilities-head">
          <div className="admin-analytics-facilities-title-wrap">
            <h3 id="admin-facility-areas-title">Campus Facility Areas</h3>
            {!feedReady && visibleFacilityAreas.length > 0 && (
              <span className="admin-analytics-cached-tag">Last reported</span>
            )}
          </div>
          <span className="admin-analytics-facilities-col">
            {facilityAreas.length > MAX_FACILITY_AREAS
              ? `Showing ${MAX_FACILITY_AREAS} of ${facilityAreas.length} · Active visitors`
              : "Active visitors"}
          </span>
        </div>

        {visibleFacilityAreas.length === 0 ? (
          <div className="admin-analytics-facility-placeholders" aria-hidden="true">
            <div className="admin-analytics-facility-placeholder-row" />
            <div className="admin-analytics-facility-placeholder-row" />
            <div className="admin-analytics-facility-placeholder-row" />
          </div>
        ) : (
          <ul className="admin-analytics-facility-list">
            {visibleFacilityAreas.map((area) => (
              <li key={area.code} className="admin-facility-card" data-active={area.activeCount > 0 ? "true" : undefined}>
                <div className="admin-facility-card-top">
                  <div className="admin-facility-name">
                    <img src={buildingIcon} alt="" aria-hidden="true" width={15} height={15} />
                    <span className="admin-facility-title" title={area.name}>{area.name}</span>
                  </div>
                  <span className="admin-facility-count tabular-nums">
                    <span className="sr-only">{area.activeCount} active {area.activeCount === 1 ? "visitor" : "visitors"}</span>
                    <span aria-hidden="true">{area.activeCount}</span>
                  </span>
                </div>
                <span className="admin-facility-code">{area.code}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
