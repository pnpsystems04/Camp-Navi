import { useEffect, useMemo, useRef, useState } from "react";
import { ScreenWakeLockManager, type WakeLockStatus } from "../features/navigation/screenWakeLock";

export interface ScreenWakeLockState {
  supported: boolean;
  active: boolean;
  status: WakeLockStatus;
  error: string | null;
  request: () => Promise<boolean>;
  release: () => Promise<void>;
}

/**
 * React hook managing Screen Wake Lock API (navigator.wakeLock).
 * Keeps the screen awake during active pedestrian navigation.
 * Re-acquires the lock automatically on page visibility restoration.
 */
export function useScreenWakeLock(enabled: boolean = false): ScreenWakeLockState {
  const manager = useMemo(() => new ScreenWakeLockManager(), []);
  const [active, setActive] = useState(() => manager.isActive());
  const [status, setStatus] = useState<WakeLockStatus>(() => manager.getStatus());
  const [error, setError] = useState<string | null>(() => manager.getError());
  const managerRef = useRef(manager);
  managerRef.current = manager;

  useEffect(() => {
    const unsubscribe = manager.subscribe((nextActive, nextStatus, nextError) => {
      setActive(nextActive);
      setStatus(nextStatus);
      setError(nextError);
    });
    return unsubscribe;
  }, [manager]);

  useEffect(() => {
    void manager.setEnabled(enabled);
  }, [manager, enabled]);

  useEffect(() => {
    return () => {
      managerRef.current.destroy();
    };
  }, []);

  return {
    supported: manager.isSupported(),
    active,
    status,
    error,
    request: () => manager.request(),
    release: () => manager.release(),
  };
}
