/**
 * Server Environment Loader & Fail-Fast Production Validator.
 *
 * Responsibility:
 * - Loads the nearest local `.env` file during non-test execution without overwriting shell vars.
 * - Parses and validates runtime security configuration (`JWT_SECRET`, `DATABASE_URL`, `CORS_ORIGIN`,
 *   `TRUST_PROXY`, `BODY_LIMIT_BYTES`, `COOKIE_SECURE`) so misconfigured production deployments fail immediately on boot.
 * - Exports the canonical `parseCorsOrigins` and `parseCookieSecure` parsers shared across security modules
 *   so env parsing and Fastify registration never drift.
 *
 * Flow:
 * - `loadLocalEnvFile()` -> `parseServerEnv(process.env)` -> `createDatabaseClient(env.DATABASE_URL)` & `buildApp(...)`.
 *
 * Key Invariants / Edge Cases:
 * - `TRUST_PROXY` defaults to `false` (safe when exposed directly) and strictly rejects `"true"`
 *   and numeric hop counts (matching Fastify 5.12+ fail-closed behavior) so arbitrary
 *   `X-Forwarded-For` headers can never spoof client IPs.
 * - `BODY_LIMIT_BYTES` defaults to `131_072` (128 KiB) and is clamped to `[16_384, 1_048_576]`.
 * - `COOKIE_SECURE` defaults to `true` in `production` and `false` in `development`/`test`;
 *   explicitly setting `COOKIE_SECURE="false"` in `production` throws fail-fast (matching HTTPS ADR-0002).
 * - In `NODE_ENV === "production"`, `JWT_SECRET` (>= 32 chars), `DATABASE_URL` (`postgres://` / `postgresql://`),
 *   and explicit `CORS_ORIGIN` (no `*` wildcard) are all mandatory.
 */

import { existsSync } from "node:fs";
import { isIP, isIPv4, isIPv6 } from "node:net";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

export const TEST_JWT_SECRET_FALLBACK = "test-only-jwt-secret-at-least-32-chars";
export const DEFAULT_BODY_LIMIT_BYTES = 131_072;
export const MIN_BODY_LIMIT_BYTES = 16_384;
export const MAX_BODY_LIMIT_BYTES = 1_048_576;

export type TrustProxyConfig = false | "loopback" | string[];

export interface ParsedCorsOrigins {
  allowWildcard: boolean;
  allowedOrigins: ReadonlySet<string>;
  normalized: string;
}

/**
 * Loads the nearest monorepo `.env` file once (if present) without overwriting
 * variables already exported in `process.env`. Skipped during `NODE_ENV=test`.
 */
export function loadLocalEnvFile(candidatePaths?: readonly string[]): string | null {
  if (!candidatePaths && process.env.NODE_ENV === "test") {
    return null;
  }

  const candidates = candidatePaths ?? [
    resolve(process.cwd(), ".env"),
    resolve(process.cwd(), "../../.env"),
    fileURLToPath(new URL("../../../.env", import.meta.url)),
    fileURLToPath(new URL("../../../../.env", import.meta.url)),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      return candidate;
    }
  }

  return null;
}

/**
 * Validates a single IPv4/IPv6 address or CIDR range for `TRUST_PROXY` allowlists.
 */
function isValidIpOrCidr(entry: string): boolean {
  if (!entry.includes("/")) {
    return isIP(entry) !== 0;
  }

  const parts = entry.split("/");
  if (parts.length !== 2) {
    return false;
  }
  const [address, prefixRaw] = parts;
  if (!address || !prefixRaw || !/^\d+$/.test(prefixRaw)) {
    return false;
  }

  const prefix = Number(prefixRaw);
  if (isIPv4(address)) {
    return prefix >= 0 && prefix <= 32;
  }
  if (isIPv6(address)) {
    return prefix >= 0 && prefix <= 128;
  }
  return false;
}

/**
 * Parses `TRUST_PROXY` into a Fastify 5-safe peer-validated setting (`false | "loopback" | string[]`).
 * Explicitly forbids `"true"` and numeric hop counts (`"1"`, `"5"`, etc.) because hop-count-only
 * trust cannot verify the immediate socket peer (Fastify 5.12+ fails closed on numeric `trustProxy`).
 */
export function parseTrustProxy(rawValue: string | undefined): TrustProxyConfig {
  const trimmed = rawValue?.trim() ?? "";
  if (trimmed.length === 0) {
    return false;
  }

  const lower = trimmed.toLowerCase();
  if (lower === "false") {
    return false;
  }
  if (lower === "true") {
    throw new Error(
      'TRUST_PROXY="true" is forbidden because it allows spoofing X-Forwarded-For. Use "false", "loopback", or an IP/CIDR allowlist.',
    );
  }
  if (lower === "loopback") {
    return "loopback";
  }

  if (/^\d+$/.test(trimmed)) {
    throw new Error(
      'Numeric hop counts in TRUST_PROXY are forbidden (cannot authenticate the immediate peer). Use "false", "loopback", or an IP/CIDR allowlist.',
    );
  }

  // Parse comma-separated IP/CIDR allowlist entries strictly.
  const entries = trimmed
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (entries.length === 0 || !entries.every(isValidIpOrCidr)) {
    throw new Error(
      'TRUST_PROXY must be "false", "loopback", or a comma-separated list of valid IP/CIDR values.',
    );
  }
  return entries;
}

/**
 * Validates that a string is a canonical `http:` or `https:` origin without trailing path/query/hash.
 */
export function isValidHttpOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.origin === origin
    );
  } catch {
    return false;
  }
}

/**
 * Single source of truth for parsing and validating `CORS_ORIGIN`.
 * Enforces an explicit non-wildcard list of `http(s)` origins in `production`.
 * When `defaultDevValue` is omitted and `rawValue` is blank outside production, returns `null`.
 */
export function parseCorsOrigins(
  rawValue: string | undefined,
  nodeEnv: string,
  options?: { defaultDevValue?: string },
): ParsedCorsOrigins | null {
  // Step 1: Resolve raw input or non-production default fallback.
  const trimmed = rawValue?.trim() ?? "";
  const effectiveRaw =
    trimmed.length > 0 ? trimmed : nodeEnv === "production" ? "" : (options?.defaultDevValue ?? "");

  if (effectiveRaw.length === 0) {
    if (nodeEnv === "production") {
      throw new Error(
        "CORS_ORIGIN is required in production and must be an explicit list of http(s) origins.",
      );
    }
    return null;
  }

  const entries = effectiveRaw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

  if (entries.length === 0) {
    if (nodeEnv === "production") {
      throw new Error("CORS_ORIGIN cannot be empty in production.");
    }
    return null;
  }

  // Step 2: Validate every origin entry and forbid wildcard "*" in production.
  let allowWildcard = false;
  const allowedOrigins = new Set<string>();

  for (const entry of entries) {
    if (entry === "*") {
      if (nodeEnv === "production") {
        throw new Error('CORS_ORIGIN cannot contain wildcard "*" in production.');
      }
      allowWildcard = true;
      continue;
    }
    if (!isValidHttpOrigin(entry)) {
      throw new Error(`CORS_ORIGIN contains an invalid origin: "${entry}".`);
    }
    allowedOrigins.add(entry);
  }

  return {
    allowWildcard,
    allowedOrigins,
    normalized: entries.join(","),
  };
}

/**
 * Validates `DATABASE_URL` syntax (`postgres://` or `postgresql://`) and enforces its presence in production.
 */
function parseDatabaseUrlEnv(rawValue: string | undefined, nodeEnv: string): string | undefined {
  const trimmed = rawValue?.trim() ?? "";
  if (trimmed.length === 0) {
    if (nodeEnv === "production") {
      throw new Error("DATABASE_URL is required in production environment.");
    }
    return undefined;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("DATABASE_URL must be a valid postgres:// or postgresql:// URL.");
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("DATABASE_URL must start with postgres:// or postgresql://.");
  }
  return trimmed;
}

/**
 * Parses `BODY_LIMIT_BYTES` from env with safe default (`131_072`) and clamped bounds `[16_384, 1_048_576]`.
 */
function parseBodyLimitBytes(rawValue: string | undefined): number {
  const trimmed = rawValue?.trim() ?? "";
  if (trimmed.length === 0) {
    return DEFAULT_BODY_LIMIT_BYTES;
  }
  if (!/^\d+$/.test(trimmed)) {
    throw new Error("BODY_LIMIT_BYTES must be an integer.");
  }
  const value = Number(trimmed);
  if (value < MIN_BODY_LIMIT_BYTES || value > MAX_BODY_LIMIT_BYTES) {
    throw new Error(
      `BODY_LIMIT_BYTES must be between ${MIN_BODY_LIMIT_BYTES} and ${MAX_BODY_LIMIT_BYTES}.`,
    );
  }
  return value;
}

/**
 * Parses `COOKIE_SECURE` from env with fail-fast production enforcement.
 * Defaults to `true` when `NODE_ENV === "production"` and `false` otherwise.
 * Rejects `"false"` in production and any value other than `"true"` or `"false"`.
 */
export function parseCookieSecure(rawValue: string | undefined, nodeEnv: string): boolean {
  const trimmed = rawValue?.trim() ?? "";
  if (trimmed.length === 0) {
    return nodeEnv === "production";
  }

  const lower = trimmed.toLowerCase();
  if (lower === "true") {
    return true;
  }
  if (lower === "false") {
    if (nodeEnv === "production") {
      throw new Error(
        'COOKIE_SECURE="false" is forbidden in production environment (HTTPS is required for Secure cookies).',
      );
    }
    return false;
  }

  throw new Error('COOKIE_SECURE must be "true" or "false".');
}

const baseEnvSchema = z.object({
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  API_HOST: z.string().min(1).default("0.0.0.0"),
  NODE_ENV: z.string().default("development"),
  JWT_SECRET: z.string().optional(),
  DATABASE_URL: z.string().optional(),
  CORS_ORIGIN: z.string().optional(),
  TRUST_PROXY: z.string().optional(),
  BODY_LIMIT_BYTES: z.string().optional(),
  COOKIE_SECURE: z.string().optional(),
});

export interface ParsedServerEnv {
  API_PORT: number;
  API_HOST: string;
  NODE_ENV: string;
  JWT_SECRET: string;
  DATABASE_URL?: string;
  CORS_ORIGIN?: string;
  TRUST_PROXY: TrustProxyConfig;
  BODY_LIMIT_BYTES: number;
  COOKIE_SECURE: boolean;
}

/**
 * Validates runtime environment variables and fails fast when security-critical settings
 * (`JWT_SECRET`, `DATABASE_URL`, `CORS_ORIGIN`, `TRUST_PROXY`, `BODY_LIMIT_BYTES`, `COOKIE_SECURE`)
 * are missing or unsafe.
 */
export function parseServerEnv(rawEnv: NodeJS.ProcessEnv = process.env): ParsedServerEnv {
  // Step 1: Parse base scalar variables and bounded security controls (`TRUST_PROXY`, `BODY_LIMIT_BYTES`, `COOKIE_SECURE`).
  const base = baseEnvSchema.parse(rawEnv);
  const trustProxy = parseTrustProxy(base.TRUST_PROXY);
  const bodyLimitBytes = parseBodyLimitBytes(base.BODY_LIMIT_BYTES);
  const databaseUrl = parseDatabaseUrlEnv(base.DATABASE_URL, base.NODE_ENV);
  const corsOrigin = parseCorsOrigins(base.CORS_ORIGIN, base.NODE_ENV)?.normalized;
  const cookieSecure = parseCookieSecure(base.COOKIE_SECURE, base.NODE_ENV);

  // Step 2: Allow test-only JWT fallback when NODE_ENV === "test"; otherwise enforce >= 32 chars.
  if (base.NODE_ENV === "test") {
    const secret =
      base.JWT_SECRET && base.JWT_SECRET.length >= 32 ? base.JWT_SECRET : TEST_JWT_SECRET_FALLBACK;
    return {
      API_PORT: base.API_PORT,
      API_HOST: base.API_HOST,
      NODE_ENV: base.NODE_ENV,
      JWT_SECRET: secret,
      DATABASE_URL: databaseUrl,
      CORS_ORIGIN: corsOrigin,
      TRUST_PROXY: trustProxy,
      BODY_LIMIT_BYTES: bodyLimitBytes,
      COOKIE_SECURE: cookieSecure,
    };
  }

  const secretSchema = z
    .string({ required_error: "JWT_SECRET is required outside test environment." })
    .min(32, "JWT_SECRET must be at least 32 characters long.");

  const jwtSecret = secretSchema.parse(base.JWT_SECRET);
  return {
    API_PORT: base.API_PORT,
    API_HOST: base.API_HOST,
    NODE_ENV: base.NODE_ENV,
    JWT_SECRET: jwtSecret,
    DATABASE_URL: databaseUrl,
    CORS_ORIGIN: corsOrigin,
    TRUST_PROXY: trustProxy,
    BODY_LIMIT_BYTES: bodyLimitBytes,
    COOKIE_SECURE: cookieSecure,
  };
}
