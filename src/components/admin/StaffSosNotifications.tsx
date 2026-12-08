import { useEffect, useRef, useState } from "react";
import { Bell, MapPin, TriangleAlert, UserRound, X } from "lucide-react";
import type { StaffRole } from "../../contracts/staffAccess";
import { fetchVisitorProfile } from "../../lib/visitorAccess";
import {
  acknowledgeVisitorSos,
  buildSosRecipientUnits,
  loadVisitorSos,
  type VisitorSos,
} from "../../lib/visitorSos";

const historyPageSize = 30;
const philippineTime = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila",
  dateStyle: "medium",
  timeStyle: "short",
});

const unitPillClass = {
  health_service: "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200",
  destination: "border-[#bfe6dc] bg-[#e6f5f1] text-[#0b6b62] dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200",
  nearest: "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200",
  gate: "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-200",
} as const;

function SosDetails({ alert }: { alert: VisitorSos }) {
  return (
    <div className="space-y-1 text-sm">
      <p className="font-semibold">{alert.visitor || "Visitor"}</p>
      {alert.destinationName && (
        <p className="text-xs font-medium text-[#0b6b62] dark:text-teal-300">
          Going to: {alert.destinationName}
        </p>
      )}
      {alert.nearestFacilityName && (
        <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
          Near / From: {alert.nearestFacilityName}
        </p>
      )}
      <p className="admin-muted text-xs">
        Entry gate {alert.gate} · {philippineTime.format(new Date(alert.createdAt))} PHT
      </p>
      {alert.latitude !== null && alert.longitude !== null && alert.locatedAt ? (
        <p className="admin-muted text-xs">
          Reported location{" "}
          <span className="tabular-nums">
            {alert.latitude.toFixed(5)}, {alert.longitude.toFixed(5)}
          </span>{" "}
          · {philippineTime.format(new Date(alert.locatedAt))} PHT
        </p>
      ) : (
        <p className="admin-muted text-xs">Recent visitor location unavailable.</p>
      )}
      {alert.acknowledgedAt && (
        <p className="admin-muted text-xs">
          Acknowledged {philippineTime.format(new Date(alert.acknowledgedAt))} PHT
        </p>
      )}
    </div>
  );
}

function NotificationHistory() {
  const [items, setItems] = useState<VisitorSos[]>([]);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");
  const [before, setBefore] = useState<VisitorSos>();
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let disposed = false;
    setLoading(true);
    setError("");
    void loadVisitorSos(true, before)
      .then((page) => {
        if (disposed) return;
        setMore(page.length > historyPageSize);
        setItems((current) =>
          before
            ? [...current, ...page.slice(0, historyPageSize)]
            : page.slice(0, historyPageSize),
        );
      })
      .catch(() => {
        if (!disposed) setError("Notification history could not be loaded.");
      })
      .finally(() => {
        if (!disposed) setLoading(false);
      });
    return () => {
      disposed = true;
    };
  }, [before, revision]);

  return (
    <div className="space-y-3">
      {items.length > 0 && (
        <ul className="divide-y divide-[var(--admin-line)]">
          {items.map((alert) => (
            <li key={alert.id} className="py-3">
              <p className="mb-1 text-xs font-semibold text-rose-700 dark:text-rose-300">
                Visitor SOS
              </p>
              <SosDetails alert={alert} />
            </li>
          ))}
        </ul>
      )}
      {loading && (
        <p role="status" className="admin-muted text-sm">
          Loading notifications…
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm">
          {error}{" "}
          <button
            type="button"
            className="underline"
            onClick={() => setRevision((value) => value + 1)}
          >
            Retry
          </button>
        </p>
      )}
      {!loading && !error && !items.length && (
        <p className="admin-muted text-sm">No acknowledged SOS alerts yet.</p>
      )}
      {more && !error && (
        <button
          type="button"
          className="admin-control"
          disabled={loading}
          onClick={() => setBefore(items.at(-1))}
        >
          Load older notifications
        </button>
      )}
    </div>
  );
}

export default function StaffSosNotifications({
  userId,
  role,
  showHistory,
  onCloseHistory,
  onLocateSession,
  onOpenCredentials,
  initialPending,
}: {
  userId: string;
  role: StaffRole;
  showHistory: boolean;
  onCloseHistory: () => void;
  onLocateSession?: (alert: VisitorSos) => void;
  onOpenCredentials?: (alert: VisitorSos) => void;
  initialPending?: VisitorSos;
}) {
  const [pending, setPending] = useState<VisitorSos | undefined>(initialPending);
  const [minimized, setMinimized] = useState(false);
  const [selfieUrl, setSelfieUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [ackError, setAckError] = useState("");
  const [revision, setRevision] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const canReceive = role === "gate_officer" || role === "lobby_officer";

  useEffect(() => {
    if (!canReceive) {
      setPending(undefined);
      return;
    }
    let disposed = false;
    let request = 0;
    async function refresh() {
      const current = ++request;
      try {
        const [alert] = await loadVisitorSos(false);
        if (!disposed && current === request) {
          setPending((prev) => {
            if (alert && prev?.id !== alert.id) setMinimized(false);
            return alert;
          });
        }
      } catch {
        // Keep any visible alert until acknowledgement can be saved.
      }
    }
    const reload = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    void refresh();
    const timer = window.setInterval(reload, 5000);
    document.addEventListener("visibilitychange", reload);
    window.addEventListener("online", reload);
    let channel: ReturnType<typeof import("../../lib/supabase").typedSupabase.channel> | null = null;
    let clientRef: typeof import("../../lib/supabase").typedSupabase | null = null;
    void import("../../lib/supabase").then(({ typedSupabase }) => {
      if (disposed) return;
      clientRef = typedSupabase;
      channel = typedSupabase
        .channel(`visitor-sos-${userId}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "visitor_sos_receipts",
            filter: `recipient_id=eq.${userId}`,
          },
          reload,
        )
        .subscribe((status) => {
          if (status === "SUBSCRIBED") reload();
        });
    });
    return () => {
      disposed = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", reload);
      window.removeEventListener("online", reload);
      if (clientRef && channel) void clientRef.removeChannel(channel);
    };
  }, [userId, canReceive, revision]);

  useEffect(() => {
    setSelfieUrl(null);
    const visitId = pending?.visitId;
    if (!visitId) return;
    let cancelled = false;
    void fetchVisitorProfile(visitId)
      .then((profile) => {
        if (cancelled) return;
        const url =
          profile.media.find((item) => item.kind === "current_photo")
            ?.signedUrl ?? null;
        setSelfieUrl(url);
      })
      .catch(() => {
        // Ignore media fetch issues; SOS responder alert remains operable.
      });
    return () => {
      cancelled = true;
    };
  }, [pending?.visitId]);

  const visible = showHistory || (Boolean(pending) && !minimized);
  useEffect(() => {
    const element = dialog.current;
    if (visible && element && !element.open) element.showModal();
    if (!visible && element?.open) element.close();
  }, [visible]);

  async function acknowledge(alert: VisitorSos) {
    setSaving(true);
    setAckError("");
    try {
      await acknowledgeVisitorSos(alert.id);
      setPending((current) => (current?.id === alert.id ? undefined : current));
      setMinimized(false);
      setRevision((value) => value + 1);
    } catch {
      setAckError("Acknowledgement could not be saved. Try again.");
    } finally {
      setSaving(false);
    }
  }

  const pendingUnits = pending
    ? buildSosRecipientUnits({
        destinationName: pending.destinationName,
        nearestFacilityName: pending.nearestFacilityName,
        gateCode: pending.gate,
      })
    : [];

  return (
    <>
      {pending && minimized && !showHistory && (
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className="fixed right-4 bottom-4 z-40 inline-flex min-h-11 items-center gap-2 rounded-full border border-rose-300 bg-rose-700 px-4 py-2 text-xs font-bold text-white shadow-xl hover:bg-rose-800"
        >
          <span className="size-2.5 animate-pulse rounded-full bg-white" aria-hidden="true" />
          <span>Active SOS · {pending.visitor || "Visitor"} · Reopen</span>
        </button>
      )}
      <dialog
        ref={dialog}
        role={pending ? "alertdialog" : undefined}
        aria-labelledby="staff-sos-title"
        onCancel={(event) => {
          event.preventDefault();
          if (!pending) onCloseHistory();
        }}
        className={
          pending
            ? "admin-sos-modal"
            : "admin-surface m-auto max-h-[85dvh] w-[min(32rem,calc(100%-2rem))] overflow-y-auto p-5 text-[var(--admin-ink)] backdrop:bg-slate-950/60"
        }
      >
        {pending ? (
          <>
            <header className="flex items-center justify-between gap-3 border-b border-rose-200 bg-rose-50 px-5 py-3.5 dark:border-rose-900 dark:bg-rose-950/60">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-rose-600 text-white">
                  <TriangleAlert size={16} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2
                    id="staff-sos-title"
                    className="truncate text-xs font-extrabold tracking-wide text-rose-900 uppercase dark:text-rose-100"
                  >
                    Visitor Emergency SOS · Immediate Response
                  </h2>
                  <p className="text-[11px] font-medium text-rose-700 dark:text-rose-300">
                    Triggered {philippineTime.format(new Date(pending.createdAt))} PHT · Entry gate {pending.gate}
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-rose-700 px-2.5 py-0.5 text-[10px] font-bold tracking-wide text-white uppercase">
                Live alert
              </span>
            </header>

            <div className="grid gap-4 overflow-y-auto p-5 sm:grid-cols-[185px_minmax(0,1fr)]">
              <div className="flex flex-col gap-2 rounded-xl border border-[var(--admin-line)] bg-[var(--admin-soft)] p-2.5">
                {selfieUrl ? (
                  <img
                    src={selfieUrl}
                    alt={`${pending.visitor || "Visitor"} live photo`}
                    className="aspect-[3/4] w-full rounded-lg bg-slate-900 object-cover"
                  />
                ) : (
                  <div className="flex aspect-[3/4] w-full flex-col items-center justify-center gap-1.5 rounded-lg bg-slate-900 text-slate-400">
                    <UserRound size={36} aria-hidden="true" />
                    <span className="text-[11px] font-medium">Live selfie</span>
                  </div>
                )}
                <p className="break-words text-xs font-bold text-[var(--admin-ink)]">
                  {pending.visitor || "Visitor"}
                </p>
                {onOpenCredentials && (pending.visitId || pending.sessionId) && (
                  <button
                    type="button"
                    onClick={() => {
                      setMinimized(true);
                      onOpenCredentials(pending);
                    }}
                    className="text-left text-[11px] font-semibold text-[#087f78] hover:underline dark:text-teal-300"
                  >
                    View full ID &amp; credentials →
                  </button>
                )}
              </div>

              <div className="space-y-2.5">
                <div className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-soft)] px-3.5 py-2.5">
                  <p className="text-[10px] font-bold tracking-wider text-[var(--admin-muted)] uppercase">
                    Going to (Destination)
                  </p>
                  <p className="mt-0.5 text-sm font-bold text-[var(--admin-ink)]">
                    {pending.destinationName || "Not recorded"}
                  </p>
                  {pending.purpose && (
                    <p className="admin-muted mt-0.5 text-xs">
                      Purpose: {pending.purpose}
                    </p>
                  )}
                </div>

                <div className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-soft)] px-3.5 py-2.5">
                  <p className="text-[10px] font-bold tracking-wider text-[var(--admin-muted)] uppercase">
                    Near / From (Current vicinity)
                  </p>
                  <p className="mt-0.5 text-sm font-bold text-[var(--admin-ink)]">
                    {pending.nearestFacilityName || `Entry gate ${pending.gate}`}
                  </p>
                  {pending.latitude !== null && pending.longitude !== null && pending.locatedAt ? (
                    <p className="admin-muted mt-0.5 text-xs">
                      GPS{" "}
                      <span className="tabular-nums">
                        {pending.latitude.toFixed(5)}, {pending.longitude.toFixed(5)}
                      </span>{" "}
                      · {philippineTime.format(new Date(pending.locatedAt))} PHT
                    </p>
                  ) : (
                    <p className="admin-muted mt-0.5 text-xs">
                      Recent visitor GPS location unavailable.
                    </p>
                  )}
                </div>

                <div className="rounded-xl border border-[var(--admin-line)] bg-[var(--admin-surface)] px-3.5 py-2.5">
                  <p className="text-[10px] font-bold tracking-wider text-[var(--admin-muted)] uppercase">
                    4 Dispatched units
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {pendingUnits.map((unit, index) => (
                      <span
                        key={unit.kind}
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${unitPillClass[unit.kind]}`}
                      >
                        {index + 1}. {unit.label}
                      </span>
                    ))}
                  </div>
                </div>

                {ackError && (
                  <p role="alert" className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                    {ackError}
                  </p>
                )}
              </div>
            </div>

            <footer className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--admin-line)] bg-[var(--admin-soft)] px-5 py-3">
              <p className="admin-muted text-[11px] font-medium">
                Alerted Health Service, destination &amp; nearest lobbies, and Gate 2
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {onLocateSession && (
                  <button
                    type="button"
                    onClick={() => {
                      setMinimized(true);
                      onLocateSession(pending);
                    }}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[#b5dfd6] bg-[#e6f5f1] px-3.5 text-xs font-semibold text-[#0b6b62] hover:bg-[#d5efe8] dark:border-teal-800 dark:bg-teal-950 dark:text-teal-200"
                  >
                    <MapPin size={14} aria-hidden="true" />
                    Locate on Map
                  </button>
                )}
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void acknowledge(pending)}
                  className="inline-flex min-h-10 items-center rounded-lg bg-rose-700 px-4 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-60"
                >
                  {saving ? "Saving…" : "Acknowledge & Respond"}
                </button>
              </div>
            </footer>
          </>
        ) : (
          showHistory && (
            <>
              <header className="mb-4 flex items-center justify-between gap-3">
                <h2 id="staff-sos-title" className="flex items-center gap-2 text-lg font-semibold">
                  <Bell size={18} aria-hidden="true" />
                  Notification History
                </h2>
                <button
                  type="button"
                  aria-label="Close notification history"
                  className="admin-control"
                  onClick={onCloseHistory}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </header>
              <NotificationHistory />
            </>
          )
        )}
      </dialog>
    </>
  );
}
