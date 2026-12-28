import type { OrderItemStatus, OrderStatus } from "../constants.js";
import type { StaffOrderAction } from "./schemas.js";

/**
 * Derives the parent order status from its current order_items statuses
 * so round-level and item-level updates never drift out of sync.
 */
export function deriveOrderStatusFromItems(
  currentOrderStatus: OrderStatus,
  itemStatuses: readonly OrderItemStatus[],
): OrderStatus {
  if (currentOrderStatus === "REJECTED") {
    return "REJECTED";
  }

  const activeItems = itemStatuses.filter((status) => status !== "CANCELLED");
  if (activeItems.length === 0) {
    return "CANCELLED";
  }

  if (currentOrderStatus === "PENDING") {
    return "PENDING";
  }

  if (activeItems.every((status) => status === "SERVED")) {
    return "SERVED";
  }

  if (
    activeItems.every((status) => status === "READY" || status === "SERVED") &&
    activeItems.some((status) => status === "READY")
  ) {
    return "READY";
  }

  if (
    activeItems.some(
      (status) => status === "PREPARING" || status === "READY" || status === "SERVED",
    )
  ) {
    return "PREPARING";
  }

  return "CONFIRMED";
}

/**
 * Lists valid round-level actions for an order given its status and item statuses.
 */
export function getAllowedOrderActions(
  orderStatus: OrderStatus,
  itemStatuses: readonly OrderItemStatus[],
): StaffOrderAction[] {
  const hasServedItem = itemStatuses.some((status) => status === "SERVED");

  switch (orderStatus) {
    case "PENDING":
      return ["CONFIRM", "REJECT"];
    case "CONFIRMED":
      return hasServedItem
        ? ["START_PREPARING", "MARK_READY"]
        : ["START_PREPARING", "MARK_READY", "CANCEL"];
    case "PREPARING":
      return hasServedItem
        ? ["MARK_READY", "MARK_SERVED"]
        : ["MARK_READY", "MARK_SERVED", "CANCEL"];
    case "READY":
      return hasServedItem ? ["MARK_SERVED"] : ["MARK_SERVED", "CANCEL"];
    case "SERVED":
    case "REJECTED":
    case "CANCELLED":
      return [];
  }
}

/**
 * Lists valid item-level target statuses given the parent order status and item status.
 * Per ADR-0002, items in a PENDING order cannot advance until the order is confirmed.
 */
export function getAllowedOrderItemTargets(
  orderStatus: OrderStatus,
  itemStatus: OrderItemStatus,
): OrderItemStatus[] {
  if (orderStatus === "REJECTED" || orderStatus === "CANCELLED" || orderStatus === "SERVED") {
    return [];
  }

  if (itemStatus === "SERVED" || itemStatus === "CANCELLED") {
    return [];
  }

  if (orderStatus === "PENDING") {
    return ["CANCELLED"];
  }

  switch (itemStatus) {
    case "PENDING":
      return ["PREPARING", "CANCELLED"];
    case "PREPARING":
      return ["READY", "CANCELLED"];
    case "READY":
      return ["SERVED", "CANCELLED"];
  }
}
