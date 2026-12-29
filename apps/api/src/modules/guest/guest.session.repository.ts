import crypto from "node:crypto";
import {
  type GeofenceFallbackMode,
  type GuestServiceRequestInfo,
  type ServiceRequestStatus,
  type ServiceRequestType,
  type TableSessionStatus,
  buildVietQrInfo,
} from "@ordering-at-table/shared";
import { and, eq, inArray } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { areas, serviceRequests, stores, tableSessions, tables } from "../../db/schema.js";
import { isPgForeignKeyViolation, isPgUniqueViolation } from "../../lib/pgError.js";
import type {
  GuestRepository,
  GuestSessionRecord,
  OpenOrReuseSessionResult,
  RequestBillTransactionResult,
  StoreGeofenceConfig,
} from "./guest.repository.types.js";

type PgTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export function toStoreGeofenceConfig(row: typeof stores.$inferSelect): StoreGeofenceConfig {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    address: row.address,
    geofenceEnabled: row.geofenceEnabled,
    geofenceRadiusM: row.geofenceRadiusM,
    taxRateBps: row.taxRateBps,
    vietqr: buildVietQrInfo({
      bankCode: row.vietqrBankCode,
      accountNo: row.vietqrAccountNo,
      accountName: row.vietqrAccountName,
    }),
    autoConfirmOrder: row.autoConfirmOrder,
    latitude: row.latitude !== null ? Number(row.latitude) : null,
    longitude: row.longitude !== null ? Number(row.longitude) : null,
    geofenceFallbackMode: row.geofenceFallbackMode as GeofenceFallbackMode,
  };
}

export function toSessionRecord(row: typeof tableSessions.$inferSelect): GuestSessionRecord {
  return {
    id: row.id,
    storeId: row.storeId,
    tableId: row.tableId,
    sessionCode: row.sessionCode,
    sessionPin: row.sessionPin,
    status: row.status as TableSessionStatus,
    openedAt: row.openedAt.toISOString(),
  };
}

export function toServiceRequestInfo(
  row: typeof serviceRequests.$inferSelect,
): GuestServiceRequestInfo {
  return {
    id: row.id,
    tableSessionId: row.tableSessionId,
    type: row.type as ServiceRequestType,
    note: row.note,
    status: row.status as ServiceRequestStatus,
    createdAt: row.createdAt.toISOString(),
  };
}

function generateSessionCode(tableCode: string): string {
  const datePart = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  const cleanCode = tableCode.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 10) || "TBL";
  const randomSuffix = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `${datePart}-${cleanCode}-${randomSuffix}`;
}

async function ensureSessionBillRequested(
  tx: PgTransaction,
  lockedSession: typeof tableSessions.$inferSelect,
): Promise<typeof tableSessions.$inferSelect> {
  if (lockedSession.status !== "OPEN") {
    return lockedSession;
  }
  const [updatedSession] = await tx
    .update(tableSessions)
    .set({ status: "BILL_REQUESTED" })
    .where(eq(tableSessions.id, lockedSession.id))
    .returning();
  return updatedSession ?? lockedSession;
}

async function upsertOpenBillRequest(
  tx: PgTransaction,
  input: { storeId: string; tableSessionId: string; note: string | null },
): Promise<{ created: boolean; request: GuestServiceRequestInfo }> {
  const [existing] = await tx
    .select()
    .from(serviceRequests)
    .where(
      and(
        eq(serviceRequests.tableSessionId, input.tableSessionId),
        eq(serviceRequests.type, "REQUEST_BILL"),
        eq(serviceRequests.status, "OPEN"),
      ),
    )
    .limit(1);

  if (existing) {
    let currentRequest = existing;
    if (input.note && input.note !== existing.note) {
      const [updatedRequest] = await tx
        .update(serviceRequests)
        .set({ note: input.note })
        .where(eq(serviceRequests.id, existing.id))
        .returning();
      currentRequest = updatedRequest ?? existing;
    }
    return { created: false, request: toServiceRequestInfo(currentRequest) };
  }

  const [inserted] = await tx
    .insert(serviceRequests)
    .values({
      storeId: input.storeId,
      tableSessionId: input.tableSessionId,
      type: "REQUEST_BILL",
      note: input.note,
      status: "OPEN",
    })
    .returning();

  if (!inserted) {
    throw new Error("Failed to insert REQUEST_BILL service request");
  }

  return { created: true, request: toServiceRequestInfo(inserted) };
}

async function executeRequestBillTx(
  tx: PgTransaction,
  input: { storeId: string; tableSessionId: string; note: string | null },
): Promise<RequestBillTransactionResult> {
  const [lockedSession] = await tx
    .select()
    .from(tableSessions)
    .where(eq(tableSessions.id, input.tableSessionId))
    .for("update");

  if (!lockedSession) {
    return { ok: false, reason: "SESSION_NOT_FOUND" };
  }

  if (lockedSession.status !== "OPEN" && lockedSession.status !== "BILL_REQUESTED") {
    return { ok: false, reason: "SESSION_CLOSED" };
  }

  const activeSessionRow = await ensureSessionBillRequested(tx, lockedSession);
  const { created, request } = await upsertOpenBillRequest(tx, input);
  return {
    ok: true,
    created,
    session: toSessionRecord(activeSessionRow),
    request,
  };
}

export function createGuestSessionRepository(
  db: Database,
): Pick<
  GuestRepository,
  | "findTableContextByQrToken"
  | "findActiveSessionByTableId"
  | "openOrReuseActiveSession"
  | "findActiveCallStaffRequest"
  | "findActiveBillRequest"
  | "findSessionContextById"
  | "createOrGetOpenCallStaffRequest"
  | "requestBillInTransaction"
> {
  const findActiveSessionByTableId = async (
    tableId: string,
  ): Promise<GuestSessionRecord | null> => {
    const [row] = await db
      .select()
      .from(tableSessions)
      .where(
        and(
          eq(tableSessions.tableId, tableId),
          inArray(tableSessions.status, ["OPEN", "BILL_REQUESTED"]),
        ),
      )
      .limit(1);

    return row ? toSessionRecord(row) : null;
  };

  const findOpenServiceRequestByType = async (
    tableSessionId: string,
    type: ServiceRequestType,
  ): Promise<GuestServiceRequestInfo | null> => {
    const [row] = await db
      .select()
      .from(serviceRequests)
      .where(
        and(
          eq(serviceRequests.tableSessionId, tableSessionId),
          eq(serviceRequests.type, type),
          eq(serviceRequests.status, "OPEN"),
        ),
      )
      .limit(1);

    return row ? toServiceRequestInfo(row) : null;
  };

  const tryInsertSession = async (input: {
    storeId: string;
    tableId: string;
    tableCode: string;
  }): Promise<OpenOrReuseSessionResult | "RETRY_CODE"> => {
    try {
      const [inserted] = await db
        .insert(tableSessions)
        .values({
          storeId: input.storeId,
          tableId: input.tableId,
          sessionCode: generateSessionCode(input.tableCode),
          status: "OPEN",
        })
        .returning();

      if (inserted) {
        return { ok: true, created: true, session: toSessionRecord(inserted) };
      }
      return "RETRY_CODE";
    } catch (error) {
      // TOCTOU race (`SPEC-010`): an admin hard-deleted the unused table right after
      // QR lookup and before `INSERT INTO table_sessions`. Map FK 23503 cleanly to 404.
      if (isPgForeignKeyViolation(error, "table_sessions_table_id_tables_id_fk")) {
        return { ok: false, reason: "TABLE_NOT_FOUND" };
      }
      if (!isPgUniqueViolation(error)) {
        throw error;
      }
      const racedSession = await findActiveSessionByTableId(input.tableId);
      if (racedSession) {
        return { ok: true, created: false, session: racedSession };
      }
      if (isPgUniqueViolation(error, "ux_table_sessions_store_code")) {
        return "RETRY_CODE";
      }
      throw error;
    }
  };

  return {
    async findTableContextByQrToken(qrToken) {
      const [row] = await db
        .select({
          table: tables,
          store: stores,
          area: areas,
        })
        .from(tables)
        .innerJoin(stores, eq(tables.storeId, stores.id))
        .leftJoin(areas, eq(tables.areaId, areas.id))
        .where(eq(tables.qrToken, qrToken))
        .limit(1);

      if (!row) {
        return null;
      }

      return {
        store: toStoreGeofenceConfig(row.store),
        area: row.area ? { id: row.area.id, name: row.area.name } : null,
        table: {
          id: row.table.id,
          code: row.table.code,
          name: row.table.name,
          capacity: row.table.capacity,
          qrToken: row.table.qrToken,
          isActive: row.table.isActive,
        },
      };
    },

    findActiveSessionByTableId,

    async openOrReuseActiveSession(input) {
      const existing = await findActiveSessionByTableId(input.tableId);
      if (existing) {
        return { ok: true, created: false, session: existing };
      }

      for (let attempt = 0; attempt < 3; attempt += 1) {
        const result = await tryInsertSession(input);
        if (result !== "RETRY_CODE") {
          return result;
        }
      }

      const fallback = await findActiveSessionByTableId(input.tableId);
      if (fallback) {
        return { ok: true, created: false, session: fallback };
      }
      throw new Error("Failed to open or reuse active table session");
    },

    findActiveCallStaffRequest: (tableSessionId) =>
      findOpenServiceRequestByType(tableSessionId, "CALL_STAFF"),

    findActiveBillRequest: (tableSessionId) =>
      findOpenServiceRequestByType(tableSessionId, "REQUEST_BILL"),

    async findSessionContextById(sessionId) {
      const [row] = await db
        .select({
          session: tableSessions,
          table: tables,
          store: stores,
        })
        .from(tableSessions)
        .innerJoin(tables, eq(tableSessions.tableId, tables.id))
        .innerJoin(stores, eq(tableSessions.storeId, stores.id))
        .where(eq(tableSessions.id, sessionId))
        .limit(1);

      if (!row) {
        return null;
      }

      return {
        store: toStoreGeofenceConfig(row.store),
        table: {
          id: row.table.id,
          code: row.table.code,
          name: row.table.name,
          capacity: row.table.capacity,
          qrToken: row.table.qrToken,
          isActive: row.table.isActive,
        },
        session: toSessionRecord(row.session),
      };
    },

    async createOrGetOpenCallStaffRequest(input) {
      const existing = await findOpenServiceRequestByType(input.tableSessionId, "CALL_STAFF");
      if (existing) {
        return { created: false, request: existing };
      }

      try {
        const [inserted] = await db
          .insert(serviceRequests)
          .values({
            storeId: input.storeId,
            tableSessionId: input.tableSessionId,
            type: "CALL_STAFF",
            note: input.note,
            status: "OPEN",
          })
          .returning();

        if (!inserted) {
          throw new Error("Failed to insert CALL_STAFF service request");
        }
        return { created: true, request: toServiceRequestInfo(inserted) };
      } catch (error) {
        if (isPgUniqueViolation(error)) {
          const racedRequest = await findOpenServiceRequestByType(
            input.tableSessionId,
            "CALL_STAFF",
          );
          if (racedRequest) {
            return { created: false, request: racedRequest };
          }
        }
        throw error;
      }
    },

    async requestBillInTransaction(input) {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          return await db.transaction((tx) => executeRequestBillTx(tx, input));
        } catch (error) {
          if (isPgUniqueViolation(error) && attempt === 0) {
            continue;
          }
          throw error;
        }
      }

      throw new Error("Failed to create or retrieve open REQUEST_BILL request");
    },
  };
}
