import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  LoginRateLimiter,
  hashPassword,
  signStaffJwt,
  verifyPassword,
  verifyStaffJwt,
} from "./cryptoAuth.js";
import { loadLocalEnvFile, parseServerEnv } from "./serverEnv.js";

const SECRET = "super-secret-jwt-key-minimum-32-chars";

describe("cryptoAuth", () => {
  it("hashes and verifies passwords with scrypt and rejects malformed hashes", async () => {
    const hash = await hashPassword("StaffPass123!");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("StaffPass123!", hash)).toBe(true);
    expect(await verifyPassword("WrongPass!", hash)).toBe(false);
    expect(await verifyPassword("StaffPass123!", "invalid-hash")).toBe(false);
    expect(await verifyPassword("StaffPass123!", "scrypt$abc$deadbeef")).toBe(false);
  });

  it("signs and verifies HS256 JWTs and rejects tampered or expired tokens", () => {
    const now = 1_700_000_000;
    const { token, expiresAt } = signStaffJwt(
      {
        sub: "user-1",
        storeId: "store-1",
        role: "STAFF",
      },
      SECRET,
      43_200,
      now,
    );

    expect(expiresAt).toBe(new Date((now + 43_200) * 1000).toISOString());

    const verified = verifyStaffJwt(token, SECRET, now + 100);
    expect(verified).toEqual({
      sub: "user-1",
      storeId: "store-1",
      role: "STAFF",
      iat: now,
      exp: now + 43_200,
    });

    // Expired
    expect(verifyStaffJwt(token, SECRET, now + 43_200)).toBeNull();

    // Tampered payload
    const [header, payload, sig] = token.split(".");
    const tamperedPayload = Buffer.from(
      JSON.stringify({
        sub: "user-1",
        storeId: "store-2",
        role: "ADMIN",
        iat: now,
        exp: now + 999,
      }),
    ).toString("base64url");
    expect(verifyStaffJwt(`${header}.${tamperedPayload}.${sig}`, SECRET, now + 10)).toBeNull();

    // Wrong secret
    expect(verifyStaffJwt(token, "another-secret-key-minimum-32-chars", now + 10)).toBeNull();
  });

  it("enforces sliding window rate limit and resets on success", () => {
    const limiter = new LoginRateLimiter({ maxFailures: 5, windowMs: 60_000 });
    const key = LoginRateLimiter.buildKey("127.0.0.1", "staff@bepnha.local");
    const t0 = 1_000_000;

    for (let i = 0; i < 5; i += 1) {
      expect(limiter.check(key, t0 + i * 1000)).toEqual({ allowed: true });
      limiter.recordFailure(key, t0 + i * 1000);
    }

    const blocked = limiter.check(key, t0 + 5_000);
    expect(blocked.allowed).toBe(false);
    if (!blocked.allowed) {
      expect(blocked.retryAfterSeconds).toBe(55);
    }

    // After window passes, allowed again
    expect(limiter.check(key, t0 + 60_001)).toEqual({ allowed: true });

    // Reset clears failures
    limiter.recordFailure(key, t0 + 61_000);
    limiter.reset(key);
    expect(limiter.check(key, t0 + 61_001)).toEqual({ allowed: true });
  });
});

describe("parseServerEnv", () => {
  it("fails fast outside test when JWT_SECRET is missing or shorter than 32 chars", () => {
    expect(() => parseServerEnv({ NODE_ENV: "production" })).toThrow();
    expect(() =>
      parseServerEnv({ NODE_ENV: "development", JWT_SECRET: "too-short-secret" }),
    ).toThrow();

    const ok = parseServerEnv({
      NODE_ENV: "production",
      JWT_SECRET: SECRET,
    });
    expect(ok.JWT_SECRET).toBe(SECRET);
  });

  it("provides a test fallback when NODE_ENV=test", () => {
    const env = parseServerEnv({ NODE_ENV: "test" });
    expect(env.JWT_SECRET.length).toBeGreaterThanOrEqual(32);
  });

  it("loads missing variables from local .env without overwriting existing process.env", () => {
    const dir = mkdtempSync(join(tmpdir(), "oat-env-"));
    const envFile = join(dir, ".env");
    writeFileSync(
      envFile,
      "OAT_TEST_FROM_FILE=loaded-secret\nOAT_TEST_EXISTING=from-file\n",
      "utf8",
    );
    const prevFromFile = process.env.OAT_TEST_FROM_FILE;
    const prevExisting = process.env.OAT_TEST_EXISTING;
    Reflect.deleteProperty(process.env, "OAT_TEST_FROM_FILE");
    process.env.OAT_TEST_EXISTING = "already-set";

    try {
      const loaded = loadLocalEnvFile([join(dir, "missing.env"), envFile]);
      expect(loaded).toBe(envFile);
      expect(process.env.OAT_TEST_FROM_FILE).toBe("loaded-secret");
      expect(process.env.OAT_TEST_EXISTING).toBe("already-set");
    } finally {
      if (prevFromFile === undefined) {
        Reflect.deleteProperty(process.env, "OAT_TEST_FROM_FILE");
      } else {
        process.env.OAT_TEST_FROM_FILE = prevFromFile;
      }
      if (prevExisting === undefined) {
        Reflect.deleteProperty(process.env, "OAT_TEST_EXISTING");
      } else {
        process.env.OAT_TEST_EXISTING = prevExisting;
      }
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
