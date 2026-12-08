import { useCallback, useEffect, useState } from "react";
import type { ActivitySummary } from "../contracts/activityHistory";

export type ActivitySummaryLoader = (day: string, signal?: AbortSignal) => Promise<ActivitySummary>;
export interface ActivitySummaryState { data: ActivitySummary | null; loading: boolean; error: string | null; refresh: () => void }
export function useActivitySummary(day: string, load: ActivitySummaryLoader, liveRevision: string): ActivitySummaryState {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{ day: string; data: ActivitySummary | null; loading: boolean; error: string | null }>({ day, data: null, loading: true, error: null });
  useEffect(() => {
    const abort = new AbortController();
    setState(previous => ({ day, data: previous.day === day ? previous.data : null, loading: true, error: null }));
    void load(day, abort.signal).then(data => { if (!abort.signal.aborted) setState({ day, data, loading: false, error: null }); })
      .catch(() => { if (!abort.signal.aborted) setState({ day, data: null, loading: false, error: "Activity totals are unavailable. Refresh to retry." }); });
    return () => abort.abort();
  }, [day, load, liveRevision, revision]);
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  return { ...(state.day === day ? state : { data: null, loading: true, error: null }), refresh };
}
