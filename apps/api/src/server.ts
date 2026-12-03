import cluster from 'node:cluster';
import { loadEnv } from './env.js';
import { buildApp } from './app.js';
import { SmtpEmailSender } from './email/index.js';
import { SentryReporter } from './monitoring/error-reporter.js';

const env = loadEnv();

// With WEB_CONCURRENCY > 1 this process only starts and supervises that many workers, which share
// the port (node:cluster). Each worker is a whole API with its own database pool.
if (cluster.isPrimary && env.WEB_CONCURRENCY > 1) {
  let stopping = false;
  const fork = () => cluster.fork();
  for (let i = 0; i < env.WEB_CONCURRENCY; i++) fork();
  cluster.on('exit', (worker, code, signal) => {
    if (stopping) {
      if (Object.keys(cluster.workers ?? {}).length === 0) process.exit(0);
      return;
    }
    console.error(
      JSON.stringify({ msg: 'worker died, restarting', pid: worker.process.pid, code, signal }),
    );
    setTimeout(fork, 1000);
  });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      stopping = true;
      for (const worker of Object.values(cluster.workers ?? {})) worker?.process.kill('SIGTERM');
    });
  }
} else {
  await startServer();
}

async function startServer() {
  const app = await buildApp({
    databaseUrl: env.DATABASE_URL,
    trustProxy: env.TRUST_PROXY,
    webDistDir: env.WEB_DIST_DIR,
    version: env.APP_VERSION,
    errorReporter: env.SENTRY_DSN
      ? new SentryReporter({
          dsn: env.SENTRY_DSN,
          environment: env.SENTRY_ENVIRONMENT ?? env.NODE_ENV,
          release: env.APP_VERSION,
          onSendError: (err) =>
            console.error(JSON.stringify({ msg: 'error report not sent', err: String(err) })),
        })
      : undefined,
    email:
      env.EMAIL_TRANSPORT === 'smtp' && env.SMTP_URL
        ? new SmtpEmailSender(env.SMTP_URL, env.EMAIL_FROM)
        : undefined,
    auth: {
      sessionSecret: env.SESSION_SECRET,
      allowedOrigins: env.APP_ORIGINS,
      secureCookies: env.NODE_ENV === 'production',
    },
    logger:
      env.NODE_ENV === 'development'
        ? { level: env.LOG_LEVEL, transport: { target: 'pino-pretty' } }
        : { level: env.LOG_LEVEL },
  });

  let closing = false;
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      if (closing) return;
      closing = true;
      app.log.info({ signal }, 'shutting down');
      app.close().then(
        () => process.exit(0),
        (err: unknown) => {
          app.log.error(err, 'error during shutdown');
          process.exit(1);
        },
      );
    });
  }

  try {
    await app.listen({ port: env.PORT, host: env.HOST });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}
