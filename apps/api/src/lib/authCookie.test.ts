import type { FastifyRequest } from "fastify";
import { describe, expect, it } from "vitest";
import {
  STAFF_SESSION_COOKIE_NAME,
  getStaffSessionCookie,
  parseCookieHeader,
  serializeClearStaffSessionCookie,
  serializeStaffSessionCookie,
} from "./authCookie.js";
import { hasRequestOriginOrReferer, isRequestOriginAllowed } from "./corsPolicy.js";

function makeOriginRequest(options: {
  protocol?: string;
  host?: string;
  origin?: string | string[];
  referer?: string | string[];
}): Pick<FastifyRequest, "protocol" | "headers"> {
  const headers: Record<string, string | string[] | undefined> = {};
  if (options.host !== undefined) headers.host = options.host;
  if (options.origin !== undefined) headers.origin = options.origin;
  if (options.referer !== undefined) headers.referer = options.referer;
  return {
    protocol: (options.protocol ?? "http") as FastifyRequest["protocol"],
    headers,
  };
}

describe("authCookie helpers (AC-2)", () => {
  it("serializes HttpOnly SameSite=Lax cookie with optional Secure flag and matching clear attributes", () => {
    const devCookie = serializeStaffSessionCookie("hdr.pay.sig", { secure: false });
    expect(devCookie).toBe(
      `${STAFF_SESSION_COOKIE_NAME}=hdr.pay.sig; Path=/api; HttpOnly; SameSite=Lax; Max-Age=43200`,
    );

    const prodCookie = serializeStaffSessionCookie("hdr.pay.sig", {
      secure: true,
      maxAgeSeconds: 3600,
    });
    expect(prodCookie).toBe(
      `${STAFF_SESSION_COOKIE_NAME}=hdr.pay.sig; Path=/api; HttpOnly; SameSite=Lax; Max-Age=3600; Secure`,
    );

    expect(serializeClearStaffSessionCookie({ secure: false })).toBe(
      `${STAFF_SESSION_COOKIE_NAME}=; Path=/api; HttpOnly; SameSite=Lax; Max-Age=0`,
    );
    expect(serializeClearStaffSessionCookie({ secure: true })).toBe(
      `${STAFF_SESSION_COOKIE_NAME}=; Path=/api; HttpOnly; SameSite=Lax; Max-Age=0; Secure`,
    );
  });

  it("rejects forbidden CRLF, semicolon, whitespace, or empty values during serialization", () => {
    expect(() => serializeStaffSessionCookie("", { secure: false })).toThrow();
    expect(() => serializeStaffSessionCookie("abc; Path=/", { secure: false })).toThrow();
    expect(() =>
      serializeStaffSessionCookie("abc\r\nSet-Cookie: x=1", { secure: false }),
    ).toThrow();
    expect(() => serializeStaffSessionCookie("abc\ndef", { secure: false })).toThrow();
    expect(() => serializeStaffSessionCookie("abc def", { secure: false })).toThrow();
    expect(() =>
      serializeStaffSessionCookie("hdr.pay.sig", { secure: false, maxAgeSeconds: -1 }),
    ).toThrow();
  });

  it("parses valid cookies, distinguishes missing, and rejects duplicates or unsafe cookie values", () => {
    expect(parseCookieHeader(undefined)).toEqual([]);
    expect(parseCookieHeader("a=1; oat_staff_session=tok.1.2; theme=dark")).toEqual([
      { name: "a", value: "1" },
      { name: "oat_staff_session", value: "tok.1.2" },
      { name: "theme", value: "dark" },
    ]);

    expect(getStaffSessionCookie(undefined)).toEqual({ kind: "missing" });
    expect(getStaffSessionCookie("other=value")).toEqual({ kind: "missing" });
    expect(getStaffSessionCookie("foo=1; oat_staff_session=abc.def.ghi; bar=2")).toEqual({
      kind: "valid",
      token: "abc.def.ghi",
    });

    // Duplicate cookie names (cookie tossing) -> invalid
    expect(
      getStaffSessionCookie("oat_staff_session=first.tok; oat_staff_session=second.tok"),
    ).toEqual({
      kind: "invalid",
      reason: "DUPLICATE_COOKIE",
    });
    expect(
      getStaffSessionCookie(["oat_staff_session=first.tok", "oat_staff_session=second.tok"]),
    ).toEqual({
      kind: "invalid",
      reason: "DUPLICATE_COOKIE",
    });

    // Empty, whitespace, or CR/LF values -> invalid
    expect(getStaffSessionCookie("oat_staff_session=")).toEqual({
      kind: "invalid",
      reason: "INVALID_COOKIE_VALUE",
    });
    expect(getStaffSessionCookie("oat_staff_session=bad value")).toEqual({
      kind: "invalid",
      reason: "INVALID_COOKIE_VALUE",
    });
    expect(getStaffSessionCookie("oat_staff_session=bad\r\nvalue")).toEqual({
      kind: "invalid",
      reason: "INVALID_COOKIE_VALUE",
    });
  });
});

describe("corsPolicy origin/referer CSRF matcher (AC-4)", () => {
  const allowedOrigins = new Set(["https://order.bepnha.vn", "http://localhost:5173"]);

  it("allows exact allowlisted Origin and canonical same-origin Host", () => {
    expect(
      isRequestOriginAllowed(
        makeOriginRequest({ origin: "https://order.bepnha.vn", host: "api.bepnha.vn" }),
        allowedOrigins,
      ),
    ).toBe(true);

    expect(
      isRequestOriginAllowed(
        makeOriginRequest({
          protocol: "https",
          host: "10.10.10.18",
          origin: "https://10.10.10.18",
        }),
        allowedOrigins,
      ),
    ).toBe(true);

    // Fastify inject defaults host to localhost:80 -> canonical origin is http://localhost.
    expect(
      isRequestOriginAllowed(
        makeOriginRequest({ protocol: "http", host: "localhost:80", origin: "http://localhost" }),
        allowedOrigins,
      ),
    ).toBe(true);

    // Same-origin via Vite dev/preview proxy or custom-port Nginx when Host is preserved (`changeOrigin: false` / `$http_host`).
    expect(
      isRequestOriginAllowed(
        makeOriginRequest({
          protocol: "http",
          host: "10.10.10.18:5173",
          origin: "http://10.10.10.18:5173",
        }),
        new Set(),
      ),
    ).toBe(true);
    expect(
      isRequestOriginAllowed(
        makeOriginRequest({
          protocol: "http",
          host: "127.0.0.1:5173",
          origin: "http://127.0.0.1:5173",
        }),
        new Set(),
      ),
    ).toBe(true);
    // Cross-origin attacker hitting the same LAN proxy host is still rejected.
    expect(
      isRequestOriginAllowed(
        makeOriginRequest({
          protocol: "http",
          host: "10.10.10.18:5173",
          origin: "https://evil.example",
        }),
        new Set(),
      ),
    ).toBe(false);
  });

  it("falls back to Referer origin only when Origin is absent", () => {
    expect(
      isRequestOriginAllowed(
        makeOriginRequest({
          referer: "http://localhost:5173/staff/board?tab=orders",
          host: "localhost:3001",
        }),
        allowedOrigins,
      ),
    ).toBe(true);

    expect(
      isRequestOriginAllowed(
        makeOriginRequest({
          protocol: "https",
          host: "shop.internal",
          referer: "https://shop.internal/admin",
        }),
        allowedOrigins,
      ),
    ).toBe(true);
  });

  it("fails closed on evil Origin, Origin: null, invalid Referer, or missing both headers", () => {
    expect(
      isRequestOriginAllowed(
        makeOriginRequest({ origin: "https://evil.example", host: "api.bepnha.vn" }),
        allowedOrigins,
      ),
    ).toBe(false);

    // Explicit Origin: "null" MUST NOT fall back to a valid Referer.
    expect(
      isRequestOriginAllowed(
        makeOriginRequest({
          origin: "null",
          referer: "http://localhost:5173/staff",
          host: "localhost:3001",
        }),
        allowedOrigins,
      ),
    ).toBe(false);

    expect(
      isRequestOriginAllowed(
        makeOriginRequest({ origin: "http://localhost:5173/extra-path", host: "localhost:3001" }),
        allowedOrigins,
      ),
    ).toBe(false);

    expect(
      isRequestOriginAllowed(
        makeOriginRequest({ referer: "https://evil.example/csrf", host: "localhost:3001" }),
        allowedOrigins,
      ),
    ).toBe(false);

    expect(
      isRequestOriginAllowed(
        makeOriginRequest({ referer: "javascript:alert(1)", host: "localhost:3001" }),
        allowedOrigins,
      ),
    ).toBe(false);

    expect(
      isRequestOriginAllowed(makeOriginRequest({ host: "localhost:3001" }), allowedOrigins),
    ).toBe(false);
  });

  it("detects presence of Origin or Referer for Login CSRF gating", () => {
    expect(hasRequestOriginOrReferer({})).toBe(false);
    expect(hasRequestOriginOrReferer({ origin: "http://localhost:5173" })).toBe(true);
    expect(hasRequestOriginOrReferer({ referer: "http://localhost:5173/staff/login" })).toBe(true);
  });
});
