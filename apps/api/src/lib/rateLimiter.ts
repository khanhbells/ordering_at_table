/**
 * Bounded In-Memory Rate Limiters for Staff Login and Public Guest Endpoints.
 *
 * Responsibility:
 * - Implements memory-bounded sliding-window rate limiting (`SlidingWindowRateLimiter`) with
 *   expired-key sweeping and LRU eviction so an attacker sending random IPs/tokens/emails
 *   cannot exhaust Node.js heap memory.
 * - Composes 2-tier protection for staff authentication (`LoginRateLimiter`) and 5-route
 *   anti-abuse protection for `/api/public/*` (`PublicGuestRateLimiter`).
 *
 * Flow:
 * - Incoming request -> normalize bounded key segments -> check IP tier first -> check scoped tier
 *   -> record timestamps only when all required tiers allow -> return `{ allowed }` or `retryAfterSeconds`.
 *
 * Key Invariants / Edge Cases:
 * - `SlidingWindowRateLimiter.size` never exceeds `maxEntries` (default `10_000`).
 * - Key segments are capped at 64 chars and joined with ASCII Unit Separator (`\u001f`) so IPv6
 *   addresses containing `:` never collide with composite keys.
 * - `qrToken` is base64url case-sensitive; `ip`, `email`, and `sessionId` are case-folded.
 * - `LoginRateLimiter.resetPair` resets ONLY `(ip, normalizedEmail)` and NEVER resets `ip`,
 *   preventing an attacker with one valid account from wiping their IP-wide spraying counter.
 * - `consumeDualRateLimit` checks IP before scoped so blocked IPs cannot insert junk scoped keys,
 *   and records into both tiers only when both allow so a blocked table does not burn shared NAT IP quota.
 */

import crypto from "node:crypto";
import {
  PUBLIC_ACTION_RATE_LIMIT_PER_IP,
  PUBLIC_ACTION_RATE_LIMIT_PER_SESSION,
  PUBLIC_MENU_RATE_LIMIT_PER_IP,
  PUBLIC_MENU_RATE_LIMIT_PER_IP_TOKEN,
  PUBLIC_RATE_LIMIT_WINDOW_MS,
  PUBLIC_SESSION_OPEN_RATE_LIMIT_PER_IP,
  STAFF_LOGIN_IP_RATE_LIMIT_MAX_FAILURES,
  STAFF_LOGIN_RATE_LIMIT_MAX_FAILURES,
  STAFF_LOGIN_RATE_LIMIT_WINDOW_MS,
} from "@ordering-at-table/shared";

export const DEFAULT_RATE_LIMITER_MAX_ENTRIES = 10_000;
export const MAX_RATE_LIMIT_KEY_SEGMENT_LENGTH = 64;
const RATE_LIMIT_KEY_SEPARATOR = "\u001f";

export type RateLimitCheckResult =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number };

export interface SlidingWindowRateLimiterOptions {
  maxRequests: number;
  windowMs: number;
  maxEntries?: number;
  sweepCooldownMs?: number;
}

/**
 * Normalizes a single rate-limit key segment (trims whitespace, optionally lowercases,
 * strips control separators, and truncates to `MAX_RATE_LIMIT_KEY_SEGMENT_LENGTH`)
 * to prevent oversized key strings from bloating in-memory maps.
 */
export function normalizeRateLimitSegment(
  raw: string,
  options?: { caseSensitive?: boolean },
): string {
  const trimmed = raw.trim();
  const cased = options?.caseSensitive ? trimmed : trimmed.toLowerCase();
  const sanitized = cased.replaceAll(RATE_LIMIT_KEY_SEPARATOR, "_");
  return sanitized.slice(0, MAX_RATE_LIMIT_KEY_SEGMENT_LENGTH);
}

/**
 * Memory-bounded sliding-window rate limiter backed by a JavaScript `Map`.
 * Uses `Map` insertion order as an LRU queue: expired keys are swept first when
 * capacity is reached, then the oldest active key is evicted if still at `maxEntries`.
 */
export class SlidingWindowRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly maxEntries: number;
  private readonly sweepCooldownMs: number;
  private lastSweepAtMs = Number.NEGATIVE_INFINITY;
  private readonly entriesByKey = new Map<string, number[]>();

  constructor(options: SlidingWindowRateLimiterOptions) {
    this.maxRequests = Math.max(1, options.maxRequests);
    this.windowMs = Math.max(1, options.windowMs);
    this.maxEntries = Math.max(1, options.maxEntries ?? DEFAULT_RATE_LIMITER_MAX_ENTRIES);
    this.sweepCooldownMs = Math.max(
      1,
      options.sweepCooldownMs ?? Math.min(15_000, Math.max(1, Math.floor(this.windowMs / 4))),
    );
  }

  get size(): number {
    return this.entriesByKey.size;
  }

  /**
   * Filters timestamps strictly inside `(nowMs - windowMs, +inf)` for a single key.
   * Scanning all stored timestamps (instead of assuming monotonic insertion) keeps the
   * limiter resilient to minor NTP/test clock adjustments.
   */
  private pruneKey(key: string, nowMs: number): number[] {
    const existing = this.entriesByKey.get(key);
    if (!existing) {
      return [];
    }
    const cutoff = nowMs - this.windowMs;
    const active = existing.filter((timestamp) => timestamp > cutoff);
    if (active.length === 0) {
      this.entriesByKey.delete(key);
    } else if (active.length !== existing.length) {
      this.entriesByKey.set(key, active);
    }
    return active;
  }

  /**
   * Scans all tracked keys and deletes any whose timestamps have fully expired.
   */
  sweepExpired(nowMs = Date.now()): void {
    this.lastSweepAtMs = nowMs;
    const cutoff = nowMs - this.windowMs;
    for (const [key, timestamps] of this.entriesByKey) {
      const active = timestamps.filter((timestamp) => timestamp > cutoff);
      if (active.length === 0) {
        this.entriesByKey.delete(key);
      } else if (active.length !== timestamps.length) {
        this.entriesByKey.set(key, active);
      }
    }
  }

  /**
   * Guarantees inserting `key` will never exceed `maxEntries` by sweeping expired keys at most
   * once per `sweepCooldownMs` (preventing O(N) CPU DoS under sustained key floods) and
   * falling back to O(1) LRU eviction of the oldest entry when still at capacity.
   */
  private ensureCapacityForKey(key: string, nowMs: number): void {
    if (this.entriesByKey.has(key) || this.entriesByKey.size < this.maxEntries) {
      return;
    }

    // Step 1: Reclaim expired entries only if the sweep cooldown has elapsed.
    if (nowMs - this.lastSweepAtMs >= this.sweepCooldownMs) {
      this.sweepExpired(nowMs);
    }

    // Step 2: If still at capacity under distributed flood, evict oldest active keys in O(1) LRU order.
    while (this.entriesByKey.size >= this.maxEntries) {
      const oldestKey = this.entriesByKey.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.entriesByKey.delete(oldestKey);
    }
  }

  /**
   * Evaluates whether `key` is currently below `maxRequests` without mutating counters.
   */
  check(key: string, nowMs = Date.now()): RateLimitCheckResult {
    const active = this.pruneKey(key, nowMs);
    if (active.length < this.maxRequests) {
      return { allowed: true };
    }
    const oldest = Math.min(...active);
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + this.windowMs - nowMs) / 1000));
    return { allowed: false, retryAfterSeconds };
  }

  /**
   * Records a hit for `key` at `nowMs` and refreshes its LRU recency in the backing `Map`.
   */
  record(key: string, nowMs = Date.now()): void {
    // Step 1: Prune stale timestamps for this key and enforce map capacity bounds.
    const active = this.pruneKey(key, nowMs);
    this.ensureCapacityForKey(key, nowMs);

    // Step 2: Append timestamp and re-insert key so Map insertion order reflects most recent write.
    active.push(nowMs);
    this.entriesByKey.delete(key);
    this.entriesByKey.set(key, active);
  }

  /**
   * Atomically checks and records a single hit if allowed.
   */
  consume(key: string, nowMs = Date.now()): RateLimitCheckResult {
    const result = this.check(key, nowMs);
    if (!result.allowed) {
      return result;
    }
    this.record(key, nowMs);
    return { allowed: true };
  }

  /**
   * Removes tracked history for `key`.
   */
  reset(key: string): void {
    this.entriesByKey.delete(key);
  }
}

/**
 * Evaluates a 2-tier (IP + scoped) rate limit safely:
 * 1. Checks IP tier first so an already-throttled IP cannot pump random scoped keys into memory.
 * 2. Checks scoped tier second.
 * 3. Records into both limiters only when BOTH tiers allow the request.
 */
export function consumeDualRateLimit(
  ipLimiter: SlidingWindowRateLimiter,
  ipKey: string,
  scopedLimiter: SlidingWindowRateLimiter,
  scopedKey: string,
  nowMs = Date.now(),
): RateLimitCheckResult {
  // Step 1: Gate on IP tier first to block junk-key flooding of the scoped map.
  const ipCheck = ipLimiter.check(ipKey, nowMs);
  if (!ipCheck.allowed) {
    return ipCheck;
  }

  // Step 2: Gate on scoped tier without burning shared NAT IP quota when the table/session is throttled.
  const scopedCheck = scopedLimiter.check(scopedKey, nowMs);
  if (!scopedCheck.allowed) {
    return scopedCheck;
  }

  // Step 3: Commit hits to both tiers now that the request is accepted.
  ipLimiter.record(ipKey, nowMs);
  scopedLimiter.record(scopedKey, nowMs);
  return { allowed: true };
}

export interface LoginRateLimiterOptions {
  maxFailures?: number;
  maxIpFailures?: number;
  windowMs?: number;
  maxEntries?: number;
}

/**
 * Two-tier bounded rate limiter for `POST /api/staff/auth/login`:
 * - Tier 1: `(ip, normalizedEmail)` caps targeted brute-force (`5` failures / 60s).
 * - Tier 2: `ip` caps password spraying across many accounts (`20` failures / 60s).
 */
export class LoginRateLimiter {
  private readonly pairLimiter: SlidingWindowRateLimiter;
  private readonly ipLimiter: SlidingWindowRateLimiter;

  constructor(options?: LoginRateLimiterOptions) {
    const windowMs = options?.windowMs ?? STAFF_LOGIN_RATE_LIMIT_WINDOW_MS;
    const maxEntries = options?.maxEntries ?? DEFAULT_RATE_LIMITER_MAX_ENTRIES;
    this.pairLimiter = new SlidingWindowRateLimiter({
      maxRequests: options?.maxFailures ?? STAFF_LOGIN_RATE_LIMIT_MAX_FAILURES,
      windowMs,
      maxEntries,
    });
    this.ipLimiter = new SlidingWindowRateLimiter({
      maxRequests: options?.maxIpFailures ?? STAFF_LOGIN_IP_RATE_LIMIT_MAX_FAILURES,
      windowMs,
      maxEntries,
    });
  }

  static buildPairKey(ip: string, normalizedEmail: string): string {
    // Hash normalized email with SHA-256 (fixed 64 hex chars) so emails up to 255 chars never collide on a 64-char prefix.
    const emailDigest = crypto
      .createHash("sha256")
      .update(normalizedEmail.trim().toLowerCase(), "utf8")
      .digest("hex");
    return `${normalizeRateLimitSegment(ip)}${RATE_LIMIT_KEY_SEPARATOR}${emailDigest}`;
  }

  static buildIpKey(ip: string): string {
    return normalizeRateLimitSegment(ip);
  }

  get pairSize(): number {
    return this.pairLimiter.size;
  }

  get ipSize(): number {
    return this.ipLimiter.size;
  }

  /**
   * Checks both `(ip, normalizedEmail)` and `ip` tiers; if either is blocked,
   * returns the stricter `retryAfterSeconds`.
   */
  checkLogin(ip: string, normalizedEmail: string, nowMs = Date.now()): RateLimitCheckResult {
    const ipCheck = this.ipLimiter.check(LoginRateLimiter.buildIpKey(ip), nowMs);
    const pairCheck = this.pairLimiter.check(
      LoginRateLimiter.buildPairKey(ip, normalizedEmail),
      nowMs,
    );

    if (!ipCheck.allowed && !pairCheck.allowed) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(ipCheck.retryAfterSeconds, pairCheck.retryAfterSeconds),
      };
    }
    if (!ipCheck.allowed) {
      return ipCheck;
    }
    if (!pairCheck.allowed) {
      return pairCheck;
    }
    return { allowed: true };
  }

  /**
   * Records a failed login attempt against both `(ip, normalizedEmail)` and `ip`.
   */
  recordLoginFailure(ip: string, normalizedEmail: string, nowMs = Date.now()): void {
    this.pairLimiter.record(LoginRateLimiter.buildPairKey(ip, normalizedEmail), nowMs);
    this.ipLimiter.record(LoginRateLimiter.buildIpKey(ip), nowMs);
  }

  /**
   * Clears the `(ip, normalizedEmail)` counter after a successful login while
   * intentionally preserving the `ip` spraying counter.
   */
  resetPair(ip: string, normalizedEmail: string): void {
    this.pairLimiter.reset(LoginRateLimiter.buildPairKey(ip, normalizedEmail));
  }
}

export interface PublicGuestRateLimiterOptions {
  windowMs?: number;
  maxEntries?: number;
  sessionOpenPerIp?: number;
  menuPerIpToken?: number;
  menuPerIp?: number;
  actionPerSession?: number;
  actionPerIp?: number;
}

/**
 * Anti-abuse rate limiter covering all 5 `/api/public/*` guest endpoints with
 * NAT-friendly per-IP caps and independent per-route buckets for write actions.
 */
export class PublicGuestRateLimiter {
  private readonly sessionOpenIpLimiter: SlidingWindowRateLimiter;
  private readonly menuIpLimiter: SlidingWindowRateLimiter;
  private readonly menuIpTokenLimiter: SlidingWindowRateLimiter;
  private readonly orderIpLimiter: SlidingWindowRateLimiter;
  private readonly orderSessionLimiter: SlidingWindowRateLimiter;
  private readonly callStaffIpLimiter: SlidingWindowRateLimiter;
  private readonly callStaffSessionLimiter: SlidingWindowRateLimiter;
  private readonly requestBillIpLimiter: SlidingWindowRateLimiter;
  private readonly requestBillSessionLimiter: SlidingWindowRateLimiter;

  constructor(options?: PublicGuestRateLimiterOptions) {
    const windowMs = options?.windowMs ?? PUBLIC_RATE_LIMIT_WINDOW_MS;
    const maxEntries = options?.maxEntries ?? DEFAULT_RATE_LIMITER_MAX_ENTRIES;
    const actionPerIp = options?.actionPerIp ?? PUBLIC_ACTION_RATE_LIMIT_PER_IP;
    const actionPerSession = options?.actionPerSession ?? PUBLIC_ACTION_RATE_LIMIT_PER_SESSION;

    this.sessionOpenIpLimiter = new SlidingWindowRateLimiter({
      maxRequests: options?.sessionOpenPerIp ?? PUBLIC_SESSION_OPEN_RATE_LIMIT_PER_IP,
      windowMs,
      maxEntries,
    });
    this.menuIpLimiter = new SlidingWindowRateLimiter({
      maxRequests: options?.menuPerIp ?? PUBLIC_MENU_RATE_LIMIT_PER_IP,
      windowMs,
      maxEntries,
    });
    this.menuIpTokenLimiter = new SlidingWindowRateLimiter({
      maxRequests: options?.menuPerIpToken ?? PUBLIC_MENU_RATE_LIMIT_PER_IP_TOKEN,
      windowMs,
      maxEntries,
    });
    this.orderIpLimiter = new SlidingWindowRateLimiter({
      maxRequests: actionPerIp,
      windowMs,
      maxEntries,
    });
    this.orderSessionLimiter = new SlidingWindowRateLimiter({
      maxRequests: actionPerSession,
      windowMs,
      maxEntries,
    });
    this.callStaffIpLimiter = new SlidingWindowRateLimiter({
      maxRequests: actionPerIp,
      windowMs,
      maxEntries,
    });
    this.callStaffSessionLimiter = new SlidingWindowRateLimiter({
      maxRequests: actionPerSession,
      windowMs,
      maxEntries,
    });
    this.requestBillIpLimiter = new SlidingWindowRateLimiter({
      maxRequests: actionPerIp,
      windowMs,
      maxEntries,
    });
    this.requestBillSessionLimiter = new SlidingWindowRateLimiter({
      maxRequests: actionPerSession,
      windowMs,
      maxEntries,
    });
  }

  get menuScopedSize(): number {
    return this.menuIpTokenLimiter.size;
  }

  get orderScopedSize(): number {
    return this.orderSessionLimiter.size;
  }

  checkOpenSession(ip: string, nowMs = Date.now()): RateLimitCheckResult {
    return this.sessionOpenIpLimiter.consume(normalizeRateLimitSegment(ip), nowMs);
  }

  checkGetMenu(ip: string, qrToken: string, nowMs = Date.now()): RateLimitCheckResult {
    const ipKey = normalizeRateLimitSegment(ip);
    // Preserve case sensitivity for base64url qr_token while capping length.
    const tokenKey = `${ipKey}${RATE_LIMIT_KEY_SEPARATOR}${normalizeRateLimitSegment(qrToken, { caseSensitive: true })}`;
    return consumeDualRateLimit(
      this.menuIpLimiter,
      ipKey,
      this.menuIpTokenLimiter,
      tokenKey,
      nowMs,
    );
  }

  checkSubmitOrder(ip: string, sessionId: string, nowMs = Date.now()): RateLimitCheckResult {
    return consumeDualRateLimit(
      this.orderIpLimiter,
      normalizeRateLimitSegment(ip),
      this.orderSessionLimiter,
      normalizeRateLimitSegment(sessionId),
      nowMs,
    );
  }

  checkCallStaff(ip: string, sessionId: string, nowMs = Date.now()): RateLimitCheckResult {
    return consumeDualRateLimit(
      this.callStaffIpLimiter,
      normalizeRateLimitSegment(ip),
      this.callStaffSessionLimiter,
      normalizeRateLimitSegment(sessionId),
      nowMs,
    );
  }

  checkRequestBill(ip: string, sessionId: string, nowMs = Date.now()): RateLimitCheckResult {
    return consumeDualRateLimit(
      this.requestBillIpLimiter,
      normalizeRateLimitSegment(ip),
      this.requestBillSessionLimiter,
      normalizeRateLimitSegment(sessionId),
      nowMs,
    );
  }
}
