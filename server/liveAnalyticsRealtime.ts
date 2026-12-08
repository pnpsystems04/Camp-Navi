import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../src/contracts/database.types";
import type { ServerLogger } from "./logging";

export interface LiveAnalyticsRealtimeBridge {
  stop(): Promise<void>;
}

interface LiveAnalyticsRealtimeDependencies {
  db: SupabaseClient<Database>;
  logger: ServerLogger;
  onLiveFeedChanged: () => Promise<void>;
}

const REFRESH_DEBOUNCE_MS = 350;
const RECONNECT_DELAY_MS = 5_000;

/**
 * Bridges database changes into the existing authenticated admin WebSocket.
 * Raw runtime rows never leave the server; each change causes a fresh,
 * sanitized live-feed snapshot to be queried and broadcast.
 */
export function attachLiveAnalyticsRealtime({
  db,
  logger,
  onLiveFeedChanged,
}: LiveAnalyticsRealtimeDependencies): LiveAnalyticsRealtimeBridge {
  let stopped = false;
  let channel: RealtimeChannel | null = null;
  let refreshTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectTask: Promise<void> | null = null;

  function clearRefreshTimer(): void {
    if (refreshTimer !== null) {
      clearTimeout(refreshTimer);
      refreshTimer = null;
    }
  }

  function clearReconnectTimer(): void {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function scheduleLiveFeedRefresh(reason: string): void {
    if (stopped || refreshTimer !== null) return;
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      void onLiveFeedChanged().catch((error: unknown) => {
        logger.error("realtime_live_feed_refresh_failed", { reason, error });
      });
    }, REFRESH_DEBOUNCE_MS);
  }

  function scheduleReconnect(): void {
    if (stopped || reconnectTimer !== null) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      reconnectTask = reconnect()
        .catch((error: unknown) => {
          logger.error("realtime_live_analytics_reconnect_failed", { error });
          scheduleReconnect();
        })
        .finally(() => { reconnectTask = null; });
    }, RECONNECT_DELAY_MS);
  }

  async function reconnect(): Promise<void> {
    const previousChannel = channel;
    channel = null;
    try {
      if (previousChannel && await db.removeChannel(previousChannel) !== "ok") {
        throw new Error("Could not remove the failed live analytics channel.");
      }
    } catch (error) {
      channel = previousChannel;
      throw error;
    }
    connect();
  }

  function connect(): void {
    if (stopped) return;
    const currentChannel = db.channel("campnavi-live-analytics");
    channel = currentChannel;
    currentChannel
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "active_sessions" },
        () => {
          if (channel === currentChannel) scheduleLiveFeedRefresh("active_sessions_change");
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "alerts" },
        () => {
          if (channel === currentChannel) scheduleLiveFeedRefresh("alerts_change");
        },
      )
      .subscribe((status, error) => {
        if (stopped || channel !== currentChannel) return;
        if (status === "SUBSCRIBED") {
          clearReconnectTimer();
          scheduleLiveFeedRefresh("subscribed");
          logger.info("realtime_live_analytics_subscribed", {
            tables: ["active_sessions", "alerts"],
          });
          return;
        }
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          logger.warn("realtime_live_analytics_unavailable", { status, error });
          scheduleReconnect();
        }
      });
  }

  connect();

  return {
    async stop(): Promise<void> {
      stopped = true;
      clearRefreshTimer();
      clearReconnectTimer();
      await reconnectTask;
      const activeChannel = channel;
      channel = null;
      if (activeChannel) await db.removeChannel(activeChannel);
    },
  };
}
