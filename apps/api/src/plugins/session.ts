import cookie from '@fastify/cookie';
import type { FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import {
  SESSION_COOKIE,
  createSession,
  deleteSession,
  resolveSession,
  type SessionOwner,
} from '../auth/sessions.js';
import type { Auth } from '../auth/types.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Who is signed in, or null. Set for every request inside the `/api` scope. */
    auth: Auth | null;
  }
  interface FastifyReply {
    /** Starts a new session for `owner` and sets the cookie. Ends any current session first. */
    signIn(owner: SessionOwner): Promise<void>;
    /** Ends the current session (if any) and clears the cookie. */
    signOut(): Promise<void>;
  }
}

export interface SessionPluginOptions {
  /** Signs the cookie (HMAC), so a tampered cookie is rejected before any DB lookup. */
  secret: string;
  /** Adds `Secure` to the cookie; on in production (HTTPS only). */
  secureCookies: boolean;
}

/**
 * Reads the signed, httpOnly session cookie on every request and sets `request.auth`.
 * Cookie flags: HttpOnly, SameSite=Lax, Path=/, Secure in production, Max-Age matching the session.
 */
export const sessionPlugin = fp<SessionPluginOptions>(
  async (app, opts) => {
    await app.register(cookie, { secret: opts.secret });

    app.decorateRequest('auth', null);

    app.addHook('onRequest', async (request) => {
      request.auth = null;
      const raw = request.cookies[SESSION_COOKIE];
      if (!raw) return;
      const unsigned = request.unsignCookie(raw);
      if (!unsigned.valid || !unsigned.value) return;
      request.auth = await resolveSession(app.db, unsigned.value);
    });

    const cookieOptions = {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: opts.secureCookies,
      path: '/',
      signed: true,
    };

    app.decorateReply('signIn', async function signIn(this: FastifyReply, owner: SessionOwner) {
      const request: FastifyRequest = this.request;
      if (request.auth) await deleteSession(app.db, request.auth.sessionId);
      const { token, expiresAt } = await createSession(app.db, owner);
      this.setCookie(SESSION_COOKIE, token, {
        ...cookieOptions,
        maxAge: Math.floor((expiresAt.getTime() - Date.now()) / 1000),
      });
    });

    app.decorateReply('signOut', async function signOut(this: FastifyReply) {
      const request: FastifyRequest = this.request;
      if (request.auth) await deleteSession(app.db, request.auth.sessionId);
      request.auth = null;
      this.clearCookie(SESSION_COOKIE, { path: '/' });
    });
  },
  { name: 'session', dependencies: ['db'] },
);
