import type { StaffApiErrorCode } from "@ordering-at-table/shared";
import { HttpAppError } from "../../lib/httpError.js";
import type {
  OrderItemTransitionTxResult,
  OrderTransitionTxResult,
} from "./staff.repository.types.js";

export class StaffAppError extends HttpAppError<StaffApiErrorCode> {}

export function throwOrderTransitionError(
  result: Extract<OrderTransitionTxResult, { ok: false }>,
): never {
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

export function throwOrderItemTransitionError(
  result: Extract<OrderItemTransitionTxResult, { ok: false }>,
): never {
  switch (result.reason) {
    case "NOT_FOUND":
      throw new StaffAppError(404, "NOT_FOUND", "Không tìm thấy món trong đơn hàng.");
    case "SESSION_CLOSED":
      throw new StaffAppError(409, "SESSION_CLOSED", "Phiên bàn đã đóng, không thể thao tác món.", {
        details: result.latestOrder
          ? { order: result.latestOrder, item: result.latestItem }
          : undefined,
      });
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
