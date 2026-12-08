import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import { createClient, REALTIME_SUBSCRIBE_STATES, type RealtimeChannel } from "@supabase/supabase-js";
import type { Database } from "../../src/contracts/database.types";
import { attachLiveAnalyticsRealtime } from "../../server/liveAnalyticsRealtime";
import type { ServerLogger } from "../../server/logging";

type SubscriptionCallback = Parameters<RealtimeChannel["subscribe"]>[0];

function harness(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const db = createClient<Database>("http://127.0.0.1:1", "local-test-key", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const subscriptions: Array<{ channel: RealtimeChannel; notify: SubscriptionCallback }> = [];
  const events: string[] = [];
  let refreshes = 0;
  const logger: ServerLogger = {
    debug: (event) => events.push(event),
    info: (event) => events.push(event),
    warn: (event) => events.push(event),
    error: (event) => events.push(event),
  };
  const createChannel = db.channel.bind(db);
  t.mock.method(db, "channel", (topic, options) => {
    const channel = createChannel(topic, options);
    t.mock.method(channel, "subscribe", (notify) => {
      channel.state = "joined";
      subscriptions.push({ channel, notify });
      return channel;
    });
    return channel;
  });
  const bridge = attachLiveAnalyticsRealtime({
    db,
    logger,
    onLiveFeedChanged: async () => { refreshes += 1; },
  });
  t.after(async () => {
    t.mock.restoreAll();
    await bridge.stop();
  });
  return { db, subscriptions, events, bridge, refreshes: () => refreshes };
}

test("a recovered subscription cancels its pending retry and refreshes missed activity", async (t) => {
  const h = harness(t);
  h.subscriptions[0].notify(REALTIME_SUBSCRIBE_STATES.CHANNEL_ERROR, new Error("transport failure"));
  h.subscriptions[0].notify(REALTIME_SUBSCRIBE_STATES.SUBSCRIBED);
  t.mock.timers.tick(5_000);
  await setImmediate();
  assert.equal(h.subscriptions.length, 1);
  assert.equal(h.refreshes(), 1);
  assert.equal(h.db.getChannels().length, 1);
});

test("a failed channel is removed before replacement and late callbacks are ignored", async (t) => {
  const h = harness(t);
  const previous = h.subscriptions[0];
  previous.notify(REALTIME_SUBSCRIBE_STATES.TIMED_OUT);
  previous.notify(REALTIME_SUBSCRIBE_STATES.CHANNEL_ERROR, new Error("still unavailable"));
  t.mock.timers.tick(5_000);
  await setImmediate();
  assert.equal(h.subscriptions.length, 2);
  assert.notEqual(h.subscriptions[1].channel, previous.channel);
  assert.equal(h.db.getChannels().length, 1);

  previous.notify(REALTIME_SUBSCRIBE_STATES.CLOSED);
  previous.notify(REALTIME_SUBSCRIBE_STATES.SUBSCRIBED);
  t.mock.timers.tick(5_000);
  await setImmediate();
  assert.equal(h.subscriptions.length, 2);
  assert.equal(h.refreshes(), 0);
});

test("reconnect cleanup failures are contained and can be retried without duplicate listeners", async (t) => {
  const h = harness(t);
  const removeChannel = h.db.removeChannel.bind(h.db);
  let attempts = 0;
  t.mock.method(h.db, "removeChannel", async (channel) => {
    attempts += 1;
    if (attempts === 1) throw new Error("temporary cleanup failure");
    return removeChannel(channel);
  });
  h.subscriptions[0].notify(REALTIME_SUBSCRIBE_STATES.CHANNEL_ERROR, new Error("transport failure"));
  t.mock.timers.tick(5_000);
  await setImmediate();
  assert.equal(h.subscriptions.length, 1);
  assert.ok(h.events.includes("realtime_live_analytics_reconnect_failed"));
  t.mock.timers.tick(5_000);
  await setImmediate();
  assert.equal(h.subscriptions.length, 2);
  assert.equal(h.db.getChannels().length, 1);
});

test("shutdown clears pending retries and waits for an in-flight channel removal", async (t) => {
  const h = harness(t);
  const removeChannel = h.db.removeChannel.bind(h.db);
  let releaseRemoval: (() => void) | undefined;
  t.mock.method(h.db, "removeChannel", async (channel) => {
    await new Promise<void>((resolve) => { releaseRemoval = resolve; });
    return removeChannel(channel);
  });
  h.subscriptions[0].notify(REALTIME_SUBSCRIBE_STATES.CLOSED);
  t.mock.timers.tick(5_000);
  await setImmediate();
  let stopped = false;
  const stop = h.bridge.stop().then(() => { stopped = true; });
  await setImmediate();
  try {
    assert.equal(stopped, false);
  } finally {
    releaseRemoval?.();
  }
  await stop;
  h.subscriptions[0].notify(REALTIME_SUBSCRIBE_STATES.CHANNEL_ERROR, new Error("late callback"));
  t.mock.timers.tick(10_000);
  await setImmediate();
  assert.equal(h.subscriptions.length, 1);
  assert.equal(h.db.getChannels().length, 0);
});
