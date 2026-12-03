import { z } from 'zod';

/** T12.8: a browser error reported to POST /api/client-errors (forwarded to the error tracker). */
export const clientErrorSchema = z.object({
  type: z.string().max(100).default('Error'),
  message: z.string().max(1000),
  stack: z.string().max(8000).optional(),
  /** location.pathname; the server drops any query and replaces ids before forwarding. */
  path: z.string().max(500),
  /** The web build that raised it (import.meta.env.VITE_APP_VERSION). */
  release: z.string().max(100).optional(),
});
export type ClientErrorReport = z.infer<typeof clientErrorSchema>;
