import type { UserRole } from '../generated/prisma/client.js';

/** The signed-in adult, as exposed to route code. Never includes the password hash. */
export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  displayName: string;
}

/** The signed-in student. */
export interface AuthStudent {
  id: string;
  firstName: string;
  lastInitial: string;
  gradeLevel: number;
}

/** Who is making the request (`request.auth`), or null when signed out. */
export type Auth =
  | { kind: 'user'; sessionId: string; user: AuthUser }
  | {
      kind: 'student';
      sessionId: string;
      student: AuthStudent;
      classId: string;
      className: string;
    };

export type UserAuth = Extract<Auth, { kind: 'user' }>;
export type StudentAuth = Extract<Auth, { kind: 'student' }>;
