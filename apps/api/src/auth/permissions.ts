import type { FastifyReply, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import type { AdultRole } from '@mathscript/shared';
import type { PrismaClient } from '../db.js';
import { forbidden, unauthorized } from '../errors.js';
import type { Auth, StudentAuth, UserAuth } from './types.js';

// Authorization rules (T2.6). Every route that touches a student or a class must go through one
// of these. Rules:
//
// - Anonymous requests get 401; signed-in requests without access get 403.
// - A teacher can access a student only while the student is *currently* enrolled (ended_at IS NULL)
//   in one of the teacher's classes (archived or not); they then see the student's whole history,
//   from earlier classes too. A former teacher loses access when the enrollment ends.
// - A parent can access the children linked to them. A student can access only themselves.
// - Admins (internal support) pass every check, and each admin access is logged.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isAdmin = (auth: Auth | null): auth is UserAuth =>
  auth?.kind === 'user' && auth.user.role === 'admin';

export async function canAccessStudent(
  db: PrismaClient,
  auth: Auth | null,
  studentId: string,
): Promise<boolean> {
  if (!auth || !UUID.test(studentId)) return false;
  if (auth.kind === 'student') return auth.student.id === studentId;

  switch (auth.user.role) {
    case 'admin':
      return true;
    case 'teacher':
      return (
        (await db.enrollment.count({
          where: {
            studentId,
            endedAt: null,
            class: { teachers: { some: { userId: auth.user.id } } },
          },
        })) > 0
      );
    case 'parent':
      return (
        (await db.parentStudent.count({ where: { parentUserId: auth.user.id, studentId } })) > 0
      );
  }
}

/** Teachers of the class (any co-teacher) and admins. */
export async function canManageClass(
  db: PrismaClient,
  auth: Auth | null,
  classId: string,
): Promise<boolean> {
  if (auth?.kind !== 'user' || !UUID.test(classId)) return false;
  if (auth.user.role === 'admin') return true;
  if (auth.user.role !== 'teacher') return false;
  return (await db.classTeacher.count({ where: { classId, userId: auth.user.id } })) > 0;
}

// ---------------------------------------------------------------------------------------------
// Fastify preHandler wrappers. Use as `{ preHandler: requireRole('teacher') }`.
// ---------------------------------------------------------------------------------------------

/** Signed-in adult with one of the given roles. */
export function requireRole(...roles: AdultRole[]): preHandlerAsyncHookHandler {
  return async (request) => {
    const auth = request.auth;
    if (!auth) throw unauthorized();
    if (auth.kind !== 'user' || !roles.includes(auth.user.role)) throw forbidden();
  };
}

/** Signed-in student. */
export const requireStudent: preHandlerAsyncHookHandler = async (request) => {
  if (!request.auth) throw unauthorized();
  if (request.auth.kind !== 'student') throw forbidden();
};

function paramValue(request: FastifyRequest, param: string): string {
  const value = (request.params as Record<string, unknown> | undefined)?.[param];
  return typeof value === 'string' ? value : '';
}

/** `canAccessStudent` on the route param (default `:studentId`). */
export function requireStudentAccess(param = 'studentId'): preHandlerAsyncHookHandler {
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    if (!request.auth) throw unauthorized();
    const studentId = paramValue(request, param);
    if (!(await canAccessStudent(request.server.db, request.auth, studentId))) throw forbidden();
    logAdminAccess(request, { studentId });
  };
}

/** `canManageClass` on the route param (default `:classId`). */
export function requireClassManager(param = 'classId'): preHandlerAsyncHookHandler {
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    if (!request.auth) throw unauthorized();
    const classId = paramValue(request, param);
    if (!(await canManageClass(request.server.db, request.auth, classId))) throw forbidden();
    logAdminAccess(request, { classId });
  };
}

function logAdminAccess(request: FastifyRequest, target: Record<string, string>): void {
  if (isAdmin(request.auth)) {
    request.log.info({ adminUserId: request.auth.user.id, ...target }, 'admin access');
  }
}

/** Narrowing helpers for route code that ran one of the preHandlers above. */
export function userAuth(request: FastifyRequest): UserAuth {
  if (request.auth?.kind !== 'user') throw unauthorized();
  return request.auth;
}

export function studentAuth(request: FastifyRequest): StudentAuth {
  if (request.auth?.kind !== 'student') throw unauthorized();
  return request.auth;
}
