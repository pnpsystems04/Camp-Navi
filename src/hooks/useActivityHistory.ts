import { useCallback, useEffect, useRef, useState } from "react";
import type { ActivityHistoryPage } from "../contracts/activityHistory";

export type ActivityPageLoader = (day: string, cursor: string | null, signal?: AbortSignal) => Promise<ActivityHistoryPage>;

export function useActivityHistory(day: string, loadPage: ActivityPageLoader, enabled = true) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<ActivityHistoryPage & { day: string; loading: boolean; error: string | null }>({ day, items: [], hasMore: false, nextCursor: null, loading: true, error: null });
  const requestId = useRef(0);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const id = ++requestId.current;
    const abort = new AbortController();
    controller.current = abort;
    setState({ day, items: [], hasMore: false, nextCursor: null, loading: true, error: null });
    void loadPage(day, null, abort.signal).then((page) => {
      if (!abort.signal.aborted && id === requestId.current) setState({ ...page, day, loading: false, error: null });
    }).catch(() => {
      if (!abort.signal.aborted && id === requestId.current) setState({ day, items: [], hasMore: false, nextCursor: null, loading: false, error: "Unable to load saved activity. Retry to check this date." });
    });
    return () => { controller.current?.abort(); requestId.current++; };
  }, [day, loadPage, revision, enabled]);

  const loadMore = async () => {
    if (state.loading || !state.hasMore || !state.nextCursor || state.day !== day) return;
    const id = requestId.current;
    const abort = controller.current;
    setState((previous) => ({ ...previous, loading: true, error: null }));
    try {
      const page = await loadPage(day, state.nextCursor, abort?.signal);
      if (!abort?.signal.aborted && id === requestId.current) setState((previous) => ({ ...page, day, loading: false, error: null, items: [...new Map([...previous.items, ...page.items].map((event) => [event.id, event])).values()] }));
    } catch {
      if (!abort?.signal.aborted && id === requestId.current) setState((previous) => ({ ...previous, loading: false, error: "Unable to load older records. Retry to continue." }));
    }
  };
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  return { ...(state.day === day ? state : { day, items: [], hasMore: false, nextCursor: null, loading: true, error: null }), refresh, loadMore };
}
export type ActivityHistoryState = ReturnType<typeof useActivityHistory>;
