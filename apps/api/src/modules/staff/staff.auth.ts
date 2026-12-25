import type { StaffUserInfo, UserRole } from "@ordering-at-table/shared";
import type { FastifyReply, FastifyRequest } from "fastify";
import { StaffAppError, type StaffService } from "./staff.service.js";

declare module "fastify" {
  interface FastifyRequest {
    staffUser?: StaffUserInfo;
  }
}

export function createStaffAuthGuard(staffService: StaffService) {
  return async function authenticateStaffRequest(
    request: FastifyRequest,
    _reply: FastifyReply,
  ): Promise<void> {
    const user = await staffService.authenticateBearerToken(request.headers.authorization);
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
      throw new StaffAppError(401, "AUTH_REQUIRED", "Vui lòng đăng nhập nhân viên.");
    }
    if (!allowedRoles.includes(staffUser.role)) {
      throw new StaffAppError(403, "FORBIDDEN", "Bạn không có quyền thực hiện thao tác này.");
    }
  };
}

export function getAuthenticatedStaffUser(request: FastifyRequest): StaffUserInfo {
  if (!request.staffUser) {
    throw new StaffAppError(401, "AUTH_REQUIRED", "Vui lòng đăng nhập nhân viên.");
  }
  return request.staffUser;
}
