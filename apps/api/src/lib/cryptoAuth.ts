import crypto from "node:crypto";
import {
  STAFF_JWT_TTL_SECONDS,
  STAFF_LOGIN_RATE_LIMIT_MAX_FAILURES,
  STAFF_LOGIN_RATE_LIMIT_WINDOW_MS,
  USER_ROLES,
  type UserRole,
} from "@ordering-at-table/shared";

const SCRYPT_PREFIX = "scrypt";
const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_SALT_BYTES = 16;

export interface StaffJwtClaims {
  sub: string;
  storeId: string;
  role: UserRole;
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
 * Hashes a staff password using Node crypto.scrypt with a random 16-byte salt.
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

  const derivedBuffer = await deriveScryptKey(password, saltHex);
  if (derivedBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(derivedBuffer, expectedBuffer);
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
 * Signs an HS256 JWT for an authenticated staff user.
 */
export function signStaffJwt(
  claims: StaffJwtClaims,
  secret: string,
  ttlSeconds = STAFF_JWT_TTL_SECONDS,
  nowSeconds = Math.floor(Date.now() / 1000),
): { token: string; expiresAt: string } {
  const iat = nowSeconds;
  const exp = iat + ttlSeconds;
  const headerSegment = encodeBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payloadSegment = encodeBase64Url(
    JSON.stringify({
      sub: claims.sub,
      storeId: claims.storeId,
      role: claims.role,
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
    iat: record.iat,
    exp: record.exp,
  };
}

export type RateLimitCheckResult =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number };

/**
 * In-memory sliding-window rate limiter keyed by client IP + normalized email.
 */
export class LoginRateLimiter {
  private readonly maxFailures: number;
  private readonly windowMs: number;
  private readonly failuresByKey = new Map<string, number[]>();

  constructor(options?: { maxFailures?: number; windowMs?: number }) {
    this.maxFailures = options?.maxFailures ?? STAFF_LOGIN_RATE_LIMIT_MAX_FAILURES;
    this.windowMs = options?.windowMs ?? STAFF_LOGIN_RATE_LIMIT_WINDOW_MS;
  }

  static buildKey(ip: string, normalizedEmail: string): string {
    return `${ip}:${normalizedEmail}`;
  }

  private prune(key: string, nowMs: number): number[] {
    const existing = this.failuresByKey.get(key);
    if (!existing) {
      return [];
    }
    const cutoff = nowMs - this.windowMs;
    const active = existing.filter((timestamp) => timestamp > cutoff);
    if (active.length === 0) {
      this.failuresByKey.delete(key);
    } else if (active.length !== existing.length) {
      this.failuresByKey.set(key, active);
    }
    return active;
  }

  check(key: string, nowMs = Date.now()): RateLimitCheckResult {
    const active = this.prune(key, nowMs);
    if (active.length < this.maxFailures) {
      return { allowed: true };
    }
    const oldest = active[0] ?? nowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + this.windowMs - nowMs) / 1000));
    return { allowed: false, retryAfterSeconds };
  }

  recordFailure(key: string, nowMs = Date.now()): void {
    const active = this.prune(key, nowMs);
    active.push(nowMs);
    this.failuresByKey.set(key, active);
  }

  reset(key: string): void {
    this.failuresByKey.delete(key);
  }
}
