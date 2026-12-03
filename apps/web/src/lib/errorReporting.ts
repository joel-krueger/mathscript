import type { ClientErrorReport } from '@mathscript/shared';

// T12.8: uncaught browser errors go to POST /api/client-errors, which forwards them to the error
// tracker. Only the error and the page path are sent (the server drops queries and ids).

const MAX_PER_PAGE = 10;
const seen = new Set<string>();

export function reportError(error: unknown): void {
  const err = error instanceof Error ? error : new Error(String(error));
  const key = `${err.name}:${err.message}`;
  if (seen.has(key) || seen.size >= MAX_PER_PAGE) return;
  seen.add(key);
  const report: ClientErrorReport = {
    type: err.name.slice(0, 100) || 'Error',
    message: err.message.slice(0, 1000),
    stack: err.stack?.slice(0, 8000),
    path: window.location.pathname.slice(0, 500),
    release: import.meta.env.VITE_APP_VERSION,
  };
  void fetch('/api/client-errors', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(report),
    keepalive: true,
    credentials: 'same-origin',
  }).catch(() => {});
}

/** Reports errors nothing else caught. Production builds only (dev shows them in the console). */
export function installErrorReporting(): void {
  if (!import.meta.env.PROD) return;
  window.addEventListener('error', (e) => reportError(e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => reportError(e.reason));
}

/** For tests. */
export function resetErrorReporting(): void {
  seen.clear();
}
