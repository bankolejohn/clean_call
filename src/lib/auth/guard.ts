// Authorization_Guard (Requirements 25.1-25.4, 25.6).
//
// 401 = no verified session, 403 = verified session with the wrong (or no) role,
// 404 = resource missing OR not owned (identical body, so existence never leaks).
// ADMIN enforcement is strict: there is deliberately no "any authenticated user
// is admin" fallback. The admin app_metadata claim must be set before rollout.

import { NextResponse } from 'next/server';
import { notFound } from 'next/navigation';
import type { Role } from '@/lib/constants/auth';
import type { SessionContext } from '@/types';
import { getSessionContext } from '@/lib/auth/session-context';

export type AuthErrorCode = 'UNAUTHENTICATED' | 'FORBIDDEN';

export class AuthError extends Error {
  readonly code: AuthErrorCode;
  constructor(code: AuthErrorCode) {
    super(code);
    this.name = 'AuthError';
    this.code = code;
  }
}

export const UNAUTHORIZED_BODY = { error: 'Unauthorized' } as const;
export const FORBIDDEN_BODY = { error: 'Forbidden' } as const;
export const NOT_FOUND_BODY = { error: 'Not found' } as const;

export function unauthorizedResponse(): NextResponse {
  return NextResponse.json({ ...UNAUTHORIZED_BODY }, { status: 401 });
}

export function forbiddenResponse(): NextResponse {
  return NextResponse.json({ ...FORBIDDEN_BODY }, { status: 403 });
}

/** Same status and body for a nonexistent and a not-owned resource. */
export function notFoundResponse(): NextResponse {
  return NextResponse.json({ ...NOT_FOUND_BODY }, { status: 404 });
}

/** Maps an AuthError to its API response; returns null for other errors. */
export function authErrorResponse(err: unknown): NextResponse | null {
  if (!(err instanceof AuthError)) return null;
  return err.code === 'UNAUTHENTICATED' ? unauthorizedResponse() : forbiddenResponse();
}

/**
 * Requires a verified session whose role is one of `roles`.
 * Throws AuthError('UNAUTHENTICATED') without a session, AuthError('FORBIDDEN')
 * for a null or non-matching role.
 */
export async function requireRole(...roles: Role[]): Promise<SessionContext> {
  const ctx = await getSessionContext();
  if (!ctx) throw new AuthError('UNAUTHENTICATED');
  if (ctx.role === null || !roles.includes(ctx.role)) throw new AuthError('FORBIDDEN');
  return ctx;
}

export type GuardResult =
  | { ok: true; ctx: SessionContext }
  | { ok: false; response: NextResponse };

/** API-route form of requireRole: returns the context or a ready 401/403 response. */
export async function guardApi(...roles: Role[]): Promise<GuardResult> {
  try {
    return { ok: true, ctx: await requireRole(...roles) };
  } catch (err) {
    const response = authErrorResponse(err);
    if (!response) throw err;
    return { ok: false, response };
  }
}

/** Page form: renders the framework 404 (never reveals why). */
export function notFoundOrForbidden(): never {
  return notFound();
}
