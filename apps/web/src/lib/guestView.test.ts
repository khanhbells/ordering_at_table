import type { GuestMenuCategory } from "@ordering-at-table/shared";
import { describe, expect, it } from "vitest";
import {
  appendQuickStaffNote,
  extractQrTokenFromPath,
  findMenuItemById,
  formatGuestApiErrorMessage,
  formatPriceDelta,
  getGeofenceStatusBadge,
  getModifierRuleLabel,
} from "./guestView.js";

describe("guestView helpers", () => {
  it("extracts QR token from /t/:qrToken paths and ignores other routes", () => {
    expect(extractQrTokenFromPath("/")).toBeNull();
    expect(extractQrTokenFromPath("/admin/tables")).toBeNull();
    expect(extractQrTokenFromPath("/t/qr-b01-demo")).toBe("qr-b01-demo");
    expect(extractQrTokenFromPath("/t/qr-b01-demo/")).toBe("qr-b01-demo");
    expect(extractQrTokenFromPath("/t/ban%2001")).toBe("ban 01");
  });

  it("formats modifier selection rules and price deltas clearly", () => {
    expect(
      getModifierRuleLabel({
        id: "1",
        name: "Size",
        selectionType: "SINGLE",
        isRequired: true,
        minSelect: 1,
        maxSelect: 1,
        sortOrder: 1,
        options: [],
      }),
    ).toBe("Bắt buộc · Chọn 1");

    expect(
      getModifierRuleLabel({
        id: "2",
        name: "Topping",
        selectionType: "MULTIPLE",
        isRequired: false,
        minSelect: 0,
        maxSelect: 3,
        sortOrder: 2,
        options: [],
      }),
    ).toBe("Tùy chọn · Chọn tối đa 3");

    expect(formatPriceDelta(0)).toBe("Miễn phí");
    expect(formatPriceDelta(8000)).toBe("+8.000 ₫");
  });

  it("returns accurate geofence fallback badge for staff-confirm vs PIN bypass", () => {
    expect(getGeofenceStatusBadge(null)).toBeNull();
    expect(
      getGeofenceStatusBadge({
        allowed: true,
        locationStatus: "VERIFIED",
        distanceMeters: 20,
        requiresStaffConfirm: false,
        requiresPin: false,
      }),
    ).toBeNull();
    expect(
      getGeofenceStatusBadge({
        allowed: true,
        locationStatus: "GPS_UNAVAILABLE",
        distanceMeters: null,
        requiresStaffConfirm: true,
        requiresPin: false,
      }),
    ).toBe("Chưa có GPS · Nhân viên xác nhận tại bàn");
    expect(
      getGeofenceStatusBadge({
        allowed: true,
        locationStatus: "GPS_UNAVAILABLE",
        distanceMeters: null,
        requiresStaffConfirm: false,
        requiresPin: true,
      }),
    ).toBe("Chưa có GPS · Đã xác thực bằng mã PIN bàn");
  });

  it("resolves latest item snapshot by ID across categories", () => {
    const categories: GuestMenuCategory[] = [
      {
        id: "cat-1",
        name: "Món chính",
        sortOrder: 1,
        items: [
          {
            id: "item-1",
            categoryId: "cat-1",
            name: "Phở bò",
            description: null,
            basePrice: 55000,
            imageUrl: null,
            isAvailable: false,
            sortOrder: 1,
            modifierGroups: [],
          },
        ],
      },
    ];

    expect(findMenuItemById(categories, null)).toBeNull();
    expect(findMenuItemById(categories, "missing")).toBeNull();
    expect(findMenuItemById(categories, "item-1")?.isAvailable).toBe(false);
  });

  it("prevents quick note chips from exceeding maximum note length", () => {
    expect(appendQuickStaffNote("", "Xin thêm khăn giấy", 300)).toBe("Xin thêm khăn giấy");
    expect(appendQuickStaffNote("Xin thêm khăn giấy", "Xin thêm đá", 300)).toBe(
      "Xin thêm khăn giấy, Xin thêm đá",
    );

    const nearLimit = "a".repeat(295);
    expect(appendQuickStaffNote(nearLimit, "Xin thêm khăn giấy", 300)).toBe(nearLimit);
  });

  it("formats 429 TOO_MANY_REQUESTS, TOO_MANY_PENDING_ORDERS, and 413 PAYLOAD_TOO_LARGE politely (AC-12)", () => {
    expect(
      formatGuestApiErrorMessage({
        code: "TOO_MANY_REQUESTS",
        message: "Raw server text",
        retryAfterSeconds: 25,
      }),
    ).toBe("Bạn thao tác hơi nhanh. Vui lòng chờ khoảng 25 giây rồi thử lại.");

    expect(
      formatGuestApiErrorMessage({
        code: "TOO_MANY_REQUESTS",
        message: "Raw server text",
        details: { retryAfterSeconds: 12 },
      }),
    ).toBe("Bạn thao tác hơi nhanh. Vui lòng chờ khoảng 12 giây rồi thử lại.");

    expect(
      formatGuestApiErrorMessage({
        code: "TOO_MANY_REQUESTS",
        message: "Raw server text",
      }),
    ).toBe("Bạn thao tác hơi nhanh. Vui lòng chờ một chút rồi thử lại.");

    expect(
      formatGuestApiErrorMessage({
        code: "TOO_MANY_PENDING_ORDERS",
        message: "Raw server text",
        details: { maxPendingOrders: 5 },
      }),
    ).toBe(
      "Bàn đang có tối đa 5 đơn chờ nhân viên xác nhận. Vui lòng chờ nhân viên duyệt đơn trước khi đặt thêm.",
    );

    expect(
      formatGuestApiErrorMessage({
        code: "TOO_MANY_PENDING_ORDERS",
        message: "Raw server text",
      }),
    ).toBe(
      "Bàn đang có nhiều đơn chờ nhân viên xác nhận. Vui lòng chờ nhân viên duyệt đơn trước khi đặt thêm.",
    );

    expect(
      formatGuestApiErrorMessage({
        code: "PAYLOAD_TOO_LARGE",
        message: "Raw server text",
      }),
    ).toContain("quá lớn");

    expect(
      formatGuestApiErrorMessage({
        code: "GEOFENCE_OUT_OF_RANGE",
        message: "Bạn đang ở ngoài phạm vi quán.",
      }),
    ).toBe("Bạn đang ở ngoài phạm vi quán.");
  });
});
