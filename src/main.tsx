import {Component, lazy, StrictMode, Suspense, type ReactNode} from 'react';
import {createRoot} from 'react-dom/client';
import './index.css';

const CHUNK_RELOAD_KEY = 'campnavi_chunk_reload_at';
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk .* failed|Outdated Optimize Dep/i.test(
    message,
  );
}

function tryChunkReload(): boolean {
  try {
    const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY));
    if (Number.isFinite(last) && Date.now() - last < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

window.addEventListener('vite:preloadError', (event) => {
  if (tryChunkReload()) event.preventDefault();
});

class AppErrorBoundary extends Component<{children: ReactNode}, {error: Error | null}> {
  state: {error: Error | null} = {error: null};

  static getDerivedStateFromError(error: Error) {
    return {error};
  }

  componentDidCatch(error: Error) {
    if (isChunkLoadError(error)) {
      tryChunkReload();
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h1 className="text-lg font-bold">Unable to load Camp-Navi</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            A page module failed to load or updated while open. Reload to fetch the latest assets.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
          >
            Reload page
          </button>
        </div>
      </main>
    );
  }
}

// The isolated simulator checks admin access without mounting live visitor telemetry.
const Application = lazy(() => import.meta.env.DEV && window.location.pathname === '/dev/gps-simulator'
  ? import('./components/development/StaffGpsSimulator')
  : import('./App.tsx'));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <Suspense fallback={<p role="status" className="p-6">Loading Camp-Navi…</p>}><Application /></Suspense>
    </AppErrorBoundary>
  </StrictMode>,
);
