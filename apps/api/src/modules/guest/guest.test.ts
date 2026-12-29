import crypto from "node:crypto";
import {
  type CallStaffResponse,
  type CreateGuestOrderResponse,
  type GuestApiErrorResponse,
  type GuestMenuCategory,
  type GuestMenuResponse,
  type GuestOrderInfo,
  type GuestServiceRequestInfo,
  MAX_GPS_ACCURACY_METERS,
  MAX_PENDING_ORDERS_PER_SESSION,
  type OpenTableSessionResponse,
  type RequestBillResponse,
  type UnavailableOrderItemDetail,
} from "@ordering-at-table/shared";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { PublicGuestRateLimiter } from "../../lib/rateLimiter.js";
import type {
  GuestRepository,
  GuestSessionRecord,
  GuestTableContext,
  OrderableMenuItemRecord,
  StoreGeofenceConfig,
} from "./guest.repository.js";

function createInMemoryGuestRepository(overrides?: {
  store?: Partial<StoreGeofenceConfig>;
  tableActive?: boolean;
  initialSession?: Partial<GuestSessionRecord>;
  initialCallStaff?: Partial<GuestServiceRequestInfo>;
  initialOrders?: GuestOrderInfo[];
}) {
  const store: StoreGeofenceConfig = {
    id: "10000000-0000-4000-8000-000000000001",
    name: "Bếp Nhà Phở & Trà",
    slug: "bep-nha-pho-tra",
    address: "123 Lê Lợi, Q1",
    geofenceEnabled: true,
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
    ...overrides?.store,
  };

  const table = {
    id: "30000000-0000-4000-8000-000000000001",
    code: "T01",
    name: "Bàn 01",
    capacity: 4,
    qrToken: "qr-b01-demo",
    isActive: overrides?.tableActive ?? true,
  };

  const area = {
    id: "20000000-0000-4000-8000-000000000001",
    name: "Tầng 1",
  };

  const sessions: GuestSessionRecord[] = [];
  if (overrides?.initialSession) {
    sessions.push({
      id: overrides.initialSession.id ?? "90000000-0000-4000-8000-000000000001",
      storeId: store.id,
      tableId: table.id,
      sessionCode: overrides.initialSession.sessionCode ?? "20261224-T01-INIT",
      sessionPin: overrides.initialSession.sessionPin ?? null,
      status: overrides.initialSession.status ?? "OPEN",
      openedAt: overrides.initialSession.openedAt ?? new Date().toISOString(),
    });
  }

  const serviceRequests: GuestServiceRequestInfo[] = [];
  if (overrides?.initialCallStaff && sessions[0]) {
    serviceRequests.push({
      id: overrides.initialCallStaff.id ?? "80000000-0000-4000-8000-000000000001",
      tableSessionId: overrides.initialCallStaff.tableSessionId ?? sessions[0].id,
      type: "CALL_STAFF",
      note: overrides.initialCallStaff.note ?? null,
      status: overrides.initialCallStaff.status ?? "OPEN",
      createdAt: overrides.initialCallStaff.createdAt ?? new Date().toISOString(),
    });
  }

  const orders: GuestOrderInfo[] = [...(overrides?.initialOrders ?? [])];

  const categories: GuestMenuCategory[] = [
    {
      id: "40000000-0000-4000-8000-000000000001",
      name: "Món chính",
      sortOrder: 1,
      items: [
        {
          id: "50000000-0000-4000-8000-000000000001",
          categoryId: "40000000-0000-4000-8000-000000000001",
          name: "Phở Bò Đặc Biệt",
          description: "Nước dùng ninh xương",
          basePrice: 65000,
          imageUrl: null,
          isAvailable: true,
          sortOrder: 1,
          modifierGroups: [
            {
              id: "60000000-0000-4000-8000-000000000004",
              name: "Kích cỡ tô",
              selectionType: "SINGLE",
              isRequired: true,
              minSelect: 1,
              maxSelect: 1,
              sortOrder: 1,
              options: [
                {
                  id: "70000000-0000-4000-8000-000000000009",
                  name: "Tô thường",
                  priceDelta: 0,
                  isAvailable: true,
                  sortOrder: 1,
                },
                {
                  id: "70000000-0000-4000-8000-000000000010",
                  name: "Tô đặc biệt",
                  priceDelta: 15000,
                  isAvailable: true,
                  sortOrder: 2,
                },
              ],
            },
          ],
        },
        {
          id: "50000000-0000-4000-8000-000000000003",
          categoryId: "40000000-0000-4000-8000-000000000001",
          name: "Cơm Tấm Sườn Bì Chả",
          description: null,
          basePrice: 60000,
          imageUrl: null,
          isAvailable: false,
          sortOrder: 2,
          modifierGroups: [],
        },
      ],
    },
    {
      id: "40000000-0000-4000-8000-000000000002",
      name: "Đồ uống",
      sortOrder: 2,
      items: [
        {
          id: "50000000-0000-4000-8000-000000000004",
          categoryId: "40000000-0000-4000-8000-000000000002",
          name: "Trà Sữa Ô Long",
          description: "Trà ô long rang đậm vị",
          basePrice: 38000,
          imageUrl: null,
          isAvailable: true,
          sortOrder: 1,
          modifierGroups: [
            {
              id: "60000000-0000-4000-8000-000000000003",
              name: "Topping",
              selectionType: "MULTIPLE",
              isRequired: false,
              minSelect: 1,
              maxSelect: 2,
              sortOrder: 1,
              options: [
                {
                  id: "70000000-0000-4000-8000-000000000006",
                  name: "Trân châu trắng",
                  priceDelta: 8000,
                  isAvailable: true,
                  sortOrder: 1,
                },
                {
                  id: "70000000-0000-4000-8000-000000000007",
                  name: "Thạch dừa",
                  priceDelta: 6000,
                  isAvailable: true,
                  sortOrder: 2,
                },
                {
                  id: "70000000-0000-4000-8000-000000000008",
                  name: "Kem cheese",
                  priceDelta: 10000,
                  isAvailable: false,
                  sortOrder: 3,
                },
              ],
            },
          ],
        },
      ],
    },
  ];

  const inactiveItems: OrderableMenuItemRecord[] = [
    {
      id: "50000000-0000-4000-8000-000000000007",
      name: "Món Thử Nghiệm Ẩn",
      basePrice: 10000,
      isAvailable: true,
      isActive: false,
      categoryIsActive: true,
      modifierGroups: [],
    },
  ];

  let orderTxLock: Promise<void> = Promise.resolve();

  const repository: GuestRepository = {
    async findTableContextByQrToken(qrToken: string): Promise<GuestTableContext | null> {
      if (qrToken !== table.qrToken) {
        return null;
      }
      return { store, area, table };
    },

    async findActiveSessionByTableId(tableId: string): Promise<GuestSessionRecord | null> {
      return (
        sessions.find(
          (s) => s.tableId === tableId && (s.status === "OPEN" || s.status === "BILL_REQUESTED"),
        ) ?? null
      );
    },

    async openOrReuseActiveSession(input) {
      // Yield a microtask so Promise.all tests exercise concurrent collision handling
      await Promise.resolve();
      const existing = sessions.find(
        (s) =>
          s.tableId === input.tableId && (s.status === "OPEN" || s.status === "BILL_REQUESTED"),
      );
      if (existing) {
        return { ok: true, created: false, session: existing };
      }
      const createdSession: GuestSessionRecord = {
        id: crypto.randomUUID(),
        storeId: input.storeId,
        tableId: input.tableId,
        sessionCode: `20261224-${input.tableCode}-${sessions.length + 1}`,
        sessionPin: null,
        status: "OPEN",
        openedAt: new Date().toISOString(),
      };
      sessions.push(createdSession);
      return { ok: true, created: true, session: createdSession };
    },

    async findActiveCallStaffRequest(tableSessionId: string) {
      return (
        serviceRequests.find(
          (r) =>
            r.tableSessionId === tableSessionId && r.type === "CALL_STAFF" && r.status === "OPEN",
        ) ?? null
      );
    },

    async findActiveBillRequest(tableSessionId: string) {
      return (
        serviceRequests.find(
          (r) =>
            r.tableSessionId === tableSessionId && r.type === "REQUEST_BILL" && r.status === "OPEN",
        ) ?? null
      );
    },

    async getMenuByStoreId() {
      return categories;
    },

    async findSessionContextById(sessionId: string) {
      const session = sessions.find((s) => s.id === sessionId);
      if (!session) {
        return null;
      }
      return { store, table, session };
    },

    async createOrGetOpenCallStaffRequest(input) {
      await Promise.resolve();
      const existing = serviceRequests.find(
        (r) =>
          r.tableSessionId === input.tableSessionId &&
          r.type === "CALL_STAFF" &&
          r.status === "OPEN",
      );
      if (existing) {
        return { created: false, request: existing };
      }
      const createdRequest: GuestServiceRequestInfo = {
        id: crypto.randomUUID(),
        tableSessionId: input.tableSessionId,
        type: "CALL_STAFF",
        note: input.note,
        status: "OPEN",
        createdAt: new Date().toISOString(),
      };
      serviceRequests.push(createdRequest);
      return { created: true, request: createdRequest };
    },

    async requestBillInTransaction(input) {
      const previous = orderTxLock;
      let release: () => void = () => {};
      orderTxLock = new Promise<void>((resolve) => {
        release = resolve;
      });
      await previous;
      try {
        await Promise.resolve();
        const session = sessions.find((s) => s.id === input.tableSessionId);
        if (!session) {
          return { ok: false, reason: "SESSION_NOT_FOUND" };
        }
        if (session.status !== "OPEN" && session.status !== "BILL_REQUESTED") {
          return { ok: false, reason: "SESSION_CLOSED" };
        }
        if (session.status === "OPEN") {
          session.status = "BILL_REQUESTED";
        }

        const existing = serviceRequests.find(
          (r) =>
            r.tableSessionId === input.tableSessionId &&
            r.type === "REQUEST_BILL" &&
            r.status === "OPEN",
        );
        if (existing) {
          if (input.note && input.note !== existing.note) {
            existing.note = input.note;
          }
          return { ok: true, created: false, session, request: existing };
        }

        const createdRequest: GuestServiceRequestInfo = {
          id: crypto.randomUUID(),
          tableSessionId: input.tableSessionId,
          type: "REQUEST_BILL",
          note: input.note,
          status: "OPEN",
          createdAt: new Date().toISOString(),
        };
        serviceRequests.push(createdRequest);
        return { ok: true, created: true, session, request: createdRequest };
      } finally {
        release();
      }
    },

    async findOrderableMenuItemsByIds(_storeId, menuItemIds) {
      const allMenuItems: OrderableMenuItemRecord[] = [
        ...categories.flatMap((category) =>
          category.items.map((item) => ({
            id: item.id,
            name: item.name,
            basePrice: item.basePrice,
            isAvailable: item.isAvailable,
            isActive: true,
            categoryIsActive: true,
            modifierGroups: item.modifierGroups,
          })),
        ),
        ...inactiveItems,
      ];
      return allMenuItems.filter((item) => menuItemIds.includes(item.id));
    },

    async createOrderInTransaction(input) {
      const previous = orderTxLock;
      let release: () => void = () => {};
      orderTxLock = new Promise<void>((resolve) => {
        release = resolve;
      });
      await previous;
      try {
        await Promise.resolve();
        const session = sessions.find((s) => s.id === input.tableSessionId);
        if (!session) {
          return { ok: false, reason: "SESSION_NOT_FOUND" };
        }
        if (session.status !== "OPEN" && session.status !== "BILL_REQUESTED") {
          return { ok: false, reason: "SESSION_CLOSED" };
        }
        if (input.status === "PENDING") {
          const pendingCount = orders.filter(
            (o) => o.tableSessionId === input.tableSessionId && o.status === "PENDING",
          ).length;
          if (pendingCount >= MAX_PENDING_ORDERS_PER_SESSION) {
            return {
              ok: false,
              reason: "TOO_MANY_PENDING_ORDERS",
              maxPendingOrders: MAX_PENDING_ORDERS_PER_SESSION,
            };
          }
        }
        if (session.status === "BILL_REQUESTED") {
          session.status = "OPEN";
        }

        const sessionOrders = orders.filter((o) => o.tableSessionId === input.tableSessionId);
        const maxOrderNumber = sessionOrders.reduce(
          (max, current) => Math.max(max, current.orderNumber),
          0,
        );
        const orderId = crypto.randomUUID();
        const nowIso = new Date().toISOString();

        const createdOrder: GuestOrderInfo = {
          id: orderId,
          tableSessionId: input.tableSessionId,
          orderNumber: maxOrderNumber + 1,
          guestDeviceId: input.guestDeviceId,
          guestName: input.guestName,
          status: input.status,
          locationStatus: input.locationStatus,
          distanceMeters: input.distanceMeters,
          gpsAccuracyM: input.gpsAccuracyM,
          note: input.note,
          confirmedAt: input.confirmedAt ? input.confirmedAt.toISOString() : null,
          createdAt: nowIso,
          items: input.items.map((item) => ({
            id: crypto.randomUUID(),
            orderId,
            menuItemId: item.menuItemId,
            itemNameSnapshot: item.itemNameSnapshot,
            unitPriceSnapshot: item.unitPriceSnapshot,
            modifiersPriceTotal: item.modifiersPriceTotal,
            modifiersSnapshot: item.modifiersSnapshot,
            quantity: item.quantity,
            lineTotal: item.lineTotal,
            status: "PENDING",
            note: item.note,
            cancelReason: null,
            createdAt: nowIso,
          })),
        };
        orders.push(createdOrder);

        return {
          ok: true,
          order: createdOrder,
          session: { ...session },
        };
      } finally {
        release();
      }
    },

    async listOrdersBySessionId(tableSessionId) {
      return orders
        .filter((o) => o.tableSessionId === tableSessionId)
        .sort((a, b) => a.orderNumber - b.orderNumber);
    },
  };

  return {
    repository,
    sessions,
    serviceRequests,
    orders,
    categories,
  };
}

describe("Guest QR session, menu, and call-staff API", () => {
  const appsToClose: Array<ReturnType<typeof buildApp>> = [];

  afterEach(async () => {
    while (appsToClose.length > 0) {
      const app = appsToClose.pop();
      if (app) {
        await app.close();
      }
    }
  });

  function createTestApp(
    repo: GuestRepository,
    options?: { publicRateLimiter?: PublicGuestRateLimiter | null },
  ) {
    const app = buildApp({
      guestRepository: repo,
      publicRateLimiter: options?.publicRateLimiter,
    });
    appsToClose.push(app);
    return app;
  }

  it("AC-1 & AC-2: opens new session (201) and prevents duplicate active sessions under concurrency", async () => {
    const { repository, sessions } = createInMemoryGuestRepository();
    const app = createTestApp(repository);

    const [resA, resB] = await Promise.all([
      app.inject({
        method: "POST",
        url: "/api/public/tables/qr-b01-demo/session",
        payload: { latitude: 10.776889, longitude: 106.700806, accuracyMeters: 15 },
      }),
      app.inject({
        method: "POST",
        url: "/api/public/tables/qr-b01-demo/session",
        payload: { latitude: 10.776889, longitude: 106.700806, accuracyMeters: 15 },
      }),
    ]);

    const statuses = [resA.statusCode, resB.statusCode].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 201]);

    const bodyA = resA.json<OpenTableSessionResponse>();
    const bodyB = resB.json<OpenTableSessionResponse>();
    expect(bodyA.session.id).toBe(bodyB.session.id);
    expect(bodyA.session.status).toBe("OPEN");
    expect(bodyA.geofence.locationStatus).toBe("VERIFIED");
    expect(sessions).toHaveLength(1);
  });

  it("AC-3: returns 404 TABLE_NOT_FOUND for unknown QR token or inactive table", async () => {
    const { repository } = createInMemoryGuestRepository({ tableActive: false });
    const app = createTestApp(repository);

    const unknownSessionRes = await app.inject({
      method: "POST",
      url: "/api/public/tables/qr-does-not-exist/session",
      payload: {},
    });
    expect(unknownSessionRes.statusCode).toBe(404);
    expect(unknownSessionRes.json<GuestApiErrorResponse>().error.code).toBe("TABLE_NOT_FOUND");

    const inactiveSessionRes = await app.inject({
      method: "POST",
      url: "/api/public/tables/qr-b01-demo/session",
      payload: {},
    });
    expect(inactiveSessionRes.statusCode).toBe(404);
    expect(inactiveSessionRes.json<GuestApiErrorResponse>().error.code).toBe("TABLE_NOT_FOUND");

    const inactiveMenuRes = await app.inject({
      method: "GET",
      url: "/api/public/tables/qr-b01-demo/menu",
    });
    expect(inactiveMenuRes.statusCode).toBe(404);
    expect(inactiveMenuRes.json<GuestApiErrorResponse>().error.code).toBe("TABLE_NOT_FOUND");
  });

  it("AC-4: enforces Geofencing for out-of-range, missing GPS modes, and partial coordinates", async () => {
    // 1. Out of range -> 403 GEOFENCE_OUT_OF_RANGE
    const outOfRangeEnv = createInMemoryGuestRepository();
    const app1 = createTestApp(outOfRangeEnv.repository);
    const outRes = await app1.inject({
      method: "POST",
      url: "/api/public/tables/qr-b01-demo/session",
      payload: { latitude: 10.79, longitude: 106.71 },
    });
    expect(outRes.statusCode).toBe(403);
    expect(outRes.json<GuestApiErrorResponse>().error.code).toBe("GEOFENCE_OUT_OF_RANGE");
    expect(outOfRangeEnv.sessions).toHaveLength(0);

    // 2. Missing GPS + BLOCK -> 403 GEOFENCE_GPS_REQUIRED
    const blockEnv = createInMemoryGuestRepository({
      store: { geofenceFallbackMode: "BLOCK" },
    });
    const app2 = createTestApp(blockEnv.repository);
    const blockRes = await app2.inject({
      method: "POST",
      url: "/api/public/tables/qr-b01-demo/session",
      payload: {},
    });
    expect(blockRes.statusCode).toBe(403);
    expect(blockRes.json<GuestApiErrorResponse>().error.code).toBe("GEOFENCE_GPS_REQUIRED");

    // 3. Missing GPS + REQUIRE_STAFF_CONFIRM -> allowed with GPS_UNAVAILABLE
    const confirmEnv = createInMemoryGuestRepository({
      store: { geofenceFallbackMode: "REQUIRE_STAFF_CONFIRM" },
    });
    const app3 = createTestApp(confirmEnv.repository);
    const confirmRes = await app3.inject({
      method: "POST",
      url: "/api/public/tables/qr-b01-demo/session",
      payload: {},
    });
    expect(confirmRes.statusCode).toBe(201);
    const confirmBody = confirmRes.json<OpenTableSessionResponse>();
    expect(confirmBody.geofence.locationStatus).toBe("GPS_UNAVAILABLE");
    expect(confirmBody.geofence.requiresStaffConfirm).toBe(true);

    // 4. Missing GPS + PIN_BYPASS -> checks session PIN
    const pinEnv = createInMemoryGuestRepository({
      store: { geofenceFallbackMode: "PIN_BYPASS" },
      initialSession: { sessionPin: "4829" },
    });
    const app4 = createTestApp(pinEnv.repository);
    const missingPinRes = await app4.inject({
      method: "POST",
      url: "/api/public/tables/qr-b01-demo/session",
      payload: {},
    });
    expect(missingPinRes.statusCode).toBe(403);
    expect(missingPinRes.json<GuestApiErrorResponse>().error.code).toBe("GEOFENCE_PIN_REQUIRED");

    const validPinRes = await app4.inject({
      method: "POST",
      url: "/api/public/tables/qr-b01-demo/session",
      payload: { sessionPin: "4829" },
    });
    expect(validPinRes.statusCode).toBe(200);

    // 5. Partial coordinate -> 400 VALIDATION_ERROR
    const partialCoordRes = await app3.inject({
      method: "POST",
      url: "/api/public/tables/qr-b01-demo/session",
      payload: { latitude: 10.776889 },
    });
    expect(partialCoordRes.statusCode).toBe(400);
    expect(partialCoordRes.json<GuestApiErrorResponse>().error.code).toBe("VALIDATION_ERROR");
  });

  it("AC-5: returns menu categories, sold-out items, modifier groups/options, and active session state", async () => {
    const { repository } = createInMemoryGuestRepository({
      initialSession: { id: "90000000-0000-4000-8000-000000000010", status: "OPEN" },
      initialCallStaff: { note: "Xin thêm giấy" },
    });
    const app = createTestApp(repository);

    const res = await app.inject({
      method: "GET",
      url: "/api/public/tables/qr-b01-demo/menu",
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<GuestMenuResponse>();
    expect(body.table.name).toBe("Bàn 01");
    expect(body.session?.id).toBe("90000000-0000-4000-8000-000000000010");
    expect(body.activeCallStaffRequest?.status).toBe("OPEN");
    expect(body.activeCallStaffRequest?.note).toBe("Xin thêm giấy");
    expect(body.categories).toHaveLength(2);
    expect(body.categories[0]?.items).toHaveLength(2);
    expect(body.categories[0]?.items[0]?.modifierGroups[0]?.options).toHaveLength(2);
    expect(body.categories[0]?.items[1]?.isAvailable).toBe(false);
    expect(body.orders).toEqual([]);
    expect(body.sessionSubtotalAmount).toBe(0);
  });

  it("AC-6 & AC-7: creates CALL_STAFF request once and prevents duplicates under rapid/concurrent calls", async () => {
    const sessionId = "90000000-0000-4000-8000-000000000020";
    const { repository, serviceRequests } = createInMemoryGuestRepository({
      initialSession: { id: sessionId, status: "OPEN" },
    });
    const app = createTestApp(repository);

    const tooLongRes = await app.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/call-staff`,
      payload: {
        note: "a".repeat(301),
        latitude: 10.776889,
        longitude: 106.700806,
      },
    });
    expect(tooLongRes.statusCode).toBe(400);
    expect(tooLongRes.json<GuestApiErrorResponse>().error.code).toBe("VALIDATION_ERROR");

    const [resA, resB] = await Promise.all([
      app.inject({
        method: "POST",
        url: `/api/public/sessions/${sessionId}/call-staff`,
        payload: {
          note: "  Xin thêm đũa  ",
          latitude: 10.776889,
          longitude: 106.700806,
        },
      }),
      app.inject({
        method: "POST",
        url: `/api/public/sessions/${sessionId}/call-staff`,
        payload: {
          note: "Gọi lần 2",
          latitude: 10.776889,
          longitude: 106.700806,
        },
      }),
    ]);

    const statuses = [resA.statusCode, resB.statusCode].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 201]);

    const bodyA = resA.json<CallStaffResponse>();
    const bodyB = resB.json<CallStaffResponse>();
    expect(bodyA.request.id).toBe(bodyB.request.id);
    expect(bodyA.request.note).toBe("Xin thêm đũa");
    expect([bodyA.alreadyOpen, bodyB.alreadyOpen].sort()).toEqual([false, true]);
    expect(serviceRequests).toHaveLength(1);
  });

  it("AC-8 & AC-4: rejects invalid sessionId (400), missing session (404), closed session (409), and out-of-range call-staff (403)", async () => {
    const closedSessionId = "90000000-0000-4000-8000-000000000030";
    const { repository, serviceRequests } = createInMemoryGuestRepository({
      initialSession: { id: closedSessionId, status: "CLOSED" },
    });
    const app = createTestApp(repository);

    const invalidUuidRes = await app.inject({
      method: "POST",
      url: "/api/public/sessions/not-a-uuid/call-staff",
      payload: {},
    });
    expect(invalidUuidRes.statusCode).toBe(400);

    const notFoundRes = await app.inject({
      method: "POST",
      url: "/api/public/sessions/90000000-0000-4000-8000-999999999999/call-staff",
      payload: {},
    });
    expect(notFoundRes.statusCode).toBe(404);
    expect(notFoundRes.json<GuestApiErrorResponse>().error.code).toBe("SESSION_NOT_FOUND");

    const closedRes = await app.inject({
      method: "POST",
      url: `/api/public/sessions/${closedSessionId}/call-staff`,
      payload: {},
    });
    expect(closedRes.statusCode).toBe(409);
    expect(closedRes.json<GuestApiErrorResponse>().error.code).toBe("SESSION_CLOSED");

    // Out-of-range call-staff on open session -> 403
    const openSessionId = "90000000-0000-4000-8000-000000000031";
    const openEnv = createInMemoryGuestRepository({
      initialSession: { id: openSessionId, status: "OPEN" },
    });
    const openApp = createTestApp(openEnv.repository);
    const farRes = await openApp.inject({
      method: "POST",
      url: `/api/public/sessions/${openSessionId}/call-staff`,
      payload: { latitude: 10.8, longitude: 106.75 },
    });
    expect(farRes.statusCode).toBe(403);
    expect(farRes.json<GuestApiErrorResponse>().error.code).toBe("GEOFENCE_OUT_OF_RANGE");
    expect(serviceRequests).toHaveLength(0);
    expect(openEnv.serviceRequests).toHaveLength(0);
  });

  it("SPEC-002 AC-1 & AC-2: creates sequential order rounds, respects autoConfirmOrder, and snapshots immutable prices", async () => {
    const sessionId = "90000000-0000-4000-8000-000000000101";
    const { repository, categories } = createInMemoryGuestRepository({
      store: { autoConfirmOrder: true },
      initialSession: { id: sessionId, status: "OPEN" },
    });
    const app = createTestApp(repository);

    // Round 1: client attempts to inject bogus unitPriceSnapshot & lineTotal -> ignored
    const res1 = await app.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/orders`,
      payload: {
        guestDeviceId: "device-1",
        guestName: "  Minh  ",
        note: "  Mang ra nhanh giúp  ",
        latitude: 10.776889,
        longitude: 106.700806,
        items: [
          {
            menuItemId: "50000000-0000-4000-8000-000000000001",
            modifierOptionIds: ["70000000-0000-4000-8000-000000000010"],
            quantity: 2,
            note: "  Ít hành  ",
            unitPriceSnapshot: 1,
            lineTotal: 1,
          },
        ],
      },
    });
    expect(res1.statusCode).toBe(201);
    const body1 = res1.json<CreateGuestOrderResponse>();
    expect(body1.order.orderNumber).toBe(1);
    expect(body1.order.status).toBe("CONFIRMED");
    expect(body1.order.confirmedAt).not.toBeNull();
    expect(body1.order.guestName).toBe("Minh");
    expect(body1.order.note).toBe("Mang ra nhanh giúp");
    expect(body1.order.items[0]).toMatchObject({
      itemNameSnapshot: "Phở Bò Đặc Biệt",
      unitPriceSnapshot: 65000,
      modifiersPriceTotal: 15000,
      quantity: 2,
      lineTotal: 160000,
      note: "Ít hành",
      status: "PENDING",
      modifiersSnapshot: [
        {
          group: "Kích cỡ tô",
          option: "Tô đặc biệt",
          price_delta: 15000,
        },
      ],
    });

    // Mutate menu item price & name after round 1 -> old snapshot must remain unchanged
    const pho = categories[0]?.items[0];
    if (pho) {
      pho.basePrice = 99000;
      pho.name = "Phở Đã Đổi Giá";
    }

    // Round 2
    const res2 = await app.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/orders`,
      payload: {
        latitude: 10.776889,
        longitude: 106.700806,
        items: [
          {
            menuItemId: "50000000-0000-4000-8000-000000000004",
            modifierOptionIds: ["70000000-0000-4000-8000-000000000006"],
            quantity: 1,
          },
        ],
      },
    });
    expect(res2.statusCode).toBe(201);
    const body2 = res2.json<CreateGuestOrderResponse>();
    expect(body2.order.orderNumber).toBe(2);

    const menuRes = await app.inject({
      method: "GET",
      url: "/api/public/tables/qr-b01-demo/menu",
    });
    const menuBody = menuRes.json<GuestMenuResponse>();
    expect(menuBody.orders).toHaveLength(2);
    expect(menuBody.orders[0]?.items[0]?.itemNameSnapshot).toBe("Phở Bò Đặc Biệt");
    expect(menuBody.orders[0]?.items[0]?.unitPriceSnapshot).toBe(65000);
    expect(menuBody.orders[0]?.items[0]?.lineTotal).toBe(160000);

    // autoConfirmOrder = false -> PENDING
    const pendingSessionId = "90000000-0000-4000-8000-000000000102";
    const pendingEnv = createInMemoryGuestRepository({
      store: { autoConfirmOrder: false },
      initialSession: { id: pendingSessionId, status: "OPEN" },
    });
    const pendingApp = createTestApp(pendingEnv.repository);
    const pendingRes = await pendingApp.inject({
      method: "POST",
      url: `/api/public/sessions/${pendingSessionId}/orders`,
      payload: {
        latitude: 10.776889,
        longitude: 106.700806,
        items: [
          {
            menuItemId: "50000000-0000-4000-8000-000000000001",
            modifierOptionIds: ["70000000-0000-4000-8000-000000000009"],
            quantity: 1,
          },
        ],
      },
    });
    expect(pendingRes.statusCode).toBe(201);
    const pendingBody = pendingRes.json<CreateGuestOrderResponse>();
    expect(pendingBody.order.status).toBe("PENDING");
    expect(pendingBody.order.confirmedAt).toBeNull();
  });

  it("SPEC-002 AC-3: rejects invalid modifier selections with 400 INVALID_MODIFIER_SELECTION", async () => {
    const sessionId = "90000000-0000-4000-8000-000000000103";
    const { repository, orders } = createInMemoryGuestRepository({
      initialSession: { id: sessionId, status: "OPEN" },
    });
    const app = createTestApp(repository);

    // 1. Missing required SINGLE modifier
    const missingReq = await app.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/orders`,
      payload: {
        latitude: 10.776889,
        longitude: 106.700806,
        items: [
          {
            menuItemId: "50000000-0000-4000-8000-000000000001",
            modifierOptionIds: [],
            quantity: 1,
          },
        ],
      },
    });
    expect(missingReq.statusCode).toBe(400);
    expect(missingReq.json<GuestApiErrorResponse>().error.code).toBe("INVALID_MODIFIER_SELECTION");

    // 2. Selecting 2 options in SINGLE group
    const multiInSingle = await app.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/orders`,
      payload: {
        latitude: 10.776889,
        longitude: 106.700806,
        items: [
          {
            menuItemId: "50000000-0000-4000-8000-000000000001",
            modifierOptionIds: [
              "70000000-0000-4000-8000-000000000009",
              "70000000-0000-4000-8000-000000000010",
            ],
            quantity: 1,
          },
        ],
      },
    });
    expect(multiInSingle.statusCode).toBe(400);
    expect(multiInSingle.json<GuestApiErrorResponse>().error.code).toBe(
      "INVALID_MODIFIER_SELECTION",
    );

    // 3. Less than minSelect in MULTIPLE group (minSelect=1)
    const belowMin = await app.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/orders`,
      payload: {
        latitude: 10.776889,
        longitude: 106.700806,
        items: [
          {
            menuItemId: "50000000-0000-4000-8000-000000000004",
            modifierOptionIds: [],
            quantity: 1,
          },
        ],
      },
    });
    expect(belowMin.statusCode).toBe(400);
    expect(belowMin.json<GuestApiErrorResponse>().error.code).toBe("INVALID_MODIFIER_SELECTION");

    // 4. Exceeding maxSelect in MULTIPLE group (maxSelect=2, sending 3)
    const overMax = await app.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/orders`,
      payload: {
        latitude: 10.776889,
        longitude: 106.700806,
        items: [
          {
            menuItemId: "50000000-0000-4000-8000-000000000004",
            modifierOptionIds: [
              "70000000-0000-4000-8000-000000000006",
              "70000000-0000-4000-8000-000000000007",
              "70000000-0000-4000-8000-000000000008",
            ],
            quantity: 1,
          },
        ],
      },
    });
    expect(overMax.statusCode).toBe(400);
    expect(overMax.json<GuestApiErrorResponse>().error.code).toBe("INVALID_MODIFIER_SELECTION");

    // 5. Modifier option belonging to a different item
    const crossItemOption = await app.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/orders`,
      payload: {
        latitude: 10.776889,
        longitude: 106.700806,
        items: [
          {
            menuItemId: "50000000-0000-4000-8000-000000000001",
            modifierOptionIds: ["70000000-0000-4000-8000-000000000006"],
            quantity: 1,
          },
        ],
      },
    });
    expect(crossItemOption.statusCode).toBe(400);
    expect(crossItemOption.json<GuestApiErrorResponse>().error.code).toBe(
      "INVALID_MODIFIER_SELECTION",
    );

    expect(orders).toHaveLength(0);
  });

  it("SPEC-002 AC-4: blocks entire order with 409 ITEM_UNAVAILABLE when any item/option is sold out or inactive", async () => {
    const sessionId = "90000000-0000-4000-8000-000000000104";
    const { repository, orders } = createInMemoryGuestRepository({
      initialSession: { id: sessionId, status: "OPEN" },
    });
    const app = createTestApp(repository);

    // 1. Sold-out item mixed with available item
    const soldOutItemRes = await app.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/orders`,
      payload: {
        latitude: 10.776889,
        longitude: 106.700806,
        items: [
          {
            menuItemId: "50000000-0000-4000-8000-000000000001",
            modifierOptionIds: ["70000000-0000-4000-8000-000000000009"],
            quantity: 1,
          },
          {
            menuItemId: "50000000-0000-4000-8000-000000000003",
            modifierOptionIds: [],
            quantity: 1,
          },
        ],
      },
    });
    expect(soldOutItemRes.statusCode).toBe(409);
    const soldOutBody = soldOutItemRes.json<GuestApiErrorResponse>();
    expect(soldOutBody.error.code).toBe("ITEM_UNAVAILABLE");
    expect(
      soldOutBody.error.details?.unavailableItems as UnavailableOrderItemDetail[],
    ).toMatchObject([
      {
        type: "MENU_ITEM",
        menuItemId: "50000000-0000-4000-8000-000000000003",
        reason: "OUT_OF_STOCK",
      },
    ]);

    // 2. Inactive item + sold-out modifier option
    const mixedUnavailableRes = await app.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/orders`,
      payload: {
        latitude: 10.776889,
        longitude: 106.700806,
        items: [
          {
            menuItemId: "50000000-0000-4000-8000-000000000007",
            modifierOptionIds: [],
            quantity: 1,
          },
          {
            menuItemId: "50000000-0000-4000-8000-000000000004",
            modifierOptionIds: ["70000000-0000-4000-8000-000000000008"],
            quantity: 1,
          },
        ],
      },
    });
    expect(mixedUnavailableRes.statusCode).toBe(409);
    const mixedBody = mixedUnavailableRes.json<GuestApiErrorResponse>();
    expect(mixedBody.error.code).toBe("ITEM_UNAVAILABLE");
    expect(mixedBody.error.details?.unavailableItems).toHaveLength(2);
    expect(orders).toHaveLength(0);
  });

  it("SPEC-002 AC-5: handles BILL_REQUESTED -> OPEN transition, CLOSED/CANCELLED (409), missing session (404), inactive table (404), and invalid body (400)", async () => {
    // 1. BILL_REQUESTED -> allows order and transitions back to OPEN
    const billSessionId = "90000000-0000-4000-8000-000000000105";
    const billEnv = createInMemoryGuestRepository({
      initialSession: { id: billSessionId, status: "BILL_REQUESTED" },
    });
    const billApp = createTestApp(billEnv.repository);
    const billRes = await billApp.inject({
      method: "POST",
      url: `/api/public/sessions/${billSessionId}/orders`,
      payload: {
        latitude: 10.776889,
        longitude: 106.700806,
        items: [
          {
            menuItemId: "50000000-0000-4000-8000-000000000001",
            modifierOptionIds: ["70000000-0000-4000-8000-000000000009"],
            quantity: 1,
          },
        ],
      },
    });
    expect(billRes.statusCode).toBe(201);
    expect(billRes.json<CreateGuestOrderResponse>().session.status).toBe("OPEN");
    expect(billEnv.sessions[0]?.status).toBe("OPEN");

    // 2. CLOSED / CANCELLED -> 409 SESSION_CLOSED
    for (const status of ["CLOSED", "CANCELLED"] as const) {
      const closedId = "90000000-0000-4000-8000-000000000106";
      const closedEnv = createInMemoryGuestRepository({
        initialSession: { id: closedId, status },
      });
      const closedApp = createTestApp(closedEnv.repository);
      const closedRes = await closedApp.inject({
        method: "POST",
        url: `/api/public/sessions/${closedId}/orders`,
        payload: {
          items: [
            {
              menuItemId: "50000000-0000-4000-8000-000000000001",
              modifierOptionIds: ["70000000-0000-4000-8000-000000000009"],
              quantity: 1,
            },
          ],
        },
      });
      expect(closedRes.statusCode).toBe(409);
      expect(closedRes.json<GuestApiErrorResponse>().error.code).toBe("SESSION_CLOSED");
    }

    // 3. Unknown session -> 404 SESSION_NOT_FOUND; invalid UUID / empty items -> 400
    const missingRes = await billApp.inject({
      method: "POST",
      url: "/api/public/sessions/90000000-0000-4000-8000-999999999999/orders",
      payload: {
        items: [
          {
            menuItemId: "50000000-0000-4000-8000-000000000001",
            modifierOptionIds: ["70000000-0000-4000-8000-000000000009"],
            quantity: 1,
          },
        ],
      },
    });
    expect(missingRes.statusCode).toBe(404);
    expect(missingRes.json<GuestApiErrorResponse>().error.code).toBe("SESSION_NOT_FOUND");

    const badUuidRes = await billApp.inject({
      method: "POST",
      url: "/api/public/sessions/bad-uuid/orders",
      payload: { items: [] },
    });
    expect(badUuidRes.statusCode).toBe(400);

    const emptyItemsRes = await billApp.inject({
      method: "POST",
      url: `/api/public/sessions/${billSessionId}/orders`,
      payload: { items: [] },
    });
    expect(emptyItemsRes.statusCode).toBe(400);

    // 4. Inactive table -> 404 TABLE_NOT_FOUND
    const inactiveEnv = createInMemoryGuestRepository({
      tableActive: false,
      initialSession: { id: "90000000-0000-4000-8000-000000000107", status: "OPEN" },
    });
    const inactiveApp = createTestApp(inactiveEnv.repository);
    const inactiveRes = await inactiveApp.inject({
      method: "POST",
      url: "/api/public/sessions/90000000-0000-4000-8000-000000000107/orders",
      payload: {
        items: [
          {
            menuItemId: "50000000-0000-4000-8000-000000000001",
            modifierOptionIds: ["70000000-0000-4000-8000-000000000009"],
            quantity: 1,
          },
        ],
      },
    });
    expect(inactiveRes.statusCode).toBe(404);
    expect(inactiveRes.json<GuestApiErrorResponse>().error.code).toBe("TABLE_NOT_FOUND");
  });

  it("SPEC-002 AC-6: enforces backend Geofencing on POST /orders and records location metadata", async () => {
    const sessionId = "90000000-0000-4000-8000-000000000108";
    const validItems = [
      {
        menuItemId: "50000000-0000-4000-8000-000000000001",
        modifierOptionIds: ["70000000-0000-4000-8000-000000000009"],
        quantity: 1,
      },
    ];

    // Out of range -> 403
    const outEnv = createInMemoryGuestRepository({
      initialSession: { id: sessionId, status: "OPEN" },
    });
    const outApp = createTestApp(outEnv.repository);
    const outRes = await outApp.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/orders`,
      payload: { latitude: 10.79, longitude: 106.71, items: validItems },
    });
    expect(outRes.statusCode).toBe(403);
    expect(outRes.json<GuestApiErrorResponse>().error.code).toBe("GEOFENCE_OUT_OF_RANGE");

    // Missing GPS + BLOCK -> 403
    const blockEnv = createInMemoryGuestRepository({
      store: { geofenceFallbackMode: "BLOCK" },
      initialSession: { id: sessionId, status: "OPEN" },
    });
    const blockApp = createTestApp(blockEnv.repository);
    const blockRes = await blockApp.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/orders`,
      payload: { items: validItems },
    });
    expect(blockRes.statusCode).toBe(403);
    expect(blockRes.json<GuestApiErrorResponse>().error.code).toBe("GEOFENCE_GPS_REQUIRED");

    // Missing GPS + PIN_BYPASS -> checks PIN and stores GPS_UNAVAILABLE
    const pinEnv = createInMemoryGuestRepository({
      store: { geofenceFallbackMode: "PIN_BYPASS" },
      initialSession: { id: sessionId, status: "OPEN", sessionPin: "1234" },
    });
    const pinApp = createTestApp(pinEnv.repository);
    const noPinRes = await pinApp.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/orders`,
      payload: { items: validItems },
    });
    expect(noPinRes.statusCode).toBe(403);
    expect(noPinRes.json<GuestApiErrorResponse>().error.code).toBe("GEOFENCE_PIN_REQUIRED");

    const okPinRes = await pinApp.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/orders`,
      payload: { sessionPin: "1234", items: validItems },
    });
    expect(okPinRes.statusCode).toBe(201);
    const okPinBody = okPinRes.json<CreateGuestOrderResponse>();
    expect(okPinBody.order.locationStatus).toBe("GPS_UNAVAILABLE");
    expect(okPinBody.order.distanceMeters).toBeNull();
    expect(okPinBody.order.status).toBe("CONFIRMED");

    // Missing GPS + REQUIRE_STAFF_CONFIRM -> must stay PENDING even when autoConfirmOrder = true (ADR-0002)
    const confirmEnv = createInMemoryGuestRepository({
      store: { autoConfirmOrder: true, geofenceFallbackMode: "REQUIRE_STAFF_CONFIRM" },
      initialSession: { id: sessionId, status: "OPEN" },
    });
    const confirmApp = createTestApp(confirmEnv.repository);
    const confirmRes = await confirmApp.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/orders`,
      payload: { items: validItems },
    });
    expect(confirmRes.statusCode).toBe(201);
    const confirmBody = confirmRes.json<CreateGuestOrderResponse>();
    expect(confirmBody.geofence.requiresStaffConfirm).toBe(true);
    expect(confirmBody.order.locationStatus).toBe("GPS_UNAVAILABLE");
    expect(confirmBody.order.status).toBe("PENDING");
    expect(confirmBody.order.confirmedAt).toBeNull();
  });

  it("SPEC-002 AC-7: assigns distinct sequential orderNumber under concurrent Promise.all submissions", async () => {
    const sessionId = "90000000-0000-4000-8000-000000000109";
    const { repository, orders } = createInMemoryGuestRepository({
      initialSession: { id: sessionId, status: "OPEN" },
    });
    const app = createTestApp(repository);

    const payloadA = {
      guestDeviceId: "device-a",
      latitude: 10.776889,
      longitude: 106.700806,
      items: [
        {
          menuItemId: "50000000-0000-4000-8000-000000000001",
          modifierOptionIds: ["70000000-0000-4000-8000-000000000009"],
          quantity: 1,
        },
      ],
    };

    const [resA, resB] = await Promise.all([
      app.inject({
        method: "POST",
        url: `/api/public/sessions/${sessionId}/orders`,
        payload: payloadA,
      }),
      app.inject({
        method: "POST",
        url: `/api/public/sessions/${sessionId}/orders`,
        payload: { ...payloadA, guestDeviceId: "device-b" },
      }),
    ]);

    expect(resA.statusCode).toBe(201);
    expect(resB.statusCode).toBe(201);
    const orderNumbers = [
      resA.json<CreateGuestOrderResponse>().order.orderNumber,
      resB.json<CreateGuestOrderResponse>().order.orderNumber,
    ].sort((a, b) => a - b);
    expect(orderNumbers).toEqual([1, 2]);
    expect(orders).toHaveLength(2);
  });

  it("SPEC-002 AC-8: returns all table session orders sorted and excludes cancelled items/orders from sessionSubtotalAmount", async () => {
    const sessionId = "90000000-0000-4000-8000-000000000110";
    const now = new Date().toISOString();
    const { repository } = createInMemoryGuestRepository({
      initialSession: { id: sessionId, status: "OPEN" },
      initialOrders: [
        {
          id: "a0000000-0000-4000-8000-000000000002",
          tableSessionId: sessionId,
          orderNumber: 2,
          guestDeviceId: "dev-2",
          guestName: "Lan",
          status: "CONFIRMED",
          locationStatus: "VERIFIED",
          distanceMeters: 12,
          gpsAccuracyM: 10,
          note: null,
          confirmedAt: now,
          createdAt: now,
          items: [
            {
              id: "b0000000-0000-4000-8000-000000000003",
              orderId: "a0000000-0000-4000-8000-000000000002",
              menuItemId: "50000000-0000-4000-8000-000000000004",
              itemNameSnapshot: "Trà Sữa Ô Long",
              unitPriceSnapshot: 38000,
              modifiersPriceTotal: 8000,
              modifiersSnapshot: [
                { group: "Topping", option: "Trân châu trắng", price_delta: 8000 },
              ],
              quantity: 1,
              lineTotal: 46000,
              status: "SERVED",
              note: null,
              cancelReason: null,
              createdAt: now,
            },
            {
              id: "b0000000-0000-4000-8000-000000000004",
              orderId: "a0000000-0000-4000-8000-000000000002",
              menuItemId: "50000000-0000-4000-8000-000000000001",
              itemNameSnapshot: "Món bị hủy",
              unitPriceSnapshot: 65000,
              modifiersPriceTotal: 0,
              modifiersSnapshot: [],
              quantity: 1,
              lineTotal: 65000,
              status: "CANCELLED",
              note: null,
              cancelReason: "Hết nguyên liệu",
              createdAt: now,
            },
          ],
        },
        {
          id: "a0000000-0000-4000-8000-000000000001",
          tableSessionId: sessionId,
          orderNumber: 1,
          guestDeviceId: "dev-1",
          guestName: "Minh",
          status: "SERVED",
          locationStatus: "VERIFIED",
          distanceMeters: 10,
          gpsAccuracyM: 10,
          note: null,
          confirmedAt: now,
          createdAt: now,
          items: [
            {
              id: "b0000000-0000-4000-8000-000000000001",
              orderId: "a0000000-0000-4000-8000-000000000001",
              menuItemId: "50000000-0000-4000-8000-000000000001",
              itemNameSnapshot: "Phở Bò Đặc Biệt",
              unitPriceSnapshot: 65000,
              modifiersPriceTotal: 15000,
              modifiersSnapshot: [
                { group: "Kích cỡ tô", option: "Tô đặc biệt", price_delta: 15000 },
              ],
              quantity: 1,
              lineTotal: 80000,
              status: "SERVED",
              note: null,
              cancelReason: null,
              createdAt: now,
            },
          ],
        },
        {
          id: "a0000000-0000-4000-8000-000000000003",
          tableSessionId: sessionId,
          orderNumber: 3,
          guestDeviceId: "dev-3",
          guestName: null,
          status: "REJECTED",
          locationStatus: "VERIFIED",
          distanceMeters: 10,
          gpsAccuracyM: 10,
          note: null,
          confirmedAt: null,
          createdAt: now,
          items: [
            {
              id: "b0000000-0000-4000-8000-000000000005",
              orderId: "a0000000-0000-4000-8000-000000000003",
              menuItemId: "50000000-0000-4000-8000-000000000001",
              itemNameSnapshot: "Đơn bị từ chối",
              unitPriceSnapshot: 65000,
              modifiersPriceTotal: 0,
              modifiersSnapshot: [],
              quantity: 2,
              lineTotal: 130000,
              status: "PENDING",
              note: null,
              cancelReason: null,
              createdAt: now,
            },
          ],
        },
      ],
    });
    const app = createTestApp(repository);

    const res = await app.inject({
      method: "GET",
      url: "/api/public/tables/qr-b01-demo/menu",
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<GuestMenuResponse>();
    expect(body.orders.map((o) => o.orderNumber)).toEqual([1, 2, 3]);
    // 80000 (Round 1) + 46000 (Round 2 active item) = 126000 (cancelled item 65000 & rejected order 130000 excluded)
    expect(body.sessionSubtotalAmount).toBe(126000);
  });

  it("SPEC-004 AC-2: returns taxRateBps, vietqr, and activeBillRequest in menu and handles concurrent request-bill idempotently", async () => {
    const sessionId = "90000000-0000-4000-8000-000000000041";
    const { repository } = createInMemoryGuestRepository({
      initialSession: { id: sessionId, status: "OPEN" },
    });
    const app = createTestApp(repository);

    const menuBefore = await app.inject({
      method: "GET",
      url: "/api/public/tables/qr-b01-demo/menu",
    });
    expect(menuBefore.statusCode).toBe(200);
    const menuBeforeBody = menuBefore.json<GuestMenuResponse>();
    expect(menuBeforeBody.store.taxRateBps).toBe(800);
    expect(menuBeforeBody.store.vietqr).toEqual({
      bankCode: "MB",
      accountNo: "0901234567",
      accountName: "BEP NHA PHO TRA",
    });
    expect(menuBeforeBody.activeBillRequest).toBeNull();

    // Concurrent request-bill calls create only one OPEN REQUEST_BILL
    const [firstRes, secondRes] = await Promise.all([
      app.inject({
        method: "POST",
        url: `/api/public/sessions/${sessionId}/request-bill`,
        payload: {
          preferredMethod: "BANK_TRANSFER",
          note: "Xuất hóa đơn VAT",
          latitude: 10.7769,
          longitude: 106.7008,
        },
      }),
      app.inject({
        method: "POST",
        url: `/api/public/sessions/${sessionId}/request-bill`,
        payload: {
          preferredMethod: "BANK_TRANSFER",
          note: "Xuất hóa đơn VAT",
          latitude: 10.7769,
          longitude: 106.7008,
        },
      }),
    ]);

    const statuses = [firstRes.statusCode, secondRes.statusCode].sort();
    expect(statuses).toEqual([200, 201]);

    const firstBody = firstRes.json<RequestBillResponse>();
    const secondBody = secondRes.json<RequestBillResponse>();
    expect(firstBody.session.status).toBe("BILL_REQUESTED");
    expect(secondBody.session.status).toBe("BILL_REQUESTED");
    expect(firstBody.request.id).toBe(secondBody.request.id);
    expect(firstBody.request.type).toBe("REQUEST_BILL");
    expect(firstBody.request.note).toBe("Chuyển khoản VietQR · Xuất hóa đơn VAT");

    const menuAfter = await app.inject({
      method: "GET",
      url: "/api/public/tables/qr-b01-demo/menu",
    });
    expect(menuAfter.statusCode).toBe(200);
    const menuAfterBody = menuAfter.json<GuestMenuResponse>();
    expect(menuAfterBody.session?.status).toBe("BILL_REQUESTED");
    expect(menuAfterBody.activeBillRequest?.id).toBe(firstBody.request.id);
  });

  it("SPEC-004 AC-2: enforces geofence (403), missing session (404), and closed session (409) on request-bill", async () => {
    const openSessionId = "90000000-0000-4000-8000-000000000042";
    const closedSessionId = "90000000-0000-4000-8000-000000000043";

    const { repository: openRepo } = createInMemoryGuestRepository({
      initialSession: { id: openSessionId, status: "OPEN" },
    });
    const openApp = createTestApp(openRepo);

    const outOfRangeRes = await openApp.inject({
      method: "POST",
      url: `/api/public/sessions/${openSessionId}/request-bill`,
      payload: {
        latitude: 10.85,
        longitude: 106.8,
      },
    });
    expect(outOfRangeRes.statusCode).toBe(403);
    expect(outOfRangeRes.json<GuestApiErrorResponse>().error.code).toBe("GEOFENCE_OUT_OF_RANGE");

    const missingRes = await openApp.inject({
      method: "POST",
      url: "/api/public/sessions/99999999-9999-4999-8999-999999999999/request-bill",
      payload: {},
    });
    expect(missingRes.statusCode).toBe(404);
    expect(missingRes.json<GuestApiErrorResponse>().error.code).toBe("SESSION_NOT_FOUND");

    const { repository: closedRepo } = createInMemoryGuestRepository({
      initialSession: { id: closedSessionId, status: "CLOSED" },
    });
    const closedApp = createTestApp(closedRepo);

    const closedRes = await closedApp.inject({
      method: "POST",
      url: `/api/public/sessions/${closedSessionId}/request-bill`,
      payload: { latitude: 10.7769, longitude: 106.7008 },
    });
    expect(closedRes.statusCode).toBe(409);
    expect(closedRes.json<GuestApiErrorResponse>().error.code).toBe("SESSION_CLOSED");
  });

  it("SPEC-008 AC-3: enforces rate limits on all 5 /api/public/* routes with Retry-After and independent write buckets", async () => {
    const sessionId = "90000000-0000-4000-8000-000000000080";
    const { repository } = createInMemoryGuestRepository({
      initialSession: { id: sessionId, status: "OPEN" },
    });
    const limiter = new PublicGuestRateLimiter({
      sessionOpenPerIp: 2,
      menuPerIpToken: 2,
      menuPerIp: 10,
      actionPerSession: 2,
      actionPerIp: 10,
      windowMs: 60_000,
    });
    const app = createTestApp(repository, { publicRateLimiter: limiter });

    // 1) POST /session (limit 2)
    for (let i = 0; i < 2; i += 1) {
      const ok = await app.inject({
        method: "POST",
        url: "/api/public/tables/qr-b01-demo/session",
        payload: { latitude: 10.7769, longitude: 106.7008 },
      });
      expect(ok.statusCode).toBe(200);
    }
    const sessionBlocked = await app.inject({
      method: "POST",
      url: "/api/public/tables/qr-b01-demo/session",
      payload: { latitude: 10.7769, longitude: 106.7008 },
    });
    expect(sessionBlocked.statusCode).toBe(429);
    expect(Number(sessionBlocked.headers["retry-after"])).toBeGreaterThanOrEqual(1);
    expect(sessionBlocked.json<GuestApiErrorResponse>().error.code).toBe("TOO_MANY_REQUESTS");

    // 2) GET /menu (limit 2 per ip+qrToken; case-sensitive token)
    for (let i = 0; i < 2; i += 1) {
      const ok = await app.inject({ method: "GET", url: "/api/public/tables/qr-b01-demo/menu" });
      expect(ok.statusCode).toBe(200);
    }
    const menuBlocked = await app.inject({
      method: "GET",
      url: "/api/public/tables/qr-b01-demo/menu",
    });
    expect(menuBlocked.statusCode).toBe(429);
    expect(Number(menuBlocked.headers["retry-after"])).toBeGreaterThanOrEqual(1);
    // Different casing on qrToken is NOT throttled by the lowercase bucket (returns 404 TABLE_NOT_FOUND, not 429)
    const upperTokenRes = await app.inject({
      method: "GET",
      url: "/api/public/tables/QR-B01-DEMO/menu",
    });
    expect(upperTokenRes.statusCode).toBe(404);

    // 3) POST /orders (limit 2)
    for (let i = 0; i < 2; i += 1) {
      const ok = await app.inject({
        method: "POST",
        url: `/api/public/sessions/${sessionId}/orders`,
        payload: {
          latitude: 10.7769,
          longitude: 106.7008,
          items: [
            {
              menuItemId: "50000000-0000-4000-8000-000000000001",
              modifierOptionIds: ["70000000-0000-4000-8000-000000000009"],
              quantity: 1,
            },
          ],
        },
      });
      expect(ok.statusCode).toBe(201);
    }
    const orderBlocked = await app.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/orders`,
      payload: {
        latitude: 10.7769,
        longitude: 106.7008,
        items: [
          {
            menuItemId: "50000000-0000-4000-8000-000000000001",
            modifierOptionIds: ["70000000-0000-4000-8000-000000000009"],
            quantity: 1,
          },
        ],
      },
    });
    expect(orderBlocked.statusCode).toBe(429);
    expect(orderBlocked.json<GuestApiErrorResponse>().error.code).toBe("TOO_MANY_REQUESTS");

    // 4) POST /call-staff uses independent bucket (still allowed after /orders blocked!)
    for (let i = 0; i < 2; i += 1) {
      const ok = await app.inject({
        method: "POST",
        url: `/api/public/sessions/${sessionId}/call-staff`,
        payload: { latitude: 10.7769, longitude: 106.7008, note: "Cho thêm đũa" },
      });
      expect([200, 201]).toContain(ok.statusCode);
    }
    const callBlocked = await app.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/call-staff`,
      payload: { latitude: 10.7769, longitude: 106.7008 },
    });
    expect(callBlocked.statusCode).toBe(429);

    // 5) POST /request-bill uses independent bucket (still allowed after /call-staff blocked!)
    for (let i = 0; i < 2; i += 1) {
      const ok = await app.inject({
        method: "POST",
        url: `/api/public/sessions/${sessionId}/request-bill`,
        payload: { latitude: 10.7769, longitude: 106.7008 },
      });
      expect([200, 201]).toContain(ok.statusCode);
    }
    const billBlocked = await app.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/request-bill`,
      payload: { latitude: 10.7769, longitude: 106.7008 },
    });
    expect(billBlocked.statusCode).toBe(429);
  });

  it("SPEC-008 AC-4: enforces atomic MAX_PENDING_ORDERS_PER_SESSION (5), preserves BILL_REQUESTED, and allows auto-confirmed orders", async () => {
    const sessionId = "90000000-0000-4000-8000-000000000081";
    const nowIso = new Date().toISOString();
    const fourPendingOrders: GuestOrderInfo[] = Array.from({ length: 4 }, (_, index) => ({
      id: crypto.randomUUID(),
      tableSessionId: sessionId,
      orderNumber: index + 1,
      guestDeviceId: null,
      guestName: null,
      status: "PENDING",
      locationStatus: "GPS_UNAVAILABLE",
      distanceMeters: null,
      gpsAccuracyM: null,
      note: null,
      confirmedAt: null,
      createdAt: nowIso,
      items: [],
    }));

    const { repository, sessions, orders } = createInMemoryGuestRepository({
      store: { autoConfirmOrder: true, geofenceFallbackMode: "REQUIRE_STAFF_CONFIRM" },
      initialSession: { id: sessionId, status: "OPEN" },
      initialOrders: fourPendingOrders,
    });
    const app = createTestApp(repository, { publicRateLimiter: null });

    const pendingPayload = {
      items: [
        {
          menuItemId: "50000000-0000-4000-8000-000000000001",
          modifierOptionIds: ["70000000-0000-4000-8000-000000000009"],
          quantity: 1,
        },
      ],
    };

    // 4 existing PENDING + 3 concurrent PENDING requests -> exactly 1 succeeds (201), 2 get 429
    const results = await Promise.all([
      app.inject({
        method: "POST",
        url: `/api/public/sessions/${sessionId}/orders`,
        payload: pendingPayload,
      }),
      app.inject({
        method: "POST",
        url: `/api/public/sessions/${sessionId}/orders`,
        payload: pendingPayload,
      }),
      app.inject({
        method: "POST",
        url: `/api/public/sessions/${sessionId}/orders`,
        payload: pendingPayload,
      }),
    ]);

    const statusCodes = results.map((r) => r.statusCode).sort((a, b) => a - b);
    expect(statusCodes).toEqual([201, 429, 429]);
    expect(orders.filter((o) => o.status === "PENDING").length).toBe(
      MAX_PENDING_ORDERS_PER_SESSION,
    );

    const rejected = results.find((r) => r.statusCode === 429);
    expect(rejected?.json<GuestApiErrorResponse>()).toMatchObject({
      error: {
        code: "TOO_MANY_PENDING_ORDERS",
        details: { maxPendingOrders: MAX_PENDING_ORDERS_PER_SESSION },
      },
    });

    // When session is BILL_REQUESTED, a rejected PENDING order MUST NOT revert it to OPEN.
    const activeSession = sessions[0];
    if (activeSession) {
      activeSession.status = "BILL_REQUESTED";
    }
    const rejectedDuringBill = await app.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/orders`,
      payload: pendingPayload,
    });
    expect(rejectedDuringBill.statusCode).toBe(429);
    expect(sessions[0]?.status).toBe("BILL_REQUESTED");

    // GPS-verified order with autoConfirmOrder=true creates CONFIRMED order -> bypasses PENDING cap.
    const verifiedOrder = await app.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/orders`,
      payload: {
        ...pendingPayload,
        latitude: 10.776889,
        longitude: 106.700806,
      },
    });
    expect(verifiedOrder.statusCode).toBe(201);
    expect(verifiedOrder.json<CreateGuestOrderResponse>().order.status).toBe("CONFIRMED");
  });

  it("SPEC-008 AC-5 & AC-10: checks PIN timing-safely with mismatched lengths and rejects INT4/lineTotal overflows", async () => {
    const sessionId = "90000000-0000-4000-8000-000000000082";
    const { repository, categories } = createInMemoryGuestRepository({
      store: { geofenceFallbackMode: "PIN_BYPASS" },
      initialSession: { id: sessionId, status: "OPEN", sessionPin: "482910" },
    });
    const app = createTestApp(repository, { publicRateLimiter: null });

    // Mismatched-length PIN must return 403 GEOFENCE_PIN_REQUIRED (never throw RangeError 500)
    const shortPinRes = await app.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/call-staff`,
      payload: { sessionPin: "48" },
    });
    expect(shortPinRes.statusCode).toBe(403);
    expect(shortPinRes.json<GuestApiErrorResponse>().error.code).toBe("GEOFENCE_PIN_REQUIRED");

    const rightPinRes = await app.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/call-staff`,
      payload: { sessionPin: "482910" },
    });
    expect(rightPinRes.statusCode).toBe(201);

    // AC-10: accuracyMeters > MAX_GPS_ACCURACY_METERS -> 400 VALIDATION_ERROR
    const overflowAccuracyRes = await app.inject({
      method: "POST",
      url: "/api/public/tables/qr-b01-demo/session",
      payload: {
        latitude: 10.776889,
        longitude: 106.700806,
        accuracyMeters: MAX_GPS_ACCURACY_METERS + 1,
      },
    });
    expect(overflowAccuracyRes.statusCode).toBe(400);
    expect(overflowAccuracyRes.json<GuestApiErrorResponse>().error.code).toBe("VALIDATION_ERROR");

    // AC-10: lineTotal > PG_INT4_MAX using realistic within-bounds catalog prices
    // (basePrice=10_000_000 <= MAX_BASE_PRICE_VND + 3 modifiers each priceDelta=5_000_000 <= MAX_PRICE_DELTA_VND,
    //  multiplied by quantity=99 -> 2_475_000_000 > PG_INT4_MAX) -> 400 VALIDATION_ERROR
    const teaItem = categories[1]?.items[0];
    if (teaItem) {
      teaItem.basePrice = 10_000_000;
      const toppingGroup = teaItem.modifierGroups[0];
      if (toppingGroup) {
        toppingGroup.maxSelect = 3;
        for (const opt of toppingGroup.options) {
          opt.isAvailable = true;
          opt.priceDelta = 5_000_000;
        }
      }
    }
    const overflowLineTotalRes = await app.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/orders`,
      payload: {
        latitude: 10.776889,
        longitude: 106.700806,
        items: [
          {
            menuItemId: "50000000-0000-4000-8000-000000000004",
            modifierOptionIds: [
              "70000000-0000-4000-8000-000000000006",
              "70000000-0000-4000-8000-000000000007",
              "70000000-0000-4000-8000-000000000008",
            ],
            quantity: 99,
          },
        ],
      },
    });
    expect(overflowLineTotalRes.statusCode).toBe(400);
    expect(overflowLineTotalRes.json<GuestApiErrorResponse>().error.code).toBe("VALIDATION_ERROR");
  });

  it("SPEC-010 TOCTOU: maps concurrent hard-deleted table to 404 TABLE_NOT_FOUND and hard-deleted menu item to 409 ITEM_UNAVAILABLE", async () => {
    const sessionId = "90000000-0000-4000-8000-000000000199";
    const { repository } = createInMemoryGuestRepository({
      initialSession: { id: sessionId, status: "OPEN" },
    });

    // Simulate PG 23503 (`table_sessions_table_id_tables_id_fk`) during openOrReuseActiveSession
    // and PG 23503 (`order_items_menu_item_id_menu_items_id_fk`) during createOrderInTransaction.
    const racedRepository: GuestRepository = {
      ...repository,
      async openOrReuseActiveSession() {
        return { ok: false, reason: "TABLE_NOT_FOUND" };
      },
      async createOrderInTransaction() {
        return { ok: false, reason: "ITEM_UNAVAILABLE" };
      },
    };
    const app = createTestApp(racedRepository);

    const openRes = await app.inject({
      method: "POST",
      url: "/api/public/tables/qr-b01-demo/session",
      payload: {
        latitude: 10.776889,
        longitude: 106.700806,
      },
    });
    expect(openRes.statusCode).toBe(404);
    expect(openRes.json<GuestApiErrorResponse>().error.code).toBe("TABLE_NOT_FOUND");

    const orderRes = await app.inject({
      method: "POST",
      url: `/api/public/sessions/${sessionId}/orders`,
      payload: {
        latitude: 10.776889,
        longitude: 106.700806,
        items: [
          {
            menuItemId: "50000000-0000-4000-8000-000000000001",
            modifierOptionIds: ["70000000-0000-4000-8000-000000000009"],
            quantity: 1,
          },
        ],
      },
    });
    expect(orderRes.statusCode).toBe(409);
    expect(orderRes.json<GuestApiErrorResponse>().error.code).toBe("ITEM_UNAVAILABLE");

    await app.close();
  });
});
