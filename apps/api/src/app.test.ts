import { afterAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { HttpAppError } from "./lib/httpError.js";
import { API_SECURITY_HEADERS, LOGGER_REDACT_PATHS } from "./lib/securityPlugins.js";

function assertSecurityHeaders(headers: Record<string, string | string[] | number | undefined>) {
  for (const [name, expected] of Object.entries(API_SECURITY_HEADERS)) {
    expect(headers[name.toLowerCase()]).toBe(expected);
  }
}

describe("App security pipeline, headers, CORS, bodyLimit & error masking (AC-6..AC-9)", () => {
  const app = buildApp({
    corsOrigin: "https://order.bepnha.vn,http://localhost:5173",
    bodyLimit: 1024,
  });

  app.post("/test/echo", async (request) => {
    return { ok: true, ip: request.ip, body: request.body };
  });

  app.get("/api/staff/test-sensitive", async () => {
    return { secret: "staff-board" };
  });

  app.get("/api/admin/test-sensitive", async () => {
    return { secret: "admin-settings" };
  });

  app.get("/test/domain-error", async () => {
    throw new HttpAppError(429, "TOO_MANY_REQUESTS", "Rate limited test", {
      retryAfterSeconds: 42,
      details: { retryAfterSeconds: 42 },
    });
  });

  app.get("/test/boom", async () => {
    throw new Error('duplicate key value violates unique constraint "users_email_key" secret-sql');
  });

  afterAll(async () => {
    await app.close();
  });

  it("returns 200 with service health payload and all 5 baseline security headers (AC-8)", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/health",
    });

    expect(response.statusCode).toBe(200);
    assertSecurityHeaders(response.headers);
    expect(response.headers["cache-control"]).toBeUndefined();

    const body = response.json<{
      status: string;
      service: string;
      defaultGeofenceRadiusM: number;
      timestamp: string;
    }>();

    expect(body.status).toBe("ok");
    expect(body.service).toBe("ordering-at-table-api");
    expect(body.defaultGeofenceRadiusM).toBe(100);
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
  });

  it("sets Cache-Control: no-store on /api/staff/* and /api/admin/* even with query strings (AC-8)", async () => {
    const staffRes = await app.inject({
      method: "GET",
      url: "/api/staff/test-sensitive?includeHistory=true",
    });
    expect(staffRes.statusCode).toBe(200);
    assertSecurityHeaders(staffRes.headers);
    expect(staffRes.headers["cache-control"]).toBe("no-store");

    const adminRes = await app.inject({
      method: "GET",
      url: "/api/admin/test-sensitive?tab=menu",
    });
    expect(adminRes.statusCode).toBe(200);
    assertSecurityHeaders(adminRes.headers);
    expect(adminRes.headers["cache-control"]).toBe("no-store");

    // 404 responses also carry security headers.
    const notFoundRes = await app.inject({
      method: "GET",
      url: "/api/staff/does-not-exist",
    });
    expect(notFoundRes.statusCode).toBe(404);
    assertSecurityHeaders(notFoundRes.headers);
    expect(notFoundRes.headers["cache-control"]).toBe("no-store");
  });

  it("enforces credentialed CORS allowlist without reflecting unknown origins and exposes Retry-After (AC-5)", async () => {
    const allowedRes = await app.inject({
      method: "GET",
      url: "/health",
      headers: { origin: "https://order.bepnha.vn" },
    });
    expect(allowedRes.statusCode).toBe(200);
    expect(allowedRes.headers["access-control-allow-origin"]).toBe("https://order.bepnha.vn");
    expect(allowedRes.headers["access-control-allow-credentials"]).toBe("true");
    expect(allowedRes.headers["access-control-expose-headers"]).toBe("Retry-After");
    expect(allowedRes.headers.vary).toBe("Origin");

    const evilRes = await app.inject({
      method: "GET",
      url: "/health",
      headers: { origin: "https://evil.attacker.example" },
    });
    expect(evilRes.statusCode).toBe(200);
    expect(evilRes.headers["access-control-allow-origin"]).toBeUndefined();
    expect(evilRes.headers["access-control-allow-credentials"]).toBeUndefined();
    expect(evilRes.headers.vary).toBe("Origin");

    const preflightRes = await app.inject({
      method: "OPTIONS",
      url: "/health",
      headers: { origin: "https://order.bepnha.vn" },
    });
    expect(preflightRes.statusCode).toBe(204);
    assertSecurityHeaders(preflightRes.headers);
    expect(preflightRes.headers["access-control-allow-origin"]).toBe("https://order.bepnha.vn");
    expect(preflightRes.headers["access-control-allow-credentials"]).toBe("true");
  });

  it("returns literal '*' without credentials in non-prod wildcard CORS and throws in production (AC-5)", async () => {
    const wildcardApp = buildApp({ corsOrigin: "*" });
    try {
      const res = await wildcardApp.inject({
        method: "GET",
        url: "/health",
        headers: { origin: "https://random-dev-client.local" },
      });
      expect(res.headers["access-control-allow-origin"]).toBe("*");
      expect(res.headers["access-control-allow-credentials"]).toBeUndefined();
      expect(res.headers.vary).toBe("Origin");
    } finally {
      await wildcardApp.close();
    }

    const prevEnv = process.env.NODE_ENV;
    const prevCors = process.env.CORS_ORIGIN;
    process.env.NODE_ENV = "production";
    Reflect.deleteProperty(process.env, "CORS_ORIGIN");
    try {
      expect(() => buildApp({ corsOrigin: "*" })).toThrow(/CORS_ORIGIN/);
      expect(() => buildApp({})).toThrow(/CORS_ORIGIN/);
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevCors === undefined) {
        Reflect.deleteProperty(process.env, "CORS_ORIGIN");
      } else {
        process.env.CORS_ORIGIN = prevCors;
      }
    }
  });

  it("includes all sensitive credential, password change, and PIN fields in LOGGER_REDACT_PATHS (AC-8)", () => {
    expect(LOGGER_REDACT_PATHS).toContain("req.headers.authorization");
    expect(LOGGER_REDACT_PATHS).toContain("req.headers.cookie");
    expect(LOGGER_REDACT_PATHS).toContain("password");
    expect(LOGGER_REDACT_PATHS).toContain("*.password");
    expect(LOGGER_REDACT_PATHS).toContain("currentPassword");
    expect(LOGGER_REDACT_PATHS).toContain("*.currentPassword");
    expect(LOGGER_REDACT_PATHS).toContain("newPassword");
    expect(LOGGER_REDACT_PATHS).toContain("*.newPassword");
    expect(LOGGER_REDACT_PATHS).toContain("accessToken");
    expect(LOGGER_REDACT_PATHS).toContain("*.accessToken");
    expect(LOGGER_REDACT_PATHS).toContain("sessionPin");
    expect(LOGGER_REDACT_PATHS).toContain("*.sessionPin");
  });

  it("maps oversized body to 413 PAYLOAD_TOO_LARGE and malformed JSON to 400 VALIDATION_ERROR (AC-9)", async () => {
    const oversized = await app.inject({
      method: "POST",
      url: "/test/echo",
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({ note: "x".repeat(2048) }),
    });
    expect(oversized.statusCode).toBe(413);
    assertSecurityHeaders(oversized.headers);
    expect(oversized.json()).toMatchObject({
      error: { code: "PAYLOAD_TOO_LARGE" },
    });

    const malformed = await app.inject({
      method: "POST",
      url: "/test/echo",
      headers: { "content-type": "application/json" },
      payload: '{"broken": ',
    });
    expect(malformed.statusCode).toBe(400);
    assertSecurityHeaders(malformed.headers);
    expect(malformed.json()).toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });

    // Unsupported media type returns 415 with clear Content-Type guidance ([m1]).
    const unsupportedMedia = await app.inject({
      method: "POST",
      url: "/test/echo",
      headers: { "content-type": "application/xml" },
      payload: "<xml/>",
    });
    expect(unsupportedMedia.statusCode).toBe(415);
    assertSecurityHeaders(unsupportedMedia.headers);
    expect(unsupportedMedia.json()).toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
  });

  it("preserves HttpAppError + Retry-After and masks unexpected 500 internal errors (AC-9)", async () => {
    const domainErr = await app.inject({
      method: "GET",
      url: "/test/domain-error",
    });
    expect(domainErr.statusCode).toBe(429);
    expect(domainErr.headers["retry-after"]).toBe("42");
    assertSecurityHeaders(domainErr.headers);
    expect(domainErr.json()).toEqual({
      error: {
        code: "TOO_MANY_REQUESTS",
        message: "Rate limited test",
        details: { retryAfterSeconds: 42 },
      },
    });

    const boom = await app.inject({
      method: "GET",
      url: "/test/boom",
    });
    expect(boom.statusCode).toBe(500);
    assertSecurityHeaders(boom.headers);
    const bodyText = boom.body;
    expect(bodyText).not.toContain("users_email_key");
    expect(bodyText).not.toContain("secret-sql");
    expect(boom.json()).toEqual({
      error: {
        code: "INTERNAL_ERROR",
        message: "Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.",
      },
    });
  });

  it("ignores spoofed X-Forwarded-For unless peer matches loopback/IP allowlist (AC-6)", async () => {
    const directRes = await app.inject({
      method: "POST",
      url: "/test/echo",
      headers: { "x-forwarded-for": "198.51.100.77" },
      payload: { ping: true },
    });
    expect(directRes.statusCode).toBe(200);
    expect(directRes.json<{ ip: string }>().ip).toBe("127.0.0.1");

    const proxiedApp = buildApp({ trustProxy: "loopback" });
    proxiedApp.get("/test/ip", async (request) => ({ ip: request.ip }));
    try {
      const proxiedRes = await proxiedApp.inject({
        method: "GET",
        url: "/test/ip",
        headers: { "x-forwarded-for": "198.51.100.77" },
      });
      expect(proxiedRes.statusCode).toBe(200);
      expect(proxiedRes.json<{ ip: string }>().ip).toBe("198.51.100.77");
    } finally {
      await proxiedApp.close();
    }

    const trustedCidrApp = buildApp({ trustProxy: ["127.0.0.1"] });
    trustedCidrApp.get("/test/ip", async (request) => ({ ip: request.ip }));
    try {
      const cidrRes = await trustedCidrApp.inject({
        method: "GET",
        url: "/test/ip",
        headers: { "x-forwarded-for": "203.0.113.99, 198.51.100.77" },
      });
      expect(cidrRes.statusCode).toBe(200);
      expect(cidrRes.json<{ ip: string }>().ip).toBe("198.51.100.77");
    } finally {
      await trustedCidrApp.close();
    }

    // Peer 127.0.0.1 does NOT match 10.0.0.1/32 -> spoofed X-Forwarded-For is ignored.
    const untrustedPeerApp = buildApp({ trustProxy: ["10.0.0.1/32"] });
    untrustedPeerApp.get("/test/ip", async (request) => ({ ip: request.ip }));
    try {
      const ignoredRes = await untrustedPeerApp.inject({
        method: "GET",
        url: "/test/ip",
        headers: { "x-forwarded-for": "198.51.100.77" },
      });
      expect(ignoredRes.statusCode).toBe(200);
      expect(ignoredRes.json<{ ip: string }>().ip).toBe("127.0.0.1");
    } finally {
      await untrustedPeerApp.close();
    }
  });
});
