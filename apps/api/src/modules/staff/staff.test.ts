import crypto from "node:crypto";
import {
  type CreateGuestOrderResponse,
  type GuestMenuResponse,
  type LocationStatus,
  type ModifierSelectionType,
  type OrderItemStatus,
  type OrderStatus,
  type ServiceRequestStatus,
  type ServiceRequestType,
  type StaffApiErrorResponse,
  type StaffBoardResponse,
  type StaffCancelSessionResponse,
  type StaffCheckoutSessionResponse,
  type StaffLoginResponse,
  type StaffLogoutResponse,
  type StaffMenuAvailabilityResponse,
  type StaffOrderInfo,
  type StaffOrderItemInfo,
  type StaffOrderItemMutationResponse,
  type StaffOrderMutationResponse,
  type StaffPaymentInfo,
  type StaffServiceRequestInfo,
  type StaffServiceRequestResolveResponse,
  type StaffSessionBillResponse,
  type StaffToggleMenuItemAvailabilityResponse,
  type StaffToggleModifierOptionAvailabilityResponse,
  type StaffTransferTableResponse,
  type StaffUserInfo,
  type TableSessionStatus,
  calculateBillBreakdown,
  calculateSessionSubtotalAmount,
  deriveOrderStatusFromItems,
  getAllowedOrderActions,
  getAllowedOrderItemTargets,
} from "@ordering-at-table/shared";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../../app.js";
import { STAFF_SESSION_COOKIE_NAME } from "../../lib/authCookie.js";
import { hashPassword } from "../../lib/cryptoAuth.js";
import type {
  GuestRepository,
  GuestSessionRecord,
  OrderableMenuItemRecord,
  StoreGeofenceConfig,
} from "../guest/guest.repository.js";
import type {
  StaffBoardSnapshotData,
  StaffRepository,
  StaffTableBoardRow,
  StaffUserRecord,
} from "./staff.repository.js";

const STORE_1_ID = "10000000-0000-4000-8000-000000000001";
const STORE_2_ID = "10000000-0000-4000-8000-000000000002";
const AREA_1_ID = "20000000-0000-4000-8000-000000000001";
const TABLE_1_ID = "30000000-0000-4000-8000-000000000001";
const TABLE_2_ID = "30000000-0000-4000-8000-000000000002";
const TABLE_OTHER_STORE_ID = "30000000-0000-4000-8000-000000000099";
const CAT_1_ID = "40000000-0000-4000-8000-000000000001";
const ITEM_1_ID = "50000000-0000-4000-8000-000000000001";
const ITEM_INACTIVE_ID = "50000000-0000-4000-8000-000000000002";
const ITEM_OTHER_STORE_ID = "50000000-0000-4000-8000-000000000099";
const GROUP_1_ID = "60000000-0000-4000-8000-000000000001";
const GROUP_OTHER_STORE_ID = "60000000-0000-4000-8000-000000000099";
const OPT_1_ID = "70000000-0000-4000-8000-000000000001";
const OPT_OTHER_STORE_ID = "70000000-0000-4000-8000-000000000099";
const USER_ADMIN_ID = "80000000-0000-4000-8000-000000000001";
const USER_STAFF_ID = "80000000-0000-4000-8000-000000000002";
const USER_DISABLED_ID = "80000000-0000-4000-8000-000000000003";
const USER_STORE2_ID = "80000000-0000-4000-8000-000000000004";
const SESSION_1_ID = "90000000-0000-4000-8000-000000000001";
const SESSION_CLOSED_ID = "90000000-0000-4000-8000-000000000002";
const SESSION_OTHER_STORE_ID = "90000000-0000-4000-8000-000000000099";
const ORDER_1_ID = "a0000000-0000-4000-8000-000000000001";
const ORDER_2_ID = "a0000000-0000-4000-8000-000000000002";
const ORDER_CLOSED_ID = "a0000000-0000-4000-8000-000000000003";
const ORDER_HISTORY_TODAY_ID = "a0000000-0000-4000-8000-000000000004";
const ORDER_OTHER_STORE_ID = "a0000000-0000-4000-8000-000000000099";
const ORDER_ITEM_1_ID = "b0000000-0000-4000-8000-000000000001";
const ORDER_ITEM_2_ID = "b0000000-0000-4000-8000-000000000002";
const ORDER_ITEM_3_ID = "b0000000-0000-4000-8000-000000000003";
const ORDER_ITEM_CLOSED_ID = "b0000000-0000-4000-8000-000000000004";
const ORDER_ITEM_HIST_ID = "b0000000-0000-4000-8000-000000000005";
const ORDER_ITEM_OTHER_STORE_ID = "b0000000-0000-4000-8000-000000000099";
const REQ_1_ID = "c0000000-0000-4000-8000-000000000001";
const REQ_OTHER_STORE_ID = "c0000000-0000-4000-8000-000000000099";

interface InMemoryTableRecord {
  id: string;
  storeId: string;
  areaId: string | null;
  areaName: string | null;
  code: string;
  name: string;
  capacity: number;
  qrToken: string;
  isActive: boolean;
}

interface InMemorySessionRecord extends GuestSessionRecord {
  status: TableSessionStatus;
}

interface InMemoryOrderRecord {
  id: string;
  storeId: string;
  tableSessionId: string;
  orderNumber: number;
  guestDeviceId: string | null;
  guestName: string | null;
  status: OrderStatus;
  locationStatus: LocationStatus;
  distanceMeters: number | null;
  gpsAccuracyM: number | null;
  note: string | null;
  confirmedBy: string | null;
  confirmedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface InMemoryOrderItemRecord extends StaffOrderItemInfo {}

interface InMemoryServiceRequestRecord {
  id: string;
  storeId: string;
  tableSessionId: string;
  type: ServiceRequestType;
  note: string | null;
  status: ServiceRequestStatus;
  resolvedBy: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

interface InMemoryMenuItemRecord {
  id: string;
  storeId: string;
  categoryId: string;
  name: string;
  basePrice: number;
  isAvailable: boolean;
  isActive: boolean;
  sortOrder: number;
}

interface InMemoryModifierOptionRecord {
  id: string;
  groupId: string;
  name: string;
  priceDelta: number;
  isAvailable: boolean;
  sortOrder: number;
}

async function createTestHarness(options?: { cookieSecure?: boolean; corsOrigin?: string }) {
  const adminHash = await hashPassword("AdminPass123!");
  const staffHash = await hashPassword("StaffPass123!");
  const disabledHash = await hashPassword("DisabledPass123!");

  const users: StaffUserRecord[] = [
    {
      id: USER_ADMIN_ID,
      storeId: STORE_1_ID,
      email: "admin@bepnha.local",
      passwordHash: adminHash,
      fullName: "Admin Bếp Nhà",
      role: "ADMIN",
      tokenVersion: 1,
      isActive: true,
    },
    {
      id: USER_STAFF_ID,
      storeId: STORE_1_ID,
      email: "staff@bepnha.local",
      passwordHash: staffHash,
      fullName: "Staff Bếp Nhà",
      role: "STAFF",
      tokenVersion: 1,
      isActive: true,
    },
    {
      id: USER_DISABLED_ID,
      storeId: STORE_1_ID,
      email: "disabled@bepnha.local",
      passwordHash: disabledHash,
      fullName: "Locked User",
      role: "STAFF",
      tokenVersion: 1,
      isActive: false,
    },
    {
      id: USER_STORE2_ID,
      storeId: STORE_2_ID,
      email: "other@store2.local",
      passwordHash: staffHash,
      fullName: "Other Store Staff",
      role: "STAFF",
      tokenVersion: 1,
      isActive: true,
    },
  ];

  const store1: StoreGeofenceConfig = {
    id: STORE_1_ID,
    name: "Bếp Nhà Phở & Trà",
    slug: "bep-nha-pho-tra",
    address: "123 Lê Lợi, Q1",
    geofenceEnabled: false,
    geofenceRadiusM: 100,
    taxRateBps: 800,
    vietqr: {
      bankCode: "MB",
      accountNo: "0901234567",
      accountName: "BEP NHA PHO TRA",
    },
    autoConfirmOrder: true,
    latitude: 10.776889,
    longitude: 106.700806,
    geofenceFallbackMode: "REQUIRE_STAFF_CONFIRM",
  };

  const paymentsList: StaffPaymentInfo[] = [];

  const tables: InMemoryTableRecord[] = [
    {
      id: TABLE_1_ID,
      storeId: STORE_1_ID,
      areaId: AREA_1_ID,
      areaName: "Tầng 1",
      code: "T01",
      name: "Bàn 01",
      capacity: 4,
      qrToken: "qr-b01-demo",
      isActive: true,
    },
    {
      id: TABLE_2_ID,
      storeId: STORE_1_ID,
      areaId: AREA_1_ID,
      areaName: "Tầng 1",
      code: "T02",
      name: "Bàn 02",
      capacity: 4,
      qrToken: "qr-b02-demo",
      isActive: true,
    },
    {
      id: TABLE_OTHER_STORE_ID,
      storeId: STORE_2_ID,
      areaId: null,
      areaName: null,
      code: "T99",
      name: "Bàn Store 2",
      capacity: 4,
      qrToken: "qr-store2",
      isActive: true,
    },
  ];

  const sessions: InMemorySessionRecord[] = [
    {
      id: SESSION_1_ID,
      storeId: STORE_1_ID,
      tableId: TABLE_1_ID,
      sessionCode: "20261225-T01-01",
      sessionPin: null,
      status: "OPEN",
      openedAt: "2026-12-25T03:00:00.000Z",
    },
    {
      id: SESSION_CLOSED_ID,
      storeId: STORE_1_ID,
      tableId: TABLE_1_ID,
      sessionCode: "20261225-T01-OLD",
      sessionPin: null,
      status: "CLOSED",
      openedAt: "2026-12-25T01:00:00.000Z",
    },
    {
      id: SESSION_OTHER_STORE_ID,
      storeId: STORE_2_ID,
      tableId: TABLE_OTHER_STORE_ID,
      sessionCode: "20261225-T99-01",
      sessionPin: null,
      status: "OPEN",
      openedAt: "2026-12-25T03:00:00.000Z",
    },
  ];

  const orders: InMemoryOrderRecord[] = [
    {
      id: ORDER_1_ID,
      storeId: STORE_1_ID,
      tableSessionId: SESSION_1_ID,
      orderNumber: 1,
      guestDeviceId: "dev-1",
      guestName: "An",
      status: "PENDING",
      locationStatus: "GPS_UNAVAILABLE",
      distanceMeters: null,
      gpsAccuracyM: null,
      note: "Ít hành",
      confirmedBy: null,
      confirmedAt: null,
      createdAt: "2026-12-25T03:05:00.000Z",
      updatedAt: "2026-12-25T03:05:00.000Z",
    },
    {
      id: ORDER_2_ID,
      storeId: STORE_1_ID,
      tableSessionId: SESSION_1_ID,
      orderNumber: 2,
      guestDeviceId: "dev-2",
      guestName: "Bình",
      status: "CONFIRMED",
      locationStatus: "VERIFIED",
      distanceMeters: 12,
      gpsAccuracyM: 10,
      note: null,
      confirmedBy: USER_STAFF_ID,
      confirmedAt: "2026-12-25T03:06:00.000Z",
      createdAt: "2026-12-25T03:06:00.000Z",
      updatedAt: "2026-12-25T03:06:00.000Z",
    },
    {
      id: ORDER_CLOSED_ID,
      storeId: STORE_1_ID,
      tableSessionId: SESSION_CLOSED_ID,
      orderNumber: 1,
      guestDeviceId: null,
      guestName: null,
      status: "CONFIRMED",
      locationStatus: "BYPASSED",
      distanceMeters: null,
      gpsAccuracyM: null,
      note: null,
      confirmedBy: USER_STAFF_ID,
      confirmedAt: "2026-12-25T01:05:00.000Z",
      createdAt: "2026-12-25T01:05:00.000Z",
      updatedAt: "2026-12-25T01:05:00.000Z",
    },
    {
      id: ORDER_HISTORY_TODAY_ID,
      storeId: STORE_1_ID,
      tableSessionId: SESSION_CLOSED_ID,
      orderNumber: 2,
      guestDeviceId: null,
      guestName: "Lịch sử hôm nay",
      status: "SERVED",
      locationStatus: "VERIFIED",
      distanceMeters: 5,
      gpsAccuracyM: 8,
      note: null,
      confirmedBy: USER_STAFF_ID,
      confirmedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: ORDER_OTHER_STORE_ID,
      storeId: STORE_2_ID,
      tableSessionId: SESSION_OTHER_STORE_ID,
      orderNumber: 1,
      guestDeviceId: null,
      guestName: null,
      status: "PENDING",
      locationStatus: "VERIFIED",
      distanceMeters: 5,
      gpsAccuracyM: 5,
      note: null,
      confirmedBy: null,
      confirmedAt: null,
      createdAt: "2026-12-25T03:07:00.000Z",
      updatedAt: "2026-12-25T03:07:00.000Z",
    },
  ];

  const orderItems: InMemoryOrderItemRecord[] = [
    {
      id: ORDER_ITEM_1_ID,
      orderId: ORDER_1_ID,
      menuItemId: ITEM_1_ID,
      itemNameSnapshot: "Phở Bò Đặc Biệt",
      unitPriceSnapshot: 65000,
      modifiersPriceTotal: 8000,
      modifiersSnapshot: [{ group: "Size", option: "Size L", price_delta: 8000 }],
      quantity: 2,
      lineTotal: 146000,
      status: "PENDING",
      note: null,
      cancelReason: null,
      createdAt: "2026-12-25T03:05:00.000Z",
    },
    {
      id: ORDER_ITEM_2_ID,
      orderId: ORDER_2_ID,
      menuItemId: ITEM_1_ID,
      itemNameSnapshot: "Phở Bò Đặc Biệt",
      unitPriceSnapshot: 65000,
      modifiersPriceTotal: 0,
      modifiersSnapshot: [],
      quantity: 1,
      lineTotal: 65000,
      status: "PENDING",
      note: null,
      cancelReason: null,
      createdAt: "2026-12-25T03:06:00.000Z",
    },
    {
      id: ORDER_ITEM_3_ID,
      orderId: ORDER_2_ID,
      menuItemId: ITEM_1_ID,
      itemNameSnapshot: "Trà Sữa Ô Long",
      unitPriceSnapshot: 38000,
      modifiersPriceTotal: 0,
      modifiersSnapshot: [],
      quantity: 1,
      lineTotal: 38000,
      status: "PENDING",
      note: null,
      cancelReason: null,
      createdAt: "2026-12-25T03:06:01.000Z",
    },
    {
      id: ORDER_ITEM_CLOSED_ID,
      orderId: ORDER_CLOSED_ID,
      menuItemId: ITEM_1_ID,
      itemNameSnapshot: "Phở Bò Đặc Biệt",
      unitPriceSnapshot: 65000,
      modifiersPriceTotal: 0,
      modifiersSnapshot: [],
      quantity: 1,
      lineTotal: 65000,
      status: "PENDING",
      note: null,
      cancelReason: null,
      createdAt: "2026-12-25T01:05:00.000Z",
    },
    {
      id: ORDER_ITEM_HIST_ID,
      orderId: ORDER_HISTORY_TODAY_ID,
      menuItemId: ITEM_1_ID,
      itemNameSnapshot: "Cà Phê Sữa Đá",
      unitPriceSnapshot: 32000,
      modifiersPriceTotal: 0,
      modifiersSnapshot: [],
      quantity: 1,
      lineTotal: 32000,
      status: "SERVED",
      note: null,
      cancelReason: null,
      createdAt: new Date().toISOString(),
    },
    {
      id: ORDER_ITEM_OTHER_STORE_ID,
      orderId: ORDER_OTHER_STORE_ID,
      menuItemId: ITEM_OTHER_STORE_ID,
      itemNameSnapshot: "Món Store 2",
      unitPriceSnapshot: 50000,
      modifiersPriceTotal: 0,
      modifiersSnapshot: [],
      quantity: 1,
      lineTotal: 50000,
      status: "PENDING",
      note: null,
      cancelReason: null,
      createdAt: "2026-12-25T03:07:00.000Z",
    },
  ];

  const serviceRequests: InMemoryServiceRequestRecord[] = [
    {
      id: REQ_1_ID,
      storeId: STORE_1_ID,
      tableSessionId: SESSION_1_ID,
      type: "CALL_STAFF",
      note: "Xin thêm chén",
      status: "OPEN",
      resolvedBy: null,
      createdAt: "2026-12-25T03:04:00.000Z",
      resolvedAt: null,
    },
    {
      id: REQ_OTHER_STORE_ID,
      storeId: STORE_2_ID,
      tableSessionId: SESSION_OTHER_STORE_ID,
      type: "CALL_STAFF",
      note: "Store 2",
      status: "OPEN",
      resolvedBy: null,
      createdAt: "2026-12-25T03:04:00.000Z",
      resolvedAt: null,
    },
  ];

  const menuCategories = [
    { id: CAT_1_ID, storeId: STORE_1_ID, name: "Món chính", sortOrder: 1, isActive: true },
  ];

  const menuItems: InMemoryMenuItemRecord[] = [
    {
      id: ITEM_1_ID,
      storeId: STORE_1_ID,
      categoryId: CAT_1_ID,
      name: "Phở Bò Đặc Biệt",
      basePrice: 65000,
      isAvailable: true,
      isActive: true,
      sortOrder: 1,
    },
    {
      id: ITEM_INACTIVE_ID,
      storeId: STORE_1_ID,
      categoryId: CAT_1_ID,
      name: "Món Ẩn",
      basePrice: 10000,
      isAvailable: true,
      isActive: false,
      sortOrder: 2,
    },
    {
      id: ITEM_OTHER_STORE_ID,
      storeId: STORE_2_ID,
      categoryId: CAT_1_ID,
      name: "Món Store 2",
      basePrice: 50000,
      isAvailable: true,
      isActive: true,
      sortOrder: 1,
    },
  ];

  const modifierGroups: Array<{
    id: string;
    storeId: string;
    name: string;
    selectionType: ModifierSelectionType;
    isRequired: boolean;
    minSelect: number;
    maxSelect: number;
    sortOrder: number;
  }> = [
    {
      id: GROUP_1_ID,
      storeId: STORE_1_ID,
      name: "Size",
      selectionType: "SINGLE",
      isRequired: false,
      minSelect: 0,
      maxSelect: 1,
      sortOrder: 1,
    },
    {
      id: GROUP_OTHER_STORE_ID,
      storeId: STORE_2_ID,
      name: "Size Store 2",
      selectionType: "SINGLE",
      isRequired: false,
      minSelect: 0,
      maxSelect: 1,
      sortOrder: 1,
    },
  ];

  const modifierOptions: InMemoryModifierOptionRecord[] = [
    {
      id: OPT_1_ID,
      groupId: GROUP_1_ID,
      name: "Size L",
      priceDelta: 8000,
      isAvailable: true,
      sortOrder: 1,
    },
    {
      id: OPT_OTHER_STORE_ID,
      groupId: GROUP_OTHER_STORE_ID,
      name: "Size L Store 2",
      priceDelta: 8000,
      isAvailable: true,
      sortOrder: 1,
    },
  ];

  function toStaffOrderInfo(order: InMemoryOrderRecord): StaffOrderInfo {
    const session = sessions.find((s) => s.id === order.tableSessionId);
    const table = tables.find((t) => t.id === session?.tableId);
    return {
      ...order,
      tableId: table?.id ?? "",
      tableCode: table?.code ?? "",
      tableName: table?.name ?? "",
      areaName: table?.areaName ?? null,
      sessionCode: session?.sessionCode ?? "",
      sessionStatus: session?.status ?? "OPEN",
      items: orderItems
        .filter((i) => i.orderId === order.id)
        .map((i) => ({ ...i, modifiersSnapshot: [...i.modifiersSnapshot] })),
    };
  }

  function toStaffServiceRequestInfo(req: InMemoryServiceRequestRecord): StaffServiceRequestInfo {
    const session = sessions.find((s) => s.id === req.tableSessionId);
    const table = tables.find((t) => t.id === session?.tableId);
    return {
      ...req,
      tableId: table?.id ?? "",
      tableCode: table?.code ?? "",
      tableName: table?.name ?? "",
      areaName: table?.areaName ?? null,
      sessionCode: session?.sessionCode ?? "",
    };
  }

  const staffRepository: StaffRepository = {
    async findUserByEmail(normalizedEmail) {
      const user = users.find((u) => u.email === normalizedEmail);
      return user ? { ...user } : null;
    },

    async findUserById(userId) {
      const user = users.find((u) => u.id === userId);
      if (!user) {
        return null;
      }
      const { passwordHash: _ignored, ...info } = user;
      return { ...info };
    },

    async incrementTokenVersion(userId) {
      const user = users.find((u) => u.id === userId && u.isActive);
      if (!user) {
        return { ok: false, reason: "NOT_FOUND_OR_INACTIVE" };
      }
      user.tokenVersion += 1;
      return { ok: true, tokenVersion: user.tokenVersion };
    },

    async changeUserPassword(input) {
      const user = users.find(
        (u) => u.id === input.userId && u.isActive && u.tokenVersion === input.expectedTokenVersion,
      );
      if (!user) {
        return { ok: false, reason: "TOKEN_VERSION_CONFLICT_OR_INACTIVE" };
      }
      user.passwordHash = input.passwordHash;
      user.tokenVersion += 1;
      const { passwordHash: _ignored, ...info } = user;
      return { ok: true, user: { ...info } };
    },

    async getBoardSnapshot(storeId, includeHistory): Promise<StaffBoardSnapshotData> {
      const activeOrders = orders
        .filter(
          (o) =>
            o.storeId === storeId &&
            (o.status === "PENDING" ||
              o.status === "CONFIRMED" ||
              o.status === "PREPARING" ||
              o.status === "READY"),
        )
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.orderNumber - b.orderNumber)
        .map(toStaffOrderInfo);

      const historyOrders = includeHistory
        ? orders
            .filter(
              (o) =>
                o.storeId === storeId &&
                (o.status === "SERVED" || o.status === "REJECTED" || o.status === "CANCELLED"),
            )
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .slice(0, 50)
            .map(toStaffOrderInfo)
        : [];

      const openRequests = serviceRequests
        .filter((r) => r.storeId === storeId && r.status === "OPEN")
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map(toStaffServiceRequestInfo);

      const boardTables: StaffTableBoardRow[] = tables
        .filter((t) => t.storeId === storeId && t.isActive)
        .map((t) => {
          const activeSession = sessions.find(
            (s) => s.tableId === t.id && (s.status === "OPEN" || s.status === "BILL_REQUESTED"),
          );
          if (!activeSession) {
            return {
              id: t.id,
              code: t.code,
              name: t.name,
              capacity: t.capacity,
              areaId: t.areaId,
              areaName: t.areaName,
              activeSession: null,
            };
          }
          const sessionOrders = orders
            .filter((o) => o.tableSessionId === activeSession.id)
            .map((o) => ({
              id: o.id,
              status: o.status,
              items: orderItems
                .filter((i) => i.orderId === o.id)
                .map((i) => ({ status: i.status, lineTotal: i.lineTotal })),
            }));
          const hasOpenCallStaff = serviceRequests.some(
            (r) =>
              r.tableSessionId === activeSession.id &&
              r.type === "CALL_STAFF" &&
              r.status === "OPEN",
          );
          const hasOpenBillRequest = serviceRequests.some(
            (r) =>
              r.tableSessionId === activeSession.id &&
              r.type === "REQUEST_BILL" &&
              r.status === "OPEN",
          );
          return {
            id: t.id,
            code: t.code,
            name: t.name,
            capacity: t.capacity,
            areaId: t.areaId,
            areaName: t.areaName,
            activeSession: {
              id: activeSession.id,
              sessionCode: activeSession.sessionCode,
              status: activeSession.status as "OPEN" | "BILL_REQUESTED",
              openedAt: activeSession.openedAt,
              orders: sessionOrders,
              hasOpenCallStaff,
              hasOpenBillRequest,
            },
          };
        });

      return {
        orders: activeOrders,
        historyOrders,
        serviceRequests: openRequests,
        tables: boardTables,
      };
    },

    async transitionOrderStatusInTransaction(input) {
      const order = orders.find((o) => o.id === input.orderId && o.storeId === input.storeId);
      if (!order) {
        return { ok: false, reason: "NOT_FOUND" };
      }

      const session = sessions.find((s) => s.id === order.tableSessionId);
      if (!session || session.status === "CLOSED" || session.status === "CANCELLED") {
        return { ok: false, reason: "SESSION_CLOSED", latestOrder: toStaffOrderInfo(order) };
      }

      if (input.expectedStatus !== undefined && order.status !== input.expectedStatus) {
        return { ok: false, reason: "STATUS_CONFLICT", latestOrder: toStaffOrderInfo(order) };
      }

      const items = orderItems.filter((i) => i.orderId === order.id);
      const allowed = getAllowedOrderActions(
        order.status,
        items.map((i) => i.status),
      );
      if (!allowed.includes(input.action)) {
        return {
          ok: false,
          reason: "INVALID_STATUS_TRANSITION",
          latestOrder: toStaffOrderInfo(order),
        };
      }

      const nowIso = new Date().toISOString();
      switch (input.action) {
        case "CONFIRM":
          order.status = "CONFIRMED";
          order.confirmedBy = input.userId;
          order.confirmedAt = nowIso;
          break;
        case "REJECT":
          order.status = "REJECTED";
          order.confirmedBy = input.userId;
          order.confirmedAt = nowIso;
          for (const item of items) {
            if (item.status !== "CANCELLED") {
              item.status = "CANCELLED";
              item.cancelReason = input.cancelReason ?? null;
            }
          }
          break;
        case "START_PREPARING":
          order.status = "PREPARING";
          for (const item of items) {
            if (item.status === "PENDING") {
              item.status = "PREPARING";
            }
          }
          break;
        case "MARK_READY":
          order.status = "READY";
          for (const item of items) {
            if (item.status === "PENDING" || item.status === "PREPARING") {
              item.status = "READY";
            }
          }
          break;
        case "MARK_SERVED":
          order.status = "SERVED";
          for (const item of items) {
            if (item.status !== "CANCELLED" && item.status !== "SERVED") {
              item.status = "SERVED";
            }
          }
          break;
        case "CANCEL":
          order.status = "CANCELLED";
          for (const item of items) {
            if (item.status !== "CANCELLED") {
              item.status = "CANCELLED";
              item.cancelReason = input.cancelReason ?? null;
            }
          }
          break;
      }
      order.updatedAt = nowIso;
      return { ok: true, order: toStaffOrderInfo(order) };
    },

    async transitionOrderItemStatusInTransaction(input) {
      const targetItem = orderItems.find((i) => i.id === input.itemId);
      if (!targetItem) {
        return { ok: false, reason: "NOT_FOUND" };
      }
      const order = orders.find((o) => o.id === targetItem.orderId && o.storeId === input.storeId);
      if (!order) {
        return { ok: false, reason: "NOT_FOUND" };
      }

      const session = sessions.find((s) => s.id === order.tableSessionId);
      if (!session || session.status === "CLOSED" || session.status === "CANCELLED") {
        return {
          ok: false,
          reason: "SESSION_CLOSED",
          latestOrder: toStaffOrderInfo(order),
          latestItem: { ...targetItem },
        };
      }

      if (input.expectedStatus !== undefined && targetItem.status !== input.expectedStatus) {
        return {
          ok: false,
          reason: "STATUS_CONFLICT",
          latestOrder: toStaffOrderInfo(order),
          latestItem: { ...targetItem },
        };
      }

      if (order.status === "PENDING" && input.targetStatus !== "CANCELLED") {
        return {
          ok: false,
          reason: "ORDER_NOT_CONFIRMED",
          latestOrder: toStaffOrderInfo(order),
          latestItem: { ...targetItem },
        };
      }

      const allowedTargets = getAllowedOrderItemTargets(order.status, targetItem.status);
      if (!allowedTargets.includes(input.targetStatus)) {
        return {
          ok: false,
          reason: "INVALID_STATUS_TRANSITION",
          latestOrder: toStaffOrderInfo(order),
          latestItem: { ...targetItem },
        };
      }

      targetItem.status = input.targetStatus;
      if (input.targetStatus === "CANCELLED") {
        targetItem.cancelReason = input.cancelReason ?? null;
      }

      const siblingItems = orderItems.filter((i) => i.orderId === order.id);
      order.status = deriveOrderStatusFromItems(
        order.status,
        siblingItems.map((i) => i.status),
      );
      order.updatedAt = new Date().toISOString();

      return {
        ok: true,
        order: toStaffOrderInfo(order),
        item: { ...targetItem },
      };
    },

    async resolveServiceRequest(input) {
      const req = serviceRequests.find(
        (r) => r.id === input.requestId && r.storeId === input.storeId,
      );
      if (!req) {
        return { ok: false, reason: "NOT_FOUND" };
      }
      if (req.status !== "OPEN") {
        return {
          ok: false,
          reason: "ALREADY_RESOLVED",
          latestRequest: toStaffServiceRequestInfo(req),
        };
      }
      req.status = "RESOLVED";
      req.resolvedBy = input.userId;
      req.resolvedAt = new Date().toISOString();
      return { ok: true, request: toStaffServiceRequestInfo(req) };
    },

    async getMenuAvailability(storeId): Promise<StaffMenuAvailabilityResponse> {
      const cats = menuCategories
        .filter((c) => c.storeId === storeId && c.isActive)
        .map((c) => ({
          id: c.id,
          name: c.name,
          sortOrder: c.sortOrder,
          isActive: c.isActive,
          items: menuItems
            .filter((i) => i.storeId === storeId && i.categoryId === c.id && i.isActive)
            .map((i) => ({
              id: i.id,
              categoryId: i.categoryId,
              name: i.name,
              basePrice: i.basePrice,
              isAvailable: i.isAvailable,
              sortOrder: i.sortOrder,
            })),
        }));

      const groups = modifierGroups
        .filter((g) => g.storeId === storeId)
        .map((g) => ({
          id: g.id,
          name: g.name,
          selectionType: g.selectionType,
          isRequired: g.isRequired,
          minSelect: g.minSelect,
          maxSelect: g.maxSelect,
          sortOrder: g.sortOrder,
          options: modifierOptions
            .filter((o) => o.groupId === g.id)
            .map((o) => ({
              id: o.id,
              groupId: o.groupId,
              name: o.name,
              priceDelta: o.priceDelta,
              isAvailable: o.isAvailable,
              sortOrder: o.sortOrder,
            })),
        }));

      return { categories: cats, modifierGroups: groups };
    },

    async toggleMenuItemAvailability(input) {
      const item = menuItems.find(
        (i) => i.id === input.itemId && i.storeId === input.storeId && i.isActive,
      );
      if (!item) {
        return null;
      }
      item.isAvailable = input.isAvailable;
      return { id: item.id, isAvailable: item.isAvailable };
    },

    async toggleModifierOptionAvailability(input) {
      const option = modifierOptions.find((o) => o.id === input.optionId);
      if (!option) {
        return null;
      }
      const group = modifierGroups.find(
        (g) => g.id === option.groupId && g.storeId === input.storeId,
      );
      if (!group) {
        return null;
      }
      option.isAvailable = input.isAvailable;
      return { id: option.id, groupId: option.groupId, isAvailable: option.isAvailable };
    },

    async getSessionBillRecord(storeId, sessionId) {
      const session = sessions.find((s) => s.id === sessionId && s.storeId === storeId);
      if (!session) {
        return null;
      }
      const table = tables.find((t) => t.id === session.tableId);
      if (!table) {
        return null;
      }
      const sessionOrders = orders
        .filter((o) => o.tableSessionId === session.id && o.storeId === storeId)
        .sort((a, b) => a.orderNumber - b.orderNumber)
        .map(toStaffOrderInfo);
      const openReqs = serviceRequests
        .filter(
          (r) => r.tableSessionId === session.id && r.storeId === storeId && r.status === "OPEN",
        )
        .map(toStaffServiceRequestInfo);
      const existingPayment =
        paymentsList.find((p) => p.tableSessionId === session.id && p.status === "PAID") ?? null;

      return {
        session: {
          id: session.id,
          sessionCode: session.sessionCode,
          status: session.status,
          openedAt: session.openedAt,
          closedAt:
            session.status === "CLOSED" || session.status === "CANCELLED"
              ? new Date().toISOString()
              : null,
        },
        table: {
          id: table.id,
          code: table.code,
          name: table.name,
          capacity: table.capacity,
          areaName: table.areaName,
        },
        taxRateBps: store1.taxRateBps,
        vietqr: store1.vietqr,
        orders: sessionOrders,
        openServiceRequests: openReqs,
        existingPayment,
      };
    },

    async checkoutSessionInTransaction(input) {
      await Promise.resolve();
      const session = sessions.find((s) => s.id === input.sessionId && s.storeId === input.storeId);
      if (!session) {
        return { ok: false, reason: "NOT_FOUND" };
      }
      if (session.status !== "OPEN" && session.status !== "BILL_REQUESTED") {
        return { ok: false, reason: "SESSION_CLOSED" };
      }
      if (paymentsList.some((p) => p.tableSessionId === session.id && p.status === "PAID")) {
        return { ok: false, reason: "SESSION_ALREADY_PAID" };
      }
      const sessionOrders = orders.filter(
        (o) => o.tableSessionId === session.id && o.storeId === input.storeId,
      );
      if (sessionOrders.some((o) => o.status === "PENDING")) {
        return { ok: false, reason: "PENDING_ORDERS_EXIST" };
      }
      const subtotalAmount = calculateSessionSubtotalAmount(
        sessionOrders.map((o) => ({
          status: o.status,
          items: orderItems
            .filter((i) => i.orderId === o.id)
            .map((i) => ({ status: i.status, lineTotal: i.lineTotal })),
        })),
      );
      if (input.discountAmount < 0 || input.discountAmount > subtotalAmount) {
        return { ok: false, reason: "INVALID_DISCOUNT", subtotalAmount };
      }
      const breakdown = calculateBillBreakdown({
        subtotalAmount,
        discountAmount: input.discountAmount,
        taxRateBps: store1.taxRateBps,
      });
      const nowIso = new Date().toISOString();
      const payment: StaffPaymentInfo = {
        id: `d0000000-0000-4000-8000-00000000000${paymentsList.length + 1}`,
        storeId: input.storeId,
        tableSessionId: session.id,
        subtotalAmount: breakdown.subtotalAmount,
        discountAmount: breakdown.discountAmount,
        taxAmount: breakdown.taxAmount,
        totalAmount: breakdown.totalAmount,
        method: input.method,
        status: "PAID",
        referenceCode: input.referenceCode,
        processedBy: input.userId,
        paidAt: nowIso,
        createdAt: nowIso,
      };
      paymentsList.push(payment);
      session.status = "CLOSED";
      let resolvedCount = 0;
      for (const req of serviceRequests) {
        if (req.tableSessionId === session.id && req.status === "OPEN") {
          req.status = "RESOLVED";
          req.resolvedBy = input.userId;
          req.resolvedAt = nowIso;
          resolvedCount += 1;
        }
      }
      return {
        ok: true,
        payment,
        session: {
          id: session.id,
          sessionCode: session.sessionCode,
          status: "CLOSED",
          openedAt: session.openedAt,
          closedAt: nowIso,
        },
        resolvedRequestsCount: resolvedCount,
      };
    },

    async transferSessionTableInTransaction(input) {
      await Promise.resolve();
      const session = sessions.find((s) => s.id === input.sessionId && s.storeId === input.storeId);
      if (!session) {
        return { ok: false, reason: "NOT_FOUND" };
      }
      if (session.status !== "OPEN" && session.status !== "BILL_REQUESTED") {
        return { ok: false, reason: "SESSION_CLOSED" };
      }
      if (session.tableId === input.targetTableId) {
        return { ok: false, reason: "SAME_TABLE" };
      }
      const targetTable = tables.find(
        (t) => t.id === input.targetTableId && t.storeId === input.storeId && t.isActive,
      );
      if (!targetTable) {
        return { ok: false, reason: "TARGET_TABLE_NOT_FOUND" };
      }
      const occupied = sessions.some(
        (s) =>
          s.tableId === input.targetTableId &&
          (s.status === "OPEN" || s.status === "BILL_REQUESTED"),
      );
      if (occupied) {
        return { ok: false, reason: "TARGET_TABLE_OCCUPIED" };
      }
      const fromTableId = session.tableId;
      session.tableId = targetTable.id;
      return {
        ok: true,
        session: {
          id: session.id,
          sessionCode: session.sessionCode,
          status: session.status,
          tableId: targetTable.id,
        },
        fromTableId,
        toTable: {
          id: targetTable.id,
          code: targetTable.code,
          name: targetTable.name,
          areaName: targetTable.areaName,
        },
      };
    },

    async cancelSessionInTransaction(input) {
      await Promise.resolve();
      const session = sessions.find((s) => s.id === input.sessionId && s.storeId === input.storeId);
      if (!session) {
        return { ok: false, reason: "NOT_FOUND" };
      }
      if (session.status !== "OPEN" && session.status !== "BILL_REQUESTED") {
        return { ok: false, reason: "SESSION_CLOSED" };
      }
      if (paymentsList.some((p) => p.tableSessionId === session.id && p.status === "PAID")) {
        return { ok: false, reason: "SESSION_ALREADY_PAID" };
      }
      const sessionOrders = orders.filter(
        (o) => o.tableSessionId === session.id && o.storeId === input.storeId,
      );
      const hasServed = sessionOrders.some((o) =>
        orderItems.some((i) => i.orderId === o.id && i.status === "SERVED"),
      );
      if (hasServed) {
        return { ok: false, reason: "SESSION_HAS_SERVED_ITEMS" };
      }
      const nowIso = new Date().toISOString();
      let cancelledOrdersCount = 0;
      for (const order of sessionOrders) {
        if (
          order.status === "PENDING" ||
          order.status === "CONFIRMED" ||
          order.status === "PREPARING" ||
          order.status === "READY"
        ) {
          order.status = "CANCELLED";
          order.updatedAt = nowIso;
          cancelledOrdersCount += 1;
        }
        for (const item of orderItems) {
          if (item.orderId === order.id && item.status !== "CANCELLED") {
            item.status = "CANCELLED";
            item.cancelReason = input.cancelReason;
          }
        }
      }
      let resolvedCount = 0;
      for (const req of serviceRequests) {
        if (req.tableSessionId === session.id && req.status === "OPEN") {
          req.status = "RESOLVED";
          req.resolvedBy = input.userId;
          req.resolvedAt = nowIso;
          resolvedCount += 1;
        }
      }
      session.status = "CANCELLED";
      return {
        ok: true,
        session: {
          id: session.id,
          sessionCode: session.sessionCode,
          status: "CANCELLED",
          openedAt: session.openedAt,
          closedAt: nowIso,
        },
        cancelledOrdersCount,
        resolvedRequestsCount: resolvedCount,
      };
    },
  };

  const guestRepository: GuestRepository = {
    async findTableContextByQrToken(qrToken) {
      const table = tables.find((t) => t.qrToken === qrToken && t.storeId === STORE_1_ID);
      if (!table) {
        return null;
      }
      return {
        store: store1,
        area: { id: AREA_1_ID, name: "Tầng 1" },
        table: {
          id: table.id,
          code: table.code,
          name: table.name,
          capacity: table.capacity,
          qrToken: table.qrToken,
          isActive: table.isActive,
        },
      };
    },
    async findActiveSessionByTableId(tableId) {
      return (
        sessions.find(
          (s) => s.tableId === tableId && (s.status === "OPEN" || s.status === "BILL_REQUESTED"),
        ) ?? null
      );
    },
    async openOrReuseActiveSession() {
      throw new Error("not needed in staff test");
    },
    async findActiveCallStaffRequest(tableSessionId) {
      const found = serviceRequests.find(
        (r) =>
          r.tableSessionId === tableSessionId && r.type === "CALL_STAFF" && r.status === "OPEN",
      );
      return found
        ? {
            id: found.id,
            tableSessionId: found.tableSessionId,
            type: found.type,
            note: found.note,
            status: found.status,
            createdAt: found.createdAt,
          }
        : null;
    },
    async findActiveBillRequest(tableSessionId) {
      const found = serviceRequests.find(
        (r) =>
          r.tableSessionId === tableSessionId && r.type === "REQUEST_BILL" && r.status === "OPEN",
      );
      return found
        ? {
            id: found.id,
            tableSessionId: found.tableSessionId,
            type: found.type,
            note: found.note,
            status: found.status,
            createdAt: found.createdAt,
          }
        : null;
    },
    async getMenuByStoreId(storeId) {
      return menuCategories
        .filter((c) => c.storeId === storeId && c.isActive)
        .map((c) => ({
          id: c.id,
          name: c.name,
          sortOrder: c.sortOrder,
          items: menuItems
            .filter((i) => i.storeId === storeId && i.categoryId === c.id && i.isActive)
            .map((i) => ({
              id: i.id,
              categoryId: i.categoryId,
              name: i.name,
              description: null,
              basePrice: i.basePrice,
              imageUrl: null,
              isAvailable: i.isAvailable,
              sortOrder: i.sortOrder,
              modifierGroups: [],
            })),
        }));
    },
    async findSessionContextById(sessionId) {
      const session = sessions.find((s) => s.id === sessionId);
      const table = tables.find((t) => t.id === session?.tableId);
      if (!session || !table) {
        return null;
      }
      return {
        store: store1,
        table: {
          id: table.id,
          code: table.code,
          name: table.name,
          capacity: table.capacity,
          qrToken: table.qrToken,
          isActive: table.isActive,
        },
        session,
      };
    },
    async createOrGetOpenCallStaffRequest(input) {
      const existing = serviceRequests.find(
        (r) =>
          r.tableSessionId === input.tableSessionId &&
          r.type === "CALL_STAFF" &&
          r.status === "OPEN",
      );
      if (existing) {
        return {
          created: false,
          request: {
            id: existing.id,
            tableSessionId: existing.tableSessionId,
            type: existing.type,
            note: existing.note,
            status: existing.status,
            createdAt: existing.createdAt,
          },
        };
      }
      const created: InMemoryServiceRequestRecord = {
        id: `c0000000-0000-4000-8000-000000000${serviceRequests.length + 10}`,
        storeId: input.storeId,
        tableSessionId: input.tableSessionId,
        type: "CALL_STAFF",
        note: input.note,
        status: "OPEN",
        resolvedBy: null,
        createdAt: new Date().toISOString(),
        resolvedAt: null,
      };
      serviceRequests.push(created);
      return {
        created: true,
        request: {
          id: created.id,
          tableSessionId: created.tableSessionId,
          type: created.type,
          note: created.note,
          status: created.status,
          createdAt: created.createdAt,
        },
      };
    },
    async requestBillInTransaction() {
      throw new Error("not needed in staff test");
    },
    async findOrderableMenuItemsByIds(storeId, ids): Promise<OrderableMenuItemRecord[]> {
      return menuItems
        .filter((i) => i.storeId === storeId && ids.includes(i.id))
        .map((i) => ({
          id: i.id,
          name: i.name,
          basePrice: i.basePrice,
          isAvailable: i.isAvailable,
          isActive: i.isActive,
          categoryIsActive: true,
          modifierGroups: [],
        }));
    },
    async createOrderInTransaction() {
      throw new Error("not needed");
    },
    async listOrdersBySessionId(sessionId) {
      return orders
        .filter((o) => o.tableSessionId === sessionId)
        .map((o) => ({
          id: o.id,
          tableSessionId: o.tableSessionId,
          orderNumber: o.orderNumber,
          guestDeviceId: o.guestDeviceId,
          guestName: o.guestName,
          status: o.status,
          locationStatus: o.locationStatus,
          distanceMeters: o.distanceMeters,
          gpsAccuracyM: o.gpsAccuracyM,
          note: o.note,
          confirmedAt: o.confirmedAt,
          createdAt: o.createdAt,
          items: orderItems.filter((i) => i.orderId === o.id),
        }));
    },
  };

  const app = buildApp({
    guestRepository,
    staffRepository,
    jwtSecret: "test-jwt-secret-with-at-least-32-characters",
    cookieSecure: options?.cookieSecure,
    corsOrigin: options?.corsOrigin,
  });

  async function loginAs(email: string, password: string): Promise<string> {
    const res = await app.inject({
      method: "POST",
      url: "/api/staff/auth/login",
      payload: { email, password },
    });
    expect(res.statusCode).toBe(200);
    return res.json<StaffLoginResponse>().accessToken;
  }

  return {
    app,
    users,
    sessions,
    orders,
    orderItems,
    serviceRequests,
    paymentsList,
    menuItems,
    modifierOptions,
    loginAs,
  };
}

describe("Staff Auth & Kitchen Board API (SPEC-003)", () => {
  it("AC-1: logs in valid active user, returns /me without passwordHash, handles disabled & rate limit", async () => {
    const { app } = await createTestHarness();
    try {
      const okRes = await app.inject({
        method: "POST",
        url: "/api/staff/auth/login",
        payload: { email: "  STAFF@BepNha.Local ", password: "StaffPass123!" },
      });
      expect(okRes.statusCode).toBe(200);
      const loginData = okRes.json<StaffLoginResponse>();
      expect(loginData.accessToken).toBeTruthy();
      expect(loginData.user).toEqual({
        id: USER_STAFF_ID,
        storeId: STORE_1_ID,
        email: "staff@bepnha.local",
        fullName: "Staff Bếp Nhà",
        role: "STAFF",
        isActive: true,
      });
      expect("passwordHash" in (loginData.user as unknown as Record<string, unknown>)).toBe(false);

      const meRes = await app.inject({
        method: "GET",
        url: "/api/staff/auth/me",
        headers: { authorization: `Bearer ${loginData.accessToken}` },
      });
      expect(meRes.statusCode).toBe(200);
      expect(meRes.json<{ user: StaffUserInfo }>().user.id).toBe(USER_STAFF_ID);

      // Wrong password vs unknown email yield identical 401 INVALID_CREDENTIALS
      const wrongPass = await app.inject({
        method: "POST",
        url: "/api/staff/auth/login",
        payload: { email: "staff@bepnha.local", password: "wrong" },
      });
      const unknownEmail = await app.inject({
        method: "POST",
        url: "/api/staff/auth/login",
        payload: { email: "nobody@bepnha.local", password: "wrong" },
      });
      expect(wrongPass.statusCode).toBe(401);
      expect(unknownEmail.statusCode).toBe(401);
      expect(wrongPass.json<StaffApiErrorResponse>().error.code).toBe("INVALID_CREDENTIALS");
      expect(unknownEmail.json<StaffApiErrorResponse>().error.code).toBe("INVALID_CREDENTIALS");
      expect(wrongPass.json<StaffApiErrorResponse>().error.message).toBe(
        unknownEmail.json<StaffApiErrorResponse>().error.message,
      );

      // Disabled user with correct password -> 403 ACCOUNT_DISABLED
      const disabledRes = await app.inject({
        method: "POST",
        url: "/api/staff/auth/login",
        payload: { email: "disabled@bepnha.local", password: "DisabledPass123!" },
      });
      expect(disabledRes.statusCode).toBe(403);
      expect(disabledRes.json<StaffApiErrorResponse>().error.code).toBe("ACCOUNT_DISABLED");

      // Rate limit after 5 failures -> 6th returns 429 + Retry-After
      for (let i = 0; i < 5; i += 1) {
        const failRes = await app.inject({
          method: "POST",
          url: "/api/staff/auth/login",
          payload: { email: "admin@bepnha.local", password: "bad" },
        });
        expect(failRes.statusCode).toBe(401);
      }
      const rateLimited = await app.inject({
        method: "POST",
        url: "/api/staff/auth/login",
        payload: { email: "admin@bepnha.local", password: "AdminPass123!" },
      });
      expect(rateLimited.statusCode).toBe(429);
      expect(rateLimited.json<StaffApiErrorResponse>().error.code).toBe("TOO_MANY_REQUESTS");
      expect(Number(rateLimited.headers["retry-after"])).toBeGreaterThan(0);

      // Successful login resets failure counter (using different email)
      for (let i = 0; i < 3; i += 1) {
        await app.inject({
          method: "POST",
          url: "/api/staff/auth/login",
          payload: { email: "staff@bepnha.local", password: "bad" },
        });
      }
      const resetOk = await app.inject({
        method: "POST",
        url: "/api/staff/auth/login",
        payload: { email: "staff@bepnha.local", password: "StaffPass123!" },
      });
      expect(resetOk.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });

  it("AC-2: enforces JWT auth, rejects deactivated users immediately, and isolates store_id with 404", async () => {
    const { app, users, loginAs } = await createTestHarness();
    try {
      const noAuth = await app.inject({ method: "GET", url: "/api/staff/board" });
      expect(noAuth.statusCode).toBe(401);
      expect(noAuth.json<StaffApiErrorResponse>().error.code).toBe("AUTH_REQUIRED");

      const badAuth = await app.inject({
        method: "GET",
        url: "/api/staff/board",
        headers: { authorization: "Bearer invalid.jwt.token" },
      });
      expect(badAuth.statusCode).toBe(401);

      const token = await loginAs("staff@bepnha.local", "StaffPass123!");

      // Cross-store access returns 404
      const crossOrder = await app.inject({
        method: "PATCH",
        url: `/api/staff/orders/${ORDER_OTHER_STORE_ID}/status`,
        headers: { authorization: `Bearer ${token}` },
        payload: { action: "CONFIRM" },
      });
      expect(crossOrder.statusCode).toBe(404);

      const crossReq = await app.inject({
        method: "PATCH",
        url: `/api/staff/service-requests/${REQ_OTHER_STORE_ID}/resolve`,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(crossReq.statusCode).toBe(404);

      const crossMenu = await app.inject({
        method: "PATCH",
        url: `/api/staff/menu-items/${ITEM_OTHER_STORE_ID}/availability`,
        headers: { authorization: `Bearer ${token}` },
        payload: { isAvailable: false },
      });
      expect(crossMenu.statusCode).toBe(404);

      // Deactivating user in DB immediately invalidates existing token
      const staffUser = users.find((u) => u.id === USER_STAFF_ID);
      if (staffUser) {
        staffUser.isActive = false;
      }
      const revokedRes = await app.inject({
        method: "GET",
        url: "/api/staff/auth/me",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(revokedRes.statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });

  it("AC-3: returns FIFO active orders, optional historyOrders, open requests, and derived table sessions", async () => {
    const { app, loginAs } = await createTestHarness();
    try {
      const token = await loginAs("staff@bepnha.local", "StaffPass123!");

      const defaultBoardRes = await app.inject({
        method: "GET",
        url: "/api/staff/board",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(defaultBoardRes.statusCode).toBe(200);
      const board = defaultBoardRes.json<StaffBoardResponse>();
      expect(board.orders.map((o) => o.id)).toEqual([ORDER_CLOSED_ID, ORDER_1_ID, ORDER_2_ID]);
      expect(board.historyOrders).toEqual([]);
      expect(board.serviceRequests.map((r) => r.id)).toEqual([REQ_1_ID]);

      const table1 = board.tables.find((t) => t.id === TABLE_1_ID);
      const table2 = board.tables.find((t) => t.id === TABLE_2_ID);
      expect(table1?.activeSession?.sessionSubtotalAmount).toBe(146000 + 65000 + 38000);
      expect(table1?.activeSession?.hasOpenCallStaff).toBe(true);
      expect(table2?.activeSession).toBeNull();

      const withHistoryRes = await app.inject({
        method: "GET",
        url: "/api/staff/board?includeHistory=true",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(withHistoryRes.statusCode).toBe(200);
      expect(withHistoryRes.json<StaffBoardResponse>().historyOrders.map((o) => o.id)).toEqual([
        ORDER_HISTORY_TODAY_ID,
      ]);

      const badQuery = await app.inject({
        method: "GET",
        url: "/api/staff/board?includeHistory=maybe",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(badQuery.statusCode).toBe(400);
    } finally {
      await app.close();
    }
  });

  it("AC-4 & AC-5: confirms GPS_UNAVAILABLE order, rejects/cancels preserving snapshots, and blocks invalid round transitions", async () => {
    const { app, loginAs } = await createTestHarness();
    try {
      const token = await loginAs("staff@bepnha.local", "StaffPass123!");

      // Reject without reason -> 400
      const missingReason = await app.inject({
        method: "PATCH",
        url: `/api/staff/orders/${ORDER_1_ID}/status`,
        headers: { authorization: `Bearer ${token}` },
        payload: { action: "REJECT", cancelReason: "   " },
      });
      expect(missingReason.statusCode).toBe(400);

      // Cannot push PENDING order directly to PREPARING -> 409 INVALID_STATUS_TRANSITION
      const skipConfirm = await app.inject({
        method: "PATCH",
        url: `/api/staff/orders/${ORDER_1_ID}/status`,
        headers: { authorization: `Bearer ${token}` },
        payload: { action: "START_PREPARING" },
      });
      expect(skipConfirm.statusCode).toBe(409);
      expect(skipConfirm.json<StaffApiErrorResponse>().error.code).toBe(
        "INVALID_STATUS_TRANSITION",
      );

      // Confirm GPS_UNAVAILABLE order
      const confirmRes = await app.inject({
        method: "PATCH",
        url: `/api/staff/orders/${ORDER_1_ID}/status`,
        headers: { authorization: `Bearer ${token}` },
        payload: { action: "CONFIRM" },
      });
      expect(confirmRes.statusCode).toBe(200);
      const confirmedOrder = confirmRes.json<StaffOrderMutationResponse>().order;
      expect(confirmedOrder.status).toBe("CONFIRMED");
      expect(confirmedOrder.confirmedBy).toBe(USER_STAFF_ID);
      expect(confirmedOrder.confirmedAt).not.toBeNull();
      expect(confirmedOrder.items[0]?.status).toBe("PENDING");

      // Cancel confirmed order with reason -> cancels items & preserves price snapshots
      const cancelRes = await app.inject({
        method: "PATCH",
        url: `/api/staff/orders/${ORDER_1_ID}/status`,
        headers: { authorization: `Bearer ${token}` },
        payload: { action: "CANCEL", cancelReason: "Hết nguyên liệu" },
      });
      expect(cancelRes.statusCode).toBe(200);
      const cancelledOrder = cancelRes.json<StaffOrderMutationResponse>().order;
      expect(cancelledOrder.status).toBe("CANCELLED");
      expect(cancelledOrder.note).toBe("Ít hành");
      expect(cancelledOrder.items[0]?.status).toBe("CANCELLED");
      expect(cancelledOrder.items[0]?.cancelReason).toBe("Hết nguyên liệu");
      expect(cancelledOrder.items[0]?.unitPriceSnapshot).toBe(65000);
      expect(cancelledOrder.items[0]?.lineTotal).toBe(146000);

      // Serve ORDER_ITEM_2_ID on ORDER_2_ID, then round CANCEL must fail with 409
      await app.inject({
        method: "PATCH",
        url: `/api/staff/order-items/${ORDER_ITEM_2_ID}/status`,
        headers: { authorization: `Bearer ${token}` },
        payload: { status: "PREPARING" },
      });
      await app.inject({
        method: "PATCH",
        url: `/api/staff/order-items/${ORDER_ITEM_2_ID}/status`,
        headers: { authorization: `Bearer ${token}` },
        payload: { status: "READY" },
      });
      await app.inject({
        method: "PATCH",
        url: `/api/staff/order-items/${ORDER_ITEM_2_ID}/status`,
        headers: { authorization: `Bearer ${token}` },
        payload: { status: "SERVED" },
      });

      const cancelAfterServed = await app.inject({
        method: "PATCH",
        url: `/api/staff/orders/${ORDER_2_ID}/status`,
        headers: { authorization: `Bearer ${token}` },
        payload: { action: "CANCEL", cancelReason: "Khách hủy" },
      });
      expect(cancelAfterServed.statusCode).toBe(409);
      expect(cancelAfterServed.json<StaffApiErrorResponse>().error.code).toBe(
        "INVALID_STATUS_TRANSITION",
      );
    } finally {
      await app.close();
    }
  });

  it("AC-6: syncs item transitions back to parent order, enforces ORDER_NOT_CONFIRMED & SESSION_CLOSED", async () => {
    const { app, loginAs } = await createTestHarness();
    try {
      const token = await loginAs("staff@bepnha.local", "StaffPass123!");

      // Advancing item in PENDING order -> 409 ORDER_NOT_CONFIRMED
      const blockedItem = await app.inject({
        method: "PATCH",
        url: `/api/staff/order-items/${ORDER_ITEM_1_ID}/status`,
        headers: { authorization: `Bearer ${token}` },
        payload: { status: "PREPARING" },
      });
      expect(blockedItem.statusCode).toBe(409);
      expect(blockedItem.json<StaffApiErrorResponse>().error.code).toBe("ORDER_NOT_CONFIRMED");

      // Closed session -> 409 SESSION_CLOSED
      const closedSessionItem = await app.inject({
        method: "PATCH",
        url: `/api/staff/order-items/${ORDER_ITEM_CLOSED_ID}/status`,
        headers: { authorization: `Bearer ${token}` },
        payload: { status: "PREPARING" },
      });
      expect(closedSessionItem.statusCode).toBe(409);
      expect(closedSessionItem.json<StaffApiErrorResponse>().error.code).toBe("SESSION_CLOSED");

      // Cancelling the only item in ORDER_1_ID moves ORDER_1_ID to CANCELLED
      const cancelItem1 = await app.inject({
        method: "PATCH",
        url: `/api/staff/order-items/${ORDER_ITEM_1_ID}/status`,
        headers: { authorization: `Bearer ${token}` },
        payload: { status: "CANCELLED", cancelReason: "Hết bò" },
      });
      expect(cancelItem1.statusCode).toBe(200);
      expect(cancelItem1.json<StaffOrderItemMutationResponse>().order.status).toBe("CANCELLED");

      // Advance ORDER_ITEM_2_ID to SERVED and cancel ORDER_ITEM_3_ID -> ORDER_2_ID becomes SERVED
      await app.inject({
        method: "PATCH",
        url: `/api/staff/order-items/${ORDER_ITEM_2_ID}/status`,
        headers: { authorization: `Bearer ${token}` },
        payload: { status: "PREPARING" },
      });
      await app.inject({
        method: "PATCH",
        url: `/api/staff/order-items/${ORDER_ITEM_2_ID}/status`,
        headers: { authorization: `Bearer ${token}` },
        payload: { status: "READY" },
      });
      await app.inject({
        method: "PATCH",
        url: `/api/staff/order-items/${ORDER_ITEM_2_ID}/status`,
        headers: { authorization: `Bearer ${token}` },
        payload: { status: "SERVED" },
      });

      const cancelItem3 = await app.inject({
        method: "PATCH",
        url: `/api/staff/order-items/${ORDER_ITEM_3_ID}/status`,
        headers: { authorization: `Bearer ${token}` },
        payload: { status: "CANCELLED", cancelReason: "Hết trà" },
      });
      expect(cancelItem3.statusCode).toBe(200);
      const mutatedOrder2 = cancelItem3.json<StaffOrderItemMutationResponse>().order;
      expect(mutatedOrder2.status).toBe("SERVED");

      // Subtotal on board excludes CANCELLED items and CANCELLED orders (65000 only)
      const boardRes = await app.inject({
        method: "GET",
        url: "/api/staff/board",
        headers: { authorization: `Bearer ${token}` },
      });
      const table1 = boardRes.json<StaffBoardResponse>().tables.find((t) => t.id === TABLE_1_ID);
      expect(table1?.activeSession?.sessionSubtotalAmount).toBe(65000);
    } finally {
      await app.close();
    }
  });

  it("AC-7: resolves CALL_STAFF, allows guest to call again, and returns 409 on concurrent races", async () => {
    const { app, loginAs } = await createTestHarness();
    try {
      const token = await loginAs("staff@bepnha.local", "StaffPass123!");

      // Concurrent resolve CALL_STAFF -> 1x 200, 1x 409 REQUEST_ALREADY_RESOLVED
      const [resA, resB] = await Promise.all([
        app.inject({
          method: "PATCH",
          url: `/api/staff/service-requests/${REQ_1_ID}/resolve`,
          headers: { authorization: `Bearer ${token}` },
        }),
        app.inject({
          method: "PATCH",
          url: `/api/staff/service-requests/${REQ_1_ID}/resolve`,
          headers: { authorization: `Bearer ${token}` },
        }),
      ]);
      const statuses = [resA.statusCode, resB.statusCode].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);

      const okResolve = resA.statusCode === 200 ? resA : resB;
      const conflictResolve = resA.statusCode === 409 ? resA : resB;
      expect(okResolve.json<StaffServiceRequestResolveResponse>().request.resolvedBy).toBe(
        USER_STAFF_ID,
      );
      expect(conflictResolve.json<StaffApiErrorResponse>().error.code).toBe(
        "REQUEST_ALREADY_RESOLVED",
      );

      // Guest can now create a new OPEN CALL_STAFF request
      const guestCall = await app.inject({
        method: "POST",
        url: `/api/public/sessions/${SESSION_1_ID}/call-staff`,
        payload: { note: "Lần 2" },
      });
      expect(guestCall.statusCode).toBe(201);

      // Concurrent CONFIRM & REJECT on ORDER_1_ID -> 1x 200, 1x 409
      const [orderA, orderB] = await Promise.all([
        app.inject({
          method: "PATCH",
          url: `/api/staff/orders/${ORDER_1_ID}/status`,
          headers: { authorization: `Bearer ${token}` },
          payload: { action: "CONFIRM", expectedStatus: "PENDING" },
        }),
        app.inject({
          method: "PATCH",
          url: `/api/staff/orders/${ORDER_1_ID}/status`,
          headers: { authorization: `Bearer ${token}` },
          payload: { action: "REJECT", cancelReason: "Nghi đơn ảo", expectedStatus: "PENDING" },
        }),
      ]);
      expect([orderA.statusCode, orderB.statusCode].sort((a, b) => a - b)).toEqual([200, 409]);
      const orderConflict = orderA.statusCode === 409 ? orderA : orderB;
      expect(orderConflict.json<StaffApiErrorResponse>().error.code).toBe("STATUS_CONFLICT");

      // Concurrent item transition -> 1x 200, 1x 409
      const [itemA, itemB] = await Promise.all([
        app.inject({
          method: "PATCH",
          url: `/api/staff/order-items/${ORDER_ITEM_2_ID}/status`,
          headers: { authorization: `Bearer ${token}` },
          payload: { status: "PREPARING", expectedStatus: "PENDING" },
        }),
        app.inject({
          method: "PATCH",
          url: `/api/staff/order-items/${ORDER_ITEM_2_ID}/status`,
          headers: { authorization: `Bearer ${token}` },
          payload: { status: "CANCELLED", cancelReason: "Hết món", expectedStatus: "PENDING" },
        }),
      ]);
      expect([itemA.statusCode, itemB.statusCode].sort((a, b) => a - b)).toEqual([200, 409]);
      const itemConflict = itemA.statusCode === 409 ? itemA : itemB;
      expect(itemConflict.json<StaffApiErrorResponse>().error.code).toBe("STATUS_CONFLICT");
    } finally {
      await app.close();
    }
  });

  it("AC-8: toggles menu item and modifier option availability and reflects immediately on guest endpoints", async () => {
    const { app, loginAs } = await createTestHarness();
    try {
      const token = await loginAs("staff@bepnha.local", "StaffPass123!");

      const menuAvailRes = await app.inject({
        method: "GET",
        url: "/api/staff/menu-availability",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(menuAvailRes.statusCode).toBe(200);
      const menuAvail = menuAvailRes.json<StaffMenuAvailabilityResponse>();
      expect(menuAvail.categories[0]?.items.map((i) => i.id)).toEqual([ITEM_1_ID]);
      expect(menuAvail.modifierGroups[0]?.options.map((o) => o.id)).toEqual([OPT_1_ID]);

      // Inactive item -> 404
      const inactiveToggle = await app.inject({
        method: "PATCH",
        url: `/api/staff/menu-items/${ITEM_INACTIVE_ID}/availability`,
        headers: { authorization: `Bearer ${token}` },
        payload: { isAvailable: false },
      });
      expect(inactiveToggle.statusCode).toBe(404);

      // Toggle item off
      const toggleItemRes = await app.inject({
        method: "PATCH",
        url: `/api/staff/menu-items/${ITEM_1_ID}/availability`,
        headers: { authorization: `Bearer ${token}` },
        payload: { isAvailable: false },
      });
      expect(toggleItemRes.statusCode).toBe(200);
      expect(toggleItemRes.json<StaffToggleMenuItemAvailabilityResponse>().item).toEqual({
        id: ITEM_1_ID,
        isAvailable: false,
      });

      // Toggle modifier option off
      const toggleOptRes = await app.inject({
        method: "PATCH",
        url: `/api/staff/modifier-options/${OPT_1_ID}/availability`,
        headers: { authorization: `Bearer ${token}` },
        payload: { isAvailable: false },
      });
      expect(toggleOptRes.statusCode).toBe(200);
      expect(toggleOptRes.json<StaffToggleModifierOptionAvailabilityResponse>().option).toEqual({
        id: OPT_1_ID,
        groupId: GROUP_1_ID,
        isAvailable: false,
      });

      // Guest menu reflects isAvailable = false immediately
      const guestMenuRes = await app.inject({
        method: "GET",
        url: "/api/public/tables/qr-b01-demo/menu",
      });
      expect(guestMenuRes.statusCode).toBe(200);
      expect(guestMenuRes.json<GuestMenuResponse>().categories[0]?.items[0]?.isAvailable).toBe(
        false,
      );

      // Guest order submit returns 409 ITEM_UNAVAILABLE
      const guestOrderRes = await app.inject({
        method: "POST",
        url: `/api/public/sessions/${SESSION_1_ID}/orders`,
        payload: {
          items: [{ menuItemId: ITEM_1_ID, modifierOptionIds: [], quantity: 1 }],
        },
      });
      expect(guestOrderRes.statusCode).toBe(409);
      expect(
        guestOrderRes.json() as CreateGuestOrderResponse | { error: { code: string } },
      ).toMatchObject({ error: { code: "ITEM_UNAVAILABLE" } });
    } finally {
      await app.close();
    }
  });

  it("SPEC-004 AC-3 & AC-4: loads session bill, blocks checkout with PENDING orders, validates discount, and handles concurrent checkout cleanly", async () => {
    const { app, paymentsList, serviceRequests, loginAs } = await createTestHarness();
    try {
      const token = await loginAs("staff@bepnha.local", "StaffPass123!");

      // Cross-store bill access returns 404
      const crossBill = await app.inject({
        method: "GET",
        url: `/api/staff/sessions/${SESSION_OTHER_STORE_ID}/bill`,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(crossBill.statusCode).toBe(404);

      const billRes = await app.inject({
        method: "GET",
        url: `/api/staff/sessions/${SESSION_1_ID}/bill`,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(billRes.statusCode).toBe(200);
      const bill = billRes.json<StaffSessionBillResponse>();
      // ORDER_1 (146k, PENDING) + ORDER_2 (65k + 38k) = 249k
      expect(bill.subtotalAmount).toBe(249000);
      expect(bill.taxRateBps).toBe(800);
      expect(bill.defaultTaxAmount).toBe(Math.round((249000 * 800) / 10000));
      expect(bill.hasPendingOrders).toBe(true);
      expect(bill.unservedActiveItemsCount).toBe(3);
      expect(bill.vietqr?.bankCode).toBe("MB");

      // Checkout blocked while PENDING order exists
      const blockedPending = await app.inject({
        method: "POST",
        url: `/api/staff/sessions/${SESSION_1_ID}/checkout`,
        headers: { authorization: `Bearer ${token}` },
        payload: { method: "CASH", discountAmount: 0 },
      });
      expect(blockedPending.statusCode).toBe(409);
      expect(blockedPending.json<StaffApiErrorResponse>().error.code).toBe("PENDING_ORDERS_EXIST");

      // Confirm ORDER_1 so no PENDING orders remain (unserved items still remain -> allowed!)
      await app.inject({
        method: "PATCH",
        url: `/api/staff/orders/${ORDER_1_ID}/status`,
        headers: { authorization: `Bearer ${token}` },
        payload: { action: "CONFIRM" },
      });

      // Discount > subtotal -> 400 VALIDATION_ERROR
      const badDiscount = await app.inject({
        method: "POST",
        url: `/api/staff/sessions/${SESSION_1_ID}/checkout`,
        headers: { authorization: `Bearer ${token}` },
        payload: { method: "CASH", discountAmount: 300000 },
      });
      expect(badDiscount.statusCode).toBe(400);
      expect(badDiscount.json<StaffApiErrorResponse>().error.code).toBe("VALIDATION_ERROR");

      // Concurrent checkout -> exactly one 200 and one 409 SESSION_CLOSED
      const [checkoutA, checkoutB] = await Promise.all([
        app.inject({
          method: "POST",
          url: `/api/staff/sessions/${SESSION_1_ID}/checkout`,
          headers: { authorization: `Bearer ${token}` },
          payload: {
            method: "BANK_TRANSFER",
            discountAmount: 49000,
            referenceCode: "FT20261225-01",
          },
        }),
        app.inject({
          method: "POST",
          url: `/api/staff/sessions/${SESSION_1_ID}/checkout`,
          headers: { authorization: `Bearer ${token}` },
          payload: { method: "CASH", discountAmount: 0 },
        }),
      ]);
      expect([checkoutA.statusCode, checkoutB.statusCode].sort((a, b) => a - b)).toEqual([
        200, 409,
      ]);
      const winner = checkoutA.statusCode === 200 ? checkoutA : checkoutB;
      const loser = checkoutA.statusCode === 409 ? checkoutA : checkoutB;
      expect(loser.json<StaffApiErrorResponse>().error.code).toBe("SESSION_CLOSED");

      const checkoutBody = winner.json<StaffCheckoutSessionResponse>();
      expect(checkoutBody.session.status).toBe("CLOSED");
      expect(checkoutBody.payment.subtotalAmount).toBe(249000);
      expect(checkoutBody.payment.discountAmount).toBe(49000);
      expect(checkoutBody.payment.taxAmount).toBe(16000);
      expect(checkoutBody.payment.totalAmount).toBe(216000);
      expect(checkoutBody.payment.method).toBe("BANK_TRANSFER");
      expect(checkoutBody.payment.referenceCode).toBe("FT20261225-01");
      expect(checkoutBody.resolvedRequestsCount).toBe(1);
      expect(paymentsList).toHaveLength(1);
      expect(
        serviceRequests
          .filter((r) => r.tableSessionId === SESSION_1_ID)
          .every((r) => r.status === "RESOLVED"),
      ).toBe(true);
    } finally {
      await app.close();
    }
  });

  it("SPEC-004 AC-5: transfers active session to an empty table and blocks occupied/same/other-store tables", async () => {
    const { app, loginAs } = await createTestHarness();
    try {
      const token = await loginAs("staff@bepnha.local", "StaffPass123!");

      // Same table -> 400
      const sameTableRes = await app.inject({
        method: "POST",
        url: `/api/staff/sessions/${SESSION_1_ID}/transfer-table`,
        headers: { authorization: `Bearer ${token}` },
        payload: { targetTableId: TABLE_1_ID },
      });
      expect(sameTableRes.statusCode).toBe(400);

      // Cross-store target table -> 404
      const crossTableRes = await app.inject({
        method: "POST",
        url: `/api/staff/sessions/${SESSION_1_ID}/transfer-table`,
        headers: { authorization: `Bearer ${token}` },
        payload: { targetTableId: TABLE_OTHER_STORE_ID },
      });
      expect(crossTableRes.statusCode).toBe(404);

      // Transfer SESSION_1 from TABLE_1 to TABLE_2
      const okTransfer = await app.inject({
        method: "POST",
        url: `/api/staff/sessions/${SESSION_1_ID}/transfer-table`,
        headers: { authorization: `Bearer ${token}` },
        payload: { targetTableId: TABLE_2_ID },
      });
      expect(okTransfer.statusCode).toBe(200);
      const transferBody = okTransfer.json<StaffTransferTableResponse>();
      expect(transferBody.fromTableId).toBe(TABLE_1_ID);
      expect(transferBody.toTable.id).toBe(TABLE_2_ID);
      expect(transferBody.session.tableId).toBe(TABLE_2_ID);

      // Verify board now shows TABLE_1 free and TABLE_2 occupied
      const boardRes = await app.inject({
        method: "GET",
        url: "/api/staff/board",
        headers: { authorization: `Bearer ${token}` },
      });
      const board = boardRes.json<StaffBoardResponse>();
      expect(board.tables.find((t) => t.id === TABLE_1_ID)?.activeSession).toBeNull();
      expect(board.tables.find((t) => t.id === TABLE_2_ID)?.activeSession?.id).toBe(SESSION_1_ID);
    } finally {
      await app.close();
    }
  });

  it("SPEC-004 AC-6: cancels unserved session with reason, blocks cancellation once an item is SERVED", async () => {
    const { app, orders, orderItems, serviceRequests, loginAs } = await createTestHarness();
    try {
      const token = await loginAs("staff@bepnha.local", "StaffPass123!");

      // Missing cancelReason -> 400
      const emptyReason = await app.inject({
        method: "POST",
        url: `/api/staff/sessions/${SESSION_1_ID}/cancel`,
        headers: { authorization: `Bearer ${token}` },
        payload: { cancelReason: "   " },
      });
      expect(emptyReason.statusCode).toBe(400);

      // Serve one item -> cancel session must be rejected with 409 SESSION_HAS_SERVED_ITEMS
      const item2 = orderItems.find((i) => i.id === ORDER_ITEM_2_ID);
      if (item2) {
        item2.status = "SERVED";
      }
      const blockedServed = await app.inject({
        method: "POST",
        url: `/api/staff/sessions/${SESSION_1_ID}/cancel`,
        headers: { authorization: `Bearer ${token}` },
        payload: { cancelReason: "Khách bỏ về" },
      });
      expect(blockedServed.statusCode).toBe(409);
      expect(blockedServed.json<StaffApiErrorResponse>().error.code).toBe(
        "SESSION_HAS_SERVED_ITEMS",
      );

      // Revert item to PENDING and cancel session cleanly
      if (item2) {
        item2.status = "PENDING";
      }
      const cancelOk = await app.inject({
        method: "POST",
        url: `/api/staff/sessions/${SESSION_1_ID}/cancel`,
        headers: { authorization: `Bearer ${token}` },
        payload: { cancelReason: "Mở nhầm bàn" },
      });
      expect(cancelOk.statusCode).toBe(200);
      const cancelBody = cancelOk.json<StaffCancelSessionResponse>();
      expect(cancelBody.session.status).toBe("CANCELLED");
      expect(cancelBody.cancelledOrdersCount).toBe(2);
      expect(cancelBody.resolvedRequestsCount).toBe(1);
      expect(
        orders
          .filter((o) => o.tableSessionId === SESSION_1_ID)
          .every((o) => o.status === "CANCELLED"),
      ).toBe(true);
      expect(
        serviceRequests
          .filter((r) => r.tableSessionId === SESSION_1_ID)
          .every((r) => r.status === "RESOLVED"),
      ).toBe(true);
    } finally {
      await app.close();
    }
  });

  it("SPEC-008 AC-2 & AC-5: blocks IP-wide password spraying (20 fails/60s), preserves IP counter after valid login, and runs dummy scrypt for unknown emails", async () => {
    const { app } = await createTestHarness();
    const scryptSpy = vi.spyOn(crypto, "scrypt");
    try {
      // Unknown email still invokes real crypto.scrypt (timing safety) and returns 401.
      const unknownRes = await app.inject({
        method: "POST",
        url: "/api/staff/auth/login",
        payload: { email: "nobody-0@bepnha.local", password: "WrongPassword!" },
      });
      expect(unknownRes.statusCode).toBe(401);
      expect(unknownRes.json<StaffApiErrorResponse>().error.code).toBe("INVALID_CREDENTIALS");
      expect(scryptSpy).toHaveBeenCalledTimes(1);

      // Accumulate 19 more failures across distinct emails from the same IP (total = 20).
      for (let i = 1; i < 20; i += 1) {
        const res = await app.inject({
          method: "POST",
          url: "/api/staff/auth/login",
          payload: { email: `spray-${i}@bepnha.local`, password: "WrongPassword!" },
        });
        expect(res.statusCode).toBe(401);
      }

      // 21st attempt from the same IP (even with a brand new valid account) is blocked with 429.
      const ipBlockedRes = await app.inject({
        method: "POST",
        url: "/api/staff/auth/login",
        payload: { email: "staff@bepnha.local", password: "StaffPass123!" },
      });
      expect(ipBlockedRes.statusCode).toBe(429);
      expect(ipBlockedRes.json<StaffApiErrorResponse>().error.code).toBe("TOO_MANY_REQUESTS");
      expect(Number(ipBlockedRes.headers["retry-after"])).toBeGreaterThanOrEqual(1);
    } finally {
      scryptSpy.mockRestore();
      await app.close();
    }

    // Verify successful login resets only (ip, email) pair and does NOT clear the IP spraying counter.
    const { app: app2 } = await createTestHarness();
    try {
      for (let i = 0; i < 19; i += 1) {
        const res = await app2.inject({
          method: "POST",
          url: "/api/staff/auth/login",
          payload: { email: `spray2-${i}@bepnha.local`, password: "WrongPassword!" },
        });
        expect(res.statusCode).toBe(401);
      }

      // Valid login succeeds (IP has 19 < 20 failures) and resets only (ip, staff@bepnha.local).
      const validLogin = await app2.inject({
        method: "POST",
        url: "/api/staff/auth/login",
        payload: { email: "staff@bepnha.local", password: "StaffPass123!" },
      });
      expect(validLogin.statusCode).toBe(200);

      // 1 more failure brings IP total to 20 -> next attempt is blocked (proving IP counter was NOT reset).
      const twentiethFail = await app2.inject({
        method: "POST",
        url: "/api/staff/auth/login",
        payload: { email: "spray2-final@bepnha.local", password: "WrongPassword!" },
      });
      expect(twentiethFail.statusCode).toBe(401);

      const blockedAfterSuccess = await app2.inject({
        method: "POST",
        url: "/api/staff/auth/login",
        payload: { email: "staff@bepnha.local", password: "StaffPass123!" },
      });
      expect(blockedAfterSuccess.statusCode).toBe(429);
    } finally {
      await app2.close();
    }
  });

  it("SPEC-009 AC-1..AC-4: issues HttpOnly cookie, enforces cookie-first precedence, and blocks CSRF on cookie mutations & login", async () => {
    const { app, users } = await createTestHarness({
      cookieSecure: true,
      corsOrigin: "https://order.bepnha.vn,http://localhost:5173",
    });

    try {
      // Login CSRF: evil Origin or Referer -> 403 FORBIDDEN
      const evilLoginOrigin = await app.inject({
        method: "POST",
        url: "/api/staff/auth/login",
        headers: { origin: "https://evil.attacker.example" },
        payload: { email: "staff@bepnha.local", password: "StaffPass123!" },
      });
      expect(evilLoginOrigin.statusCode).toBe(403);
      expect(evilLoginOrigin.json<StaffApiErrorResponse>().error).toMatchObject({
        code: "FORBIDDEN",
        details: { reason: "CSRF_ORIGIN_MISMATCH" },
      });

      const evilLoginReferer = await app.inject({
        method: "POST",
        url: "/api/staff/auth/login",
        headers: { referer: "https://evil.attacker.example/login" },
        payload: { email: "staff@bepnha.local", password: "StaffPass123!" },
      });
      expect(evilLoginReferer.statusCode).toBe(403);

      // Valid browser login sets HttpOnly; SameSite=Lax; Secure cookie and omits tokenVersion/passwordHash
      const loginRes = await app.inject({
        method: "POST",
        url: "/api/staff/auth/login",
        headers: { origin: "https://order.bepnha.vn" },
        payload: { email: "staff@bepnha.local", password: "StaffPass123!" },
      });
      expect(loginRes.statusCode).toBe(200);
      const loginBody = loginRes.json<StaffLoginResponse>();
      expect(loginBody.accessToken).toBeTruthy();
      expect("tokenVersion" in loginBody.user).toBe(false);
      expect("passwordHash" in loginBody.user).toBe(false);

      const setCookieHeader = loginRes.headers["set-cookie"];
      expect(setCookieHeader).toBe(
        `${STAFF_SESSION_COOKIE_NAME}=${loginBody.accessToken}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=43200; Secure`,
      );
      const cookiePair = `${STAFF_SESSION_COOKIE_NAME}=${loginBody.accessToken}`;

      // Cookie-only GET /me works and never leaks tokenVersion
      const cookieMe = await app.inject({
        method: "GET",
        url: "/api/staff/auth/me",
        headers: { cookie: cookiePair },
      });
      expect(cookieMe.statusCode).toBe(200);
      expect("tokenVersion" in cookieMe.json<{ user: Record<string, unknown> }>().user).toBe(false);

      // Bearer-only GET /me still works as fallback
      const bearerMe = await app.inject({
        method: "GET",
        url: "/api/staff/auth/me",
        headers: { authorization: `Bearer ${loginBody.accessToken}` },
      });
      expect(bearerMe.statusCode).toBe(200);

      // Cookie precedence: invalid cookie + valid Bearer -> 401 (does NOT fall back to Bearer)
      const badCookieWithGoodBearer = await app.inject({
        method: "GET",
        url: "/api/staff/auth/me",
        headers: {
          cookie: `${STAFF_SESSION_COOKIE_NAME}=invalid.jwt.token`,
          authorization: `Bearer ${loginBody.accessToken}`,
        },
      });
      expect(badCookieWithGoodBearer.statusCode).toBe(401);
      expect(badCookieWithGoodBearer.json<StaffApiErrorResponse>().error.code).toBe(
        "AUTH_REQUIRED",
      );

      // Duplicate session cookie (cookie tossing) -> 401 even with valid Bearer
      const dupCookieRes = await app.inject({
        method: "GET",
        url: "/api/staff/auth/me",
        headers: {
          cookie: `${cookiePair}; ${cookiePair}`,
          authorization: `Bearer ${loginBody.accessToken}`,
        },
      });
      expect(dupCookieRes.statusCode).toBe(401);

      // Cookie mutation CSRF checks: missing Origin+Referer, evil Origin, Origin: null -> 403
      for (const badHeaders of [
        {},
        { origin: "https://evil.attacker.example" },
        { origin: "null" },
        { origin: "null", referer: "https://order.bepnha.vn/staff" },
        { referer: "https://evil.attacker.example/csrf" },
      ]) {
        const csrfRes = await app.inject({
          method: "PATCH",
          url: `/api/staff/menu-items/${ITEM_1_ID}/availability`,
          headers: { cookie: cookiePair, ...badHeaders },
          payload: { isAvailable: false },
        });
        expect(csrfRes.statusCode).toBe(403);
        expect(csrfRes.json<StaffApiErrorResponse>().error).toMatchObject({
          code: "FORBIDDEN",
          details: { reason: "CSRF_ORIGIN_MISMATCH" },
        });
      }

      // Cookie mutation with exact allowlisted Origin -> 200
      const okOriginMut = await app.inject({
        method: "PATCH",
        url: `/api/staff/menu-items/${ITEM_1_ID}/availability`,
        headers: { cookie: cookiePair, origin: "https://order.bepnha.vn" },
        payload: { isAvailable: false },
      });
      expect(okOriginMut.statusCode).toBe(200);

      // Cookie mutation with fallback Referer (no Origin) -> 200
      const okRefererMut = await app.inject({
        method: "PATCH",
        url: `/api/staff/menu-items/${ITEM_1_ID}/availability`,
        headers: { cookie: cookiePair, referer: "http://localhost:5173/staff" },
        payload: { isAvailable: true },
      });
      expect(okRefererMut.statusCode).toBe(200);

      // Cookie mutation with same-origin Host (no allowlist match needed) -> 200
      const okSameOriginMut = await app.inject({
        method: "PATCH",
        url: `/api/staff/menu-items/${ITEM_1_ID}/availability`,
        headers: {
          cookie: cookiePair,
          host: "staff.internal:8080",
          origin: "http://staff.internal:8080",
        },
        payload: { isAvailable: false },
      });
      expect(okSameOriginMut.statusCode).toBe(200);

      // Bearer-only mutation without Origin/Referer -> 200
      const okBearerMut = await app.inject({
        method: "PATCH",
        url: `/api/staff/menu-items/${ITEM_1_ID}/availability`,
        headers: { authorization: `Bearer ${loginBody.accessToken}` },
        payload: { isAvailable: true },
      });
      expect(okBearerMut.statusCode).toBe(200);

      // Bumping DB token_version immediately revokes BOTH Cookie and Bearer
      const staffUser = users.find((u) => u.id === USER_STAFF_ID);
      expect(staffUser).toBeDefined();
      if (staffUser) staffUser.tokenVersion += 1;

      const revokedCookie = await app.inject({
        method: "GET",
        url: "/api/staff/auth/me",
        headers: { cookie: cookiePair },
      });
      expect(revokedCookie.statusCode).toBe(401);

      const revokedBearer = await app.inject({
        method: "GET",
        url: "/api/staff/auth/me",
        headers: { authorization: `Bearer ${loginBody.accessToken}` },
      });
      expect(revokedBearer.statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });

  it("SPEC-009 AC-6: handles POST /api/staff/auth/logout for single-device and all-devices revocation", async () => {
    const { app, users } = await createTestHarness({
      cookieSecure: false,
      corsOrigin: "http://localhost:5173",
    });

    try {
      const loginRes = await app.inject({
        method: "POST",
        url: "/api/staff/auth/login",
        payload: { email: "staff@bepnha.local", password: "StaffPass123!" },
      });
      const tokenA = loginRes.json<StaffLoginResponse>().accessToken;
      const cookieA = `${STAFF_SESSION_COOKIE_NAME}=${tokenA}`;

      // Logout CSRF: sending session cookie without valid Origin/Referer -> 403 (even for allDevices: false)
      const logoutCsrf = await app.inject({
        method: "POST",
        url: "/api/staff/auth/logout",
        headers: { cookie: cookieA, origin: "https://evil.example" },
        payload: { allDevices: false },
      });
      expect(logoutCsrf.statusCode).toBe(403);
      expect(logoutCsrf.headers["set-cookie"]).toBeUndefined();

      // Default logout (empty body, expired/broken cookie) -> idempotent 200 + clear cookie, no version bump
      const staffRecord = users.find((u) => u.id === USER_STAFF_ID);
      expect(staffRecord?.tokenVersion).toBe(1);

      const expiredLogout = await app.inject({
        method: "POST",
        url: "/api/staff/auth/logout",
        headers: {
          cookie: `${STAFF_SESSION_COOKIE_NAME}=expired.or.revoked`,
          origin: "http://localhost:5173",
        },
      });
      expect(expiredLogout.statusCode).toBe(200);
      expect(expiredLogout.json<StaffLogoutResponse>()).toEqual({ ok: true, allDevices: false });
      expect(expiredLogout.headers["set-cookie"]).toBe(
        `${STAFF_SESSION_COOKIE_NAME}=; Path=/api; HttpOnly; SameSite=Lax; Max-Age=0`,
      );
      expect(staffRecord?.tokenVersion).toBe(1);

      // Token A still works after single-device logout
      const stillValid = await app.inject({
        method: "GET",
        url: "/api/staff/auth/me",
        headers: { authorization: `Bearer ${tokenA}` },
      });
      expect(stillValid.statusCode).toBe(200);

      // allDevices: true without auth -> 401 AUTH_REQUIRED and does NOT bump token_version
      const unauthLogoutAll = await app.inject({
        method: "POST",
        url: "/api/staff/auth/logout",
        payload: { allDevices: true },
      });
      expect(unauthLogoutAll.statusCode).toBe(401);
      expect(unauthLogoutAll.json<StaffApiErrorResponse>().error.code).toBe("AUTH_REQUIRED");
      expect(staffRecord?.tokenVersion).toBe(1);

      // allDevices: true with valid Cookie + Origin -> 200, clears cookie, bumps token_version -> revokes tokenA
      const logoutAllRes = await app.inject({
        method: "POST",
        url: "/api/staff/auth/logout",
        headers: { cookie: cookieA, origin: "http://localhost:5173" },
        payload: { allDevices: true },
      });
      expect(logoutAllRes.statusCode).toBe(200);
      expect(logoutAllRes.json<StaffLogoutResponse>()).toEqual({ ok: true, allDevices: true });
      expect(logoutAllRes.headers["set-cookie"]).toBe(
        `${STAFF_SESSION_COOKIE_NAME}=; Path=/api; HttpOnly; SameSite=Lax; Max-Age=0`,
      );
      expect(staffRecord?.tokenVersion).toBe(2);

      // Previously issued Cookie & Bearer are now rejected immediately
      const revokedAfterAll = await app.inject({
        method: "GET",
        url: "/api/staff/auth/me",
        headers: { authorization: `Bearer ${tokenA}` },
      });
      expect(revokedAfterAll.statusCode).toBe(401);

      // Revoked token cannot call logout allDevices: true again
      const revokedLogoutAll = await app.inject({
        method: "POST",
        url: "/api/staff/auth/logout",
        headers: { authorization: `Bearer ${tokenA}` },
        payload: { allDevices: true },
      });
      expect(revokedLogoutAll.statusCode).toBe(401);
      expect(staffRecord?.tokenVersion).toBe(2);
    } finally {
      await app.close();
    }
  });

  it("SPEC-009 AC-7: validates, rate-limits, rotates cookie atomically, and revokes old tokens on POST /api/staff/auth/change-password", async () => {
    const { app } = await createTestHarness({
      cookieSecure: false,
      corsOrigin: "http://localhost:5173",
    });

    try {
      const loginRes = await app.inject({
        method: "POST",
        url: "/api/staff/auth/login",
        payload: { email: "staff@bepnha.local", password: "StaffPass123!" },
      });
      const oldToken = loginRes.json<StaffLoginResponse>().accessToken;
      const oldCookie = `${STAFF_SESSION_COOKIE_NAME}=${oldToken}`;

      // Validation errors -> 400 VALIDATION_ERROR
      const shortNewPass = await app.inject({
        method: "POST",
        url: "/api/staff/auth/change-password",
        headers: { cookie: oldCookie, origin: "http://localhost:5173" },
        payload: { currentPassword: "StaffPass123!", newPassword: "short" },
      });
      expect(shortNewPass.statusCode).toBe(400);
      expect(shortNewPass.json<StaffApiErrorResponse>().error.code).toBe("VALIDATION_ERROR");

      const samePass = await app.inject({
        method: "POST",
        url: "/api/staff/auth/change-password",
        headers: { cookie: oldCookie, origin: "http://localhost:5173" },
        payload: { currentPassword: "StaffPass123!", newPassword: "StaffPass123!" },
      });
      expect(samePass.statusCode).toBe(400);
      expect(samePass.json<StaffApiErrorResponse>().error.code).toBe("VALIDATION_ERROR");

      // Wrong currentPassword -> 401 INVALID_CREDENTIALS, rate limited after 5 failures -> 429
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const wrongCurrent = await app.inject({
          method: "POST",
          url: "/api/staff/auth/change-password",
          headers: { cookie: oldCookie, origin: "http://localhost:5173" },
          payload: { currentPassword: "WrongCurrent1!", newPassword: "NewStrongPass99!" },
        });
        expect(wrongCurrent.statusCode).toBe(401);
        expect(wrongCurrent.json<StaffApiErrorResponse>().error.code).toBe("INVALID_CREDENTIALS");
      }

      const rateLimitedChange = await app.inject({
        method: "POST",
        url: "/api/staff/auth/change-password",
        headers: { cookie: oldCookie, origin: "http://localhost:5173" },
        payload: { currentPassword: "StaffPass123!", newPassword: "NewStrongPass99!" },
      });
      expect(rateLimitedChange.statusCode).toBe(429);
      expect(rateLimitedChange.json<StaffApiErrorResponse>().error.code).toBe("TOO_MANY_REQUESTS");
      expect(Number(rateLimitedChange.headers["retry-after"])).toBeGreaterThanOrEqual(1);
    } finally {
      await app.close();
    }

    // Fresh harness for atomic concurrent race + full password rotation verification
    const { app: app2 } = await createTestHarness({
      cookieSecure: false,
      corsOrigin: "http://localhost:5173",
    });
    try {
      const loginRes = await app2.inject({
        method: "POST",
        url: "/api/staff/auth/login",
        payload: { email: "staff@bepnha.local", password: "StaffPass123!" },
      });
      const oldToken = loginRes.json<StaffLoginResponse>().accessToken;
      const oldCookie = `${STAFF_SESSION_COOKIE_NAME}=${oldToken}`;

      // Two concurrent valid change-password requests racing with token_version=1 -> 1 wins (200), 1 fails (401 AUTH_REQUIRED)
      const [resA, resB] = await Promise.all([
        app2.inject({
          method: "POST",
          url: "/api/staff/auth/change-password",
          headers: { cookie: oldCookie, origin: "http://localhost:5173" },
          payload: { currentPassword: "StaffPass123!", newPassword: "RotatedPassA123!" },
        }),
        app2.inject({
          method: "POST",
          url: "/api/staff/auth/change-password",
          headers: { cookie: oldCookie, origin: "http://localhost:5173" },
          payload: { currentPassword: "StaffPass123!", newPassword: "RotatedPassB123!" },
        }),
      ]);

      const statuses = [resA.statusCode, resB.statusCode].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 401]);

      const winnerRes = resA.statusCode === 200 ? resA : resB;
      const loserRes = resA.statusCode === 200 ? resB : resA;
      const winningPassword = resA.statusCode === 200 ? "RotatedPassA123!" : "RotatedPassB123!";

      expect(loserRes.json<StaffApiErrorResponse>().error.code).toBe("AUTH_REQUIRED");

      const winnerBody = winnerRes.json<StaffLoginResponse>();
      expect("tokenVersion" in winnerBody.user).toBe(false);
      expect(winnerRes.headers["set-cookie"]).toBe(
        `${STAFF_SESSION_COOKIE_NAME}=${winnerBody.accessToken}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=43200`,
      );

      // Old cookie & old Bearer are immediately revoked
      const oldCookieCheck = await app2.inject({
        method: "GET",
        url: "/api/staff/auth/me",
        headers: { cookie: oldCookie },
      });
      expect(oldCookieCheck.statusCode).toBe(401);

      const oldBearerCheck = await app2.inject({
        method: "GET",
        url: "/api/staff/auth/me",
        headers: { authorization: `Bearer ${oldToken}` },
      });
      expect(oldBearerCheck.statusCode).toBe(401);

      // New cookie works seamlessly
      const newCookieCheck = await app2.inject({
        method: "GET",
        url: "/api/staff/auth/me",
        headers: { cookie: `${STAFF_SESSION_COOKIE_NAME}=${winnerBody.accessToken}` },
      });
      expect(newCookieCheck.statusCode).toBe(200);

      // Old password login fails; winning new password login succeeds
      const oldPassLogin = await app2.inject({
        method: "POST",
        url: "/api/staff/auth/login",
        payload: { email: "staff@bepnha.local", password: "StaffPass123!" },
      });
      expect(oldPassLogin.statusCode).toBe(401);

      const newPassLogin = await app2.inject({
        method: "POST",
        url: "/api/staff/auth/login",
        payload: { email: "staff@bepnha.local", password: winningPassword },
      });
      expect(newPassLogin.statusCode).toBe(200);
    } finally {
      await app2.close();
    }
  });
});
