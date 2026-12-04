import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadEnv } from './env.js';

const base = { DATABASE_URL: 'postgresql://u:p@localhost:5432/db' };

afterEach(() => {
  vi.restoreAllMocks();
});

describe('loadEnv: session and origin settings', () => {
  it('uses development defaults outside production', () => {
    const env = loadEnv({ ...base, NODE_ENV: 'development' });
    expect(env.SESSION_SECRET.length).toBeGreaterThanOrEqual(32);
    expect(env.APP_ORIGINS).toEqual(['http://localhost:5173']);
  });

  it('error tracking is off when SENTRY_DSN is unset or empty', () => {
    expect(loadEnv({ ...base, SENTRY_DSN: '' }).SENTRY_DSN).toBeUndefined();
    expect(loadEnv({ ...base, SENTRY_DSN: 'https://k@gt.example/1' }).SENTRY_DSN).toBe(
      'https://k@gt.example/1',
    );
  });

  it('runs one API process unless WEB_CONCURRENCY says more', () => {
    expect(loadEnv({ ...base, NODE_ENV: 'development' }).WEB_CONCURRENCY).toBe(1);
    expect(
      loadEnv({ ...base, NODE_ENV: 'development', WEB_CONCURRENCY: '3' }).WEB_CONCURRENCY,
    ).toBe(3);
  });

  it('parses a comma-separated APP_ORIGIN and drops trailing slashes', () => {
    const env = loadEnv({ ...base, APP_ORIGIN: 'https://a.example/, https://b.example' });
    expect(env.APP_ORIGINS).toEqual(['https://a.example', 'https://b.example']);
  });

  it('exits in production when SESSION_SECRET or APP_ORIGIN is missing', () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('exit');
    });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => loadEnv({ ...base, NODE_ENV: 'production' })).toThrow('exit');
    expect(exit).toHaveBeenCalledWith(1);
    const message = String(error.mock.calls[0]?.[0]);
    expect(message).toContain('SESSION_SECRET: Required in production');
    expect(message).toContain('APP_ORIGIN: Required in production');
  });

  it('rejects a short SESSION_SECRET', () => {
    vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('exit');
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => loadEnv({ ...base, SESSION_SECRET: 'too-short' })).toThrow('exit');
  });

  it('parses TRUST_PROXY: off by default, true, or a list of addresses', () => {
    expect(loadEnv(base).TRUST_PROXY).toBe(false);
    expect(loadEnv({ ...base, TRUST_PROXY: 'true' }).TRUST_PROXY).toBe(true);
    expect(loadEnv({ ...base, TRUST_PROXY: '10.0.0.0/8' }).TRUST_PROXY).toBe('10.0.0.0/8');
  });

  it('accepts explicit production settings', () => {
    const env = loadEnv({
      ...base,
      NODE_ENV: 'production',
      SESSION_SECRET: 'x'.repeat(40),
      APP_ORIGIN: 'https://app.example',
      EMAIL_TRANSPORT: 'smtp',
      SMTP_URL: 'smtp://mail.example:587',
    });
    expect(env.APP_ORIGINS).toEqual(['https://app.example']);
    expect(env.EMAIL_TRANSPORT).toBe('smtp');
  });

  it('requires SMTP email in production', () => {
    const errors: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((m: string) => void errors.push(m));
    vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('exit');
    });
    const prod = {
      ...base,
      NODE_ENV: 'production',
      SESSION_SECRET: 'x'.repeat(40),
      APP_ORIGIN: 'https://a.example',
    };
    expect(() => loadEnv(prod)).toThrow('exit');
    expect(errors.join()).toContain('EMAIL_TRANSPORT');
    expect(() => loadEnv({ ...base, EMAIL_TRANSPORT: 'smtp' })).toThrow('exit');
    expect(errors.join()).toContain('SMTP_URL: Required when EMAIL_TRANSPORT=smtp');
  });
});
