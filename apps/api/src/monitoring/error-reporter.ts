import { randomUUID } from 'node:crypto';

// T12.8: error tracking. A small client for the Sentry event protocol, which GlitchTip (self-hosted)
// speaks. It sends only what it is handed: an error's type, message and stack, plus a few tags
// (request id, route pattern, method). Never request bodies, query strings, cookies or user details,
// so no student names reach the tracker (docs/privacy.md).

export interface ErrorContext {
  /** Where it happened: the API itself, or a browser (reported through /api/client-errors). */
  source: 'api' | 'web';
  requestId?: string;
  /** The route pattern ("/api/classes/:classId"), never the concrete URL. */
  route?: string;
  method?: string;
  /** Browser errors: the page's path with ids replaced (see scrubPath) and the web build. */
  path?: string;
  userAgent?: string;
}

export interface ReportableError {
  type: string;
  message: string;
  stack?: string;
}

export interface ErrorReporter {
  capture(error: unknown, context: ErrorContext): void;
  /** Waits for events still being sent (on shutdown). */
  flush(timeoutMs?: number): Promise<void>;
}

/** Used when no DSN is configured. */
export const noopReporter: ErrorReporter = {
  capture() {},
  async flush() {},
};

interface ParsedDsn {
  storeUrl: string;
  publicKey: string;
}

/** "https://KEY@glitchtip.example/3" → the project's store endpoint and key. */
export function parseDsn(dsn: string): ParsedDsn {
  const url = new URL(dsn);
  const projectId = url.pathname.replace(/^\/+|\/+$/g, '');
  if (!url.username || !/^\d+$/.test(projectId)) {
    throw new Error('Invalid error-tracking DSN: expected https://KEY@host/PROJECT_ID');
  }
  return {
    storeUrl: `${url.protocol}//${url.host}/api/${projectId}/store/`,
    publicKey: url.username,
  };
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const EMAIL = /[^\s@"'<>]+@[^\s@"'<>]+\.[a-z]{2,}/gi;

/** A browser path without its query or hash, ids replaced, so pages group and tokens never leak. */
export function scrubPath(path: string): string {
  return path
    .split(/[?#]/)[0]!
    .replace(UUID, ':id')
    .replace(/\/\d{4,}(?=\/|$)/g, '/:n')
    .slice(0, 200);
}

/** Error messages shouldn't hold personal data, but emails are the one thing that might slip in. */
export function scrubText(text: string, max: number): string {
  return text.replace(EMAIL, '[email]').slice(0, max);
}

function isReportable(value: unknown): value is ReportableError {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.type === 'string' &&
    typeof v.message === 'string' &&
    (v.stack === undefined || typeof v.stack === 'string')
  );
}

export function toReportable(error: unknown): ReportableError {
  if (error instanceof Error) {
    return { type: error.name || 'Error', message: error.message, stack: error.stack };
  }
  // Browser reports arrive already shaped (POST /api/client-errors).
  if (isReportable(error)) return error;
  return { type: 'Error', message: typeof error === 'string' ? error : 'Non-error thrown' };
}

interface Frame {
  function?: string;
  filename?: string;
  lineno?: number;
  colno?: number;
  in_app?: boolean;
}

/** V8 stack lines ("    at fn (file:line:col)") → Sentry frames, oldest first. */
export function parseStack(stack: string | undefined): Frame[] {
  if (!stack) return [];
  const frames: Frame[] = [];
  for (const line of stack.split('\n')) {
    const m =
      /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/.exec(line) ?? // V8
      /^(.*?)@(.+?):(\d+):(\d+)$/.exec(line); // Firefox / Safari
    if (!m) continue;
    const filename = m[2]!.replace(/^file:\/\//, '').replace(/^https?:\/\/[^/]+/, '');
    frames.push({
      function: m[1] || undefined,
      filename,
      lineno: Number(m[3]),
      colno: Number(m[4]),
      in_app: !filename.includes('node_modules') && !filename.startsWith('node:'),
    });
  }
  return frames.slice(0, 50).reverse();
}

export interface SentryReporterOptions {
  dsn: string;
  environment: string;
  release: string;
  /** Events per minute before the rest are dropped (an error loop shouldn't flood the tracker). */
  maxPerMinute?: number;
  fetch?: typeof fetch;
  /** Where send failures are logged. */
  onSendError?: (err: unknown) => void;
}

export class SentryReporter implements ErrorReporter {
  private readonly dsn: ParsedDsn;
  private readonly pending = new Set<Promise<void>>();
  private windowStart = 0;
  private sentInWindow = 0;

  constructor(private readonly opts: SentryReporterOptions) {
    this.dsn = parseDsn(opts.dsn);
  }

  capture(error: unknown, context: ErrorContext): void {
    const now = Date.now();
    if (now - this.windowStart > 60_000) {
      this.windowStart = now;
      this.sentInWindow = 0;
    }
    if (this.sentInWindow >= (this.opts.maxPerMinute ?? 30)) return;
    this.sentInWindow++;

    const event = this.buildEvent(toReportable(error), context, now);
    const doFetch = this.opts.fetch ?? fetch;
    const sending = doFetch(this.dsn.storeUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-sentry-auth': `Sentry sentry_version=7, sentry_key=${this.dsn.publicKey}, sentry_client=mathscript/1.0`,
      },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(5000),
    })
      .then((res) => {
        if (!res.ok) throw new Error(`error tracker answered ${res.status}`);
      })
      .catch((err: unknown) => this.opts.onSendError?.(err))
      .finally(() => this.pending.delete(sending));
    this.pending.add(sending);
  }

  buildEvent(error: ReportableError, context: ErrorContext, now = Date.now()) {
    const tags: Record<string, string> = { source: context.source };
    if (context.requestId) tags.request_id = context.requestId;
    if (context.route) tags.route = context.route;
    if (context.method) tags.method = context.method;
    if (context.path) tags.page = scrubPath(context.path);
    return {
      event_id: randomUUID().replace(/-/g, ''),
      timestamp: now / 1000,
      platform: context.source === 'web' ? 'javascript' : 'node',
      level: 'error',
      logger: context.source,
      environment: this.opts.environment,
      release: this.opts.release,
      tags,
      ...(context.userAgent
        ? { contexts: { browser: { name: scrubText(context.userAgent, 200) } } }
        : {}),
      exception: {
        values: [
          {
            type: scrubText(error.type, 100),
            value: scrubText(error.message, 1000),
            stacktrace: { frames: parseStack(error.stack) },
          },
        ],
      },
    };
  }

  async flush(timeoutMs = 2000): Promise<void> {
    await Promise.race([
      Promise.allSettled([...this.pending]),
      new Promise((resolve) => setTimeout(resolve, timeoutMs).unref()),
    ]);
  }
}
