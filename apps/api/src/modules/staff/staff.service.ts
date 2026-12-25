import {
  type CancelSessionBody,
  type CheckoutSessionBody,
  type StaffApiErrorCode,
  type StaffBoardCounts,
  type StaffBoardResponse,
  type StaffCancelSessionResponse,
  type StaffCheckoutSessionResponse,
  type StaffLoginBody,
  type StaffLoginResponse,
  type StaffMenuAvailabilityResponse,
  type StaffOrderItemMutationResponse,
  type StaffOrderMutationResponse,
  type StaffServiceRequestResolveResponse,
  type StaffSessionBillResponse,
  type StaffTableStatusCard,
  type StaffToggleMenuItemAvailabilityResponse,
  type StaffToggleModifierOptionAvailabilityResponse,
  type StaffTransferTableResponse,
  type StaffUserInfo,
  type TransferSessionTableBody,
  type UpdateOrderItemStatusBody,
  type UpdateOrderStatusBody,
  calculateBillBreakdown,
  calculateSessionSubtotalAmount,
} from "@ordering-at-table/shared";
import {
  LoginRateLimiter,
  signStaffJwt,
  verifyPassword,
  verifyStaffJwt,
} from "../../lib/cryptoAuth.js";
import type { StaffRepository } from "./staff.repository.js";

export class StaffAppError extends Error {
  readonly statusCode: number;
  readonly code: StaffApiErrorCode;
  readonly details?: Record<string, unknown>;
  readonly retryAfterSeconds?: number;

  constructor(
    statusCode: number,
    code: StaffApiErrorCode,
    message: string,
    options?: {
      details?: Record<string, unknown>;
      retryAfterSeconds?: number;
    },
  ) {
    super(message);
    this.name = "StaffAppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = options?.details;
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }
}

export interface StaffServiceOptions {
  jwtSecret: string;
  rateLimiter?: LoginRateLimiter;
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

      const tables: StaffTableStatusCard[] = snapshot.tables.map((table) => {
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
      });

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
        switch (result.reason) {
          case "NOT_FOUND":
            throw new StaffAppError(404, "NOT_FOUND", "Không tìm thấy đơn hàng.");
          case "SESSION_CLOSED":
            throw new StaffAppError(
              409,
              "SESSION_CLOSED",
              "Phiên bàn đã đóng, không thể thao tác đơn hàng.",
              { details: result.latestOrder ? { order: result.latestOrder } : undefined },
            );
          case "STATUS_CONFLICT":
            throw new StaffAppError(
              409,
              "STATUS_CONFLICT",
              "Trạng thái đơn hàng đã thay đổi bởi nhân viên khác. Vui lòng kiểm tra lại.",
              {
                details: result.latestOrder
                  ? { currentStatus: result.latestOrder.status, order: result.latestOrder }
                  : undefined,
              },
            );
          case "INVALID_STATUS_TRANSITION":
            throw new StaffAppError(
              409,
              "INVALID_STATUS_TRANSITION",
              "Không thể chuyển trạng thái đơn hàng từ trạng thái hiện tại.",
              {
                details: result.latestOrder
                  ? { currentStatus: result.latestOrder.status, order: result.latestOrder }
                  : undefined,
              },
            );
        }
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
        switch (result.reason) {
          case "NOT_FOUND":
            throw new StaffAppError(404, "NOT_FOUND", "Không tìm thấy món trong đơn hàng.");
          case "SESSION_CLOSED":
            throw new StaffAppError(
              409,
              "SESSION_CLOSED",
              "Phiên bàn đã đóng, không thể thao tác món.",
              {
                details: result.latestOrder
                  ? { order: result.latestOrder, item: result.latestItem }
                  : undefined,
              },
            );
          case "STATUS_CONFLICT":
            throw new StaffAppError(
              409,
              "STATUS_CONFLICT",
              "Trạng thái món đã được cập nhật bởi nhân viên khác.",
              {
                details: result.latestItem
                  ? {
                      currentStatus: result.latestItem.status,
                      item: result.latestItem,
                      order: result.latestOrder,
                    }
                  : undefined,
              },
            );
          case "ORDER_NOT_CONFIRMED":
            throw new StaffAppError(
              409,
              "ORDER_NOT_CONFIRMED",
              "Đơn hàng đang chờ duyệt. Vui lòng duyệt đơn trước khi chế biến.",
              {
                details: result.latestOrder
                  ? {
                      currentOrderStatus: result.latestOrder.status,
                      order: result.latestOrder,
                      item: result.latestItem,
                    }
                  : undefined,
              },
            );
          case "INVALID_STATUS_TRANSITION":
            throw new StaffAppError(
              409,
              "INVALID_STATUS_TRANSITION",
              "Không thể chuyển trạng thái món từ trạng thái hiện tại.",
              {
                details: result.latestItem
                  ? {
                      currentStatus: result.latestItem.status,
                      item: result.latestItem,
                      order: result.latestOrder,
                    }
                  : undefined,
              },
            );
        }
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

    async getSessionBill(storeId: string, sessionId: string): Promise<StaffSessionBillResponse> {
      const record = await repository.getSessionBillRecord(storeId, sessionId);
      if (!record) {
        throw new StaffAppError(404, "NOT_FOUND", "Không tìm thấy phiên bàn.");
      }

      const subtotalAmount = calculateSessionSubtotalAmount(record.orders);
      const breakdown = calculateBillBreakdown({
        subtotalAmount,
        discountAmount: 0,
        taxRateBps: record.taxRateBps,
      });

      const hasPendingOrders = record.orders.some((order) => order.status === "PENDING");
      let unservedActiveItemsCount = 0;
      let hasServedItem = false;

      for (const order of record.orders) {
        for (const item of order.items) {
          if (item.status === "SERVED") {
            hasServedItem = true;
          }
          if (order.status === "REJECTED" || order.status === "CANCELLED") {
            continue;
          }
          if (item.status !== "CANCELLED" && item.status !== "SERVED") {
            unservedActiveItemsCount += 1;
          }
        }
      }

      const canCancelSession =
        (record.session.status === "OPEN" || record.session.status === "BILL_REQUESTED") &&
        record.existingPayment === null &&
        !hasServedItem;

      return {
        session: record.session,
        table: record.table,
        orders: record.orders,
        openServiceRequests: record.openServiceRequests,
        subtotalAmount,
        taxRateBps: record.taxRateBps,
        defaultTaxAmount: breakdown.taxAmount,
        defaultTotalAmount: breakdown.totalAmount,
        vietqr: record.vietqr,
        existingPayment: record.existingPayment,
        hasPendingOrders,
        unservedActiveItemsCount,
        canCancelSession,
      };
    },

    async checkoutSession(
      user: StaffUserInfo,
      sessionId: string,
      input: CheckoutSessionBody,
    ): Promise<StaffCheckoutSessionResponse> {
      const result = await repository.checkoutSessionInTransaction({
        storeId: user.storeId,
        sessionId,
        userId: user.id,
        method: input.method,
        discountAmount: input.discountAmount,
        referenceCode: input.referenceCode ?? null,
      });

      if (!result.ok) {
        switch (result.reason) {
          case "NOT_FOUND":
            throw new StaffAppError(404, "NOT_FOUND", "Không tìm thấy phiên bàn.");
          case "SESSION_CLOSED":
            throw new StaffAppError(
              409,
              "SESSION_CLOSED",
              "Phiên bàn đã đóng hoặc đã hủy trước đó.",
            );
          case "SESSION_ALREADY_PAID":
            throw new StaffAppError(
              409,
              "SESSION_ALREADY_PAID",
              "Phiên bàn này đã được ghi nhận thanh toán trước đó.",
            );
          case "PENDING_ORDERS_EXIST":
            throw new StaffAppError(
              409,
              "PENDING_ORDERS_EXIST",
              "Còn đơn hàng đang chờ duyệt. Vui lòng duyệt hoặc từ chối hết đơn chờ trước khi thu tiền.",
            );
          case "INVALID_DISCOUNT":
            throw new StaffAppError(
              400,
              "VALIDATION_ERROR",
              "Số tiền giảm giá không được vượt quá tạm tính.",
              {
                details: {
                  subtotalAmount: result.subtotalAmount,
                  discountAmount: input.discountAmount,
                },
              },
            );
        }
      }

      return {
        payment: result.payment,
        session: result.session,
        resolvedRequestsCount: result.resolvedRequestsCount,
      };
    },

    async transferSessionTable(
      user: StaffUserInfo,
      sessionId: string,
      input: TransferSessionTableBody,
    ): Promise<StaffTransferTableResponse> {
      const result = await repository.transferSessionTableInTransaction({
        storeId: user.storeId,
        sessionId,
        targetTableId: input.targetTableId,
      });

      if (!result.ok) {
        switch (result.reason) {
          case "NOT_FOUND":
            throw new StaffAppError(404, "NOT_FOUND", "Không tìm thấy phiên bàn.");
          case "SESSION_CLOSED":
            throw new StaffAppError(
              409,
              "SESSION_CLOSED",
              "Phiên bàn đã kết thúc, không thể chuyển bàn.",
            );
          case "SAME_TABLE":
            throw new StaffAppError(400, "VALIDATION_ERROR", "Bàn đích phải khác bàn hiện tại.");
          case "TARGET_TABLE_NOT_FOUND":
            throw new StaffAppError(
              404,
              "NOT_FOUND",
              "Không tìm thấy bàn đích hoặc bàn đích đang tạm ngưng.",
            );
          case "TARGET_TABLE_OCCUPIED":
            throw new StaffAppError(
              409,
              "TARGET_TABLE_OCCUPIED",
              "Bàn đích hiện đang có khách phục vụ. Vui lòng chọn bàn trống khác.",
            );
        }
      }

      return {
        session: result.session,
        fromTableId: result.fromTableId,
        toTable: result.toTable,
      };
    },

    async cancelSession(
      user: StaffUserInfo,
      sessionId: string,
      input: CancelSessionBody,
    ): Promise<StaffCancelSessionResponse> {
      const result = await repository.cancelSessionInTransaction({
        storeId: user.storeId,
        sessionId,
        userId: user.id,
        cancelReason: input.cancelReason,
      });

      if (!result.ok) {
        switch (result.reason) {
          case "NOT_FOUND":
            throw new StaffAppError(404, "NOT_FOUND", "Không tìm thấy phiên bàn.");
          case "SESSION_CLOSED":
            throw new StaffAppError(
              409,
              "SESSION_CLOSED",
              "Phiên bàn đã đóng hoặc đã hủy trước đó.",
            );
          case "SESSION_ALREADY_PAID":
            throw new StaffAppError(
              409,
              "SESSION_ALREADY_PAID",
              "Phiên bàn đã thanh toán, không thể hủy.",
            );
          case "SESSION_HAS_SERVED_ITEMS":
            throw new StaffAppError(
              409,
              "SESSION_HAS_SERVED_ITEMS",
              "Phiên đã có món phục vụ ra bàn, không thể hủy trắng phiên. Vui lòng thanh toán hoặc xử lý từng món.",
            );
        }
      }

      return {
        session: result.session,
        cancelledOrdersCount: result.cancelledOrdersCount,
        resolvedRequestsCount: result.resolvedRequestsCount,
      };
    },
  };
}

export type StaffService = ReturnType<typeof createStaffService>;
