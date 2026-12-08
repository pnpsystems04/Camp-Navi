import { lazy, Suspense, useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { canOpenStaffView } from "../../contracts/staffAccess";

const GpsFieldSimulator = lazy(() => import("./GpsFieldSimulator"));

/** Keep synthetic telemetry isolated while enforcing the same staff capability. */
export default function StaffGpsSimulator() {
  const [access, setAccess] = useState<"checking" | "allowed" | "denied">(
    "checking",
  );
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    let generation = 0;
    const check = async () => {
      const current = ++generation;
      setAccess("checking");
      try {
        const { data, error } = await supabase.auth.getUser();
        if (!cancelled && current === generation)
          setAccess(!error && canOpenStaffView(data.user, "simulator") ? "allowed" : "denied");
      } catch {
        if (!cancelled && current === generation) setAccess("denied");
      }
    };
    void check();
    const { data: listener } = supabase.auth.onAuthStateChange(() => {
      generation++;
      setAccess("checking");
      window.setTimeout(() => {
        if (!cancelled) void check();
      }, 0);
    });
    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, [attempt]);
  if (access === "checking")
    return (
      <p role="status" className="p-6">
        Checking GPS Simulator access…
      </p>
    );
  if (access === "denied")
    return (
      <main className="mx-auto max-w-xl p-6">
        <h1 className="text-xl font-bold">Staff access required</h1>
        <p role="alert" className="mt-3 leading-6">
          Only staff can use the GPS Simulator. Sign in with
          an authorized account.
        </p>
        <div className="mt-4 flex gap-4">
          <a
            href="/"
            className="inline-flex min-h-11 items-center font-semibold underline"
          >
            Return to sign-in
          </a>
          <button
            type="button"
            className="min-h-11 font-semibold underline"
            onClick={() => setAttempt((value) => value + 1)}
          >
            Check access again
          </button>
        </div>
      </main>
    );
  return (
    <Suspense
      fallback={
        <p role="status" className="p-6">
          Loading GPS Simulator…
        </p>
      }
    >
      <GpsFieldSimulator />
    </Suspense>
  );
}
