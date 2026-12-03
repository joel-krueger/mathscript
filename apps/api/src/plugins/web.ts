import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';

export interface WebPluginOptions {
  /** The built web app (apps/web/dist). */
  root: string;
}

/**
 * T12.5: serves the built web app from the API, so production is one origin (no CORS, and the
 * session cookie and CSRF check just work). Hashed files under /assets are cached for a year;
 * index.html is revalidated every time. Any other GET outside /api gets index.html, so client-side
 * routes like /teacher/classes/… load on refresh.
 */
export const webPlugin = fp<WebPluginOptions>(
  async (app, opts) => {
    const root = resolve(opts.root); // A relative WEB_DIST_DIR is relative to the working directory.
    if (!existsSync(join(root, 'index.html'))) {
      throw new Error(`WEB_DIST_DIR has no index.html: ${root}`);
    }
    await app.register(fastifyStatic, {
      root,
      wildcard: false,
      index: false,
      setHeaders(res, path) {
        res.header(
          'cache-control',
          path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        );
      },
    });

    const spa = async (request: FastifyRequest, reply: FastifyReply) => {
      if (request.url === '/api' || request.url.startsWith('/api/')) return reply.callNotFound();
      reply.header('cache-control', 'no-cache');
      return reply.sendFile('index.html');
    };
    app.get('/', spa);
    app.get('/*', spa);
  },
  { name: 'web' },
);
