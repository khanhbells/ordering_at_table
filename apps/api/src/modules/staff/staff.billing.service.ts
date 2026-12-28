import {
  type CancelSessionBody,
  type CheckoutSessionBody,
  type StaffCancelSessionResponse,
  type StaffCheckoutSessionResponse,
  type StaffOrderInfo,
  type StaffSessionBillResponse,
  type StaffTransferTableResponse,
  type StaffUserInfo,
  type TransferSessionTableBody,
  calculateBillBreakdown,
  calculateSessionSubtotalAmount,
} from "@ordering-at-table/shared";
import { StaffAppError } from "./staff.errors.js";
import type { StaffRepository } from "./staff.repository.js";

function summarizeSessionBillOrders(orders: StaffOrderInfo[]): {
  hasPendingOrders: boolean;
  unservedActiveItemsCount: number;
  hasServedItem: boolean;
} {
  let hasPendingOrders = false;
  let unservedActiveItemsCount = 0;
  let hasServedItem = false;

  for (const order of orders) {
    if (order.status === "PENDING") {
      hasPendingOrders = true;
    }
    const orderIsCancelled = order.status === "REJECTED" || order.status === "CANCELLED";
    for (const item of order.items) {
      if (item.status === "SERVED") {
        hasServedItem = true;
      }
      if (!orderIsCancelled && item.status !== "CANCELLED" && item.status !== "SERVED") {
        unservedActiveItemsCount += 1;
      }
    }
  }

  return { hasPendingOrders, unservedActiveItemsCount, hasServedItem };
}

export function createStaffBillingService(repository: StaffRepository) {
  return {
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
      const { hasPendingOrders, unservedActiveItemsCount, hasServedItem } =
        summarizeSessionBillOrders(record.orders);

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
