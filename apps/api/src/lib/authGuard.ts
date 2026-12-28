/**
 * Fastify Authentication & CSRF Origin Guard for Staff/Admin Routes.
 *
 * Responsibility:
 * - Extracts staff credentials with strict cookie-first precedence (`oat_staff_session`) and
 *   `Authorization: Bearer <token>` fallback for CLI/API clients.
 * - Enforces exact `Origin`/`Referer` CSRF protection on all cookie-authenticated mutations
 *   (`POST`, `PUT`, `PATCH`, `DELETE`) BEFORE hitting the database.
 * - Attaches `request.staffUser` (sanitized `StaffUserInfo`), `request.staffAuthSource`, and
 *   internal `request.staffTokenVersion` for atomic revocation checks.
 * - Provides `requireRoles`, `getAuthenticatedStaffUser`, `getAuthenticatedStaffTokenVersion`,
 *   and reusable `assertCsrfOriginAllowed` for `/login` and `/logout`.
 *
 * Flow:
 * - Request -> `extractStaffToken` (cookie-first, fail-closed on duplicate/bad cookie)
 *   -> CSRF check (if `source === "cookie"` and mutating method)
 *   -> `authenticator.authenticateToken(token)` (JWT + DB `token_version` check)
 *   -> attach `staffUser`, `staffAuthSource`, `staffTokenVersion`.
 *
 * Key Invariants / Edge Cases:
 * - If an `oat_staff_session` cookie is present (even if invalid, duplicate, or revoked), the
 *   guard NEVER silently falls back to `Authorization: Bearer`.
 * - CSRF checks run before DB lookup so cross-origin forged requests fail fast with `403 FORBIDDEN`
 *   and `{ reason: "CSRF_ORIGIN_MISMATCH" }`.
 * - Pure Bearer requests (no `oat_staff_session` cookie) skip CSRF origin checks to preserve CLI/test clients.
 */

import type { StaffUserInfo, UserRole } from "@ordering-at-table/shared";
import type { FastifyReply, FastifyRequest } from "fastify";
import { getStaffSessionCookie } from "./authCookie.js";
import { isRequestOriginAllowed } from "./corsPolicy.js";
import { HttpAppError } from "./httpError.js";

export type StaffAuthSource = "cookie" | "bearer";

declare module "fastify" {
  interface FastifyRequest {
    staffUser?: StaffUserInfo;
    staffAuthSource?: StaffAuthSource;
    staffTokenVersion?: number;
  }
}

export type AuthErrorCode = "AUTH_REQUIRED" | "FORBIDDEN";

export class AuthAppError extends HttpAppError<AuthErrorCode> {}

export interface AuthenticatedStaffSession {
  user: StaffUserInfo;
  tokenVersion: number;
}

export interface StaffTokenAuthenticator {
  authenticateToken(rawToken: string): Promise<AuthenticatedStaffSession>;
}

export interface StaffAuthGuardOptions {
  allowedOrigins: ReadonlySet<string>;
}

export interface ExtractedStaffToken {
  token: string;
  source: StaffAuthSource;
}

const MUTATING_HTTP_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Asserts that a browser request's `Origin` (or fallback `Referer` origin) matches the configured
 * CORS allowlist or same-origin host; otherwise throws `403 FORBIDDEN` with `CSRF_ORIGIN_MISMATCH`.
 */
export function assertCsrfOriginAllowed(
  request: Pick<FastifyRequest, "protocol" | "headers">,
  allowedOrigins: ReadonlySet<string>,
): void {
  if (!isRequestOriginAllowed(request, allowedOrigins)) {
    throw new AuthAppError(
      403,
      "FORBIDDEN",
      "Yêu cầu bị từ chối do nguồn gốc (Origin) không hợp lệ.",
      { details: { reason: "CSRF_ORIGIN_MISMATCH" } },
    );
  }
}

/**
 * Extracts a staff JWT from the incoming request using cookie-first precedence:
 * 1. `oat_staff_session` cookie (rejects duplicates or malformed values immediately with `401`).
 * 2. `Authorization: Bearer <token>` fallback only when no `oat_staff_session` cookie is present.
 */
export function extractStaffToken(request: Pick<FastifyRequest, "headers">): ExtractedStaffToken {
  // Step 1: Check `oat_staff_session` cookie first; never fall back to Bearer if cookie is present but invalid.
  const cookieResult = getStaffSessionCookie(request.headers.cookie);
  if (cookieResult.kind === "valid") {
    return { token: cookieResult.token, source: "cookie" };
  }
  if (cookieResult.kind === "invalid") {
    throw new AuthAppError(401, "AUTH_REQUIRED", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.");
  }

  // Step 2: Fall back to `Authorization: Bearer <token>` when no session cookie was sent.
  const authorizationHeader = request.headers.authorization;
  if (typeof authorizationHeader !== "string" || authorizationHeader.length === 0) {
    throw new AuthAppError(401, "AUTH_REQUIRED", "Vui lòng đăng nhập nhân viên.");
  }

  const match = authorizationHeader.match(/^Bearer\s+(.+)$/i);
  const bearerToken = match?.[1]?.trim();
  if (!bearerToken) {
    throw new AuthAppError(401, "AUTH_REQUIRED", "Token xác thực không hợp lệ.");
  }

  return { token: bearerToken, source: "bearer" };
}

/**
 * Creates a Fastify `preHandler` guard that enforces cookie-first auth, CSRF origin checks
 * on cookie mutations, and live JWT/DB `token_version` verification.
 */
export function createStaffAuthGuard(
  authenticator: StaffTokenAuthenticator,
  options: StaffAuthGuardOptions,
) {
  return async function authenticateStaffRequest(
    request: FastifyRequest,
    _reply: FastifyReply,
  ): Promise<void> {
    // Step 1: Extract token with cookie-first precedence (fails closed on duplicate/malformed cookie).
    const { token, source } = extractStaffToken(request);

    // Step 2: Block cross-origin cookie mutations before querying PostgreSQL.
    const method = (request.method ?? "GET").toUpperCase();
    if (source === "cookie" && MUTATING_HTTP_METHODS.has(method)) {
      assertCsrfOriginAllowed(request, options.allowedOrigins);
    }

    // Step 3: Verify JWT signature, expiration, active status, storeId, and `token_version`.
    const authenticated = await authenticator.authenticateToken(token);

    // Step 4: Attach sanitized user and internal session metadata to the request context.
    request.staffUser = authenticated.user;
    request.staffAuthSource = source;
    request.staffTokenVersion = authenticated.tokenVersion;
  };
}

/**
 * Creates a Fastify `preHandler` enforcing that the authenticated staff user holds one of `allowedRoles`.
 */
export function requireRoles(...allowedRoles: UserRole[]) {
  return async function verifyStaffRole(
    request: FastifyRequest,
    _reply: FastifyReply,
  ): Promise<void> {
    const staffUser = request.staffUser;
    if (!staffUser) {
      throw new AuthAppError(401, "AUTH_REQUIRED", "Vui lòng đăng nhập nhân viên.");
    }
    if (!allowedRoles.includes(staffUser.role)) {
      throw new AuthAppError(403, "FORBIDDEN", "Bạn không có quyền thực hiện thao tác này.");
    }
  };
}

/**
 * Returns the authenticated `StaffUserInfo` attached by `createStaffAuthGuard` or throws `401`.
 */
export function getAuthenticatedStaffUser(request: FastifyRequest): StaffUserInfo {
  if (!request.staffUser) {
    throw new AuthAppError(401, "AUTH_REQUIRED", "Vui lòng đăng nhập nhân viên.");
  }
  return request.staffUser;
}

/**
 * Returns the authenticated user's verified `tokenVersion` attached by `createStaffAuthGuard`
 * for atomic compare-and-swap mutations such as `change-password`.
 */
export function getAuthenticatedStaffTokenVersion(request: FastifyRequest): number {
  if (
    typeof request.staffTokenVersion !== "number" ||
    !Number.isInteger(request.staffTokenVersion)
  ) {
    throw new AuthAppError(401, "AUTH_REQUIRED", "Vui lòng đăng nhập nhân viên.");
  }
  return request.staffTokenVersion;
}
