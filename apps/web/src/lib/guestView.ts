import {
  CALL_STAFF_NOTE_MAX_LENGTH,
  type GuestGeofenceResult,
  type GuestMenuCategory,
  type GuestMenuItem,
  type GuestModifierGroup,
  type OrderItemStatus,
  type OrderStatus,
} from "@ordering-at-table/shared";
import { formatVnd } from "./currency.js";

/**
 * Extracts the QR token from a guest table URL path such as "/t/qr-b01-demo".
 */
export function extractQrTokenFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/t\/([^/]+)\/?$/);
  if (!match?.[1]) {
    return null;
  }
  try {
    const decoded = decodeURIComponent(match[1]).trim();
    return decoded.length > 0 ? decoded : null;
  } catch {
    return null;
  }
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
