import { describe, expect, it, vi } from "vitest";
import {
  LoginRateLimiter,
  MAX_RATE_LIMIT_KEY_SEGMENT_LENGTH,
  PublicGuestRateLimiter,
  SlidingWindowRateLimiter,
  normalizeRateLimitSegment,
} from "./rateLimiter.js";

describe("SlidingWindowRateLimiter (AC-1)", () => {
  it("enforces maxRequests within windowMs and returns retryAfterSeconds >= 1", () => {
    const limiter = new SlidingWindowRateLimiter({
      maxRequests: 3,
      windowMs: 60_000,
      maxEntries: 100,
    });
    const t0 = 1_000_000;

    expect(limiter.consume("ip-1", t0)).toEqual({ allowed: true });
    expect(limiter.consume("ip-1", t0 + 1_000)).toEqual({ allowed: true });
    expect(limiter.consume("ip-1", t0 + 2_000)).toEqual({ allowed: true });

    const blocked = limiter.consume("ip-1", t0 + 5_000);
    expect(blocked.allowed).toBe(false);
    if (!blocked.allowed) {
      expect(blocked.retryAfterSeconds).toBe(55);
    }

    // Allowed again once earliest hit falls out of the sliding window.
    expect(limiter.consume("ip-1", t0 + 60_001)).toEqual({ allowed: true });
  });

  it("bounds memory to maxEntries by sweeping expired keys before evicting LRU active keys", () => {
    const limiter = new SlidingWindowRateLimiter({
      maxRequests: 2,
      windowMs: 60_000,
      maxEntries: 3,
    });
    const t0 = 2_000_000;

    // Fill all 3 slots.
    limiter.record("expired-key", t0);
    limiter.record("active-a", t0 + 30_000);
    limiter.record("active-b", t0 + 35_000);
    expect(limiter.size).toBe(3);

    // At t0 + 65_000, `expired-key` is expired while `active-a` and `active-b` remain active.
    // Sweeping reclaims `expired-key` without evicting active keys.
    limiter.record("active-c", t0 + 65_000);
    expect(limiter.size).toBe(3);
    expect(limiter.consume("active-a", t0 + 65_001)).toEqual({ allowed: true });
    // `active-a` now has 2 hits in window (maxRequests=2), proving it was NOT evicted.
    expect(limiter.check("active-a", t0 + 65_002).allowed).toBe(false);

    // Touching `active-a` above refreshed its LRU position; `active-b` is now oldest active key.
    limiter.record("active-d", t0 + 65_005);
    expect(limiter.size).toBe(3);
    // `active-b` was evicted, so its counter restarted; `active-a` was preserved.
    expect(limiter.check("active-a", t0 + 65_006).allowed).toBe(false);
    expect(limiter.check("active-b", t0 + 65_006).allowed).toBe(true);
  });

  it("handles slight non-monotonic clock skew safely without crashing", () => {
    const limiter = new SlidingWindowRateLimiter({
      maxRequests: 2,
      windowMs: 60_000,
      maxEntries: 10,
    });
    const t0 = 5_000_000;
    limiter.record("skew-key", t0 + 1_000);
    limiter.record("skew-key", t0);

    const blocked = limiter.check("skew-key", t0 + 500);
    expect(blocked.allowed).toBe(false);
    if (!blocked.allowed) {
      expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    }
  });

  it("normalizes segments with length cap and IPv6-safe composite keys", () => {
    const longSegment = "A".repeat(120);
    expect(normalizeRateLimitSegment(longSegment).length).toBe(MAX_RATE_LIMIT_KEY_SEGMENT_LENGTH);
    expect(normalizeRateLimitSegment("  AbC123  ", { caseSensitive: true })).toBe("AbC123");
    expect(normalizeRateLimitSegment("  AbC123  ")).toBe("abc123");

    const ipv6Key1 = LoginRateLimiter.buildPairKey("2001:db8::1", "a@b.local");
    const ipv6Key2 = LoginRateLimiter.buildPairKey("2001:db8::1:a", "b.local");
    expect(ipv6Key1).not.toBe(ipv6Key2);

    // Emails longer than 64 chars sharing the same 64-char prefix must NOT collide ([m4]).
    const prefix = "a".repeat(64);
    const longEmail1 = `${prefix}1@bepnha.local`;
    const longEmail2 = `${prefix}2@bepnha.local`;
    expect(LoginRateLimiter.buildPairKey("10.0.0.1", longEmail1)).not.toBe(
      LoginRateLimiter.buildPairKey("10.0.0.1", longEmail2),
    );
  });

  it("throttles sweepExpired with cooldown to prevent O(N) CPU DoS under sustained key floods ([M2])", () => {
    const limiter = new SlidingWindowRateLimiter({
      maxRequests: 2,
      windowMs: 60_000,
      maxEntries: 3,
      sweepCooldownMs: 10_000,
    });
    const sweepSpy = vi.spyOn(limiter, "sweepExpired");
    const t0 = 6_000_000;

    // Fill initial capacity.
    limiter.record("k1", t0);
    limiter.record("k2", t0 + 1);
    limiter.record("k3", t0 + 2);
    expect(sweepSpy).toHaveBeenCalledTimes(0);

    // Flood 20 new distinct keys within the 10s cooldown -> sweepExpired runs ONCE, rest evict in O(1).
    for (let i = 0; i < 20; i += 1) {
      limiter.record(`flood-${i}`, t0 + 100 + i);
      expect(limiter.size).toBeLessThanOrEqual(3);
    }
    expect(sweepSpy).toHaveBeenCalledTimes(1);

    // After cooldown elapses, the next insert triggers sweepExpired again.
    limiter.record("after-cooldown", t0 + 10_500);
    expect(sweepSpy).toHaveBeenCalledTimes(2);
    expect(limiter.size).toBeLessThanOrEqual(3);
  });
});

describe("LoginRateLimiter 2-tier protection (AC-2)", () => {
  it("blocks after 5 failures per (ip, email), blocks after 20 per ip, and resetPair preserves ip counter", () => {
    const limiter = new LoginRateLimiter({
      maxFailures: 5,
      maxIpFailures: 20,
      windowMs: 60_000,
      maxEntries: 100,
    });
    const t0 = 3_000_000;

    // 5 failures for one (ip, email) pair -> blocked on 6th check.
    for (let i = 0; i < 5; i += 1) {
      expect(limiter.checkLogin("10.0.0.1", "staff@bepnha.local", t0 + i * 100)).toEqual({
        allowed: true,
      });
      limiter.recordLoginFailure("10.0.0.1", "staff@bepnha.local", t0 + i * 100);
    }
    const pairBlocked = limiter.checkLogin("10.0.0.1", "staff@bepnha.local", t0 + 1_000);
    expect(pairBlocked.allowed).toBe(false);

    // Spraying 15 more failures across distinct accounts on the same IP brings IP total to 20.
    for (let i = 0; i < 15; i += 1) {
      const email = `spray-${i}@bepnha.local`;
      expect(limiter.checkLogin("10.0.0.1", email, t0 + 2_000 + i * 10)).toEqual({
        allowed: true,
      });
      limiter.recordLoginFailure("10.0.0.1", email, t0 + 2_000 + i * 10);
    }

    // 21st attempt from same IP on a brand new email is blocked by the IP tier.
    const ipBlocked = limiter.checkLogin("10.0.0.1", "brand-new@bepnha.local", t0 + 3_000);
    expect(ipBlocked.allowed).toBe(false);

    // Resetting a single pair MUST NOT reset the IP-wide spraying counter.
    limiter.resetPair("10.0.0.1", "staff@bepnha.local");
    expect(limiter.checkLogin("10.0.0.1", "staff@bepnha.local", t0 + 3_100).allowed).toBe(false);

    // A different IP remains unaffected.
    expect(limiter.checkLogin("10.0.0.2", "staff@bepnha.local", t0 + 3_100)).toEqual({
      allowed: true,
    });
  });
});

describe("PublicGuestRateLimiter dual-tier & anti-flood guarantees (AC-3)", () => {
  it("checks IP before scoped tier so a throttled IP cannot insert junk scoped keys", () => {
    const limiter = new PublicGuestRateLimiter({
      menuPerIp: 2,
      menuPerIpToken: 10,
      windowMs: 60_000,
    });
    const t0 = 4_000_000;

    expect(limiter.checkGetMenu("203.0.113.5", "TokenA", t0)).toEqual({ allowed: true });
    expect(limiter.checkGetMenu("203.0.113.5", "TokenB", t0 + 100)).toEqual({ allowed: true });
    expect(limiter.menuScopedSize).toBe(2);

    // Next 50 requests with random qrTokens are blocked by IP tier and must NOT grow scoped map.
    for (let i = 0; i < 50; i += 1) {
      const res = limiter.checkGetMenu("203.0.113.5", `RandomJunkToken-${i}`, t0 + 200 + i);
      expect(res.allowed).toBe(false);
    }
    expect(limiter.menuScopedSize).toBe(2);
  });

  it("treats qrToken as case-sensitive and keeps write action buckets independent", () => {
    const limiter = new PublicGuestRateLimiter({
      menuPerIpToken: 1,
      menuPerIp: 10,
      actionPerSession: 1,
      actionPerIp: 10,
      windowMs: 60_000,
    });
    const t0 = 5_000_000;

    // Distinct casing on base64url qr_token maps to separate buckets.
    expect(limiter.checkGetMenu("198.51.100.1", "AbCdEf", t0)).toEqual({ allowed: true });
    expect(limiter.checkGetMenu("198.51.100.1", "AbCdEf", t0 + 10).allowed).toBe(false);
    expect(limiter.checkGetMenu("198.51.100.1", "abcdef", t0 + 20)).toEqual({ allowed: true });

    // Exhausting `orders` does not block `call-staff` or `request-bill` for the same session.
    const sessionId = "90000000-0000-4000-8000-000000000001";
    expect(limiter.checkSubmitOrder("198.51.100.1", sessionId, t0)).toEqual({ allowed: true });
    expect(limiter.checkSubmitOrder("198.51.100.1", sessionId, t0 + 10).allowed).toBe(false);
    expect(limiter.checkCallStaff("198.51.100.1", sessionId, t0 + 20)).toEqual({ allowed: true });
    expect(limiter.checkRequestBill("198.51.100.1", sessionId, t0 + 30)).toEqual({ allowed: true });
  });
});
