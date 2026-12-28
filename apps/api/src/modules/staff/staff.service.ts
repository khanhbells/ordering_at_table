import {
  type StaffBoardCounts,
  type StaffBoardResponse,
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
import {
  LoginRateLimiter,
  signStaffJwt,
  verifyPassword,
  verifyStaffJwt,
} from "../../lib/cryptoAuth.js";
import { createStaffBillingService } from "./staff.billing.service.js";
import {
  StaffAppError,
  throwOrderItemTransitionError,
  throwOrderTransitionError,
} from "./staff.errors.js";
import type { StaffRepository, StaffTableBoardRow } from "./staff.repository.js";

export { StaffAppError } from "./staff.errors.js";

export interface StaffServiceOptions {
  jwtSecret: string;
  rateLimiter?: LoginRateLimiter;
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
      const normalizedEmail = input.email.trim().toLowerCase();
      const rateLimitKey = LoginRateLimiter.buildKey(clientIp, normalizedEmail);
      const limitCheck = rateLimiter.check(rateLimitKey);
      if (!limitCheck.allowed) {
        throw new StaffAppError(
          429,
          "TOO_MANY_REQUESTS",
          "Quá nhiều lần đăng nhập thất bại. Vui lòng thử lại sau.",
          { retryAfterSeconds: limitCheck.retryAfterSeconds },
        );
      }

      const user = await repository.findUserByEmail(normalizedEmail);
      if (!user) {
        rateLimiter.recordFailure(rateLimitKey);
        throw new StaffAppError(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng.");
      }

      const passwordValid = await verifyPassword(input.password, user.passwordHash);
      if (!passwordValid) {
        rateLimiter.recordFailure(rateLimitKey);
        throw new StaffAppError(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng.");
      }

      if (!user.isActive) {
        throw new StaffAppError(403, "ACCOUNT_DISABLED", "Tài khoản nhân viên đã bị khóa.");
      }

      rateLimiter.reset(rateLimitKey);

      const { token, expiresAt } = signStaffJwt(
        {
          sub: user.id,
          storeId: user.storeId,
          role: user.role,
        },
        options.jwtSecret,
      );

      return {
        accessToken: token,
        expiresAt,
        user: {
          id: user.id,
          storeId: user.storeId,
          email: user.email,
          fullName: user.fullName,
          role: user.role,
          isActive: user.isActive,
        },
      };
    },

    async authenticateBearerToken(authorizationHeader: string | undefined): Promise<StaffUserInfo> {
      if (!authorizationHeader) {
        throw new StaffAppError(401, "AUTH_REQUIRED", "Vui lòng đăng nhập nhân viên.");
      }
      const match = authorizationHeader.match(/^Bearer\s+(.+)$/i);
      const token = match?.[1]?.trim();
      if (!token) {
        throw new StaffAppError(401, "AUTH_REQUIRED", "Token xác thực không hợp lệ.");
      }

      const payload = verifyStaffJwt(token, options.jwtSecret);
      if (!payload) {
        throw new StaffAppError(
          401,
          "AUTH_REQUIRED",
          "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.",
        );
      }

      const user = await repository.findUserById(payload.sub);
      if (!user || !user.isActive || user.storeId !== payload.storeId) {
        throw new StaffAppError(
          401,
          "AUTH_REQUIRED",
          "Tài khoản không còn hiệu lực. Vui lòng đăng nhập lại.",
        );
      }

      return user;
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
