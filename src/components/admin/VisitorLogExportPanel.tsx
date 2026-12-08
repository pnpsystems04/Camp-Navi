import { useEffect, useMemo, useState } from "react";
import {
  FileDown,
  FileSpreadsheet,
  FileText,
  Printer,
  X,
} from "lucide-react";
import type { ActiveSession, AlertNotification } from "../../types";
import { snapshotCsv, snapshotDateStamp, snapshotDocument, visitorSnapshotRows } from "../../features/live/visitorSnapshotExport";

interface VisitorLogExportPanelProps {
  sessions: ActiveSession[];
  alerts: AlertNotification[];
  onClose: () => void;
}

function downloadFile(content: string, mimeType: string, fileName: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export default function VisitorLogExportPanel({
  sessions,
  alerts,
  onClose,
}: VisitorLogExportPanelProps) {
  const [exportError, setExportError] = useState<string | null>(null);

  const rows = useMemo(() => visitorSnapshotRows(sessions, alerts), [sessions, alerts]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const baseFileName = `campnavi-current-snapshot-${snapshotDateStamp()}`;

  const exportCsv = () => {
    setExportError(null);
    const csv = snapshotCsv(rows);
    downloadFile(`\uFEFF${csv}`, "text/csv;charset=utf-8", `${baseFileName}.csv`);
  };

  const exportDocument = () => {
    setExportError(null);
    downloadFile(snapshotDocument(rows), "application/msword", `${baseFileName}.doc`);
  };

  const printPdf = () => {
    setExportError(null);
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      setExportError("The PDF print window was blocked. Allow pop-ups and try again.");
      return;
    }
    printWindow.opener = null;

    printWindow.document.write(snapshotDocument(rows));
    printWindow.document.close();
    printWindow.focus();
    window.setTimeout(() => printWindow.print(), 300);
  };

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-[2px] sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <section
        className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900 sm:max-h-[calc(100dvh-3rem)]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="visitor_log_export_title"
        aria-describedby="visitor_snapshot_scope"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-200 px-4 py-4 dark:border-slate-800 sm:px-5">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
              <FileDown size={19} />
            </div>
            <div className="min-w-0">
              <h2 id="visitor_log_export_title" className="text-base font-black text-slate-900 dark:text-slate-100 sm:text-lg">
                Export current snapshot
              </h2>
              <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 sm:text-xs">
                {sessions.length} session record{sessions.length === 1 ? "" : "s"} + {alerts.length} activity event{alerts.length === 1 ? "" : "s"} loaded · Philippine time
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            aria-label="Close snapshot export"
          >
            <X size={18} />
          </button>
        </header>

        <div className="min-h-0 overflow-y-auto p-4 sm:p-5">
          {rows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 px-4 py-10 text-center text-xs font-semibold text-slate-500 dark:border-slate-700 dark:text-slate-400">
              No session records or activity events are loaded to export.
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-3">
              <button
                type="button"
                onClick={exportCsv}
                className="group flex min-h-36 flex-col items-start rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-left transition-colors hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/30 dark:hover:bg-emerald-950/60"
              >
                <FileSpreadsheet size={22} className="text-emerald-700 dark:text-emerald-300" />
                <span className="mt-4 text-sm font-black text-emerald-900 dark:text-emerald-200">Sheets / Excel</span>
                <span className="mt-1 text-[11px] font-medium leading-4 text-emerald-800/80 dark:text-emerald-300/80">
                  Download a CSV file that can be opened in Google Sheets or Excel.
                </span>
              </button>

              <button
                type="button"
                onClick={exportDocument}
                className="group flex min-h-36 flex-col items-start rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-left transition-colors hover:bg-blue-100 dark:border-blue-900 dark:bg-blue-950/30 dark:hover:bg-blue-950/60"
              >
                <FileText size={22} className="text-blue-700 dark:text-blue-300" />
                <span className="mt-4 text-sm font-black text-blue-900 dark:text-blue-200">Docs / Word</span>
                <span className="mt-1 text-[11px] font-medium leading-4 text-blue-800/80 dark:text-blue-300/80">
                  Download a document file that can be opened in Word or uploaded to Google Docs.
                </span>
              </button>

              <button
                type="button"
                onClick={printPdf}
                className="group flex min-h-36 flex-col items-start rounded-xl border border-rose-200 bg-rose-50/70 p-4 text-left transition-colors hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/30 dark:hover:bg-rose-950/60"
              >
                <Printer size={22} className="text-rose-700 dark:text-rose-300" />
                <span className="mt-4 text-sm font-black text-rose-900 dark:text-rose-200">PDF</span>
                <span className="mt-1 text-[11px] font-medium leading-4 text-rose-800/80 dark:text-rose-300/80">
                  Open a print-ready report, then choose “Save as PDF”.
                </span>
              </button>
            </div>
          )}

          {exportError && (
            <p className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-[11px] font-semibold text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
              {exportError}
            </p>
          )}

          <p id="visitor_snapshot_scope" className="mt-4 text-[11px] leading-4 text-slate-500 dark:text-slate-400">
            Includes all loaded sessions and activity events across dates. Session times describe last activity or creation; event times describe the recorded event. Use Export filtered activity in Analytics for a selected date and filters.
          </p>
        </div>
      </section>
    </div>
  );
}
