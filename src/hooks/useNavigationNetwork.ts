import { useCallback, useEffect, useState } from "react";
import { loadNavigationNetwork, NETWORK_CHANGED_EVENT, type RpcClient } from "../lib/navigationNetwork";

export function useNavigationNetwork(enabled = true, client?: RpcClient) {
  const [value,setValue] = useState<Awaited<ReturnType<typeof loadNavigationNetwork>>>(null);
  const [loading,setLoading] = useState(enabled), [error,setError] = useState<string | null>(null), [revision,setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((value) => value+1),[]);
  useEffect(() => {
    if (!enabled) return;
    let mounted = true, pending = false;
    const load = async () => {
      if (pending) return; pending = true;
      try { const result = await loadNavigationNetwork(false, client); if(mounted) { setValue((current) => current?.networkId === result?.networkId && JSON.stringify(current?.network) === JSON.stringify(result?.network) ? current : result); setError(null); } }
      catch(error) { if(mounted) setError(error instanceof Error ? error.message : "The campus network could not be loaded."); }
      finally { pending=false; if(mounted)setLoading(false); }
    };
    void load();
    const timer = window.setInterval(() => { if(document.visibilityState === "visible") void load(); },30_000);
    const update = () => void load(); window.addEventListener("focus",update); window.addEventListener(NETWORK_CHANGED_EVENT,update);
    return () => { mounted=false; clearInterval(timer); window.removeEventListener("focus",update); window.removeEventListener(NETWORK_CHANGED_EVENT,update); };
  },[enabled,revision,client]);
  return { value,loading,error,refresh };
}
export type LiveNavigationNetwork = ReturnType<typeof useNavigationNetwork>;
