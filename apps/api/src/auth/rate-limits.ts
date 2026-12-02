/** Login throttling settings (T2.7). Pass `rateLimits: false` to buildApp to turn all of it off. */
export interface RateLimitSettings {
  /** Adult login and register: requests per IP per minute. */
  adultPerIpPerMinute: number;
  /**
   * Student login: requests per IP per minute. Higher than adults on purpose: a whole class often
   * logs in at once from behind one school IP address.
   */
  studentPerIpPerMinute: number;
  /** Failed student logins per class code before that code is locked for the window. */
  studentFailuresPerClassCode: { max: number; windowMs: number };
  /** Failed adult logins per email before that email is locked for the window. */
  adultFailuresPerEmail: { max: number; windowMs: number };
}

export const DEFAULT_RATE_LIMITS: RateLimitSettings = {
  adultPerIpPerMinute: 10,
  studentPerIpPerMinute: 60,
  studentFailuresPerClassCode: { max: 10, windowMs: 5 * 60 * 1000 },
  adultFailuresPerEmail: { max: 10, windowMs: 15 * 60 * 1000 },
};
