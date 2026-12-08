import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { loadNavigationNetwork } from "../lib/navigationNetwork";
import { builderStorageKey, establishedBuilderNetwork, type BuilderSaveState } from "../features/network/establishedMap";
import { builderWorkspaceBaseline, parseDeviceDraft, type DeviceBuilderDraft } from "../features/network/builderWorkspace";
import { canEditMaps } from "../contracts/staffAccess";
import type { NavigationNetwork } from "../features/network/types";

/** Load once for the dashboard, even if the administrator switches tabs during the request. */
export function useBuilderMapSource(network: NavigationNetwork | null, onLoaded: (network: NavigationNetwork) => void, onSaved: (state: BuilderSaveState) => void, enabled: boolean) {
  const [loading, setLoading] = useState(!network), [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    if (network) { setLoading(false); return; }
    setLoading(true);
    let cancelled = false, ownerId: string | null = null, authEventSeen = false, activeOwner: string | null = null;
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      authEventSeen = true;
      activeOwner = session?.user && canEditMaps(session.user) ? session.user.id : null;
      if (ownerId !== null && activeOwner !== ownerId) cancelled = true;
    });
    async function load() {
      let device: DeviceBuilderDraft | null = null;
      setError(null);
      try {
        const { data } = await supabase.auth.getUser();
        if (!data.user || !canEditMaps(data.user)) return;
        if (cancelled || (authEventSeen && activeOwner !== data.user.id)) return;
        ownerId = data.user.id;
        try { const raw = localStorage.getItem(builderStorageKey(import.meta.env.VITE_SUPABASE_URL, ownerId)); if (raw) device = parseDeviceDraft(JSON.parse(raw), ownerId); } catch { /* The cloud draft remains available. */ }
        const saved = await loadNavigationNetwork(true);
        if (!cancelled) {
          // Device edits remain a separate recovery choice when a cloud version exists.
          if (saved) {
            const baseline = builderWorkspaceBaseline(saved.network, { cloud: true, mapVersion: saved.mapVersion, versionName: saved.mapVersion?.name });
            onLoaded(baseline.network); onSaved(baseline.saveState);
          } else if (device) {
            onLoaded(device.network); onSaved({ ...device.saveState, cloud: false });
          } else {
            const baseline = builderWorkspaceBaseline(establishedBuilderNetwork(null, null, null));
            onLoaded(baseline.network); onSaved({ ...baseline.saveState, identity: "" });
          }
        }
      } catch {
        if (!cancelled) {
          if (device) { onLoaded(device.network); onSaved({ ...device.saveState, cloud: false }); }
          else {
            const baseline = builderWorkspaceBaseline(establishedBuilderNetwork(null, null, null));
            onLoaded(baseline.network); onSaved({ ...baseline.saveState, identity: "" });
          }
          setError("The saved builder map could not be loaded. Showing device work or the established campus proposal.");
        }
      } finally { if (!cancelled) setLoading(false); }
    }
    void load();
    return () => { cancelled = true; subscription.subscription.unsubscribe(); };
  }, [network, onLoaded, onSaved, enabled]);
  return { loading, error };
}
