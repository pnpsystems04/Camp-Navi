import { useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw, ShieldCheck, X } from "lucide-react";
import type { AlertNotification } from "../../types";
import { ACTIVITY_TIME_ZONE, type ActivityHistoryPage } from "../../contracts/activityHistory";
import { visitorEvents, type VisitorLedgerEntry } from "../../features/live/visitorLedger";
import { activityLog } from "../../features/live/activityLog";
import { securityLedgerPage } from "../../features/live/securityLedger";
import type { LiveAlertSeverityFilter, LiveAlertStatusFilter } from "../../features/live/liveOperationsState";
import SecurityLedgerPagination from "./SecurityLedgerPagination";

export type VisitorActivityLoader = (sessionId: string, cursor: string | null, signal?: AbortSignal) => Promise<ActivityHistoryPage>;

export default function VisitorActivityModal({ entry, liveEvents, loadPage, onOpenProfile, onClose }: {
  entry: VisitorLedgerEntry; liveEvents: AlertNotification[]; loadPage: VisitorActivityLoader; onClose: () => void;
  onOpenProfile: (entry: VisitorLedgerEntry) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null), controller = useRef<AbortController | null>(null);
  const [saved,setSaved] = useState<ActivityHistoryPage>({items:[],hasMore:false,nextCursor:null});
  const [loading,setLoading] = useState(false), [error,setError] = useState<string | null>(null), [revision,setRevision] = useState(0);
  const [page,setPage] = useState(1), [status,setStatus] = useState<LiveAlertStatusFilter>("all"), [severity,setSeverity] = useState<LiveAlertSeverityFilter>("all");
  useEffect(() => {
    const trigger = document.activeElement as HTMLElement | null;
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); trigger?.focus(); };
  }, []);
  useEffect(() => {
    const abort = new AbortController(); controller.current = abort;
    setSaved({items:[],hasMore:false,nextCursor:null}); setError(null);
    if (!entry.sessionId) { setLoading(false); return () => abort.abort(); }
    setLoading(true);
    void loadPage(entry.sessionId,null,abort.signal).then(result => {
      if (!abort.signal.aborted) { setSaved(result); setLoading(false); }
    }).catch(() => { if (!abort.signal.aborted) { setError("Saved activity could not be loaded. Retry to check this visit."); setLoading(false); } });
    return () => abort.abort();
  }, [entry.sessionId,loadPage,revision]);
  async function loadMore() {
    if (!entry.sessionId || !saved.nextCursor || loading) return;
    const abort = controller.current;
    setLoading(true); setError(null);
    try {
      const result = await loadPage(entry.sessionId,saved.nextCursor,abort?.signal);
      if (!abort?.signal.aborted) setSaved(previous => ({...result,items:[...previous.items,...result.items]}));
    } catch { if (!abort?.signal.aborted) setError("Older activity could not be loaded. Retry to continue."); }
    finally { if (!abort?.signal.aborted) setLoading(false); }
  }
  const events = useMemo(() => visitorEvents(entry.sessionId, [...entry.events, ...saved.items], liveEvents),
    [entry.sessionId, entry.events, saved.items, liveEvents]);
  const ledger = securityLedgerPage(events,status,severity,page);
  const record = entry.record;
  const control = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800";
  const details = [["Visit status",(record?.status || entry.session?.status || "Unavailable").replaceAll("_"," ")],["Purpose",record?.purpose || "Not recorded"],["Destination",record?.destination_name || "Not recorded"],["Entry gate",record?.gate_code || entry.session?.gateCode || "Not recorded"]];
  const visitTimes = [["Submitted",record?.submitted_at],["Checked in",record?.activated_at],["Checked out",record?.checked_out_at]];
  return <dialog ref={dialog} aria-modal="true" aria-labelledby="visitor_activity_title" onCancel={onClose} onKeyDown={event => {
    if (event.key !== "Tab") return;
    const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(control => control.getClientRects().length);
    const first = controls[0], last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }} className="fixed inset-0 m-auto h-[min(760px,calc(100dvh-32px))] w-[min(880px,calc(100%-32px))] max-w-none overflow-hidden rounded-2xl border border-slate-300 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800"><div className="min-w-0"><h2 id="visitor_activity_title" className="break-words text-xl font-bold">{entry.name}</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Visit details &amp; activity · Philippine time</p></div><button type="button" className={`${control} w-11 shrink-0 px-0`} onClick={onClose} aria-label="Close visitor activity"><X size={18}/></button></header>
        <div className="min-h-0 flex-1 overflow-auto px-5 py-4">
          <dl className="grid grid-cols-2 gap-4 border-b border-slate-200 pb-4 sm:grid-cols-4 dark:border-slate-800">{details.map(([label,value]) => <div key={label}><dt className="text-xs font-semibold text-slate-600 dark:text-slate-400">{label}</dt><dd className="mt-1 break-words text-sm font-medium capitalize">{value}</dd></div>)}</dl>
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-xs text-slate-600 dark:text-slate-400">{visitTimes.map(([label,value]) => <div key={label}><dt className="font-semibold">{label}</dt><dd>{value ? new Date(value).toLocaleString("en-PH",{timeZone:ACTIVITY_TIME_ZONE,month:"short",day:"numeric",year:"numeric",hour:"2-digit",minute:"2-digit"}) : "Not recorded"}</dd></div>)}</dl>
          <div className="my-3 flex flex-wrap items-center justify-between gap-2">{entry.visitId ? <button type="button" className={control} onClick={() => onOpenProfile(entry)}><ShieldCheck size={16}/>Open protected profile</button> : <p className="text-sm text-slate-600 dark:text-slate-400">No registration record is linked to this session.</p>}<span className="text-xs text-slate-600 dark:text-slate-400">{events.length} activity &amp; safety events loaded</span></div>
          <div className="mb-4 flex flex-wrap items-end gap-3"><h3 className="mr-auto py-3 font-bold">Activity &amp; safety timeline</h3><label className="flex flex-col gap-1 text-xs font-medium">Status<select value={status} onChange={e => {setStatus(e.target.value as LiveAlertStatusFilter);setPage(1);}} className={`${control} bg-white dark:bg-slate-900`}><option value="all">All statuses</option><option value="open">Open</option><option value="acknowledged">Acknowledged</option><option value="assistance_requested">Assistance requested</option><option value="resolved">Resolved</option></select></label><label className="flex flex-col gap-1 text-xs font-medium">Severity<select value={severity} onChange={e => {setSeverity(e.target.value as LiveAlertSeverityFilter);setPage(1);}} className={`${control} bg-white dark:bg-slate-900`}><option value="all">All events</option><option value="info">Information</option><option value="warning">Warning</option><option value="critical">Critical</option></select></label></div>
          {error && <p role="alert" className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{error} <button type="button" className="min-h-11 px-2 font-semibold underline" onClick={() => saved.nextCursor ? void loadMore() : setRevision(value => value+1)}>Retry</button></p>}
          {!ledger.items.length ? <p role="status" className="py-8 text-center text-sm text-slate-600 dark:text-slate-400">{loading ? "Loading visit activity…" : !entry.sessionId ? "This visit has no linked navigation session yet." : events.length ? "No events match these filters." : error ? "Saved activity is unavailable." : "No retained activity is available for this visit."}</p> : <ol className="divide-y divide-slate-200 dark:divide-slate-800">{ledger.items.map(event => {
            const log = activityLog(event);
            return <li key={event.id} className="py-4"><div className="mb-2 flex flex-wrap items-center justify-between gap-2"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${event.severity === "critical" ? "bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-200" : event.severity === "warning" ? "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200" : "bg-indigo-50 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200"}`}>{log.badgeText}</span><time dateTime={event.timestamp} className="text-xs tabular-nums text-slate-600 dark:text-slate-400">{new Date(event.timestamp).toLocaleString("en-PH",{timeZone:ACTIVITY_TIME_ZONE,year:"numeric",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit"})}</time></div><p className="break-words text-sm leading-relaxed">{event.message}</p>{log.category === "safety" && <p className="mt-1 text-xs capitalize text-slate-600 dark:text-slate-400">{(event.status || "open").replaceAll("_"," ")}</p>}</li>;
          })}</ol>}
        </div>
        <footer className="shrink-0 px-5 pb-4"><SecurityLedgerPagination {...ledger} onPageChange={setPage}/><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-slate-600 dark:text-slate-400">30-day retention</p>{saved.hasMore && <button type="button" className={control} disabled={loading} onClick={() => void loadMore()}>{loading && <RefreshCw size={14} className="animate-spin"/>}{loading ? "Loading…" : "Load older events"}</button>}</div></footer>
    </div>
  </dialog>;
}
