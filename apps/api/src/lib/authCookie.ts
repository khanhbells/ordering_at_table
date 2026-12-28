/**
 * Pure HTTP Cookie Helpers for Staff Session Authentication (`oat_staff_session`).
 *
 * Responsibility:
 * - Defines the canonical cookie name (`oat_staff_session`) and path (`/api`) for staff JWT storage.
 * - Parses incoming `Cookie` headers strictly without third-party dependencies, detecting duplicate
 *   cookie names (cookie tossing) and forbidden header characters (`;`, CR, LF, whitespace, controls).
 * - Serializes `Set-Cookie` headers for setting and clearing the `HttpOnly; SameSite=Lax[; Secure]`
 *   session cookie with identical attributes so browser cookie deletion is always reliable.
 *
 * Flow:
 * - Login / password change -> `serializeStaffSessionCookie(jwt, { secure })` -> `Set-Cookie` header.
 * - Protected request / logout -> `getStaffSessionCookie(request.headers.cookie)` -> discriminated union.
 * - Logout -> `serializeClearStaffSessionCookie({ secure })` -> `Set-Cookie` header with `Max-Age=0`.
 *
 * Key Invariants / Edge Cases:
 * - If `oat_staff_session` appears 2 or more times in `Cookie`, `getStaffSessionCookie` returns
 *   `{ kind: "invalid", reason: "DUPLICATE_COOKIE" }` so auth fails closed (`401`) instead of
 *   arbitrarily picking the first or last value.
 * - `serializeStaffSessionCookie` rejects any token containing control characters, whitespace, or `;`
 *   to prevent `Set-Cookie` header injection / CRLF splitting.
 * - `serializeClearStaffSessionCookie` emits the exact same `Path`, `HttpOnly`, `SameSite`, and
 *   optional `Secure` attributes as `serializeStaffSessionCookie`.
 */

import { STAFF_JWT_TTL_SECONDS } from "@ordering-at-table/shared";

export const STAFF_SESSION_COOKIE_NAME = "oat_staff_session";
export const STAFF_SESSION_COOKIE_PATH = "/api";

export interface ParsedCookiePair {
  name: string;
  value: string;
}

export type StaffSessionCookieParseResult =
  | { kind: "missing" }
  | { kind: "valid"; token: string }
  | { kind: "invalid"; reason: "DUPLICATE_COOKIE" | "INVALID_COOKIE_VALUE" };

export interface SerializeStaffSessionCookieOptions {
  secure: boolean;
  maxAgeSeconds?: number;
}

export interface SerializeClearStaffSessionCookieOptions {
  secure: boolean;
}

/**
 * Validates that a cookie value is non-empty and consists exclusively of printable ASCII
 * characters without whitespace, semicolons, or control characters (blocking CRLF / injection).
 */
function isSafeCookieValue(value: string): boolean {
  if (value.length === 0) {
    return false;
  }
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    // Reject ASCII controls (0x00..0x1f incl. \r, \n, \t), space (0x20), DEL/non-ASCII (>= 0x7f), and `;` (0x3b).
    if (code <= 0x20 || code >= 0x7f || code === 0x3b) {
      return false;
    }
  }
  return true;
}

/**
 * Parses an incoming HTTP `Cookie` header (string or string array) into raw `(name, value)` pairs.
 * Preserves raw values without stripping CR/LF so downstream validators can reject malformed inputs.
 */
export function parseCookieHeader(
  cookieHeader: string | readonly string[] | undefined,
): ParsedCookiePair[] {
  if (!cookieHeader) {
    return [];
  }

  // Step 1: Normalize string or multi-header array into a flat list of `;`-delimited segments.
  const rawHeaders = typeof cookieHeader === "string" ? [cookieHeader] : cookieHeader;
  const pairs: ParsedCookiePair[] = [];

  // Step 2: Split each segment on the first `=` so base64 or quoted values remain intact.
  for (const headerLine of rawHeaders) {
    if (headerLine.length === 0) {
      continue;
    }
    const segments = headerLine.split(";");
    for (const segment of segments) {
      const separatorIndex = segment.indexOf("=");
      if (separatorIndex === -1) {
        continue;
      }
      const name = segment.slice(0, separatorIndex).trim();
      const value = segment.slice(separatorIndex + 1);
      if (name.length === 0) {
        continue;
      }
      pairs.push({ name, value });
    }
  }

  return pairs;
}

/**
 * Extracts and validates the `oat_staff_session` cookie from a `Cookie` header.
 * Returns a discriminated union distinguishing absence (`missing`) from malformed or duplicate
 * cookies (`invalid`), allowing auth middleware to fail closed without falling back to Bearer.
 */
export function getStaffSessionCookie(
  cookieHeader: string | readonly string[] | undefined,
): StaffSessionCookieParseResult {
  const pairs = parseCookieHeader(cookieHeader);
  const matches = pairs.filter((pair) => pair.name === STAFF_SESSION_COOKIE_NAME);

  if (matches.length === 0) {
    return { kind: "missing" };
  }

  // Step 1: Reject duplicate cookie names to neutralize cookie-tossing attacks across paths/subdomains.
  if (matches.length > 1) {
    return { kind: "invalid", reason: "DUPLICATE_COOKIE" };
  }

  // Step 2: Reject empty values or values with whitespace, semicolons, or control characters.
  const candidate = matches[0]?.value ?? "";
  if (!isSafeCookieValue(candidate)) {
    return { kind: "invalid", reason: "INVALID_COOKIE_VALUE" };
  }

  return { kind: "valid", token: candidate };
}

/**
 * Serializes the `Set-Cookie` header value for storing a signed staff JWT in an `HttpOnly` cookie.
 * Throws if the token contains unsafe cookie characters or if `maxAgeSeconds` is invalid.
 */
export function serializeStaffSessionCookie(
  token: string,
  options: SerializeStaffSessionCookieOptions,
): string {
  if (!isSafeCookieValue(token)) {
    throw new Error("Staff session cookie token contains forbidden characters.");
  }

  const maxAgeSeconds = options.maxAgeSeconds ?? STAFF_JWT_TTL_SECONDS;
  if (!Number.isInteger(maxAgeSeconds) || maxAgeSeconds < 0) {
    throw new Error("Staff session cookie maxAgeSeconds must be a non-negative integer.");
  }

  const attributes = [
    `${STAFF_SESSION_COOKIE_NAME}=${token}`,
    `Path=${STAFF_SESSION_COOKIE_PATH}`,
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (options.secure) {
    attributes.push("Secure");
  }
  return attributes.join("; ");
}

/**
 * Serializes the `Set-Cookie` header value that clears `oat_staff_session` (`Max-Age=0`),
 * mirroring the exact `Path`, `HttpOnly`, `SameSite`, and `Secure` attributes used when setting it.
 */
export function serializeClearStaffSessionCookie(
  options: SerializeClearStaffSessionCookieOptions,
): string {
  const attributes = [
    `${STAFF_SESSION_COOKIE_NAME}=`,
    `Path=${STAFF_SESSION_COOKIE_PATH}`,
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
  ];
  if (options.secure) {
    attributes.push("Secure");
  }
  return attributes.join("; ");
}
