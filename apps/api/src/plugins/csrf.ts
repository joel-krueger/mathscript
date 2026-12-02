import fp from 'fastify-plugin';
import { AppError } from '../errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export interface CsrfPluginOptions {
  /** Browser origins allowed to make state-changing requests, e.g. ["https://app.example"]. */
  allowedOrigins: string[];
}

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/**
 * CSRF protection for cookie sessions: every state-changing request (anything but GET/HEAD/OPTIONS)
 * must come from an allowed origin. Browsers send `Origin` on these requests; `Referer` is the
 * fallback. Requests with neither are rejected, so non-browser clients must send `Origin` too.
 * SameSite=Lax cookies already block most cross-site posts; this closes the remaining gaps
 * (e.g. same-site subdomains and older browsers).
 */
export const csrfPlugin = fp<CsrfPluginOptions>(
  async (app, opts) => {
    const allowed = new Set(opts.allowedOrigins);

    app.addHook('onRequest', async (request) => {
      if (SAFE_METHODS.has(request.method)) return;
      const { origin, referer } = request.headers;
      const source = origin ?? (referer ? originOf(referer) : null);
      if (!source || !allowed.has(source)) {
        throw new AppError(403, 'CSRF_ORIGIN_MISMATCH', 'Request origin is not allowed');
      }
    });
  },
  { name: 'csrf' },
);
