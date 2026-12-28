import type { StaffUserInfo, UserRole } from "@ordering-at-table/shared";
import type { FastifyReply, FastifyRequest } from "fastify";
import { HttpAppError } from "./httpError.js";

declare module "fastify" {
  interface FastifyRequest {
    staffUser?: StaffUserInfo;
  }
}

export type AuthErrorCode = "AUTH_REQUIRED" | "FORBIDDEN";

export class AuthAppError extends HttpAppError<AuthErrorCode> {}

export interface StaffTokenAuthenticator {
  authenticateBearerToken(authHeader?: string): Promise<StaffUserInfo>;
}

export function createStaffAuthGuard(authenticator: StaffTokenAuthenticator) {
  return async function authenticateStaffRequest(
    request: FastifyRequest,
    _reply: FastifyReply,
  ): Promise<void> {
    const user = await authenticator.authenticateBearerToken(request.headers.authorization);
    request.staffUser = user;
  };
}

export function requireRoles(...allowedRoles: UserRole[]) {
  return async function verifyStaffRole(
    request: FastifyRequest,
    _reply: FastifyReply,
  ): Promise<void> {
    const staffUser = request.staffUser;
    if (!staffUser) {
      throw new AuthAppError(401, "AUTH_REQUIRED", "Vui lòng đăng nhập nhân viên.");
    }
    if (!allowedRoles.includes(staffUser.role)) {
      throw new AuthAppError(403, "FORBIDDEN", "Bạn không có quyền thực hiện thao tác này.");
    }
  };
}

export function getAuthenticatedStaffUser(request: FastifyRequest): StaffUserInfo {
  if (!request.staffUser) {
    throw new AuthAppError(401, "AUTH_REQUIRED", "Vui lòng đăng nhập nhân viên.");
  }
  return request.staffUser;
}
