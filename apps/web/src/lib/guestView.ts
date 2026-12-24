import {
  CALL_STAFF_NOTE_MAX_LENGTH,
  type GuestGeofenceResult,
  type GuestMenuCategory,
  type GuestMenuItem,
  type GuestModifierGroup,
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
