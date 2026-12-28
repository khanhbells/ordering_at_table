/**
 * Credentialed CORS Allowlist & Exact Origin/Referer CSRF Policy.
 *
 * Responsibility:
 * - Resolves the runtime CORS allowlist policy via `parseCorsOrigins` (`serverEnv.ts`).
 * - Applies credentialed CORS headers (`Access-Control-Allow-Credentials: true`) strictly for
 *   exact allowlisted origins (isolated from non-prod wildcard fallback to uphold `ARCH-09`).
 * - Evaluates CSRF origin trust for cookie-authenticated mutations and browser logins by matching
 *   `Origin` (or fallback `Referer` origin) against explicit `allowedOrigins` or same-origin
 *   `${request.protocol}://${request.headers.host}`.
 *
 * Flow:
 * - `buildApp()` -> `resolveAllowedCorsOrigins(...)` -> shared with `registerCorsHook` and route auth guards.
 * - `onRequest` CORS hook -> exact allowlist match -> `applyCredentialedCorsHeaders(reply, origin)`.
 * - Cookie mutation / login with `Origin`/`Referer` -> `isRequestOriginAllowed(request, allowedOrigins)`.
 *
 * Key Invariants / Edge Cases:
 * - Never emits `Access-Control-Allow-Origin: *` in this module; wildcard CORS is kept strictly
 *   non-credentialed in `securityPlugins.ts` so `ARCH-09` stays enforced without exceptions.
 * - `Origin: "null"` (sandboxed iframes, `file://`, redirected cross-origin forms) is always rejected
 *   even if a `Referer` header is also present.
 * - Missing BOTH `Origin` and `Referer` fails closed (`false`) for cookie-authenticated mutations.
 * - `Host` headers with default ports (e.g., `localhost:80` in Fastify `inject` or `example.com:443`)
 *   normalize via `new URL().origin` so same-origin checks match canonical browser `Origin` values.
 */

import type { FastifyReply, FastifyRequest } from "fastify";
import { isValidHttpOrigin, parseCorsOrigins } from "./serverEnv.js";

export const DEFAULT_DEV_CORS_ORIGIN = "http://localhost:5173,http://10.10.10.18";

export interface ResolvedCorsPolicy {
  allowWildcard: boolean;
  allowedOrigins: ReadonlySet<string>;
}

/**
 * Resolves the runtime CORS allowlist policy using the shared `parseCorsOrigins` validator.
 * Fails fast in production when `CORS_ORIGIN` is missing, wildcarded (`*`), or malformed.
 */
export function resolveAllowedCorsOrigins(
  rawCorsOrigin: string | undefined,
  nodeEnv: string,
): ResolvedCorsPolicy {
  const parsed = parseCorsOrigins(rawCorsOrigin, nodeEnv, {
    defaultDevValue: DEFAULT_DEV_CORS_ORIGIN,
  });
  if (!parsed) {
    throw new Error("CORS_ORIGIN cannot be empty.");
  }
  return {
    allowWildcard: parsed.allowWildcard,
    allowedOrigins: parsed.allowedOrigins,
  };
}

/**
 * Attaches credentialed CORS response headers for an exact allowlisted origin so browsers
 * can send and receive `HttpOnly` session cookies (`credentials: "include"`) safely.
 */
export function applyCredentialedCorsHeaders(reply: FastifyReply, allowedOrigin: string): void {
  reply.header("Access-Control-Allow-Origin", allowedOrigin);
  reply.header("Access-Control-Allow-Credentials", "true");
  reply.header("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
  reply.header("Access-Control-Allow-Headers", "Content-Type,Authorization");
  reply.header("Access-Control-Expose-Headers", "Retry-After");
}

/**
 * Derives the canonical same-origin string (`http(s)://host[:port]`) from `request.protocol`
 * and `request.headers.host`, rejecting malformed hosts containing paths, credentials, or spaces.
 */
function resolveRequestSameOrigin(
  request: Pick<FastifyRequest, "protocol" | "headers">,
): string | null {
  const protocol = request.protocol;
  if (protocol !== "http" && protocol !== "https") {
    return null;
  }

  const rawHost = request.headers.host;
  if (typeof rawHost !== "string") {
    return null;
  }

  const host = rawHost.trim();
  if (host.length === 0 || /[\s/?#@\\]/.test(host)) {
    return null;
  }

  try {
    const parsed = new URL(`${protocol}://${host}`);
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      parsed.username !== "" ||
      parsed.password !== "" ||
      parsed.pathname !== "/" ||
      parsed.search !== "" ||
      parsed.hash !== ""
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Extracts the canonical `http(s)` origin from a full `Referer` URL, or `null` if invalid.
 */
function extractOriginFromReferer(refererValue: string): string | null {
  if (refererValue.length === 0) {
    return null;
  }
  try {
    const parsed = new URL(refererValue);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Returns `true` when the request carries either an `Origin` or `Referer` header.
 * Used on `POST /api/staff/auth/login` so browser requests are checked for Login CSRF while
 * headless CLI/test requests without origin headers continue to work.
 */
export function hasRequestOriginOrReferer(headers: FastifyRequest["headers"]): boolean {
  return headers.origin !== undefined || headers.referer !== undefined;
}

/**
 * Validates that a request's `Origin` (or fallback `Referer` origin when `Origin` is absent)
 * matches either the explicit `allowedOrigins` set or the request's own same-origin host.
 * Fails closed (`false`) on `"null"`, invalid URLs, or when both headers are missing.
 */
export function isRequestOriginAllowed(
  request: Pick<FastifyRequest, "protocol" | "headers">,
  allowedOrigins: ReadonlySet<string>,
): boolean {
  const sameOrigin = resolveRequestSameOrigin(request);
  const matchesTrustedOrigin = (origin: string): boolean =>
    allowedOrigins.has(origin) || (sameOrigin !== null && origin === sameOrigin);

  // Step 1: If `Origin` is present, validate it strictly and NEVER fall back to `Referer` on mismatch.
  const rawOrigin = request.headers.origin;
  if (rawOrigin !== undefined) {
    if (typeof rawOrigin !== "string") {
      return false;
    }
    const origin = rawOrigin.trim();
    if (origin.length === 0 || origin === "null" || !isValidHttpOrigin(origin)) {
      return false;
    }
    return matchesTrustedOrigin(origin);
  }

  // Step 2: When `Origin` is absent, extract and validate the origin portion of `Referer`.
  const rawReferer = request.headers.referer;
  if (rawReferer === undefined || typeof rawReferer !== "string") {
    return false;
  }
  const refererOrigin = extractOriginFromReferer(rawReferer.trim());
  if (!refererOrigin) {
    return false;
  }
  return matchesTrustedOrigin(refererOrigin);
}
