import { clientErrorSchema } from '@mathscript/shared';
import type { FastifyPluginAsync } from 'fastify';
import type { RateLimitSettings } from '../auth/rate-limits.js';
import { requireRole } from '../auth/permissions.js';
import { scrubPath } from '../monitoring/error-reporter.js';

// T12.8 error tracking routes.

export interface MonitoringRoutesOptions {
  rateLimits: RateLimitSettings | false;
}

/** Browser errors per IP per minute (a whole class shares one school IP). */
const CLIENT_ERRORS_PER_MINUTE = 60;

export const monitoringRoutes: FastifyPluginAsync<MonitoringRoutesOptions> = async (app, opts) => {
  /**
   * The web app reports uncaught browser errors here (signed in or not), and the API forwards them
   * to the error tracker. Same origin, so the CSP stays 'self' and the tracker needn't be public.
   */
  app.post(
    '/client-errors',
    opts.rateLimits
      ? { config: { rateLimit: { max: CLIENT_ERRORS_PER_MINUTE, timeWindow: '1 minute' } } }
      : {},
    async (request, reply) => {
      const report = clientErrorSchema.parse(request.body);
      const path = scrubPath(report.path);
      request.log.warn({ clientError: { type: report.type, path } }, 'browser error reported');
      app.errorReporter.capture(
        { type: report.type, message: report.message, stack: report.stack },
        {
          source: 'web',
          requestId: request.id,
          path,
          userAgent: request.headers['user-agent'],
        },
      );
      return reply.status(204).send();
    },
  );

  /** Throws on purpose, to check that errors reach the tracker and alerts fire (T12.8). */
  app.post('/admin/debug/error', { preHandler: requireRole('admin') }, async (request) => {
    request.log.warn('deliberate test error requested');
    throw new Error('Deliberate test error (T12.8 monitoring check)');
  });
};
