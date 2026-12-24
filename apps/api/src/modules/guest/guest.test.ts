import crypto from "node:crypto";
import type {
  CallStaffResponse,
  GuestApiErrorResponse,
  GuestMenuCategory,
  GuestMenuResponse,
  GuestServiceRequestInfo,
  OpenTableSessionResponse,
} from "@ordering-at-table/shared";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type {
  GuestRepository,
  GuestSessionRecord,
  GuestTableContext,
  StoreGeofenceConfig,
} from "./guest.repository.js";

function createInMemoryGuestRepository(overrides?: {
  store?: Partial<StoreGeofenceConfig>;
  tableActive?: boolean;
  initialSession?: Partial<GuestSessionRecord>;
  initialCallStaff?: Partial<GuestServiceRequestInfo>;
}) {
  const store: StoreGeofenceConfig = {
    id: "10000000-0000-4000-8000-000000000001",
    name: "Bếp Nhà Phở & Trà",
    slug: "bep-nha-pho-tra",
    address: "123 Lê Lợi, Q1",
    geofenceEnabled: true,
    geofenceRadiusM: 100,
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
  ];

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
        return { created: false, session: existing };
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
      return { created: true, session: createdSession };
    },

    async findActiveCallStaffRequest(tableSessionId: string) {
      return (
        serviceRequests.find(
          (r) =>
            r.tableSessionId === tableSessionId && r.type === "CALL_STAFF" && r.status === "OPEN",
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
  };

  return {
    repository,
    sessions,
    serviceRequests,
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

  function createTestApp(repo: GuestRepository) {
    const app = buildApp({ guestRepository: repo });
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
    expect(body.categories).toHaveLength(1);
    expect(body.categories[0]?.items).toHaveLength(2);
    expect(body.categories[0]?.items[0]?.modifierGroups[0]?.options).toHaveLength(2);
    expect(body.categories[0]?.items[1]?.isAvailable).toBe(false);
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
});
