import { useEffect, useRef, useState } from "react";
import { Camera, RotateCcw, X } from "lucide-react";
import {
  imageQuality,
  qualityAdvice,
} from "../../features/visitors/captureQuality";
import {
  extractVisitorIdInfo,
  formatCaptureTimestamp,
  scanVisitorId,
  type VisitorIdScanResult,
} from "../../lib/visitorScanning";
import type { VisitorMediaKind } from "../../lib/visitorAccess";

const ID_CARD_ASPECT = 1.586;

const toBlob = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new Error("The photo could not be captured. Please retry.")),
      "image/jpeg",
      0.92,
    ),
  );

function drawLiveTimestampWatermark(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  timestamp: string,
) {
  const stamp = `CAMP-NAVI LIVE · ${timestamp}`;
  const barHeight = Math.max(30, Math.round(height * 0.08));
  context.fillStyle = "rgba(15, 23, 42, 0.84)";
  context.fillRect(0, height - barHeight, width, barHeight);
  context.fillStyle = "#ffffff";
  context.font = `600 ${Math.max(13, Math.round(barHeight * 0.46))}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
  context.textBaseline = "middle";
  context.fillText(stamp, Math.round(barHeight * 0.45), height - barHeight / 2);
}

export default function VisitorCameraCapture({
  kind,
  onClose,
  onCapture,
}: {
  kind: VisitorMediaKind;
  onClose: () => void;
  onCapture: (file: File, scan?: VisitorIdScanResult) => Promise<void>;
}) {
  const face = kind === "current_photo";
  const isIdFront = kind === "id_front";
  const video = useRef<HTMLVideoElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const alive = useRef(true);
  const scanRunId = useRef(0);

  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [message, setMessage] = useState("Opening camera…");
  const [error, setError] = useState("");
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [scanResult, setScanResult] = useState<VisitorIdScanResult | null>(null);
  const [liveTimestamp, setLiveTimestamp] = useState(() => formatCaptureTimestamp());
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  useEffect(() => {
    const d = dialog.current;
    d?.showModal();
    return () => d?.close();
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      scanRunId.current += 1;
    };
  }, []);

  useEffect(
    () => () => {
      if (photo) URL.revokeObjectURL(photo.url);
    },
    [photo],
  );

  useEffect(() => {
    if (!face || photo) return;
    setLiveTimestamp(formatCaptureTimestamp());
    const interval = window.setInterval(() => {
      setLiveTimestamp(formatCaptureTimestamp());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [face, photo]);

  useEffect(() => {
    if (photo) return;
    let cancelled = false;
    let camera: MediaStream | null = null;
    setReady(false);
    setError("");
    setMessage("Opening camera…");

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          "Camera access needs HTTPS and a supported browser. Ask the gate officer for assistance.",
        );
      }
      camera = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: face ? "user" : "environment" },
          width: { ideal: 1600 },
          height: { ideal: 1000 },
        },
      });
      if (cancelled) {
        camera.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = camera;
      if (video.current) {
        video.current.srcObject = camera;
        await video.current.play();
      }
      setReady(true);
      setMessage(
        face
          ? "Center your face and tap Take photo for a live timestamped capture."
          : "Fit the whole ID inside the landscape frame. Keep text sharp and avoid glare.",
      );
    }

    void start().catch((failure) => {
      if (cancelled) return;
      camera?.getTracks().forEach((track) => track.stop());
      setReady(false);
      setError(
        failure?.name === "NotAllowedError"
          ? "Camera permission was denied. Allow the camera in browser settings, then retry. If you cannot, ask the gate officer for assistance."
          : failure?.name === "NotReadableError"
            ? "Another app is using the camera. Close it, then retry."
            : "The camera could not start. Check camera permission and retry.",
      );
    });

    return () => {
      cancelled = true;
      camera?.getTracks().forEach((track) => track.stop());
      stream.current = null;
    };
  }, [attempt, face, photo]);

  async function capture() {
    if (busyRef.current || !video.current || !ready) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    const currentRun = ++scanRunId.current;

    try {
      const v = video.current;
      const canvas = document.createElement("canvas");
      if (!v.videoWidth || !v.videoHeight) {
        throw new Error("Wait for the camera preview and retry.");
      }

      if (face) {
        const scale = Math.min(1, 1600 / v.videoWidth);
        canvas.width = Math.round(v.videoWidth * scale);
        canvas.height = Math.round(v.videoHeight * scale);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("The photo could not be captured.");
        context.drawImage(v, 0, 0, canvas.width, canvas.height);
      } else {
        // Center-crop to the landscape ID card frame (1.586:1) so portrait mobile cameras
        // produce a clean landscape ID image matching the on-screen frame.
        const sourceAspect = v.videoWidth / v.videoHeight;
        let sx = 0;
        let sy = 0;
        let sWidth = v.videoWidth;
        let sHeight = v.videoHeight;
        if (sourceAspect > ID_CARD_ASPECT) {
          sWidth = Math.round(v.videoHeight * ID_CARD_ASPECT);
          sx = Math.round((v.videoWidth - sWidth) / 2);
        } else if (sourceAspect < ID_CARD_ASPECT) {
          sHeight = Math.round(v.videoWidth / ID_CARD_ASPECT);
          sy = Math.round((v.videoHeight - sHeight) / 2);
        }
        const outWidth = Math.min(1600, sWidth);
        const outHeight = Math.max(1, Math.round(outWidth / ID_CARD_ASPECT));
        canvas.width = outWidth;
        canvas.height = outHeight;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("The photo could not be captured.");
        context.drawImage(v, sx, sy, sWidth, sHeight, 0, 0, outWidth, outHeight);
      }

      const sample = document.createElement("canvas");
      sample.width = 320;
      sample.height = Math.max(1, Math.round((320 * canvas.height) / canvas.width));
      const sampleContext = sample.getContext("2d", { willReadFrequently: true })!;
      sampleContext.drawImage(canvas, 0, 0, sample.width, sample.height);
      const advice = qualityAdvice(
        imageQuality(
          sampleContext.getImageData(0, 0, sample.width, sample.height).data,
          sample.width,
          sample.height,
        ),
      );
      if (advice) throw new Error(advice);

      if (face) {
        const context = canvas.getContext("2d");
        if (!context) throw new Error("The photo could not be captured.");
        drawLiveTimestampWatermark(
          context,
          canvas.width,
          canvas.height,
          formatCaptureTimestamp(),
        );
      }

      const blob = await toBlob(canvas);
      const capturedFile = new File([blob], `${kind}.jpg`, { type: "image/jpeg" });
      if (!alive.current || scanRunId.current !== currentRun) return;

      setScanResult(null);
      setPhoto({
        file: capturedFile,
        url: URL.createObjectURL(blob),
      });

      if (isIdFront) {
        setScanning(true);
        setMessage("Scanning ID details automatically…");
        try {
          const rawText = await scanVisitorId(capturedFile);
          if (!alive.current || scanRunId.current !== currentRun) return;
          const parsed = extractVisitorIdInfo(rawText);
          setScanResult(parsed);
          setMessage(
            parsed.fullName || parsed.summary
              ? "ID details detected below. Tap Use this photo to continue."
              : "Photo looks clear. No text could be read automatically — you can type your name on the next screen.",
          );
        } catch {
          if (!alive.current || scanRunId.current !== currentRun) return;
          setMessage(
            "Photo looks clear. Automatic scan was unavailable — you can type your name on the next screen.",
          );
        } finally {
          if (alive.current && scanRunId.current === currentRun) {
            setScanning(false);
          }
        }
      } else {
        setMessage(
          face
            ? "Live photo captured with timestamp. Tap Use this photo to continue."
            : "Check that the ID photo is clear and complete before using it.",
        );
      }
    } catch (failure) {
      if (alive.current) setError((failure as Error).message);
    } finally {
      busyRef.current = false;
      if (alive.current) setBusy(false);
    }
  }

  async function usePhoto() {
    if (!photo || busyRef.current || scanning) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setMessage("Saving photo...");
    try {
      await onCapture(photo.file, scanResult ?? undefined);
      if (alive.current) onClose();
    } catch (failure) {
      if (alive.current) setError((failure as Error).message);
    } finally {
      busyRef.current = false;
      if (alive.current) setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault();
        if (!busyRef.current) onClose();
      }}
      aria-labelledby="visitor-camera-title"
      className="m-auto max-h-[95dvh] w-[calc(100%-1rem)] max-w-2xl overflow-y-auto rounded-2xl bg-white p-4 text-slate-900 shadow-xl backdrop:bg-slate-950/80 dark:bg-slate-900 dark:text-slate-100 sm:p-6"
    >
      <header className="mb-4 flex items-center justify-between gap-3">
        <h2 id="visitor-camera-title" className="text-xl font-bold">
          {face
            ? "Take live face photo"
            : `Capture ID ${kind === "id_front" ? "front" : "back"}`}
        </h2>
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          aria-label="Close camera"
          className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700"
        >
          <X size={20} />
        </button>
      </header>

      <div
        className={`relative overflow-hidden rounded-xl bg-slate-950 ${
          face ? "aspect-[4/3] w-full" : "aspect-[1.586/1] w-full"
        }`}
      >
        {photo ? (
          <img
            src={photo.url}
            alt="Captured photo preview"
            className="h-full w-full object-contain"
          />
        ) : (
          <>
            <video
              ref={video}
              autoPlay
              playsInline
              muted
              className={`h-full w-full object-cover ${face ? "-scale-x-100" : ""}`}
            />
            {face ? (
              <>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-[28%] inset-y-[12%] rounded-[50%] border-2 border-white/85"
                />
                <div className="pointer-events-none absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-slate-950/75 px-3 py-1 font-mono text-xs font-semibold text-white">
                  <span className="size-2 rounded-full bg-rose-500" aria-hidden="true" />
                  <span>LIVE · {liveTimestamp}</span>
                </div>
              </>
            ) : (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-[6%] rounded-lg border-2 border-white/90 shadow-[0_0_0_9999px_rgba(2,6,23,0.42)]"
              />
            )}
          </>
        )}
      </div>

      <p role="status" className="mt-4 text-sm font-medium leading-6">
        {message}
      </p>

      {error && (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-rose-50 p-3 text-sm leading-6 text-rose-800 dark:bg-rose-950 dark:text-rose-200"
        >
          {error}
        </p>
      )}

      {photo && isIdFront && scanResult && (scanResult.fullName || scanResult.summary) && (
        <div className="mt-3 rounded-xl border border-[#cde8d7] bg-[#eef8f2] p-3 text-xs text-[#1f6a4a] dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-200">
          <p className="font-bold uppercase tracking-wide text-[10px]">
            Detected from ID
          </p>
          {scanResult.fullName && (
            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {scanResult.fullName}
            </p>
          )}
          {scanResult.summary && (
            <p className="mt-0.5 text-xs font-medium">{scanResult.summary}</p>
          )}
        </div>
      )}

      {face && (
        <p className="mt-3 text-xs leading-5 text-slate-600 dark:text-slate-300">
          Live camera capture only. The current date and time are stamped onto your photo for gate verification.
        </p>
      )}

      <div className="mt-5 flex flex-wrap gap-3">
        {photo ? (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                scanRunId.current += 1;
                setScanning(false);
                setPhoto(null);
                setScanResult(null);
                setAttempt((n) => n + 1);
              }}
              className="flex min-h-12 items-center gap-2 rounded-lg border border-slate-300 px-4 font-semibold dark:border-slate-700"
            >
              <RotateCcw size={17} />
              Retake
            </button>
            <button
              type="button"
              disabled={busy || scanning}
              onClick={() => void usePhoto()}
              className="min-h-12 flex-1 rounded-lg bg-indigo-700 px-4 font-semibold text-white disabled:opacity-50"
            >
              {scanning ? "Scanning ID…" : busy ? "Working…" : "Use this photo"}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setAttempt((n) => n + 1)}
              disabled={busy}
              className="min-h-12 rounded-lg border border-slate-300 px-4 text-sm font-semibold dark:border-slate-700"
            >
              Restart camera
            </button>
            <button
              type="button"
              disabled={!ready || busy}
              onClick={() => void capture()}
              className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-lg bg-indigo-700 px-4 font-semibold text-white disabled:opacity-50"
            >
              <Camera size={18} />
              Take photo
            </button>
          </>
        )}
      </div>
    </dialog>
  );
}
