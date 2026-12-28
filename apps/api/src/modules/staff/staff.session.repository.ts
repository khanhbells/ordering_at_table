import type { TableSessionStatus } from "@ordering-at-table/shared";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { areas, orderItems, orders, tableSessions, tables } from "../../db/schema.js";
import { isPgUniqueViolation } from "../../lib/pgError.js";
import {
  type PgTransaction,
  hasPaidPayment,
  isOpenSessionStatus,
  lockSessionForUpdate,
  resolveOpenSessionRequests,
} from "./staff.billing.repository.js";
import type {
  CancelSessionTxResult,
  StaffRepository,
  TransferTableTxResult,
} from "./staff.repository.types.js";

async function executeTransferSessionTableTx(
  tx: PgTransaction,
  input: { storeId: string; sessionId: string; targetTableId: string },
): Promise<TransferTableTxResult> {
  const lockedSession = await lockSessionForUpdate(tx, input.storeId, input.sessionId);
  if (!lockedSession) {
    return { ok: false, reason: "NOT_FOUND" };
  }
  if (!isOpenSessionStatus(lockedSession.status)) {
    return { ok: false, reason: "SESSION_CLOSED" };
  }
  if (lockedSession.table_id === input.targetTableId) {
    return { ok: false, reason: "SAME_TABLE" };
  }

  const targetTableLock = await tx.execute<{
    id: string;
    code: string;
    name: string;
    area_id: string | null;
    is_active: boolean;
  }>(sql`
    SELECT id, code, name, area_id, is_active
    FROM tables
    WHERE id = ${input.targetTableId} AND store_id = ${input.storeId}
    FOR UPDATE
  `);

  const targetTable = targetTableLock.rows[0];
  if (!targetTable || !targetTable.is_active) {
    return { ok: false, reason: "TARGET_TABLE_NOT_FOUND" };
  }

  const [occupiedSession] = await tx
    .select({ id: tableSessions.id })
    .from(tableSessions)
    .where(
      and(
        eq(tableSessions.tableId, input.targetTableId),
        inArray(tableSessions.status, ["OPEN", "BILL_REQUESTED"]),
      ),
    )
    .limit(1);

  if (occupiedSession) {
    return { ok: false, reason: "TARGET_TABLE_OCCUPIED" };
  }

  await tx
    .update(tableSessions)
    .set({ tableId: input.targetTableId })
    .where(eq(tableSessions.id, input.sessionId));

  let areaName: string | null = null;
  if (targetTable.area_id) {
    const [areaRow] = await tx
      .select({ name: areas.name })
      .from(areas)
      .where(eq(areas.id, targetTable.area_id))
      .limit(1);
    areaName = areaRow?.name ?? null;
  }

  return {
    ok: true,
    session: {
      id: lockedSession.id,
      sessionCode: lockedSession.session_code,
      status: lockedSession.status as Extract<TableSessionStatus, "OPEN" | "BILL_REQUESTED">,
      tableId: input.targetTableId,
    },
    fromTableId: lockedSession.table_id,
    toTable: {
      id: targetTable.id,
      code: targetTable.code,
      name: targetTable.name,
      areaName,
    },
  };
}

async function executeCancelSessionTx(
  tx: PgTransaction,
  input: { storeId: string; sessionId: string; userId: string; cancelReason: string },
): Promise<CancelSessionTxResult> {
  const lockedSession = await lockSessionForUpdate(tx, input.storeId, input.sessionId);
  if (!lockedSession) {
    return { ok: false, reason: "NOT_FOUND" };
  }
  if (!isOpenSessionStatus(lockedSession.status)) {
    return { ok: false, reason: "SESSION_CLOSED" };
  }
  if (await hasPaidPayment(tx, input.sessionId)) {
    return { ok: false, reason: "SESSION_ALREADY_PAID" };
  }

  const orderRows = await tx
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.tableSessionId, input.sessionId), eq(orders.storeId, input.storeId)));

  const orderIds = orderRows.map((o) => o.id);
  if (orderIds.length > 0) {
    const [servedItem] = await tx
      .select({ id: orderItems.id })
      .from(orderItems)
      .where(and(inArray(orderItems.orderId, orderIds), eq(orderItems.status, "SERVED")))
      .limit(1);

    if (servedItem) {
      return { ok: false, reason: "SESSION_HAS_SERVED_ITEMS" };
    }
  }

  const now = new Date();
  const cancelledOrderRows = await tx
    .update(orders)
    .set({ status: "CANCELLED", updatedAt: now })
    .where(
      and(
        eq(orders.tableSessionId, input.sessionId),
        inArray(orders.status, ["PENDING", "CONFIRMED", "PREPARING", "READY"]),
      ),
    )
    .returning({ id: orders.id });

  if (orderIds.length > 0) {
    await tx
      .update(orderItems)
      .set({ status: "CANCELLED", cancelReason: input.cancelReason, updatedAt: now })
      .where(and(inArray(orderItems.orderId, orderIds), ne(orderItems.status, "CANCELLED")));
  }

  const resolvedRequestsCount = await resolveOpenSessionRequests(
    tx,
    input.sessionId,
    input.userId,
    now,
  );

  const [cancelledSession] = await tx
    .update(tableSessions)
    .set({ status: "CANCELLED", closedAt: now })
    .where(eq(tableSessions.id, input.sessionId))
    .returning();

  return {
    ok: true,
    session: {
      id: lockedSession.id,
      sessionCode: lockedSession.session_code,
      status: "CANCELLED",
      openedAt: (cancelledSession?.openedAt ?? lockedSession.opened_at).toISOString(),
      closedAt: (cancelledSession?.closedAt ?? now).toISOString(),
    },
    cancelledOrdersCount: cancelledOrderRows.length,
    resolvedRequestsCount,
  };
}

export function createStaffSessionRepository(
  db: Database,
): Pick<StaffRepository, "transferSessionTableInTransaction" | "cancelSessionInTransaction"> {
  return {
    async transferSessionTableInTransaction(input) {
      try {
        return await db.transaction((tx) => executeTransferSessionTableTx(tx, input));
      } catch (error) {
        if (isPgUniqueViolation(error)) {
          return { ok: false, reason: "TARGET_TABLE_OCCUPIED" };
        }
        throw error;
      }
    },

    async cancelSessionInTransaction(input) {
      return db.transaction((tx) => executeCancelSessionTx(tx, input));
    },
  };
}
