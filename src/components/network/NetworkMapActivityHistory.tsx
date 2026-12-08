import { useEffect, useId, useRef, useState } from "react";
import { Clock } from "lucide-react";
import { listNavigationMapActivity, type NavigationMapActivity } from "../../lib/navigationNetwork";

const actionLabels = { created: "Created", saved: "Saved", archived: "Archived", restored: "Restored", baseline: "Starting record" };
const actionTones = { created: "indigo", saved: "teal", archived: "amber", restored: "teal", baseline: "blue" };
const philippineTime = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

function formatTimeAgo(timestamp: number, now: number) {
  const minutes = Math.floor((now - timestamp) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export function latestActivityPerMap(items: readonly NavigationMapActivity[]): NavigationMapActivity[] {
  const byMap = new Map<string, NavigationMapActivity>();
  for (const item of items) {
    const existing = byMap.get(item.mapId);
    if (
      !existing
      || item.revision > existing.revision
      || (item.revision === existing.revision && BigInt(item.id) > BigInt(existing.id))
    ) {
      byMap.set(item.mapId, item);
    }
  }
  return [...byMap.values()].sort((a, b) => {
    const aId = BigInt(a.id), bId = BigInt(b.id);
    return bId > aId ? 1 : bId < aId ? -1 : 0;
  });
}

async function fetchUniqueActivityPage(
  startCursor: string | null,
  existing: readonly NavigationMapActivity[],
): Promise<{ items: NavigationMapActivity[]; nextCursor: string | null }> {
  let merged = latestActivityPerMap(existing);
  const initialCount = merged.length;
  let cursor = startCursor;
  let hasMore = true;
  for (let attempt = 0; attempt < 5 && hasMore; attempt++) {
    const page = await listNavigationMapActivity(cursor);
    merged = latestActivityPerMap([...merged, ...page.items]);
    cursor = page.nextCursor;
    hasMore = page.hasMore;
    if (merged.length > initialCount) break;
  }
  return { items: merged, nextCursor: hasMore ? cursor : null };
}

export function MapActivityList({ items }: { items: NavigationMapActivity[] }) {
  const now = Date.now();
  return <ol className="network-map-activity-list">{items.map(item => {
    const timestamp = Date.parse(item.occurredAt);
    const absoluteTime = `${philippineTime.format(timestamp)} · Philippine time`;
    return <li key={item.id}>
      <span className="network-map-activity-action admin-tone" data-tone={actionTones[item.action]}><Clock size={14} aria-hidden="true" />{actionLabels[item.action]}</span>
      <time dateTime={item.occurredAt} title={absoluteTime}>
        <span aria-hidden="true">{formatTimeAgo(timestamp, now)}</span>
        <span className="sr-only">{absoluteTime}</span>
      </time>
      <strong>{item.mapName}</strong>
      <div className="network-map-activity-details">
        <dl>
          <div>
            <dt>{item.action === "baseline" ? "Last edited by" : "By"}</dt>
            <dd>{item.editorName}</dd>
          </div>
          <div>
            <dt>Revision</dt>
            <dd>{item.revision}</dd>
          </div>
        </dl>
        {item.action === "baseline" && <small>Latest known save before history tracking.</small>}
      </div>
    </li>;
  })}</ol>;
}

export default function NetworkMapActivityHistory({ ready }: { ready: boolean }) {
  const titleId = useId(), descriptionId = useId();
  const [items, setItems] = useState<NavigationMapActivity[]>([]), [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState("");
  const generation = useRef(0);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!ready) return;
    const current = ++generation.current;
    setLoading(true); setError(""); setItems([]); setCursor(null);
    void fetchUniqueActivityPage(null, []).then(page => {
      if (generation.current === current) { setItems(page.items); setCursor(page.nextCursor); }
    }).catch(failure => { if (generation.current === current) setError(failure instanceof Error ? failure.message : "Unable to load map activity."); })
      .finally(() => { if (generation.current === current) setLoading(false); });
    return () => { generation.current++; };
  }, [ready, refresh]);
  async function more() {
    if (!ready || !cursor || loading) return;
    const current = generation.current;
    setLoading(true); setError("");
    try {
      const page = await fetchUniqueActivityPage(cursor, items);
      if (generation.current === current) { setItems(page.items); setCursor(page.nextCursor); }
    } catch (failure) { if (generation.current === current) setError(failure instanceof Error ? failure.message : "Unable to load older activity."); }
    finally { if (generation.current === current) setLoading(false); }
  }
  const pending = !ready || loading;
  return <section className="network-map-activity-panel" aria-labelledby={titleId} aria-describedby={descriptionId}>
    <header className="network-map-activity-header">
      <h2 id={titleId}>Activity history</h2>
      <p id={descriptionId}>Saved changes across all maps, newest first.</p>
    </header>
    <div className="network-map-activity" role="region" aria-label="Map activity entries" aria-busy={pending} tabIndex={ready && items.length > 0 ? 0 : undefined}>
      {ready && error && <div className="network-map-activity-message" role="alert"><p>{error}</p><button type="button" className="network-button" disabled={pending} onClick={() => cursor ? void more() : setRefresh(value => value + 1)}>Retry activity history</button></div>}
      {ready && items.length > 0 && <MapActivityList items={items} />}
      {pending && <p className="network-map-activity-message" role="status">Loading map activity…</p>}
      {!pending && !error && !items.length && <p className="network-map-activity-message">No saved map activity yet.</p>}
      {ready && cursor && !error && <footer className="network-map-activity-footer"><button type="button" className="network-button" disabled={pending} onClick={() => void more()}>Load older activity</button></footer>}
    </div>
    <p className="network-map-activity-timezone">Philippine time · UTC+8</p>
  </section>;
}
