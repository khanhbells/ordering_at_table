import type { StaffUserInfo } from "@ordering-at-table/shared";
import type { FastifyReply, FastifyRequest } from "fastify";
import { describe, expect, it, vi } from "vitest";
import { STAFF_SESSION_COOKIE_NAME } from "./authCookie.js";
import {
  AuthAppError,
  type StaffTokenAuthenticator,
  createStaffAuthGuard,
  getAuthenticatedStaffTokenVersion,
  getAuthenticatedStaffUser,
  requireRoles,
} from "./authGuard.js";
import { HttpAppError } from "./httpError.js";

const SAMPLE_STAFF: StaffUserInfo = {
  id: "staff-1",
  storeId: "store-1",
  email: "staff@demo.local",
  fullName: "Nhân viên A",
  role: "STAFF",
  isActive: true,
};

const SAMPLE_ADMIN: StaffUserInfo = {
  ...SAMPLE_STAFF,
  id: "admin-1",
  email: "admin@demo.local",
  role: "ADMIN",
};

const ALLOWED_ORIGINS = new Set(["http://localhost:5173"]);

function makeRequest(
  options: {
    method?: string;
    protocol?: string;
    host?: string;
    origin?: string;
    referer?: string;
    cookie?: string;
    authorization?: string;
    staffUser?: StaffUserInfo;
    staffTokenVersion?: number;
  } = {},
) {
  const headers: Record<string, string | undefined> = {};
  if (options.host) headers.host = options.host;
  if (options.origin) headers.origin = options.origin;
  if (options.referer) headers.referer = options.referer;
  if (options.cookie) headers.cookie = options.cookie;
  if (options.authorization) headers.authorization = options.authorization;
  return {
    method: options.method ?? "GET",
    protocol: options.protocol ?? "http",
    headers,
    staffUser: options.staffUser,
    staffTokenVersion: options.staffTokenVersion,
  } as unknown as FastifyRequest;
}

const dummyReply = {} as FastifyReply;

describe("authGuard (AC-3, AC-4)", () => {
  it("authenticates cookie first, attaches staffUser/staffAuthSource/staffTokenVersion, and falls back to Bearer", async () => {
    const authenticator: StaffTokenAuthenticator = {
      authenticateToken: vi.fn().mockResolvedValue({ user: SAMPLE_STAFF, tokenVersion: 2 }),
    };
    const guard = createStaffAuthGuard(authenticator, { allowedOrigins: ALLOWED_ORIGINS });

    const cookieReq = makeRequest({
      method: "GET",
      cookie: `${STAFF_SESSION_COOKIE_NAME}=cookie-jwt`,
      authorization: "Bearer bearer-jwt",
    });
    await guard(cookieReq, dummyReply);

    expect(authenticator.authenticateToken).toHaveBeenCalledWith("cookie-jwt");
    expect(cookieReq.staffUser).toEqual(SAMPLE_STAFF);
    expect(cookieReq.staffAuthSource).toBe("cookie");
    expect(cookieReq.staffTokenVersion).toBe(2);

    const bearerReq = makeRequest({
      method: "POST",
      authorization: "Bearer bearer-jwt",
    });
    await guard(bearerReq, dummyReply);

    expect(authenticator.authenticateToken).toHaveBeenLastCalledWith("bearer-jwt");
    expect(bearerReq.staffAuthSource).toBe("bearer");
    expect(bearerReq.staffTokenVersion).toBe(2);
  });

  it("fails closed on duplicate session cookies without falling back to Bearer", async () => {
    const authenticator: StaffTokenAuthenticator = {
      authenticateToken: vi.fn().mockResolvedValue({ user: SAMPLE_STAFF, tokenVersion: 1 }),
    };
    const guard = createStaffAuthGuard(authenticator, { allowedOrigins: ALLOWED_ORIGINS });

    const duplicateReq = makeRequest({
      cookie: `${STAFF_SESSION_COOKIE_NAME}=a; ${STAFF_SESSION_COOKIE_NAME}=b`,
      authorization: "Bearer valid-bearer",
    });

    await expect(guard(duplicateReq, dummyReply)).rejects.toMatchObject({
      statusCode: 401,
      code: "AUTH_REQUIRED",
    });
    expect(authenticator.authenticateToken).not.toHaveBeenCalled();
  });

  it("enforces CSRF origin check before calling authenticator on cookie mutations", async () => {
    const authenticator: StaffTokenAuthenticator = {
      authenticateToken: vi.fn().mockResolvedValue({ user: SAMPLE_STAFF, tokenVersion: 1 }),
    };
    const guard = createStaffAuthGuard(authenticator, { allowedOrigins: ALLOWED_ORIGINS });

    const blockedReq = makeRequest({
      method: "PATCH",
      cookie: `${STAFF_SESSION_COOKIE_NAME}=cookie-jwt`,
      origin: "https://evil.example",
    });
    await expect(guard(blockedReq, dummyReply)).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
      details: { reason: "CSRF_ORIGIN_MISMATCH" },
    });
    expect(authenticator.authenticateToken).not.toHaveBeenCalled();

    const allowedReq = makeRequest({
      method: "PATCH",
      cookie: `${STAFF_SESSION_COOKIE_NAME}=cookie-jwt`,
      origin: "http://localhost:5173",
    });
    await guard(allowedReq, dummyReply);
    expect(authenticator.authenticateToken).toHaveBeenCalledWith("cookie-jwt");
  });

  it("propagates errors thrown by authenticator", async () => {
    const authErr = new AuthAppError(401, "AUTH_REQUIRED", "Token hết hạn.");
    const authenticator: StaffTokenAuthenticator = {
      authenticateToken: vi.fn().mockRejectedValue(authErr),
    };
    const guard = createStaffAuthGuard(authenticator, { allowedOrigins: ALLOWED_ORIGINS });
    const request = makeRequest({ authorization: "Bearer expired-token" });

    await expect(guard(request, dummyReply)).rejects.toBe(authErr);
    expect(request.staffUser).toBeUndefined();
  });

  it("enforces allowed roles and rejects unauthenticated or forbidden users", async () => {
    const requireAdmin = requireRoles("ADMIN");

    await expect(requireAdmin(makeRequest(), dummyReply)).rejects.toMatchObject({
      statusCode: 401,
      code: "AUTH_REQUIRED",
    });

    const staffReq = makeRequest({ staffUser: SAMPLE_STAFF });
    await expect(requireAdmin(staffReq, dummyReply)).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });

    const adminReq = makeRequest({ staffUser: SAMPLE_ADMIN });
    await expect(requireAdmin(adminReq, dummyReply)).resolves.toBeUndefined();
  });

  it("returns authenticated staff user & tokenVersion or throws AuthAppError", () => {
    const authedReq = makeRequest({ staffUser: SAMPLE_STAFF, staffTokenVersion: 3 });
    expect(getAuthenticatedStaffUser(authedReq)).toEqual(SAMPLE_STAFF);
    expect(getAuthenticatedStaffTokenVersion(authedReq)).toBe(3);

    const unauthedReq = makeRequest();
    try {
      getAuthenticatedStaffUser(unauthedReq);
      expect.unreachable("Should have thrown AuthAppError");
    } catch (error) {
      expect(error).toBeInstanceOf(AuthAppError);
      expect(error).toBeInstanceOf(HttpAppError);
      expect((error as AuthAppError).statusCode).toBe(401);
      expect((error as AuthAppError).code).toBe("AUTH_REQUIRED");
    }

    expect(() => getAuthenticatedStaffTokenVersion(unauthedReq)).toThrow(AuthAppError);
  });
});
