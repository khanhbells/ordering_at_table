import type { StaffUserInfo } from "@ordering-at-table/shared";
import type { FastifyReply, FastifyRequest } from "fastify";
import { describe, expect, it, vi } from "vitest";
import {
  AuthAppError,
  type StaffTokenAuthenticator,
  createStaffAuthGuard,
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

function makeRequest(options: { authorization?: string; staffUser?: StaffUserInfo } = {}) {
  return {
    headers: options.authorization ? { authorization: options.authorization } : {},
    staffUser: options.staffUser,
  } as unknown as FastifyRequest;
}

const dummyReply = {} as FastifyReply;

describe("authGuard", () => {
  it("authenticates bearer token and attaches staffUser to request", async () => {
    const authenticator: StaffTokenAuthenticator = {
      authenticateBearerToken: vi.fn().mockResolvedValue(SAMPLE_STAFF),
    };
    const guard = createStaffAuthGuard(authenticator);
    const request = makeRequest({ authorization: "Bearer token-123" });

    await guard(request, dummyReply);

    expect(authenticator.authenticateBearerToken).toHaveBeenCalledWith("Bearer token-123");
    expect(request.staffUser).toEqual(SAMPLE_STAFF);
  });

  it("propagates errors thrown by authenticator", async () => {
    const authErr = new AuthAppError(401, "AUTH_REQUIRED", "Token hết hạn.");
    const authenticator: StaffTokenAuthenticator = {
      authenticateBearerToken: vi.fn().mockRejectedValue(authErr),
    };
    const guard = createStaffAuthGuard(authenticator);
    const request = makeRequest();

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

  it("returns authenticated staff user or throws AuthAppError (subclass of HttpAppError)", () => {
    const authedReq = makeRequest({ staffUser: SAMPLE_STAFF });
    expect(getAuthenticatedStaffUser(authedReq)).toEqual(SAMPLE_STAFF);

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
  });
});
