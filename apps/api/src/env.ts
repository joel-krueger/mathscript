import { fileURLToPath } from 'node:url';
import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

// The .env file lives at the repo root. Variables already set in the
// environment take precedence over values from the file.
const rootEnvPath = fileURLToPath(new URL('../../../.env', import.meta.url));
loadDotenv({ path: rootEnvPath, quiet: true });

/** Development-only defaults. Production must set these explicitly (checked below). */
const DEV_SESSION_SECRET = 'dev-only-session-secret-change-me-in-production';
const DEV_APP_ORIGIN = 'http://localhost:5173';

/** Compose passes `NAME=` as an empty string; treat that as unset. */
const blankToUndefined = (v: unknown) => (v === '' ? undefined : v);

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(0).max(65535).default(3000),
    /** API processes to run (node:cluster). One Node process uses one CPU core; see T12.4. */
    WEB_CONCURRENCY: z.coerce.number().int().min(1).max(64).default(1),
    HOST: z.string().min(1).default('127.0.0.1'),
    DATABASE_URL: z.url(),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    /** Signs the session cookie. At least 32 characters; required in production. */
    SESSION_SECRET: z.string().min(32).optional(),
    /**
     * Comma-separated browser origins allowed to make state-changing requests (CSRF check),
     * e.g. "https://app.mathscript.example". Required in production.
     */
    APP_ORIGIN: z.string().min(1).optional(),
    /**
     * Set when the API runs behind a reverse proxy, so rate limits see client IPs: "true" trusts any
     * proxy, or list trusted proxy addresses/CIDRs ("10.0.0.0/8,127.0.0.1"). Default: off.
     */
    /** "console" logs emails (development); "smtp" sends them (required in production). */
    EMAIL_TRANSPORT: z.enum(['console', 'smtp']).default('console'),
    /** SMTP server, e.g. "smtps://user:pass@smtp.example.com:465". Required for EMAIL_TRANSPORT=smtp. */
    SMTP_URL: z.url().optional(),
    /** From address for outgoing email, e.g. "MathScript <no-reply@mathscript.example>". */
    EMAIL_FROM: z.string().min(3).default('MathScript <no-reply@localhost>'),
    /** Serve the built web app from this directory (the production image sets it). */
    WEB_DIST_DIR: z.string().min(1).optional(),
    /** Error tracking (T12.8): a Sentry-protocol DSN, e.g. a GlitchTip project's. Off when unset. */
    SENTRY_DSN: z.preprocess(blankToUndefined, z.url().optional()),
    /** Tags errors with the environment, e.g. "staging" or "production". Default: NODE_ENV. */
    SENTRY_ENVIRONMENT: z.preprocess(blankToUndefined, z.string().min(1).optional()),
    /** The build being run (the image sets it from the git tag or commit). */
    APP_VERSION: z.string().min(1).default('dev'),
    TRUST_PROXY: z
      .string()
      .optional()
      .transform((v) => (!v || v === 'false' ? false : v === 'true' ? true : v)),
  })
  .superRefine((env, ctx) => {
    if (env.EMAIL_TRANSPORT === 'smtp' && !env.SMTP_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_URL'],
        message: 'Required when EMAIL_TRANSPORT=smtp',
      });
    }
    if (env.NODE_ENV !== 'production') return;
    for (const key of ['SESSION_SECRET', 'APP_ORIGIN'] as const) {
      if (!env[key])
        ctx.addIssue({ code: 'custom', path: [key], message: 'Required in production' });
    }
    if (env.EMAIL_TRANSPORT !== 'smtp') {
      ctx.addIssue({
        code: 'custom',
        path: ['EMAIL_TRANSPORT'],
        message: 'Must be "smtp" in production (the console sender logs reset links)',
      });
    }
  })
  .transform(({ SESSION_SECRET, APP_ORIGIN, ...env }) => ({
    ...env,
    SESSION_SECRET: SESSION_SECRET ?? DEV_SESSION_SECRET,
    APP_ORIGINS: parseOrigins(APP_ORIGIN ?? DEV_APP_ORIGIN),
  }));

function parseOrigins(value: string): string[] {
  return value
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export type Env = z.infer<typeof envSchema>;

/** Parses the given environment; on failure prints each issue and exits (fail fast). */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const lines = result.error.issues.map(
      (issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`,
    );
    console.error(`Invalid environment configuration:\n${lines.join('\n')}`);
    process.exit(1);
  }
  return result.data;
}

/**
 * For command-line tools (catalog sync, jobs, admin creation) that only talk to the database: checks
 * DATABASE_URL and nothing else, so they run with just that set (e.g. the migrate container).
 */
export function loadDatabaseUrl(source: NodeJS.ProcessEnv = process.env): string {
  const result = z.url().safeParse(source.DATABASE_URL);
  if (!result.success) {
    console.error(
      'Invalid environment configuration:\n  - DATABASE_URL: set it to a postgresql:// URL',
    );
    process.exit(1);
  }
  return result.data;
}
