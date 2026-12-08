import { useCallback, useEffect, useRef, useState } from "react";
import type { StaffRole } from "../contracts/staffAccess";
import { typedSupabase } from "../lib/supabase";
import { loadVisitorInbox, type VisitorInbox } from "../lib/staffVisitors";

interface ArrivalSnapshot {
  actor: string;
  inbox: VisitorInbox | null;
  error: string | null;
}

/** Realtime is an acceleration; polling and initial load recover missed notifications. */
export function useIncomingVisitors(userId: string, role: StaffRole | null) {
  const actor = userId && role ? `${userId}:${role}` : "";
  const [snapshot, setSnapshot] = useState<ArrivalSnapshot | null>(null);
  const reload = useRef<(() => void) | null>(null);
  const refresh = useCallback(() => reload.current?.(), []);

  useEffect(() => {
    setSnapshot(null);
    if (!actor) return;
    let disposed = false;
    let latestRequest = 0;
    async function load() {
      const request = ++latestRequest;
      try {
        const inbox = await loadVisitorInbox();
        if (!disposed && request === latestRequest) {
          setSnapshot({ actor, inbox, error: null });
        }
      } catch (failure) {
        if (!disposed && request === latestRequest) {
          setSnapshot({
            actor,
            inbox: null,
            error: failure instanceof Error
              ? failure.message
              : "Incoming visitors are unavailable.",
          });
        }
      }
    }
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 15000);
    const reconnect = () => void load();
    reload.current = reconnect;
    window.addEventListener("online", reconnect);
    document.addEventListener("visibilitychange", reconnect);
    const channel = typedSupabase
      .channel(`visitor-arrivals-${actor}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "visitor_arrivals" },
        reconnect,
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") reconnect();
      });
    return () => {
      disposed = true;
      reload.current = null;
      window.clearInterval(timer);
      window.removeEventListener("online", reconnect);
      document.removeEventListener("visibilitychange", reconnect);
      void typedSupabase.removeChannel(channel);
    };
  }, [actor]);
  const current = actor && snapshot?.actor === actor ? snapshot : null;
  return {
    inbox: current?.inbox ?? null,
    error: current?.error ?? null,
    refresh,
  };
}
