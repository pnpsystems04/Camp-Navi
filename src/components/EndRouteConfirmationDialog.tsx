import { useEffect, useRef } from "react";
import { CheckCircle2, Compass, Search, X } from "lucide-react";

interface EndRouteConfirmationDialogProps {
  open: boolean;
  destinationName?: string;
  onEndRoute: () => void;
  onReplaceDestination: () => void;
  onArriveDestination?: () => void;
  onCancel: () => void;
  focusFallback?: () => void;
}

export default function EndRouteConfirmationDialog({
  open,
  destinationName,
  onEndRoute,
  onReplaceDestination,
  onArriveDestination,
  onCancel,
  focusFallback,
}: EndRouteConfirmationDialogProps) {
  const dialogRef = useRef<HTMLElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const onCancelRef = useRef(onCancel);
  const focusFallbackRef = useRef(focusFallback);
  onCancelRef.current = onCancel;
  focusFallbackRef.current = focusFallback;

  useEffect(() => {
    if (!open) {
      const opener = openerRef.current;
      if (!opener) return;
      openerRef.current = null;
      const frame = window.requestAnimationFrame(() => {
        if (opener.isConnected) opener.focus();
        else focusFallbackRef.current?.();
      });
      return () => window.cancelAnimationFrame(frame);
    }

    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        onCancelRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      const focusable = dialog?.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
      if (!dialog || !focusable?.length) {
        event.preventDefault();
        dialog?.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = document.activeElement;
      if (event.shiftKey && (current === first || !dialog.contains(current))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (current === last || !dialog.contains(current))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[6000] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <section
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="end-route-title"
        aria-describedby="end-route-message"
        className="end-route-dialog w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain rounded-2xl border border-slate-500 bg-white/95 p-5 shadow-xl backdrop-blur-xl dark:border-slate-500 dark:bg-[#121214]/95"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start gap-3.5">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 shadow-xs dark:bg-rose-950/70 dark:text-rose-300">
            <Compass size={22} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="end-route-title" className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
              End directions?
            </h2>
            <p id="end-route-message" className="mt-1 break-words text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              {destinationName
                ? `You have an active route to ${destinationName}. What would you like to do?`
                : "What would you like to do with your active route?"}
            </p>
            <p className="mt-2 text-xs leading-5 text-slate-600 dark:text-slate-300">Ending directions does not check you out of camp. Keep this page open and location enabled to continue GPS updates.</p>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-2">
          {/* Arrived / Done Option */}
          {onArriveDestination && (
            <button
              type="button"
              onClick={onArriveDestination}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 cursor-pointer"
              id="arrived_done_option_btn"
            >
              <CheckCircle2 size={16} aria-hidden="true" className="shrink-0" />
              <span>Done (I have arrived at the building)</span>
            </button>
          )}

          {/* Replace Destination Option */}
          <button
            type="button"
            onClick={onReplaceDestination}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-500 px-4 py-3 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
            id="replace_destination_option_btn"
          >
            <Search size={17} aria-hidden="true" className="shrink-0" />
            <span>Choose a different destination</span>
          </button>

          {/* End Route Completely Option */}
          <button
            type="button"
            onClick={onEndRoute}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-rose-700 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-rose-800 cursor-pointer"
            id="end_route_completely_btn"
          >
            <X size={17} aria-hidden="true" className="shrink-0" />
            <span>End directions</span>
          </button>

          {/* Cancel / Keep Route */}
          <button
            ref={cancelButtonRef}
            type="button"
            onClick={onCancel}
            className="flex min-h-11 w-full items-center justify-center rounded-xl px-4 py-3 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5 cursor-pointer"
            id="cancel_end_route_btn"
          >
            Cancel and keep route
          </button>
        </div>
      </section>
    </div>
  );
}
