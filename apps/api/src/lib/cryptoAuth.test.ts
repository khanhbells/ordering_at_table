import crypto from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createDatabaseClient } from "../db/client.js";
import {
  hashPassword,
  safeEqualStrings,
  signStaffJwt,
  verifyDummyPassword,
  verifyPassword,
  verifyStaffJwt,
} from "./cryptoAuth.js";
import {
  DEFAULT_BODY_LIMIT_BYTES,
  loadLocalEnvFile,
  parseCookieSecure,
  parseServerEnv,
  parseTrustProxy,
} from "./serverEnv.js";

const SECRET = "super-secret-jwt-key-minimum-32-chars";
const PROD_DB_URL = "postgresql://oat_prod:secret@db.internal:5432/ordering_at_table";
const PROD_CORS = "https://order.bepnha.vn,https://staff.bepnha.vn";

describe("cryptoAuth (AC-5)", () => {
  it("hashes and verifies passwords with scrypt and rejects malformed hashes", async () => {
    const hash = await hashPassword("StaffPass123!");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("StaffPass123!", hash)).toBe(true);
    expect(await verifyPassword("WrongPass!", hash)).toBe(false);
    expect(await verifyPassword("StaffPass123!", "invalid-hash")).toBe(false);
    expect(await verifyPassword("StaffPass123!", "scrypt$abc$deadbeef")).toBe(false);
  });

  it("executes real crypto.scrypt in verifyDummyPassword and always returns false", async () => {
    const scryptSpy = vi.spyOn(crypto, "scrypt");
    try {
      const result = await verifyDummyPassword("AnyPassword123!");
      expect(result).toBe(false);
      expect(scryptSpy).toHaveBeenCalledTimes(1);
    } finally {
      scryptSpy.mockRestore();
    }
  });

  it("compares strings via SHA-256 + timingSafeEqual without throwing on mismatched lengths", () => {
    expect(safeEqualStrings("482910", "482910")).toBe(true);
    expect(safeEqualStrings("482910", "482911")).toBe(false);
    expect(safeEqualStrings("4829", "482910")).toBe(false);
    expect(safeEqualStrings("", "")).toBe(true);
    expect(safeEqualStrings("", "482910")).toBe(false);
    expect(safeEqualStrings(null, "482910")).toBe(false);
    expect(safeEqualStrings(undefined, "482910")).toBe(false);
    expect(safeEqualStrings("482910", null)).toBe(false);
  });

  it("signs and verifies HS256 JWTs with ver claim and rejects missing/invalid ver, tampered, or expired tokens (AC-1)", () => {
    const now = 1_700_000_000;
    const { token, expiresAt } = signStaffJwt(
      {
        sub: "user-1",
        storeId: "store-1",
        role: "STAFF",
        ver: 2,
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
      ver: 2,
      iat: now,
      exp: now + 43_200,
    });

    // Expired
    expect(verifyStaffJwt(token, SECRET, now + 43_200)).toBeNull();

    // Tampered payload
    const [header, _payload, sig] = token.split(".");
    const tamperedPayload = Buffer.from(
      JSON.stringify({
        sub: "user-1",
        storeId: "store-2",
        role: "ADMIN",
        ver: 2,
        iat: now,
        exp: now + 999,
      }),
    ).toString("base64url");
    expect(verifyStaffJwt(`${header}.${tamperedPayload}.${sig}`, SECRET, now + 10)).toBeNull();

    // Wrong secret
    expect(verifyStaffJwt(token, "another-secret-key-minimum-32-chars", now + 10)).toBeNull();

    // Manually craft properly signed JWTs with missing, zero, negative, or fractional `ver` -> rejected.
    const signCustomPayload = (payloadObj: Record<string, unknown>) => {
      const h = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
      const p = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
      const s = crypto.createHmac("sha256", SECRET).update(`${h}.${p}`).digest("base64url");
      return `${h}.${p}.${s}`;
    };

    const basePayload = {
      sub: "user-1",
      storeId: "store-1",
      role: "STAFF",
      iat: now,
      exp: now + 43_200,
    };
    expect(verifyStaffJwt(signCustomPayload(basePayload), SECRET, now + 10)).toBeNull();
    expect(
      verifyStaffJwt(signCustomPayload({ ...basePayload, ver: 0 }), SECRET, now + 10),
    ).toBeNull();
    expect(
      verifyStaffJwt(signCustomPayload({ ...basePayload, ver: -1 }), SECRET, now + 10),
    ).toBeNull();
    expect(
      verifyStaffJwt(signCustomPayload({ ...basePayload, ver: 1.5 }), SECRET, now + 10),
    ).toBeNull();
    expect(
      verifyStaffJwt(signCustomPayload({ ...basePayload, ver: "1" }), SECRET, now + 10),
    ).toBeNull();
  });
});

describe("parseServerEnv & createDatabaseClient (AC-6)", () => {
  it("parses TRUST_PROXY safely and forbids TRUST_PROXY=true, numeric hop counts, or invalid values", () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy("")).toBe(false);
    expect(parseTrustProxy("false")).toBe(false);
    expect(parseTrustProxy("loopback")).toBe("loopback");
    expect(parseTrustProxy("127.0.0.1, 10.0.0.0/8, ::1/128")).toEqual([
      "127.0.0.1",
      "10.0.0.0/8",
      "::1/128",
    ]);

    expect(() => parseTrustProxy("true")).toThrow();
    expect(() => parseTrustProxy("TRUE")).toThrow();
    expect(() => parseTrustProxy("0")).toThrow();
    expect(() => parseTrustProxy("1")).toThrow();
    expect(() => parseTrustProxy("5")).toThrow();
    expect(() => parseTrustProxy("6")).toThrow();
    expect(() => parseTrustProxy("not-an-ip")).toThrow();
    expect(() => parseTrustProxy("10.0.0.1/99")).toThrow();
  });

  it("enforces mandatory JWT_SECRET, DATABASE_URL, CORS_ORIGIN (no *), and BODY_LIMIT_BYTES in production", () => {
    expect(() => parseServerEnv({ NODE_ENV: "production" })).toThrow();
    expect(() =>
      parseServerEnv({ NODE_ENV: "development", JWT_SECRET: "too-short-secret" }),
    ).toThrow();

    // Missing DATABASE_URL in production -> throws
    expect(() =>
      parseServerEnv({
        NODE_ENV: "production",
        JWT_SECRET: SECRET,
        CORS_ORIGIN: PROD_CORS,
      }),
    ).toThrow();

    // Invalid DATABASE_URL scheme in production -> throws
    expect(() =>
      parseServerEnv({
        NODE_ENV: "production",
        JWT_SECRET: SECRET,
        DATABASE_URL: "mysql://user:pass@host/db",
        CORS_ORIGIN: PROD_CORS,
      }),
    ).toThrow();

    // Missing CORS_ORIGIN or wildcard "*" in production -> throws
    expect(() =>
      parseServerEnv({
        NODE_ENV: "production",
        JWT_SECRET: SECRET,
        DATABASE_URL: PROD_DB_URL,
      }),
    ).toThrow();
    expect(() =>
      parseServerEnv({
        NODE_ENV: "production",
        JWT_SECRET: SECRET,
        DATABASE_URL: PROD_DB_URL,
        CORS_ORIGIN: "*",
      }),
    ).toThrow();
    expect(() =>
      parseServerEnv({
        NODE_ENV: "production",
        JWT_SECRET: SECRET,
        DATABASE_URL: PROD_DB_URL,
        CORS_ORIGIN: "https://order.bepnha.vn/with-path",
      }),
    ).toThrow();

    // Out-of-bounds BODY_LIMIT_BYTES -> throws
    expect(() =>
      parseServerEnv({
        NODE_ENV: "production",
        JWT_SECRET: SECRET,
        DATABASE_URL: PROD_DB_URL,
        CORS_ORIGIN: PROD_CORS,
        BODY_LIMIT_BYTES: "1024",
      }),
    ).toThrow();
    expect(() =>
      parseServerEnv({
        NODE_ENV: "production",
        JWT_SECRET: SECRET,
        DATABASE_URL: PROD_DB_URL,
        CORS_ORIGIN: PROD_CORS,
        BODY_LIMIT_BYTES: "2000000",
      }),
    ).toThrow();

    // Valid full production env -> passes
    const ok = parseServerEnv({
      NODE_ENV: "production",
      JWT_SECRET: SECRET,
      DATABASE_URL: PROD_DB_URL,
      CORS_ORIGIN: PROD_CORS,
      TRUST_PROXY: "loopback",
      BODY_LIMIT_BYTES: "65536",
    });
    expect(ok.JWT_SECRET).toBe(SECRET);
    expect(ok.DATABASE_URL).toBe(PROD_DB_URL);
    expect(ok.CORS_ORIGIN).toBe(PROD_CORS);
    expect(ok.TRUST_PROXY).toBe("loopback");
    expect(ok.BODY_LIMIT_BYTES).toBe(65_536);
    expect(ok.COOKIE_SECURE).toBe(true);
  });

  it("parses COOKIE_SECURE defaults per NODE_ENV and forbids false in production (AC-2)", () => {
    expect(parseCookieSecure(undefined, "production")).toBe(true);
    expect(parseCookieSecure(undefined, "development")).toBe(false);
    expect(parseCookieSecure(undefined, "test")).toBe(false);
    expect(parseCookieSecure("true", "development")).toBe(true);
    expect(parseCookieSecure("false", "development")).toBe(false);
    expect(parseCookieSecure("TRUE", "production")).toBe(true);

    expect(() => parseCookieSecure("false", "production")).toThrow(/COOKIE_SECURE/);
    expect(() => parseCookieSecure("yes", "development")).toThrow(/COOKIE_SECURE/);
    expect(() =>
      parseServerEnv({
        NODE_ENV: "production",
        JWT_SECRET: SECRET,
        DATABASE_URL: PROD_DB_URL,
        CORS_ORIGIN: PROD_CORS,
        COOKIE_SECURE: "false",
      }),
    ).toThrow(/COOKIE_SECURE/);
  });

  it("provides safe defaults in test environment", () => {
    const env = parseServerEnv({ NODE_ENV: "test" });
    expect(env.JWT_SECRET.length).toBeGreaterThanOrEqual(32);
    expect(env.TRUST_PROXY).toBe(false);
    expect(env.BODY_LIMIT_BYTES).toBe(DEFAULT_BODY_LIMIT_BYTES);
    expect(env.COOKIE_SECURE).toBe(false);
  });

  it("rejects missing DATABASE_URL inside createDatabaseClient when NODE_ENV=production", () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevDbUrl = process.env.DATABASE_URL;
    process.env.NODE_ENV = "production";
    Reflect.deleteProperty(process.env, "DATABASE_URL");
    try {
      expect(() => createDatabaseClient()).toThrow(/DATABASE_URL/i);
      expect(() => createDatabaseClient("mysql://bad:bad@localhost/db")).toThrow(/postgres/i);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      if (prevDbUrl === undefined) {
        Reflect.deleteProperty(process.env, "DATABASE_URL");
      } else {
        process.env.DATABASE_URL = prevDbUrl;
      }
    }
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
