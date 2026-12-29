import type {
  AdminAreaInfo,
  AdminTableActiveSessionInfo,
  AdminTableInfo,
  UpdateAreaBody,
  UpdateTableBody,
} from "@ordering-at-table/shared";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { areas, stores, tableSessions, tables } from "../../db/schema.js";
import { isPgUniqueViolation } from "../../lib/pgError.js";
import type { AdminRepository, UpdateTableRepoResult } from "./admin.repository.types.js";

type PgTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

function toAdminAreaInfo(row: typeof areas.$inferSelect): AdminAreaInfo {
  return {
    id: row.id,
    name: row.name,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
  };
}

function toAdminTableInfo(
  row: typeof tables.$inferSelect,
  areaName: string | null,
  activeSession: AdminTableActiveSessionInfo | null,
): AdminTableInfo {
  return {
    id: row.id,
    areaId: row.areaId,
    areaName,
    code: row.code,
    name: row.name,
    capacity: row.capacity,
    qrToken: row.qrToken,
    isActive: row.isActive,
    activeSession,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function buildAreaUpdatePatch(input: UpdateAreaBody) {
  const patch: Partial<typeof areas.$inferInsert> = {};
  if (input.name !== undefined) {
    patch.name = input.name;
  }
  if (input.sortOrder !== undefined) {
    patch.sortOrder = input.sortOrder;
  }
  if (input.isActive !== undefined) {
    patch.isActive = input.isActive;
  }
  return patch;
}

function buildTableUpdatePatch(input: UpdateTableBody) {
  const patch: Partial<typeof tables.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (input.areaId !== undefined) {
    patch.areaId = input.areaId;
  }
  if (input.code !== undefined) {
    patch.code = input.code;
  }
  if (input.name !== undefined) {
    patch.name = input.name;
  }
  if (input.capacity !== undefined) {
    patch.capacity = input.capacity;
  }
  if (input.isActive !== undefined) {
    patch.isActive = input.isActive;
  }
  return patch;
}

async function resolveAreaForTable(
  tx: PgTransaction,
  storeId: string,
  areaId: string | null,
  requireActive: boolean,
): Promise<
  { ok: true; areaName: string | null } | { ok: false; reason: "AREA_NOT_FOUND" | "AREA_INACTIVE" }
> {
  if (areaId === null) {
    return { ok: true, areaName: null };
  }
  const lockedAreaResult = await tx.execute<{ id: string; name: string; is_active: boolean }>(sql`
    SELECT id, name, is_active
    FROM areas
    WHERE id = ${areaId} AND store_id = ${storeId}
    FOR UPDATE
  `);
  const lockedArea = lockedAreaResult.rows[0];
  if (!lockedArea) {
    return { ok: false, reason: "AREA_NOT_FOUND" };
  }
  if (requireActive && !lockedArea.is_active) {
    return { ok: false, reason: "AREA_INACTIVE" };
  }
  return { ok: true, areaName: lockedArea.name };
}

async function findActiveSessionForTable(
  tx: PgTransaction,
  tableId: string,
): Promise<AdminTableActiveSessionInfo | null> {
  const [row] = await tx
    .select({
      id: tableSessions.id,
      sessionCode: tableSessions.sessionCode,
      status: tableSessions.status,
      openedAt: tableSessions.openedAt,
    })
    .from(tableSessions)
    .where(
      and(
        eq(tableSessions.tableId, tableId),
        inArray(tableSessions.status, ["OPEN", "BILL_REQUESTED"]),
      ),
    )
    .limit(1);

  if (!row) {
    return null;
  }

  return {
    id: row.id,
    sessionCode: row.sessionCode,
    status: row.status as "OPEN" | "BILL_REQUESTED",
    openedAt: row.openedAt.toISOString(),
  };
}

async function countActiveTablesInArea(
  tx: PgTransaction,
  storeId: string,
  areaId: string,
): Promise<number> {
  const activeResult = await tx.execute<{ count: string }>(sql`
    SELECT COUNT(DISTINCT t.id)::text AS count
    FROM tables t
    INNER JOIN table_sessions ts ON ts.table_id = t.id
    WHERE t.store_id = ${storeId}
      AND t.area_id = ${areaId}
      AND ts.status IN ('OPEN', 'BILL_REQUESTED')
  `);
  return Number(activeResult.rows[0]?.count ?? "0");
}

async function executeUpdateAreaTx(
  tx: PgTransaction,
  storeId: string,
  areaId: string,
  input: UpdateAreaBody,
) {
  const lockedResult = await tx.execute<{ id: string }>(sql`
    SELECT id
    FROM areas
    WHERE id = ${areaId} AND store_id = ${storeId}
    FOR UPDATE
  `);
  if (!lockedResult.rows[0]) {
    return { ok: false as const, reason: "NOT_FOUND" as const };
  }

  if (input.isActive === false) {
    const activeTablesCount = await countActiveTablesInArea(tx, storeId, areaId);
    if (activeTablesCount > 0) {
      return {
        ok: false as const,
        reason: "AREA_HAS_ACTIVE_SESSION" as const,
        activeTablesCount,
      };
    }
  }

  try {
    const [updated] = await tx
      .update(areas)
      .set(buildAreaUpdatePatch(input))
      .where(and(eq(areas.id, areaId), eq(areas.storeId, storeId)))
      .returning();

    return updated
      ? { ok: true as const, area: toAdminAreaInfo(updated) }
      : { ok: false as const, reason: "NOT_FOUND" as const };
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      return { ok: false as const, reason: "DUPLICATE_NAME" as const };
    }
    throw error;
  }
}

/**
 * Locks a deduplicated set of area rows in deterministic ascending ID order (`ORDER BY id ASC`)
 * BEFORE acquiring any `tables` row lock.
 *
 * Why: `DELETE FROM areas` (`admin.delete.repository.ts`) holds `areas FOR UPDATE` and then
 * PostgreSQL's `tables.area_id ON DELETE SET NULL` FK trigger acquires `FOR NO KEY UPDATE` on
 * referencing `tables` rows (`areas -> tables`). Enforcing the same global lock order
 * `areas (ORDER BY id) -> tables` here eliminates PostgreSQL `40P01` deadlocks between
 * concurrent `deleteArea` and `updateTable` transactions.
 */
async function lockAreasInDeterministicOrder(
  tx: PgTransaction,
  storeId: string,
  areaIds: readonly string[],
): Promise<Map<string, { id: string; name: string; isActive: boolean }>> {
  const sortedIds = Array.from(new Set(areaIds)).sort();
  const lockedMap = new Map<string, { id: string; name: string; isActive: boolean }>();
  if (sortedIds.length === 0) {
    return lockedMap;
  }

  const lockedResult = await tx.execute<{ id: string; name: string; is_active: boolean }>(sql`
    SELECT id, name, is_active
    FROM areas
    WHERE store_id = ${storeId}
      AND id IN (${sql.join(
        sortedIds.map((id) => sql`${id}`),
        sql`, `,
      )})
    ORDER BY id ASC
    FOR UPDATE
  `);

  for (const row of lockedResult.rows) {
    lockedMap.set(row.id, {
      id: row.id,
      name: row.name,
      isActive: row.is_active,
    });
  }
  return lockedMap;
}

type LockedAreaSummary = { id: string; name: string; isActive: boolean };

/**
 * Validates the target area against the map of areas already locked BEFORE `tables FOR UPDATE`.
 * Returns `RETRY_AREA_LOCK` if a concurrent transaction moved the table to an area that was
 * not included in our pre-locked set, avoiding any reverse `tables -> areas` lock acquisition.
 */
function resolveLockedTargetArea(params: {
  initialAreaId: string | null;
  lockedTable: { area_id: string | null; is_active: boolean };
  input: UpdateTableBody;
  lockedAreaIdSet: ReadonlySet<string>;
  lockedAreas: ReadonlyMap<string, LockedAreaSummary>;
}):
  | { ok: true; areaName: string | null }
  | { ok: false; reason: "RETRY_AREA_LOCK" }
  | { ok: false; reason: "AREA_NOT_FOUND" }
  | { ok: false; reason: "AREA_INACTIVE" } {
  const { initialAreaId, lockedTable, input, lockedAreaIdSet, lockedAreas } = params;
  const nextAreaId = input.areaId !== undefined ? input.areaId : lockedTable.area_id;

  if (
    lockedTable.area_id !== initialAreaId &&
    nextAreaId !== null &&
    !lockedAreaIdSet.has(nextAreaId)
  ) {
    return { ok: false, reason: "RETRY_AREA_LOCK" };
  }

  if (nextAreaId === null) {
    return { ok: true, areaName: null };
  }

  const targetArea = lockedAreas.get(nextAreaId);
  if (!targetArea) {
    return { ok: false, reason: "AREA_NOT_FOUND" };
  }

  const nextIsActive = input.isActive !== undefined ? input.isActive : lockedTable.is_active;
  const requireActiveArea =
    nextIsActive && (nextAreaId !== lockedTable.area_id || !lockedTable.is_active);
  if (requireActiveArea && !targetArea.isActive) {
    return { ok: false, reason: "AREA_INACTIVE" };
  }

  return { ok: true, areaName: targetArea.name };
}

const UPDATE_TABLE_LOCK_MAX_RETRIES = 3;

async function executeUpdateTableTx(
  tx: PgTransaction,
  storeId: string,
  tableId: string,
  input: UpdateTableBody,
): Promise<UpdateTableRepoResult | { ok: false; reason: "RETRY_AREA_LOCK" }> {
  // Step 1: Perform an unlocked pre-read to discover the table's current `area_id` so we can
  // lock all candidate `areas` rows BEFORE locking `tables` (global lock order: areas -> tables).
  const preReadResult = await tx.execute<{ id: string; area_id: string | null }>(sql`
    SELECT id, area_id
    FROM tables
    WHERE id = ${tableId} AND store_id = ${storeId}
  `);
  const initialTable = preReadResult.rows[0];
  if (!initialTable) {
    return { ok: false as const, reason: "NOT_FOUND" as const };
  }

  // Step 2: Lock unique non-null candidate area IDs (`initialTable.area_id` and `input.areaId`)
  // in ascending `id` order before acquiring any `tables` lock.
  const candidateAreaIds = [initialTable.area_id, input.areaId ?? null].filter(
    (id): id is string => id !== null,
  );
  const lockedAreaIdSet = new Set(candidateAreaIds);
  const lockedAreas = await lockAreasInDeterministicOrder(tx, storeId, candidateAreaIds);

  // Step 3: Lock the target `tables` row FOR UPDATE after all candidate `areas` are locked.
  const lockedTableResult = await tx.execute<{
    id: string;
    area_id: string | null;
    is_active: boolean;
  }>(sql`
    SELECT id, area_id, is_active
    FROM tables
    WHERE id = ${tableId} AND store_id = ${storeId}
    FOR UPDATE
  `);
  const lockedTable = lockedTableResult.rows[0];
  if (!lockedTable) {
    return { ok: false as const, reason: "NOT_FOUND" as const };
  }

  // Step 4: Validate target area against our pre-locked map (request retry if a concurrent move
  // introduced an un-locked area, never acquiring new `areas` locks while holding `tables`).
  const areaCheck = resolveLockedTargetArea({
    initialAreaId: initialTable.area_id,
    lockedTable,
    input,
    lockedAreaIdSet,
    lockedAreas,
  });
  if (!areaCheck.ok) {
    return areaCheck;
  }

  // Step 5: Block deactivating a table with an active guest session, then persist the update.
  const activeSession = await findActiveSessionForTable(tx, tableId);
  if (input.isActive === false && activeSession) {
    return {
      ok: false as const,
      reason: "TABLE_HAS_ACTIVE_SESSION" as const,
      sessionCode: activeSession.sessionCode,
    };
  }

  try {
    const [updated] = await tx
      .update(tables)
      .set(buildTableUpdatePatch(input))
      .where(and(eq(tables.id, tableId), eq(tables.storeId, storeId)))
      .returning();

    return updated
      ? { ok: true as const, table: toAdminTableInfo(updated, areaCheck.areaName, activeSession) }
      : { ok: false as const, reason: "NOT_FOUND" as const };
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      return { ok: false as const, reason: "DUPLICATE_CODE" as const };
    }
    throw error;
  }
}

export function createAdminTableRepository(
  db: Database,
): Pick<
  AdminRepository,
  | "getTablesSnapshot"
  | "createArea"
  | "updateAreaInTransaction"
  | "createTableInTransaction"
  | "updateTableInTransaction"
  | "rotateTableQrToken"
> {
  return {
    async getTablesSnapshot(storeId) {
      const [storeRows, areaRows, tableRows, activeSessionRows] = await Promise.all([
        db.select({ name: stores.name }).from(stores).where(eq(stores.id, storeId)).limit(1),
        db
          .select()
          .from(areas)
          .where(eq(areas.storeId, storeId))
          .orderBy(asc(areas.sortOrder), asc(areas.createdAt)),
        db
          .select()
          .from(tables)
          .where(eq(tables.storeId, storeId))
          .orderBy(asc(tables.code), asc(tables.createdAt)),
        db
          .select({
            id: tableSessions.id,
            tableId: tableSessions.tableId,
            sessionCode: tableSessions.sessionCode,
            status: tableSessions.status,
            openedAt: tableSessions.openedAt,
          })
          .from(tableSessions)
          .where(
            and(
              eq(tableSessions.storeId, storeId),
              inArray(tableSessions.status, ["OPEN", "BILL_REQUESTED"]),
            ),
          ),
      ]);

      const areaNameById = new Map<string, string>();
      for (const areaRow of areaRows) {
        areaNameById.set(areaRow.id, areaRow.name);
      }

      const activeSessionByTableId = new Map<string, AdminTableActiveSessionInfo>();
      for (const sessionRow of activeSessionRows) {
        activeSessionByTableId.set(sessionRow.tableId, {
          id: sessionRow.id,
          sessionCode: sessionRow.sessionCode,
          status: sessionRow.status as "OPEN" | "BILL_REQUESTED",
          openedAt: sessionRow.openedAt.toISOString(),
        });
      }

      return {
        storeName: storeRows[0]?.name ?? "",
        areas: areaRows.map(toAdminAreaInfo),
        tables: tableRows.map((row) =>
          toAdminTableInfo(
            row,
            row.areaId ? (areaNameById.get(row.areaId) ?? null) : null,
            activeSessionByTableId.get(row.id) ?? null,
          ),
        ),
      };
    },

    async createArea(storeId, input) {
      try {
        const [inserted] = await db
          .insert(areas)
          .values({
            storeId,
            name: input.name,
            sortOrder: input.sortOrder,
            isActive: input.isActive,
          })
          .returning();

        if (!inserted) {
          throw new Error("Failed to insert area");
        }
        return { ok: true, area: toAdminAreaInfo(inserted) };
      } catch (error) {
        if (isPgUniqueViolation(error)) {
          return { ok: false, reason: "DUPLICATE_NAME" };
        }
        throw error;
      }
    },

    async updateAreaInTransaction(storeId, areaId, input) {
      return db.transaction((tx) => executeUpdateAreaTx(tx, storeId, areaId, input));
    },

    async createTableInTransaction(storeId, input) {
      return db.transaction(async (tx) => {
        const areaCheck = await resolveAreaForTable(tx, storeId, input.areaId, input.isActive);
        if (!areaCheck.ok) {
          return areaCheck;
        }

        try {
          const [inserted] = await tx
            .insert(tables)
            .values({
              storeId,
              areaId: input.areaId,
              code: input.code,
              name: input.name,
              capacity: input.capacity,
              qrToken: input.qrToken,
              isActive: input.isActive,
            })
            .returning();

          if (!inserted) {
            throw new Error("Failed to insert table");
          }
          return { ok: true, table: toAdminTableInfo(inserted, areaCheck.areaName, null) };
        } catch (error) {
          if (isPgUniqueViolation(error, /qr_token/)) {
            return { ok: false, reason: "QR_TOKEN_CONFLICT" };
          }
          if (isPgUniqueViolation(error)) {
            return { ok: false, reason: "DUPLICATE_CODE" };
          }
          throw error;
        }
      });
    },

    async updateTableInTransaction(storeId, tableId, input) {
      for (let attempt = 0; attempt < UPDATE_TABLE_LOCK_MAX_RETRIES; attempt += 1) {
        const result = await db.transaction((tx) =>
          executeUpdateTableTx(tx, storeId, tableId, input),
        );
        if (result.ok || result.reason !== "RETRY_AREA_LOCK") {
          return result;
        }
      }
      throw new Error("Failed to update table after retrying area lock order");
    },

    async rotateTableQrToken(storeId, tableId, newQrToken) {
      return db.transaction(async (tx) => {
        try {
          const [updated] = await tx
            .update(tables)
            .set({
              qrToken: newQrToken,
              updatedAt: new Date(),
            })
            .where(and(eq(tables.id, tableId), eq(tables.storeId, storeId)))
            .returning();

          if (!updated) {
            return { ok: false, reason: "NOT_FOUND" };
          }

          const [areaRow, activeSession] = await Promise.all([
            updated.areaId
              ? tx
                  .select({ name: areas.name })
                  .from(areas)
                  .where(eq(areas.id, updated.areaId))
                  .limit(1)
              : Promise.resolve([]),
            findActiveSessionForTable(tx, tableId),
          ]);

          return {
            ok: true,
            table: toAdminTableInfo(updated, areaRow[0]?.name ?? null, activeSession),
          };
        } catch (error) {
          if (isPgUniqueViolation(error, /qr_token/)) {
            return { ok: false, reason: "QR_TOKEN_CONFLICT" };
          }
          throw error;
        }
      });
    },
  };
}
