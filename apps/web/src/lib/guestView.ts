/**
 * Guest UI Pure View Formatting & Error Mapping Helpers.
 *
 * Responsibility:
 * - Provides deterministic, framework-free formatters for modifier labels, price deltas,
 *   geofence fallback badges, order/item status badges, quick note concatenation, and
 *   polite Vietnamese error messages for anti-abuse responses (`429`, `413`).
 *
 * Flow:
 * - API error / domain DTO -> pure helper -> rendered in Guest pages, banners, and modal alerts.
 *
 * Key Invariants / Edge Cases:
 * - `formatGuestApiErrorMessage` prefers header-derived `retryAfterSeconds`, falls back to
 *   `details.retryAfterSeconds`, and always renders a polite message even if both are absent.
 * - `appendQuickStaffNote` enforces `maxLength` in JS because HTML `maxLength` does not block
 *   programmatic button updates (`G3`).
 */

import {
  CALL_STAFF_NOTE_MAX_LENGTH,
  type GuestApiErrorCode,
  type GuestGeofenceResult,
  type GuestMenuCategory,
  type GuestMenuItem,
  type GuestModifierGroup,
  type OrderItemStatus,
  type OrderStatus,
} from "@ordering-at-table/shared";
import { formatVnd } from "./currency.js";

export { extractQrTokenFromPath } from "./routing.js";

export interface GuestApiErrorLike {
  code: GuestApiErrorCode;
  message: string;
  retryAfterSeconds?: number;
  details?: Record<string, unknown>;
}

function extractPositiveNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Formats guest API errors into polite, actionable Vietnamese messages for banners,
 * blocked views, and modal `role="alert"` boxes—specifically handling `429 TOO_MANY_REQUESTS`,
 * `429 TOO_MANY_PENDING_ORDERS`, and `413 PAYLOAD_TOO_LARGE`.
 */
export function formatGuestApiErrorMessage(error: GuestApiErrorLike): string {
  // Step 1: Handle per-IP / per-session rate limit rejections with optional Retry-After hint.
  if (error.code === "TOO_MANY_REQUESTS") {
    const retrySeconds =
      extractPositiveNumber(error.retryAfterSeconds) ??
      extractPositiveNumber(error.details?.retryAfterSeconds);
    if (retrySeconds !== null) {
      return `Bạn thao tác hơi nhanh. Vui lòng chờ khoảng ${Math.ceil(retrySeconds)} giây rồi thử lại.`;
    }
    return "Bạn thao tác hơi nhanh. Vui lòng chờ một chút rồi thử lại.";
  }

  // Step 2: Handle atomic per-session PENDING order cap rejections clearly.
  if (error.code === "TOO_MANY_PENDING_ORDERS") {
    const maxPending = extractPositiveNumber(error.details?.maxPendingOrders);
    if (maxPending !== null) {
      return `Bàn đang có tối đa ${Math.floor(maxPending)} đơn chờ nhân viên xác nhận. Vui lòng chờ nhân viên duyệt đơn trước khi đặt thêm.`;
    }
    return "Bàn đang có nhiều đơn chờ nhân viên xác nhận. Vui lòng chờ nhân viên duyệt đơn trước khi đặt thêm.";
  }

  // Step 3: Handle oversized payload rejections cleanly.
  if (error.code === "PAYLOAD_TOO_LARGE") {
    return "Dữ liệu gửi lên quá lớn. Vui lòng rút gọn ghi chú hoặc giảm số lượng món rồi thử lại.";
  }

  return error.message;
}

export function getModifierRuleLabel(group: GuestModifierGroup): string {
  const requirement = group.isRequired ? "Bắt buộc" : "Tùy chọn";
  if (group.selectionType === "SINGLE") {
    return `${requirement} · Chọn 1`;
  }
  if (group.minSelect > 0) {
    return `${requirement} · Chọn ${group.minSelect}–${group.maxSelect}`;
  }
  return `${requirement} · Chọn tối đa ${group.maxSelect}`;
}

export function formatPriceDelta(priceDelta: number): string {
  if (priceDelta === 0) {
    return "Miễn phí";
  }
  return `+${formatVnd(priceDelta)}`;
}

export function formatRequestTime(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return "";
  }
  return parsed.toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Resolves a human-readable header badge for fallback geofence states.
 */
export function getGeofenceStatusBadge(geofence: GuestGeofenceResult | null): string | null {
  if (!geofence) {
    return null;
  }
  if (geofence.requiresStaffConfirm) {
    return "Chưa có GPS · Nhân viên xác nhận tại bàn";
  }
  if (geofence.requiresPin) {
    return "Chưa có GPS · Đã xác thực bằng mã PIN bàn";
  }
  return null;
}

/**
 * Looks up the latest menu item snapshot by ID so open modals stay fresh after polling.
 */
export function findMenuItemById(
  categories: GuestMenuCategory[],
  itemId: string | null,
): GuestMenuItem | null {
  if (!itemId) {
    return null;
  }
  for (const category of categories) {
    const match = category.items.find((item) => item.id === itemId);
    if (match) {
      return match;
    }
  }
  return null;
}

/**
 * Appends a quick suggestion chip to the staff call note without exceeding maxLength.
 */
export function appendQuickStaffNote(
  currentNote: string,
  suggestion: string,
  maxLength = CALL_STAFF_NOTE_MAX_LENGTH,
): string {
  const trimmed = currentNote.trim();
  const next = trimmed ? `${trimmed}, ${suggestion}` : suggestion;
  if (next.length > maxLength) {
    return currentNote;
  }
  return next;
}

export interface StatusBadgeStyle {
  label: string;
  className: string;
}

const ORDER_STATUS_BADGES: Record<OrderStatus, StatusBadgeStyle> = {
  PENDING: { label: "Chờ xác nhận", className: "bg-amber-100 text-amber-800" },
  CONFIRMED: { label: "Đã tiếp nhận", className: "bg-sky-100 text-sky-800" },
  PREPARING: { label: "Đang chế biến", className: "bg-indigo-100 text-indigo-800" },
  READY: { label: "Sẵn sàng phục vụ", className: "bg-teal-100 text-teal-800" },
  SERVED: { label: "Đã phục vụ", className: "bg-emerald-100 text-emerald-800" },
  REJECTED: { label: "Từ chối", className: "bg-rose-100 text-rose-700" },
  CANCELLED: { label: "Đã hủy", className: "bg-stone-200 text-stone-600" },
};

const ORDER_ITEM_STATUS_BADGES: Record<OrderItemStatus, StatusBadgeStyle> = {
  PENDING: { label: "Chờ làm", className: "bg-amber-50 text-amber-800" },
  PREPARING: { label: "Đang làm", className: "bg-indigo-50 text-indigo-800" },
  READY: { label: "Ra món", className: "bg-teal-50 text-teal-800" },
  SERVED: { label: "Đã lên món", className: "bg-emerald-50 text-emerald-800" },
  CANCELLED: { label: "Đã hủy", className: "bg-rose-50 text-rose-700" },
};

export function getOrderStatusBadge(status: OrderStatus): StatusBadgeStyle {
  return ORDER_STATUS_BADGES[status];
}

export function getOrderItemStatusBadge(status: OrderItemStatus): StatusBadgeStyle {
  return ORDER_ITEM_STATUS_BADGES[status];
}
