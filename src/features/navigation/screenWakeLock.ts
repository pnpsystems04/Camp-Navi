export function isScreenWakeLockSupported(): boolean {
  return typeof navigator !== "undefined" && "wakeLock" in navigator && typeof navigator.wakeLock?.request === "function";
}

export type WakeLockStatus = "idle" | "active" | "released" | "error" | "unsupported";

export interface ScreenWakeLockListener {
  (active: boolean, status: WakeLockStatus, error: string | null): void;
}

/**
 * Pure manager for the Screen Wake Lock API.
 * Encapsulates sentinel lifecycle, visibilitychange re-acquisition, and error recovery.
 */
export class ScreenWakeLockManager {
  private sentinel: WakeLockSentinel | null = null;
  private enabled: boolean = false;
  private status: WakeLockStatus = "idle";
  private error: string | null = null;
  private listeners = new Set<ScreenWakeLockListener>();
  private visibilityHandler: (() => void) | null = null;

  constructor() {
    this.status = isScreenWakeLockSupported() ? "idle" : "unsupported";
  }

  public isSupported(): boolean {
    return isScreenWakeLockSupported();
  }

  public isActive(): boolean {
    return this.status === "active";
  }

  public getStatus(): WakeLockStatus {
    return this.status;
  }

  public getError(): string | null {
    return this.error;
  }

  public subscribe(listener: ScreenWakeLockListener): () => void {
    this.listeners.add(listener);
    listener(this.isActive(), this.status, this.error);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const active = this.isActive();
    for (const listener of this.listeners) {
      try {
        listener(active, this.status, this.error);
      } catch {
        // Ignore listener exception
      }
    }
  }

  public async request(): Promise<boolean> {
    if (!isScreenWakeLockSupported()) {
      this.status = "unsupported";
      this.error = "Screen Wake Lock API not supported in this browser.";
      this.notify();
      return false;
    }

    if (this.sentinel && !this.sentinel.released) {
      this.status = "active";
      this.error = null;
      this.notify();
      return true;
    }

    try {
      const sentinel = await navigator.wakeLock.request("screen");
      this.sentinel = sentinel;
      this.status = "active";
      this.error = null;

      sentinel.addEventListener("release", () => {
        if (this.sentinel === sentinel) {
          this.sentinel = null;
          this.status = "released";
          this.notify();
        }
      });

      this.attachVisibilityListener();
      this.notify();
      return true;
    } catch (err) {
      this.status = "error";
      this.error = err instanceof Error ? err.message : "Failed to acquire screen wake lock.";
      this.sentinel = null;
      this.notify();
      return false;
    }
  }

  public async release(): Promise<void> {
    if (this.sentinel) {
      try {
        await this.sentinel.release();
      } catch {
        // Ignore release errors
      } finally {
        this.sentinel = null;
        this.status = "idle";
        this.error = null;
        this.notify();
      }
    } else if (this.status !== "unsupported") {
      this.status = "idle";
      this.notify();
    }
  }

  public async setEnabled(enabled: boolean): Promise<boolean> {
    this.enabled = enabled;
    if (enabled) {
      return await this.request();
    } else {
      await this.release();
      return false;
    }
  }

  private attachVisibilityListener(): void {
    if (this.visibilityHandler || typeof document === "undefined") return;

    this.visibilityHandler = () => {
      if (document.visibilityState === "visible" && this.enabled) {
        void this.request();
      }
    };
    document.addEventListener("visibilitychange", this.visibilityHandler);
  }

  public destroy(): void {
    this.enabled = false;
    if (this.visibilityHandler && typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.visibilityHandler);
      this.visibilityHandler = null;
    }
    void this.release();
    this.listeners.clear();
  }
}
