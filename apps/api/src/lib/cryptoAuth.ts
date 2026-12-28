/**
 * Cryptographic Primitives for Staff Authentication & Timing-Safe Comparisons.
 *
 * Responsibility:
 * - Hashes and verifies staff passwords with Node `crypto.scrypt` + `crypto.timingSafeEqual`.
 * - Provides constant-time dummy password verification (`verifyDummyPassword`) to prevent
 *   email enumeration via login response latency.
 * - Provides SHA-256 + `crypto.timingSafeEqual` string equality (`safeEqualStrings`) for
 *   comparing table `session_pin` values without leaking length or throwing `RangeError`.
 * - Signs and verifies HS256 staff JWTs with mandatory `ver` (`users.token_version`) revocation claim.
 *
 * Flow:
 * - Login / password change -> `verifyPassword` (existing user) or `verifyDummyPassword` (unknown email) -> `signStaffJwt`.
 * - Authenticated request -> `verifyStaffJwt` -> DB active-user & `token_version` check in `staff.service.ts`.
 * - Guest PIN fallback -> `safeEqualStrings(inputPin, storedPin)`.
 *
 * Key Invariants / Edge Cases:
 * - `verifyDummyPassword` always runs a real `crypto.scrypt` derivation and always returns `false`.
 * - `safeEqualStrings` hashes both strings to fixed 32-byte SHA-256 digests before calling
 *   `crypto.timingSafeEqual`, so inputs of different lengths never throw or leak length timing.
 * - `verifyStaffJwt` strictly requires `ver` to be an integer >= 1 so legacy pre-SPEC-009 tokens
 *   without a version claim are rejected immediately (`null` -> `401 AUTH_REQUIRED`).
 */

import crypto from "node:crypto";
import { STAFF_JWT_TTL_SECONDS, USER_ROLES, type UserRole } from "@ordering-at-table/shared";

const SCRYPT_PREFIX = "scrypt";
const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_SALT_BYTES = 16;

// Fixed salt and expected digest used exclusively by `verifyDummyPassword` to mirror real scrypt cost.
const DUMMY_SCRYPT_SALT_HEX = "00112233445566778899aabbccddeeff";
const DUMMY_SCRYPT_EXPECTED_BUFFER = Buffer.alloc(SCRYPT_KEY_LENGTH, 0xa5);

export interface StaffJwtClaims {
  sub: string;
  storeId: string;
  role: UserRole;
  ver: number;
}

export interface StaffJwtPayload extends StaffJwtClaims {
  iat: number;
  exp: number;
}

function deriveScryptKey(password: string, saltHex: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, saltHex, SCRYPT_KEY_LENGTH, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(derivedKey);
    });
  });
}

/**
 * Hashes a staff password using Node `crypto.scrypt` with a random 16-byte salt.
 */
export async function hashPassword(password: string): Promise<string> {
  const saltHex = crypto.randomBytes(SCRYPT_SALT_BYTES).toString("hex");
  const derivedKey = await deriveScryptKey(password, saltHex);
  return `${SCRYPT_PREFIX}$${saltHex}$${derivedKey.toString("hex")}`;
}

/**
 * Verifies a plaintext password against a stored scrypt hash in constant time.
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  // Step 1: Parse and validate the `scrypt$<saltHex>$<hashHex>` storage format.
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== SCRYPT_PREFIX) {
    return false;
  }
  const saltHex = parts[1];
  const hashHex = parts[2];
  if (!saltHex || !hashHex || !/^[0-9a-f]+$/i.test(hashHex) || hashHex.length % 2 !== 0) {
    return false;
  }

  const expectedBuffer = Buffer.from(hashHex, "hex");
  if (expectedBuffer.length !== SCRYPT_KEY_LENGTH) {
    return false;
  }

  // Step 2: Derive the candidate key with the stored salt and compare in constant time.
  const derivedBuffer = await deriveScryptKey(password, saltHex);
  if (derivedBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(derivedBuffer, expectedBuffer);
}

/**
 * Executes a full `crypto.scrypt` derivation and constant-time comparison against a
 * fixed dummy buffer, always returning `false`. Called when a login email does not exist
 * so response latency matches an invalid-password check.
 */
export async function verifyDummyPassword(password: string): Promise<boolean> {
  const derivedBuffer = await deriveScryptKey(password, DUMMY_SCRYPT_SALT_HEX);
  crypto.timingSafeEqual(derivedBuffer, DUMMY_SCRYPT_EXPECTED_BUFFER);
  return false;
}

/**
 * Compares two secret strings (such as `session_pin`) in constant time by hashing both
 * inputs with SHA-256 into fixed 32-byte digests prior to `crypto.timingSafeEqual`.
 * Safely handles `null`, `undefined`, empty strings, and mismatched lengths.
 */
export function safeEqualStrings(
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  if (typeof left !== "string" || typeof right !== "string") {
    return false;
  }
  const leftDigest = crypto.createHash("sha256").update(left, "utf8").digest();
  const rightDigest = crypto.createHash("sha256").update(right, "utf8").digest();
  return crypto.timingSafeEqual(leftDigest, rightDigest);
}

function encodeBase64Url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function decodeBase64UrlJson(segment: string): unknown {
  const decoded = Buffer.from(segment, "base64url").toString("utf8");
  return JSON.parse(decoded);
}

function signHmacSha256(unsignedToken: string, secret: string): Buffer {
  return crypto.createHmac("sha256", secret).update(unsignedToken).digest();
}

/**
 * Signs an HS256 JWT for an authenticated staff user, embedding the user's current
 * `ver` (`users.token_version`) for instant server-side revocation.
 */
export function signStaffJwt(
  claims: StaffJwtClaims,
  secret: string,
  ttlSeconds = STAFF_JWT_TTL_SECONDS,
  nowSeconds = Math.floor(Date.now() / 1000),
): { token: string; expiresAt: string } {
  if (!Number.isInteger(claims.ver) || claims.ver < 1) {
    throw new Error("JWT claim 'ver' must be a positive integer.");
  }
  const iat = nowSeconds;
  const exp = iat + ttlSeconds;
  const headerSegment = encodeBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payloadSegment = encodeBase64Url(
    JSON.stringify({
      sub: claims.sub,
      storeId: claims.storeId,
      role: claims.role,
      ver: claims.ver,
      iat,
      exp,
    }),
  );
  const unsignedToken = `${headerSegment}.${payloadSegment}`;
  const signatureSegment = encodeBase64Url(signHmacSha256(unsignedToken, secret));

  return {
    token: `${unsignedToken}.${signatureSegment}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

function isUserRole(value: unknown): value is UserRole {
  return typeof value === "string" && (USER_ROLES as readonly string[]).includes(value);
}

/**
 * Verifies an HS256 JWT signature, header, claims, and expiration timestamp.
 */
export function verifyStaffJwt(
  token: string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): StaffJwtPayload | null {
  // Step 1: Split compact JWS into 3 non-empty segments and validate signature in constant time.
  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }
  const [headerSegment, payloadSegment, signatureSegment] = parts;
  if (!headerSegment || !payloadSegment || !signatureSegment) {
    return null;
  }

  let providedSig: Buffer;
  try {
    providedSig = Buffer.from(signatureSegment, "base64url");
  } catch {
    return null;
  }

  const expectedSig = signHmacSha256(`${headerSegment}.${payloadSegment}`, secret);
  if (
    providedSig.length !== expectedSig.length ||
    !crypto.timingSafeEqual(providedSig, expectedSig)
  ) {
    return null;
  }

  // Step 2: Decode header/payload JSON and strictly verify algorithm, types, and expiration.
  let header: unknown;
  let payload: unknown;
  try {
    header = decodeBase64UrlJson(headerSegment);
    payload = decodeBase64UrlJson(payloadSegment);
  } catch {
    return null;
  }

  if (
    typeof header !== "object" ||
    header === null ||
    (header as Record<string, unknown>).alg !== "HS256" ||
    (header as Record<string, unknown>).typ !== "JWT"
  ) {
    return null;
  }

  if (typeof payload !== "object" || payload === null) {
    return null;
  }

  const record = payload as Record<string, unknown>;
  if (
    typeof record.sub !== "string" ||
    record.sub.length === 0 ||
    typeof record.storeId !== "string" ||
    record.storeId.length === 0 ||
    !isUserRole(record.role) ||
    typeof record.ver !== "number" ||
    !Number.isInteger(record.ver) ||
    record.ver < 1 ||
    typeof record.iat !== "number" ||
    typeof record.exp !== "number" ||
    !Number.isFinite(record.iat) ||
    !Number.isFinite(record.exp)
  ) {
    return null;
  }

  if (nowSeconds >= record.exp) {
    return null;
  }

  return {
    sub: record.sub,
    storeId: record.storeId,
    role: record.role,
    ver: record.ver,
    iat: record.iat,
    exp: record.exp,
  };
}
