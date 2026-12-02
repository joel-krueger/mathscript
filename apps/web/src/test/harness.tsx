import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import type { AuthResponse, PublicAuth } from '@mathscript/shared';
import { AppRoutes } from '../App';

type StubResult = { status?: number; body?: unknown };
type Route = StubResult | ((body: unknown) => StubResult);

/**
 * Replaces fetch with a router keyed by "METHOD /path" (without the /api prefix). Unknown routes
 * return 404. Returns the list of calls made, for assertions.
 */
export function stubApi(routes: Record<string, Route>) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const path = String(input).replace(/^\/api/, '');
      const body = init?.body ? (JSON.parse(String(init.body)) as unknown) : undefined;
      calls.push({ method, path, body });
      const route = routes[`${method} ${path}`];
      if (!route) {
        return new Response(
          JSON.stringify({
            error: { code: 'NOT_FOUND', message: `No stub for ${method} ${path}` },
          }),
          { status: 404 },
        );
      }
      const result = typeof route === 'function' ? route(body) : route;
      const status = result.status ?? 200;
      return new Response(
        result.body === undefined || status === 204 ? null : JSON.stringify(result.body),
        { status },
      );
    }),
  );
  return calls;
}

export const signedOut: AuthResponse = { auth: null };

export const teacherAuth: PublicAuth = {
  kind: 'user',
  user: { id: 'u1', email: 'teacher@example.com', role: 'teacher', displayName: 'Ms. Rivera' },
};
export const parentAuth: PublicAuth = {
  kind: 'user',
  user: { id: 'u2', email: 'parent@example.com', role: 'parent', displayName: 'Sam Okafor' },
};
export const studentAuth: PublicAuth = {
  kind: 'student',
  student: { id: 's1', firstName: 'Amara', lastInitial: 'O', gradeLevel: 3 },
  classId: 'c1',
  className: 'Room 12 Math',
};

export function apiError(status: number, code: string, message: string, details?: unknown) {
  return { status, body: { error: { code, message, details, requestId: 'req-1' } } };
}

/** Renders the whole app at `path` with a fresh query cache. */
export function renderApp(path: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
