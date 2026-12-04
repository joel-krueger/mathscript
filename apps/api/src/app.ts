import { randomBytes } from 'node:crypto';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify, {
  type FastifyInstance,
  type FastifyPluginAsync,
  type FastifyServerOptions,
} from 'fastify';
import { DEFAULT_RATE_LIMITS, type RateLimitSettings } from './auth/rate-limits.js';
import type { PrismaClient } from './db.js';
import { ConsoleEmailSender, type EmailSender } from './email/index.js';
import { AppError } from './errors.js';
import { csrfPlugin } from './plugins/csrf.js';
import { dbPlugin } from './plugins/db.js';
import { sessionPlugin } from './plugins/session.js';
import { errorHandlerPlugin } from './plugins/error-handler.js';
import { genReqId, requestIdPlugin } from './plugins/request-id.js';
import { webPlugin } from './plugins/web.js';
import { noopReporter, type ErrorReporter } from './monitoring/error-reporter.js';
import { accountRoutes } from './routes/account.js';
import { authRoutes } from './routes/auth.js';
import { classRoutes } from './routes/classes.js';
import { healthRoutes } from './routes/health.js';
import { monitoringRoutes } from './routes/monitoring.js';
import { parentRoutes } from './routes/parents.js';
import { skillRoutes } from './routes/skills.js';
import { flagRoutes } from './routes/flags.js';
import { reportRoutes } from './routes/reports.js';
import { paperRoutes } from './routes/paper.js';
import { worksheetRoutes } from './routes/worksheets.js';

export interface BuildAppOptions {
  /** Passed through to Fastify; `false` disables logging (handy in tests). */
  logger?: FastifyServerOptions['logger'];
  /** Postgres URL for `app.db`. Tests pass `TEST_DATABASE_URL`; the server passes `DATABASE_URL`. */
  databaseUrl?: string;
  /** An existing Prisma client to use as `app.db` instead (not disconnected on close). */
  db?: PrismaClient;
  /**
   * Session and CSRF settings. The server passes values from the environment; tests can omit
   * them and get a random per-process secret, the dev web origin, and non-Secure cookies.
   */
  auth?: Partial<AuthOptions>;
  /** Login throttling (T2.7). Defaults to DEFAULT_RATE_LIMITS; `false` turns it off. */
  rateLimits?: RateLimitSettings | false;
  /**
   * Fastify `trustProxy`: set when the API runs behind a reverse proxy or load balancer, so
   * `request.ip` (used by the rate limits) is the client's address, not the proxy's. `true` trusts any
   * proxy; a string lists trusted proxy addresses or CIDRs (e.g. "10.0.0.0/8").
   */
  trustProxy?: boolean | string;
  /** Outgoing email (password reset, deletion codes). Default: log to the console (development). */
  email?: EmailSender;
  /** Where 5xx errors and browser errors are sent (T12.8). Default: nowhere. */
  errorReporter?: ErrorReporter;
  /** Reported by /health and tagged on errors (the image's APP_VERSION). */
  version?: string;
  /** Serve the built web app from this directory (production, T12.5). */
  webDistDir?: string;
  /** Called for every route as it is registered (the route × role permission test lists them). */
  onRoute?: (route: { method: string | string[]; url: string }) => void;
  /** Extra route plugins mounted inside `/api` (with sessions and CSRF). Used by tests. */
  apiPlugins?: FastifyPluginAsync[];
}

declare module 'fastify' {
  interface FastifyInstance {
    /** Outgoing email (T12.3). */
    email: EmailSender;
    /** The web app's origin, for links in emails (the first allowed origin). */
    appOrigin: string;
    /** Error tracking (T12.8). */
    errorReporter: ErrorReporter;
    /** The running build, e.g. "v1.2.0" or a commit sha; "dev" locally. */
    appVersion: string;
  }
}

/**
 * Security headers (T12.2). The CSP fits the built web app when the API serves it (T12.5): only
 * same-origin scripts; inline style attributes are allowed (React `style`, KaTeX layout).
 */
export const CONTENT_SECURITY_POLICY = {
  directives: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'"],
    styleSrc: ["'self'", "'unsafe-inline'"],
    imgSrc: ["'self'", 'data:'],
    fontSrc: ["'self'", 'data:'],
    connectSrc: ["'self'"],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"],
    frameAncestors: ["'none'"],
  },
};

export interface AuthOptions {
  sessionSecret: string;
  /** Browser origins allowed to make state-changing requests (CSRF check). */
  allowedOrigins: string[];
  /** Set `Secure` on the session cookie (production, HTTPS). */
  secureCookies: boolean;
}

/** Default origin for development and tests: the Vite dev server. */
export const DEFAULT_APP_ORIGIN = 'http://localhost:5173';

/**
 * Builds the Fastify app without listening, so tests can use `app.inject()`.
 * One of `databaseUrl` or `db` is required.
 *
 * Routing: all application routes are mounted under `/api` (the web dev proxy
 * forwards `/api`). The health check is additionally exposed at `/health` for
 * direct probes such as `curl localhost:3000/health`.
 *
 * Errors: every error response uses `{ error: { code, message, details?, requestId } }`
 * (see `plugins/error-handler.ts`); route code throws `AppError` or lets a `ZodError` escape.
 */
export async function buildApp(opts: BuildAppOptions = {}): Promise<FastifyInstance> {
  // Request IDs: an incoming well-formed `x-request-id` is reused, otherwise a UUID is
  // generated. Fastify adds it to every request log line as `reqId`.
  const serverOptions: FastifyServerOptions = {
    logger: opts.logger ?? true,
    genReqId,
    trustProxy: opts.trustProxy ?? false,
  };
  const app = Fastify(serverOptions);
  if (opts.onRoute) {
    const onRoute = opts.onRoute;
    app.addHook('onRoute', (route) => onRoute({ method: route.method, url: route.url }));
  }

  app.decorate('errorReporter', opts.errorReporter ?? noopReporter);
  app.decorate('appVersion', opts.version ?? 'dev');
  app.addHook('onClose', async () => app.errorReporter.flush());

  await app.register(helmet, {
    contentSecurityPolicy: CONTENT_SECURITY_POLICY,
    // HSTS only matters over HTTPS; browsers ignore it on http://localhost.
    strictTransportSecurity: { maxAge: 180 * 24 * 60 * 60, includeSubDomains: true },
  });
  await app.register(requestIdPlugin);
  await app.register(errorHandlerPlugin);
  await app.register(dbPlugin, { databaseUrl: opts.databaseUrl, client: opts.db });

  await app.register(healthRoutes);
  const auth: AuthOptions = {
    sessionSecret: opts.auth?.sessionSecret ?? randomBytes(32).toString('hex'),
    allowedOrigins: opts.auth?.allowedOrigins ?? [DEFAULT_APP_ORIGIN],
    secureCookies: opts.auth?.secureCookies ?? false,
  };
  app.decorate('email', opts.email ?? new ConsoleEmailSender(app.log));
  app.decorate('appOrigin', auth.allowedOrigins[0] ?? DEFAULT_APP_ORIGIN);

  // Everything under /api gets the CSRF check (first, so rejected requests never touch the DB)
  // and `request.auth` from the session cookie.
  await app.register(
    async (api) => {
      await api.register(csrfPlugin, { allowedOrigins: auth.allowedOrigins });
      await api.register(sessionPlugin, {
        secret: auth.sessionSecret,
        secureCookies: auth.secureCookies,
      });
      const rateLimits = opts.rateLimits ?? DEFAULT_RATE_LIMITS;
      if (rateLimits) {
        // Opt-in per route (`config.rateLimit`); 429s use the standard error shape.
        await api.register(rateLimit, {
          global: false,
          errorResponseBuilder: (_request, context) =>
            new AppError(429, 'RATE_LIMITED', `Too many requests. Try again in ${context.after}.`),
        });
      }
      await api.register(healthRoutes);
      await api.register(authRoutes, { rateLimits });
      await api.register(accountRoutes, { rateLimits });
      await api.register(classRoutes, { rateLimits });
      await api.register(parentRoutes, { rateLimits });
      await api.register(skillRoutes);
      await api.register(worksheetRoutes);
      await api.register(paperRoutes);
      await api.register(flagRoutes);
      await api.register(reportRoutes);
      await api.register(monitoringRoutes, { rateLimits });
      for (const plugin of opts.apiPlugins ?? []) await api.register(plugin);
    },
    { prefix: '/api' },
  );
  if (opts.webDistDir) await app.register(webPlugin, { root: opts.webDistDir });

  return app;
}
