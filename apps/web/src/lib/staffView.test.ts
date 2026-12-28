import {
  CANCEL_REASON_MAX_LENGTH,
  type StaffOrderInfo,
  type StaffServiceRequestInfo,
} from "@ordering-at-table/shared";
import { describe, expect, it } from "vitest";
import {
  appendQuickCancelReason,
  buildStaffAlertSnapshot,
  findStaffOrderById,
  findStaffOrderItemById,
  findStaffTableBySessionId,
  getServiceRequestTypeLabel,
  getStaffLocationNotice,
  getStaffTableSessionBadge,
  getTransferTargetTables,
  groupTablesByArea,
  hasNewStaffAlert,
  isStaffSessionActionable,
  parseAppRoute,
  parseDiscountInput,
} from "./staffView.js";

function makeOrder(overrides: Partial<StaffOrderInfo> = {}): StaffOrderInfo {
  return {
    id: "order-1",
    storeId: "store-1",
    tableSessionId: "session-1",
    tableId: "table-1",
    tableCode: "T01",
    tableName: "Bàn 01",
    areaName: "Tầng 1",
    sessionCode: "20261225-T01-01",
    sessionStatus: "OPEN",
    orderNumber: 1,
    guestDeviceId: null,
    guestName: null,
    status: "PENDING",
    locationStatus: "VERIFIED",
    distanceMeters: 10,
    gpsAccuracyM: 8,
    note: null,
    confirmedBy: null,
    confirmedAt: null,
    createdAt: "2026-12-25T03:00:00.000Z",
    updatedAt: "2026-12-25T03:00:00.000Z",
    items: [
      {
        id: "item-1",
        orderId: "order-1",
        menuItemId: "menu-1",
        itemNameSnapshot: "Phở Bò",
        unitPriceSnapshot: 65000,
        modifiersPriceTotal: 0,
        modifiersSnapshot: [],
        quantity: 1,
        lineTotal: 65000,
        status: "PENDING",
        note: null,
        cancelReason: null,
        createdAt: "2026-12-25T03:00:00.000Z",
      },
    ],
    ...overrides,
  };
}

function makeRequest(overrides: Partial<StaffServiceRequestInfo> = {}): StaffServiceRequestInfo {
  return {
    id: "req-1",
    storeId: "store-1",
    tableSessionId: "session-1",
    tableId: "table-1",
    tableCode: "T01",
    tableName: "Bàn 01",
    areaName: "Tầng 1",
    sessionCode: "20261225-T01-01",
    type: "CALL_STAFF",
    note: null,
    status: "OPEN",
    resolvedBy: null,
    createdAt: "2026-12-25T03:00:00.000Z",
    resolvedAt: null,
    ...overrides,
  };
}

describe("parseAppRoute", () => {
  it("parses home, guest QR, /staff/login, /staff, and /admin routes", () => {
    expect(parseAppRoute("/")).toEqual({ kind: "home" });
    expect(parseAppRoute("/t/qr-b01-demo")).toEqual({ kind: "guest", qrToken: "qr-b01-demo" });
    expect(parseAppRoute("/staff/login")).toEqual({ kind: "staff_login" });
    expect(parseAppRoute("/staff/login/")).toEqual({ kind: "staff_login" });
    expect(parseAppRoute("/staff")).toEqual({ kind: "staff_board" });
    expect(parseAppRoute("/staff/")).toEqual({ kind: "staff_board" });
    expect(parseAppRoute("/admin")).toEqual({ kind: "admin" });
    expect(parseAppRoute("/admin/")).toEqual({ kind: "admin" });
  });
});

describe("appendQuickCancelReason (G3)", () => {
  it("joins chips cleanly and blocks updates exceeding CANCEL_REASON_MAX_LENGTH (200)", () => {
    expect(appendQuickCancelReason("", "Hết nguyên liệu")).toBe("Hết nguyên liệu");
    expect(appendQuickCancelReason("Hết nguyên liệu", "Khách báo hủy")).toBe(
      "Hết nguyên liệu, Khách báo hủy",
    );

    const nearLimit = "a".repeat(CANCEL_REASON_MAX_LENGTH - 3);
    expect(appendQuickCancelReason(nearLimit, "Hết nguyên liệu")).toBe(nearLimit);
    expect(appendQuickCancelReason(nearLimit, "abc")).toBe(nearLimit);
    expect(appendQuickCancelReason(nearLimit, "a")).toBe(`${nearLimit}, a`);
  });
});

describe("modal lookup helpers by ID (G2)", () => {
  it("resolves freshest order and item from polled orders list by ID", () => {
    const firstOrder = makeOrder({ status: "PENDING" });
    const firstItem = firstOrder.items[0];
    expect(firstItem).toBeDefined();
    if (!firstItem) {
      return;
    }

    const polled = [
      makeOrder({
        status: "CONFIRMED",
        items: [
          {
            ...firstItem,
            status: "PREPARING",
          },
        ],
      }),
    ];

    expect(findStaffOrderById(polled, "order-1")?.status).toBe("CONFIRMED");
    expect(findStaffOrderItemById(polled, "item-1")?.item.status).toBe("PREPARING");
    expect(findStaffOrderById(polled, "missing")).toBeNull();
    expect(findStaffOrderItemById(polled, null)).toBeNull();
  });
});

describe("hasNewStaffAlert", () => {
  it("ignores initial load and triggers only when new PENDING order or OPEN CALL_STAFF arrives", () => {
    const o1 = makeOrder({ id: "o1", status: "PENDING" });
    const r1 = makeRequest({ id: "r1", status: "OPEN" });
    expect(hasNewStaffAlert(null, [o1], [r1])).toBe(false);

    const snap = buildStaffAlertSnapshot([o1], [r1]);
    expect(hasNewStaffAlert(snap, [o1], [r1])).toBe(false);

    const o2Confirmed = makeOrder({ id: "o2", status: "CONFIRMED" });
    expect(hasNewStaffAlert(snap, [o1, o2Confirmed], [r1])).toBe(false);

    const o3Pending = makeOrder({ id: "o3", status: "PENDING" });
    expect(hasNewStaffAlert(snap, [o1, o3Pending], [r1])).toBe(true);

    const r2CallStaff = makeRequest({ id: "r2", status: "OPEN", type: "CALL_STAFF" });
    expect(hasNewStaffAlert(snap, [o1], [r1, r2CallStaff])).toBe(true);

    const r3Bill = makeRequest({ id: "r3", status: "OPEN", type: "REQUEST_BILL" });
    expect(hasNewStaffAlert(snap, [o1], [r1, r3Bill])).toBe(true);
  });
});

describe("badges & table grouping", () => {
  it("renders GPS_UNAVAILABLE notice and groups tables by area", () => {
    const notice = getStaffLocationNotice({
      locationStatus: "GPS_UNAVAILABLE",
      distanceMeters: 150,
      gpsAccuracyM: 30,
    });
    expect(notice?.isWarning).toBe(true);
    expect(notice?.label).toContain("Chưa có GPS");
    expect(notice?.meta).toBe("Khoảng cách 150m · Sai số GPS ±30m");

    expect(getStaffTableSessionBadge(null).label).toBe("Trống");
    expect(
      getStaffTableSessionBadge({
        id: "s1",
        sessionCode: "C1",
        status: "BILL_REQUESTED",
        openedAt: "",
        activeOrdersCount: 1,
        pendingOrdersCount: 0,
        hasOpenCallStaff: false,
        hasOpenBillRequest: true,
        sessionSubtotalAmount: 50000,
      }).label,
    ).toBe("Chờ thanh toán");

    const grouped = groupTablesByArea([
      {
        id: "t1",
        code: "T01",
        name: "Bàn 01",
        capacity: 4,
        areaId: "a1",
        areaName: "Tầng 1",
        activeSession: null,
      },
      {
        id: "t2",
        code: "T02",
        name: "Bàn 02",
        capacity: 4,
        areaId: null,
        areaName: null,
        activeSession: null,
      },
    ]);
    expect(grouped.map((g) => g.areaName)).toEqual(["Tầng 1", "Khu vực chung"]);
  });

  it("identifies actionable session statuses and formats service request type labels", () => {
    expect(isStaffSessionActionable("OPEN")).toBe(true);
    expect(isStaffSessionActionable("BILL_REQUESTED")).toBe(true);
    expect(isStaffSessionActionable("CLOSED")).toBe(false);
    expect(isStaffSessionActionable("CANCELLED")).toBe(false);

    expect(getServiceRequestTypeLabel("CALL_STAFF")).toBe("Gọi nhân viên");
    expect(getServiceRequestTypeLabel("REQUEST_BILL")).toBe("Gọi thanh toán");
    expect(getServiceRequestTypeLabel("OTHER")).toBe("Yêu cầu khác");
  });

  it("validates discount input and filters eligible transfer target tables", () => {
    expect(parseDiscountInput("", 100000)).toEqual({ valid: true, amount: 0 });
    expect(parseDiscountInput("25000", 100000)).toEqual({ valid: true, amount: 25000 });
    expect(parseDiscountInput("-500", 100000).valid).toBe(false);
    expect(parseDiscountInput("12.5", 100000).valid).toBe(false);
    expect(parseDiscountInput("150000", 100000).valid).toBe(false);

    const tables = [
      {
        id: "t1",
        code: "T01",
        name: "Bàn 01",
        capacity: 4,
        areaId: "a1",
        areaName: "Tầng 1",
        activeSession: {
          id: "s1",
          sessionCode: "C1",
          status: "OPEN" as const,
          openedAt: "",
          activeOrdersCount: 1,
          pendingOrdersCount: 0,
          hasOpenCallStaff: false,
          hasOpenBillRequest: false,
          sessionSubtotalAmount: 50000,
        },
      },
      {
        id: "t2",
        code: "T02",
        name: "Bàn 02",
        capacity: 4,
        areaId: "a1",
        areaName: "Tầng 1",
        activeSession: null,
      },
      {
        id: "t3",
        code: "T03",
        name: "Bàn 03",
        capacity: 6,
        areaId: "a1",
        areaName: "Tầng 1",
        activeSession: {
          id: "s3",
          sessionCode: "C3",
          status: "BILL_REQUESTED" as const,
          openedAt: "",
          activeOrdersCount: 1,
          pendingOrdersCount: 0,
          hasOpenCallStaff: false,
          hasOpenBillRequest: true,
          sessionSubtotalAmount: 80000,
        },
      },
    ];

    expect(getTransferTargetTables(tables, "t1").map((t) => t.id)).toEqual(["t2"]);
    expect(findStaffTableBySessionId(tables, "s1")?.id).toBe("t1");
    expect(findStaffTableBySessionId(tables, "missing")).toBeNull();
  });
});
