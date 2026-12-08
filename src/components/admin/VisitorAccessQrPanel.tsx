import { useEffect, useMemo, useState } from "react";
import { Download, LoaderCircle, QrCode, RefreshCw, X } from "lucide-react";
import QRCode from "qrcode";

export interface VisitorAccessQrPayload {
  scanUrl: string;
  issuedAt: string;
  expiresAt: string;
}

interface VisitorAccessQrPanelProps {
  payload: VisitorAccessQrPayload | null;
  loading: boolean;
  error: string | null;
  onGenerate: () => void;
  onClose: () => void;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat([], {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export default function VisitorAccessQrPanel({
  payload,
  loading,
  error,
  onGenerate,
  onClose,
}: VisitorAccessQrPanelProps) {
  const [qrImageUrl, setQrImageUrl] = useState<string | null>(null);
  const [qrGenerationError, setQrGenerationError] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    setQrImageUrl(null);
    setQrGenerationError(null);
    if (!payload) return () => { disposed = true; };

    void QRCode.toDataURL(payload.scanUrl, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 320,
      color: {
        dark: "#0f172a",
        light: "#ffffff",
      },
    }).then((dataUrl) => {
      if (!disposed) setQrImageUrl(dataUrl);
    }).catch(() => {
      if (!disposed) setQrGenerationError("The QR image could not be generated. Try generating a new code.");
    });

    return () => {
      disposed = true;
    };
  }, [payload]);

  const downloadName = useMemo(() => {
    const date = payload ? new Date(payload.issuedAt) : null;
    const stamp = date && !Number.isNaN(date.getTime())
      ? date.toISOString().replace(/[:.]/g, "-")
      : "now";
    return `campnavi-civilian-access-${stamp}.png`;
  }, [payload]);

  return (
    <div
      className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900 sm:p-7"
        role="dialog"
        aria-modal="true"
        aria-labelledby="visitor-access-qr-title"
        aria-describedby="visitor-access-qr-description"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-xs font-black uppercase tracking-[0.18em] text-indigo-600 dark:text-indigo-400">
              <QrCode size={15} aria-hidden="true" />
              User access
            </p>
            <h2 id="visitor-access-qr-title" className="mt-2 text-2xl font-black tracking-tight">Civilian access QR</h2>
            <p id="visitor-access-qr-description" className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">
              Users can scan this code with a phone to open the temporary visitor access form. Every generated code is short-lived and single-use.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-sm hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label="Close civilian access QR"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {error && (
          <p role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold leading-5 text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </p>
        )}

        {loading ? (
          <div className="mt-6 flex min-h-72 flex-col items-center justify-center rounded-2xl border border-dashed border-indigo-200 bg-indigo-50/60 text-center dark:border-indigo-900 dark:bg-indigo-950/30">
            <LoaderCircle size={30} className="animate-spin text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
            <p className="mt-3 text-sm font-bold text-slate-800 dark:text-slate-200">Generating a secure access code…</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">The code will be ready for users to scan.</p>
          </div>
        ) : payload ? (
          <>
            <div className="mt-6 flex justify-center rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-950">
              {qrImageUrl ? (
                <img src={qrImageUrl} alt="Civilian visitor access QR code" className="size-64 rounded-xl bg-white p-2 sm:size-72" />
              ) : (
                <div className="flex size-64 items-center justify-center rounded-xl bg-white text-center text-xs font-semibold text-slate-500 sm:size-72">
                  {qrGenerationError ?? "Preparing QR image…"}
                </div>
              )}
            </div>
            <div className="mt-4 space-y-1 text-center text-xs text-slate-500 dark:text-slate-400">
              <p>Issued {formatDate(payload.issuedAt)}</p>
              <p className="font-bold text-amber-700 dark:text-amber-400">Expires {formatDate(payload.expiresAt)}</p>
            </div>
            <p className="mt-4 rounded-xl border border-cyan-200 bg-cyan-50 px-3 py-2 text-xs leading-5 text-cyan-900 dark:border-cyan-900 dark:bg-cyan-950/40 dark:text-cyan-100">
              If this dashboard is running on <strong>localhost</strong>, a phone cannot reach that address. Use a network-accessible deployment URL when printing or sharing the code.
            </p>
            <div className="mt-5 grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={onGenerate}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-950"
              >
                <RefreshCw size={15} aria-hidden="true" />
                Generate new QR
              </button>
              <a
                href={qrImageUrl ?? undefined}
                download={downloadName}
                onClick={(event) => {
                  if (!qrImageUrl) event.preventDefault();
                }}
                className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${qrImageUrl ? "" : "pointer-events-none opacity-50"}`}
                aria-label="Download civilian access QR code"
              >
                <Download size={15} aria-hidden="true" />
                Download QR
              </a>
            </div>
          </>
        ) : (
          <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400">
            Generate a new civilian access code to display it here.
          </div>
        )}
      </section>
    </div>
  );
}
