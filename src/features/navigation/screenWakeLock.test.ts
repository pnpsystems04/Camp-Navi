import assert from "node:assert/strict";
import test from "node:test";
import { ScreenWakeLockManager, isScreenWakeLockSupported } from "./screenWakeLock";

function setGlobalNavigator(mockNav: unknown) {
  const originalDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", {
    value: mockNav,
    configurable: true,
    writable: true,
  });
  return () => {
    if (originalDesc) {
      Object.defineProperty(globalThis, "navigator", originalDesc);
    } else {
      Reflect.deleteProperty(globalThis, "navigator");
    }
  };
}

test("isScreenWakeLockSupported returns false when wakeLock is absent", () => {
  const restore = setGlobalNavigator({});
  try {
    assert.equal(isScreenWakeLockSupported(), false);
  } finally {
    restore();
  }
});

test("isScreenWakeLockSupported returns true when wakeLock.request is a function", () => {
  const restore = setGlobalNavigator({
    wakeLock: {
      request: async () => ({ released: false, release: async () => {}, addEventListener: () => {} }),
    },
  });
  try {
    assert.equal(isScreenWakeLockSupported(), true);
  } finally {
    restore();
  }
});

test("ScreenWakeLockManager reports unsupported when wakeLock is absent", async () => {
  const restore = setGlobalNavigator({});
  try {
    const manager = new ScreenWakeLockManager();
    assert.equal(manager.isSupported(), false);
    assert.equal(manager.isActive(), false);
    assert.equal(manager.getStatus(), "unsupported");

    const requested = await manager.request();
    assert.equal(requested, false);
    assert.equal(manager.getStatus(), "unsupported");
    assert.ok(manager.getError()?.includes("not supported"));
  } finally {
    restore();
  }
});

test("ScreenWakeLockManager handles mock wakeLock lifecycle, release, and listeners", async () => {
  let releaseCalled = false;
  let requestedType: string | null = null;
  const listeners: Record<string, () => void> = {};

  const mockSentinel = {
    released: false,
    addEventListener(type: string, listener: () => void) {
      listeners[type] = listener;
    },
    async release() {
      releaseCalled = true;
      this.released = true;
      listeners["release"]?.();
    },
  };

  const mockNavigator = {
    wakeLock: {
      async request(type: string) {
        requestedType = type;
        return mockSentinel;
      },
    },
  };

  const restore = setGlobalNavigator(mockNavigator);
  try {
    const manager = new ScreenWakeLockManager();
    assert.equal(manager.isSupported(), true);
    assert.equal(manager.isActive(), false);
    assert.equal(manager.getStatus(), "idle");

    const history: Array<{ active: boolean; status: string }> = [];
    const unsubscribe = manager.subscribe((active, status) => {
      history.push({ active, status });
    });

    // Request lock
    const acquired = await manager.request();
    assert.equal(acquired, true);
    assert.equal(requestedType, "screen");
    assert.equal(manager.isActive(), true);
    assert.equal(manager.getStatus(), "active");

    // Release lock
    await manager.release();
    assert.equal(releaseCalled, true);
    assert.equal(manager.isActive(), false);
    assert.equal(manager.getStatus(), "idle");

    unsubscribe();
    manager.destroy();
  } finally {
    restore();
  }
});

test("ScreenWakeLockManager handles external release event", async () => {
  const listeners: Record<string, () => void> = {};
  const mockSentinel = {
    released: false,
    addEventListener(type: string, listener: () => void) {
      listeners[type] = listener;
    },
    async release() {
      this.released = true;
      listeners["release"]?.();
    },
  };

  const mockNavigator = {
    wakeLock: {
      async request() {
        return mockSentinel;
      },
    },
  };

  const restore = setGlobalNavigator(mockNavigator);
  try {
    const manager = new ScreenWakeLockManager();
    await manager.request();
    assert.equal(manager.isActive(), true);
    assert.equal(manager.getStatus(), "active");

    // Simulate OS-level external release
    mockSentinel.released = true;
    listeners["release"]?.();

    assert.equal(manager.isActive(), false);
    assert.equal(manager.getStatus(), "released");

    manager.destroy();
  } finally {
    restore();
  }
});

test("ScreenWakeLockManager handles request rejection gracefully", async () => {
  const mockNavigator = {
    wakeLock: {
      async request() {
        throw new Error("BatterySaverModeBlocked");
      },
    },
  };

  const restore = setGlobalNavigator(mockNavigator);
  try {
    const manager = new ScreenWakeLockManager();
    const acquired = await manager.request();
    assert.equal(acquired, false);
    assert.equal(manager.isActive(), false);
    assert.equal(manager.getStatus(), "error");
    assert.equal(manager.getError(), "BatterySaverModeBlocked");

    manager.destroy();
  } finally {
    restore();
  }
});
