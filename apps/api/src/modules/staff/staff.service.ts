/**
 * Staff Operations & Authentication Service.
 *
 * Responsibility:
 * - Authenticates staff/admin credentials with 2-tier bounded rate limiting (`(ip, email)` + `ip`)
 *   and constant-time dummy scrypt checks to prevent account enumeration.
 * - Verifies HS256 JWTs against active DB user records and live `users.token_version` (`ver`)
 *   for instant token revocation across `logout { allDevices: true }` and `change-password`.
 * - Enforces tenant (`storeId`) scoping across kitchen board reads, order/item transitions,
 *   service requests, availability, and billing.
 *
 * Flow:
 * - `staff.routes.ts` -> `StaffService` (2-tier rate limit + scrypt/JWT + `token_version` revocation + domain rules) -> `StaffRepository`.
 *
 * Key Invariants / Edge Cases:
 * - Unknown emails execute `verifyDummyPassword` before returning `401 INVALID_CREDENTIALS`.
 * - Failed logins and wrong `currentPassword` attempts share the same `LoginRateLimiter`,
 *   incrementing BOTH `(ip, email)` and `ip` tiers; success resets ONLY `(ip, email)`.
 * - `ACCOUNT_DISABLED` does not increment login failure counters.
 * - `toPublicStaffUser` strips `tokenVersion` and `passwordHash` before returning `StaffUserInfo`.
 * - `changePassword` performs an atomic compare-and-swap on `expectedTokenVersion`; losing a
 *   concurrent race against another password change or `logout all` returns `401 AUTH_REQUIRED`.
 */

import {
  type StaffBoardCounts,
  type StaffBoardResponse,
  type StaffChangePasswordBody,
  type StaffLoginBody,
  type StaffLoginResponse,
  type StaffMenuAvailabilityResponse,
  type StaffOrderItemMutationResponse,
  type StaffOrderMutationResponse,
  type StaffServiceRequestResolveResponse,
  type StaffTableStatusCard,
  type StaffToggleMenuItemAvailabilityResponse,
  type StaffToggleModifierOptionAvailabilityResponse,
  type StaffUserInfo,
  type UpdateOrderItemStatusBody,
  type UpdateOrderStatusBody,
  calculateSessionSubtotalAmount,
} from "@ordering-at-table/shared";
import type { AuthenticatedStaffSession } from "../../lib/authGuard.js";
import {
  hashPassword,
  signStaffJwt,
  verifyDummyPassword,
  verifyPassword,
  verifyStaffJwt,
} from "../../lib/cryptoAuth.js";
import { LoginRateLimiter } from "../../lib/rateLimiter.js";
import { createStaffBillingService } from "./staff.billing.service.js";
import {
  StaffAppError,
  throwOrderItemTransitionError,
  throwOrderTransitionError,
} from "./staff.errors.js";
import type {
  StaffAuthUserRecord,
  StaffRepository,
  StaffTableBoardRow,
} from "./staff.repository.js";

export { StaffAppError } from "./staff.errors.js";

export interface StaffServiceOptions {
  jwtSecret: string;
  rateLimiter?: LoginRateLimiter;
}

/**
 * Projects an internal staff user record into the sanitized public `StaffUserInfo` DTO,
 * ensuring `tokenVersion` and `passwordHash` are never exposed in API JSON responses.
 */
function toPublicStaffUser(user: StaffAuthUserRecord): StaffUserInfo {
  return {
    id: user.id,
    storeId: user.storeId,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    isActive: user.isActive,
  };
}

function mapTableBoardCard(table: StaffTableBoardRow): StaffTableStatusCard {
  if (!table.activeSession) {
    return {
      id: table.id,
      code: table.code,
      name: table.name,
      capacity: table.capacity,
      areaId: table.areaId,
      areaName: table.areaName,
      activeSession: null,
    };
  }

  const activeOrdersCount = table.activeSession.orders.filter(
    (order) =>
      order.status === "PENDING" ||
      order.status === "CONFIRMED" ||
      order.status === "PREPARING" ||
      order.status === "READY",
  ).length;
  const pendingOrdersCount = table.activeSession.orders.filter(
    (order) => order.status === "PENDING",
  ).length;

  return {
    id: table.id,
    code: table.code,
    name: table.name,
    capacity: table.capacity,
    areaId: table.areaId,
    areaName: table.areaName,
    activeSession: {
      id: table.activeSession.id,
      sessionCode: table.activeSession.sessionCode,
      status: table.activeSession.status,
      openedAt: table.activeSession.openedAt,
      activeOrdersCount,
      pendingOrdersCount,
      hasOpenCallStaff: table.activeSession.hasOpenCallStaff,
      hasOpenBillRequest: table.activeSession.hasOpenBillRequest,
      sessionSubtotalAmount: calculateSessionSubtotalAmount(table.activeSession.orders),
    },
  };
}

export function createStaffService(repository: StaffRepository, options: StaffServiceOptions) {
  const rateLimiter = options.rateLimiter ?? new LoginRateLimiter();

  return {
    async login(input: StaffLoginBody, clientIp: string): Promise<StaffLoginResponse> {
      // Step 1: Enforce 2-tier rate limiting (`(ip, email)` + `ip`) before touching the DB or scrypt.
      const normalizedEmail = input.email.trim().toLowerCase();
      const limitCheck = rateLimiter.checkLogin(clientIp, normalizedEmail);
      if (!limitCheck.allowed) {
        throw new StaffAppError(
          429,
          "TOO_MANY_REQUESTS",
          "Quá nhiều lần đăng nhập thất bại. Vui lòng thử lại sau.",
          { retryAfterSeconds: limitCheck.retryAfterSeconds },
        );
      }

      // Step 2: Look up user; run dummy scrypt on miss so latency matches an invalid-password response.
      const user = await repository.findUserByEmail(normalizedEmail);
      if (!user) {
        await verifyDummyPassword(input.password);
        rateLimiter.recordLoginFailure(clientIp, normalizedEmail);
        throw new StaffAppError(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng.");
      }

      // Step 3: Verify password in constant time and record both tiers on mismatch.
      const passwordValid = await verifyPassword(input.password, user.passwordHash);
      if (!passwordValid) {
        rateLimiter.recordLoginFailure(clientIp, normalizedEmail);
        throw new StaffAppError(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng.");
      }

      // Step 4: Reject disabled accounts without incrementing failure counters.
      if (!user.isActive) {
        throw new StaffAppError(403, "ACCOUNT_DISABLED", "Tài khoản nhân viên đã bị khóa.");
      }

      // Step 5: Clear only the `(ip, email)` counter (never the IP counter) and issue JWT with live `ver`.
      rateLimiter.resetPair(clientIp, normalizedEmail);

      const { token, expiresAt } = signStaffJwt(
        {
          sub: user.id,
          storeId: user.storeId,
          role: user.role,
          ver: user.tokenVersion,
        },
        options.jwtSecret,
      );

      return {
        accessToken: token,
        expiresAt,
        user: toPublicStaffUser(user),
      };
    },

    async authenticateToken(rawToken: string): Promise<AuthenticatedStaffSession> {
      // Step 1: Verify HS256 signature, integer `ver >= 1`, and expiration timestamp.
      const payload = verifyStaffJwt(rawToken, options.jwtSecret);
      if (!payload) {
        throw new StaffAppError(
          401,
          "AUTH_REQUIRED",
          "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.",
        );
      }

      // Step 2: Re-verify live account status, store tenant, and `token_version` against the database.
      const user = await repository.findUserById(payload.sub);
      if (
        !user ||
        !user.isActive ||
        user.storeId !== payload.storeId ||
        user.tokenVersion !== payload.ver
      ) {
        throw new StaffAppError(
          401,
          "AUTH_REQUIRED",
          "Tài khoản không còn hiệu lực. Vui lòng đăng nhập lại.",
        );
      }

      // Step 3: Return sanitized `StaffUserInfo` alongside internal `tokenVersion`.
      return {
        user: toPublicStaffUser(user),
        tokenVersion: user.tokenVersion,
      };
    },

    async logoutAllDevices(userId: string): Promise<void> {
      // Increment `users.token_version` atomically so every previously issued JWT becomes invalid.
      const result = await repository.incrementTokenVersion(userId);
      if (!result.ok) {
        throw new StaffAppError(
          401,
          "AUTH_REQUIRED",
          "Tài khoản không còn hiệu lực. Vui lòng đăng nhập lại.",
        );
      }
    },

    async changePassword(
      user: StaffUserInfo,
      expectedTokenVersion: number,
      input: StaffChangePasswordBody,
      clientIp: string,
    ): Promise<StaffLoginResponse> {
      // Step 1: Share the 2-tier `LoginRateLimiter` to throttle `currentPassword` brute-force attempts.
      const normalizedEmail = user.email.trim().toLowerCase();
      const limitCheck = rateLimiter.checkLogin(clientIp, normalizedEmail);
      if (!limitCheck.allowed) {
        throw new StaffAppError(
          429,
          "TOO_MANY_REQUESTS",
          "Bạn đã nhập sai mật khẩu quá nhiều lần. Vui lòng thử lại sau.",
          {
            retryAfterSeconds: limitCheck.retryAfterSeconds,
            details: { retryAfterSeconds: limitCheck.retryAfterSeconds },
          },
        );
      }

      // Step 2: Reload the full user record (including `passwordHash` & `tokenVersion`) and ensure session freshness.
      const record = await repository.findUserByEmail(normalizedEmail);
      if (
        !record ||
        record.id !== user.id ||
        !record.isActive ||
        record.tokenVersion !== expectedTokenVersion
      ) {
        throw new StaffAppError(
          401,
          "AUTH_REQUIRED",
          "Phiên đăng nhập không còn hiệu lực. Vui lòng đăng nhập lại.",
        );
      }

      // Step 3: Verify `currentPassword` in constant time; record rate-limit failure on mismatch.
      const currentPasswordValid = await verifyPassword(input.currentPassword, record.passwordHash);
      if (!currentPasswordValid) {
        rateLimiter.recordLoginFailure(clientIp, normalizedEmail);
        throw new StaffAppError(401, "INVALID_CREDENTIALS", "Mật khẩu hiện tại không đúng.");
      }

      // Step 4: Hash `newPassword` and atomically swap password + bump `token_version` under expected version guard.
      const nextPasswordHash = await hashPassword(input.newPassword);
      const updated = await repository.changeUserPassword({
        userId: user.id,
        passwordHash: nextPasswordHash,
        expectedTokenVersion,
      });
      if (!updated.ok) {
        throw new StaffAppError(
          401,
          "AUTH_REQUIRED",
          "Phiên đăng nhập đã thay đổi. Vui lòng đăng nhập lại.",
        );
      }

      // Step 5: Reset only the `(ip, email)` pair counter (never the IP counter) and sign a fresh JWT.
      rateLimiter.resetPair(clientIp, normalizedEmail);

      const { token, expiresAt } = signStaffJwt(
        {
          sub: updated.user.id,
          storeId: updated.user.storeId,
          role: updated.user.role,
          ver: updated.user.tokenVersion,
        },
        options.jwtSecret,
      );

      return {
        accessToken: token,
        expiresAt,
        user: toPublicStaffUser(updated.user),
      };
    },

    async getBoard(storeId: string, includeHistory: boolean): Promise<StaffBoardResponse> {
      const snapshot = await repository.getBoardSnapshot(storeId, includeHistory);
      const tables = snapshot.tables.map(mapTableBoardCard);

      const counts: StaffBoardCounts = {
        pendingOrders: snapshot.orders.filter((order) => order.status === "PENDING").length,
        confirmedOrders: snapshot.orders.filter((order) => order.status === "CONFIRMED").length,
        preparingOrders: snapshot.orders.filter((order) => order.status === "PREPARING").length,
        readyOrders: snapshot.orders.filter((order) => order.status === "READY").length,
        openServiceRequests: snapshot.serviceRequests.length,
        occupiedTables: tables.filter((table) => table.activeSession !== null).length,
        totalTables: tables.length,
      };

      return {
        storeId,
        generatedAt: new Date().toISOString(),
        orders: snapshot.orders,
        historyOrders: snapshot.historyOrders,
        serviceRequests: snapshot.serviceRequests,
        tables,
        counts,
      };
    },

    async updateOrderStatus(
      user: StaffUserInfo,
      orderId: string,
      input: UpdateOrderStatusBody,
    ): Promise<StaffOrderMutationResponse> {
      const result = await repository.transitionOrderStatusInTransaction({
        storeId: user.storeId,
        orderId,
        userId: user.id,
        action: input.action,
        cancelReason: input.cancelReason,
        expectedStatus: input.expectedStatus,
      });

      if (!result.ok) {
        throwOrderTransitionError(result);
      }

      return { order: result.order };
    },

    async updateOrderItemStatus(
      user: StaffUserInfo,
      itemId: string,
      input: UpdateOrderItemStatusBody,
    ): Promise<StaffOrderItemMutationResponse> {
      const result = await repository.transitionOrderItemStatusInTransaction({
        storeId: user.storeId,
        itemId,
        targetStatus: input.status,
        cancelReason: input.cancelReason,
        expectedStatus: input.expectedStatus,
      });

      if (!result.ok) {
        throwOrderItemTransitionError(result);
      }

      return { order: result.order, item: result.item };
    },

    async resolveServiceRequest(
      user: StaffUserInfo,
      requestId: string,
    ): Promise<StaffServiceRequestResolveResponse> {
      const result = await repository.resolveServiceRequest({
        storeId: user.storeId,
        requestId,
        userId: user.id,
      });

      if (!result.ok) {
        if (result.reason === "NOT_FOUND") {
          throw new StaffAppError(404, "NOT_FOUND", "Không tìm thấy yêu cầu phục vụ.");
        }
        throw new StaffAppError(
          409,
          "REQUEST_ALREADY_RESOLVED",
          "Yêu cầu phục vụ này đã được xử lý trước đó.",
          {
            details: result.latestRequest ? { request: result.latestRequest } : undefined,
          },
        );
      }

      return { request: result.request };
    },

    async getMenuAvailability(storeId: string): Promise<StaffMenuAvailabilityResponse> {
      return repository.getMenuAvailability(storeId);
    },

    async toggleMenuItemAvailability(
      storeId: string,
      itemId: string,
      isAvailable: boolean,
    ): Promise<StaffToggleMenuItemAvailabilityResponse> {
      const updated = await repository.toggleMenuItemAvailability({
        storeId,
        itemId,
        isAvailable,
      });
      if (!updated) {
        throw new StaffAppError(404, "NOT_FOUND", "Không tìm thấy món ăn đang hoạt động.");
      }
      return { item: updated };
    },

    async toggleModifierOptionAvailability(
      storeId: string,
      optionId: string,
      isAvailable: boolean,
    ): Promise<StaffToggleModifierOptionAvailabilityResponse> {
      const updated = await repository.toggleModifierOptionAvailability({
        storeId,
        optionId,
        isAvailable,
      });
      if (!updated) {
        throw new StaffAppError(404, "NOT_FOUND", "Không tìm thấy tùy chọn món ăn.");
      }
      return { option: updated };
    },

    ...createStaffBillingService(repository),
  };
}

export type StaffService = ReturnType<typeof createStaffService>;
