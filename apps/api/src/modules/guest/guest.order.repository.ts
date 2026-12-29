/**
 * PostgreSQL Guest Order Repository (Transactional Order Creation & Listing).
 *
 * Responsibility:
 * - Persists new guest orders + immutable `order_items` snapshots atomically inside a
 *   `table_sessions` row-locked transaction (`FOR UPDATE`).
 * - Enforces the per-session `MAX_PENDING_ORDERS_PER_SESSION` cap under the row lock to
 *   prevent concurrent spam from flooding kitchen boards.
 *
 * Flow:
 * - `createOrderInTransaction` -> retry loop on `ux_orders_session_order_number`
 *   -> `executeCreateOrderTx` (`FOR UPDATE` -> status check -> PENDING cap check
 *      -> reopen `BILL_REQUESTED` -> next order_number -> insert order & items).
 *
 * Key Invariants / Edge Cases:
 * - The `PENDING` cap check runs AFTER `FOR UPDATE` (serializing concurrent submissions on
 *   the same table) and BEFORE `reopenBillRequestedSession` so rejected requests NEVER
 *   silently revert a `BILL_REQUESTED` session back to `OPEN`.
 * - The cap applies ONLY when `input.status === "PENDING"`, so GPS-verified orders when
 *   `auto_confirm_order = true` (`CONFIRMED`) cannot be blocked by prior unverified `PENDING` spam.
 */

import {
  type GuestOrderInfo,
  type GuestOrderItemInfo,
  type LocationStatus,
  MAX_PENDING_ORDERS_PER_SESSION,
  type OrderItemStatus,
  type OrderStatus,
} from "@ordering-at-table/shared";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { orderItems, orders, tableSessions } from "../../db/schema.js";
import { isPgForeignKeyViolation, isPgUniqueViolation } from "../../lib/pgError.js";
import type {
  CreateOrderTransactionInput,
  CreateOrderTransactionResult,
  GuestRepository,
} from "./guest.repository.types.js";
import { toSessionRecord } from "./guest.session.repository.js";

type PgTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

function toOrderItemInfo(row: typeof orderItems.$inferSelect): GuestOrderItemInfo {
  return {
    id: row.id,
    orderId: row.orderId,
    menuItemId: row.menuItemId,
    itemNameSnapshot: row.itemNameSnapshot,
    unitPriceSnapshot: row.unitPriceSnapshot,
    modifiersPriceTotal: row.modifiersPriceTotal,
    modifiersSnapshot: row.modifiersSnapshot,
    quantity: row.quantity,
    lineTotal: row.lineTotal,
    status: row.status as OrderItemStatus,
    note: row.note,
    cancelReason: row.cancelReason,
    createdAt: row.createdAt.toISOString(),
  };
}

function toOrderInfo(row: typeof orders.$inferSelect, items: GuestOrderItemInfo[]): GuestOrderInfo {
  return {
    id: row.id,
    tableSessionId: row.tableSessionId,
    orderNumber: row.orderNumber,
    guestDeviceId: row.guestDeviceId,
    guestName: row.guestName,
    status: row.status as OrderStatus,
    locationStatus: row.locationStatus as LocationStatus,
    distanceMeters: row.distanceMeters,
    gpsAccuracyM: row.gpsAccuracyM,
    note: row.note,
    confirmedAt: row.confirmedAt ? row.confirmedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    items,
  };
}

async function reopenBillRequestedSession(
  tx: PgTransaction,
  lockedSession: typeof tableSessions.$inferSelect,
): Promise<typeof tableSessions.$inferSelect> {
  if (lockedSession.status !== "BILL_REQUESTED") {
    return lockedSession;
  }
  const [reopened] = await tx
    .update(tableSessions)
    .set({ status: "OPEN" })
    .where(eq(tableSessions.id, lockedSession.id))
    .returning();
  return reopened ?? lockedSession;
}

async function executeCreateOrderTx(
  tx: PgTransaction,
  input: CreateOrderTransactionInput,
): Promise<CreateOrderTransactionResult> {
  // Step 1: Acquire an exclusive row lock on `table_sessions` to serialize concurrent order writes.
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

  // Step 2: Enforce atomic PENDING cap BEFORE reopening BILL_REQUESTED so rejected spam
  // never mutates session state and auto-confirmed (CONFIRMED) orders remain unaffected.
  if (input.status === "PENDING") {
    const [pendingRow] = await tx
      .select({
        pendingCount: sql<number>`count(*)::int`,
      })
      .from(orders)
      .where(and(eq(orders.tableSessionId, input.tableSessionId), eq(orders.status, "PENDING")));

    if (Number(pendingRow?.pendingCount ?? 0) >= MAX_PENDING_ORDERS_PER_SESSION) {
      return {
        ok: false,
        reason: "TOO_MANY_PENDING_ORDERS",
        maxPendingOrders: MAX_PENDING_ORDERS_PER_SESSION,
      };
    }
  }

  // Step 3: Reopen BILL_REQUESTED -> OPEN only after all preconditions pass.
  const activeSessionRow = await reopenBillRequestedSession(tx, lockedSession);

  // Step 4: Compute the next sequential round number for this table session.
  const [maxRow] = await tx
    .select({
      maxOrderNumber: sql<number>`coalesce(max(${orders.orderNumber}), 0)`,
    })
    .from(orders)
    .where(eq(orders.tableSessionId, input.tableSessionId));

  const nextOrderNumber = Number(maxRow?.maxOrderNumber ?? 0) + 1;

  // Step 5: Persist the order header and all immutable order_items snapshots.
  const [insertedOrder] = await tx
    .insert(orders)
    .values({
      storeId: input.storeId,
      tableSessionId: input.tableSessionId,
      orderNumber: nextOrderNumber,
      guestDeviceId: input.guestDeviceId,
      guestName: input.guestName,
      status: input.status,
      locationStatus: input.locationStatus,
      distanceMeters: input.distanceMeters,
      gpsAccuracyM: input.gpsAccuracyM,
      note: input.note,
      confirmedBy: null,
      confirmedAt: input.confirmedAt,
    })
    .returning();

  if (!insertedOrder) {
    throw new Error("Failed to insert order");
  }

  const insertedItems = await tx
    .insert(orderItems)
    .values(
      input.items.map((item) => ({
        orderId: insertedOrder.id,
        menuItemId: item.menuItemId,
        itemNameSnapshot: item.itemNameSnapshot,
        unitPriceSnapshot: item.unitPriceSnapshot,
        modifiersPriceTotal: item.modifiersPriceTotal,
        modifiersSnapshot: item.modifiersSnapshot,
        quantity: item.quantity,
        lineTotal: item.lineTotal,
        status: "PENDING" as const,
        note: item.note,
      })),
    )
    .returning();

  return {
    ok: true,
    order: toOrderInfo(insertedOrder, insertedItems.map(toOrderItemInfo)),
    session: toSessionRecord(activeSessionRow),
  };
}

/**
 * Factory for PostgreSQL-backed guest order creation and session order listing.
 */
export function createGuestOrderRepository(
  db: Database,
): Pick<GuestRepository, "createOrderInTransaction" | "listOrdersBySessionId"> {
  return {
    async createOrderInTransaction(input) {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          return await db.transaction((tx) => executeCreateOrderTx(tx, input));
        } catch (error) {
          // TOCTOU race (`SPEC-010`): an admin hard-deleted a menu item between catalog
          // lookup and `INSERT INTO order_items`. Catch outside `db.transaction` so the
          // aborted tx rolls back cleanly (never querying an aborted tx) and map to 409.
          if (isPgForeignKeyViolation(error, "order_items_menu_item_id_menu_items_id_fk")) {
            return { ok: false, reason: "ITEM_UNAVAILABLE" };
          }
          if (isPgUniqueViolation(error, "ux_orders_session_order_number") && attempt < 2) {
            continue;
          }
          throw error;
        }
      }

      throw new Error("Failed to create order due to concurrent order_number conflict");
    },

    async listOrdersBySessionId(tableSessionId) {
      const orderRows = await db
        .select()
        .from(orders)
        .where(eq(orders.tableSessionId, tableSessionId))
        .orderBy(asc(orders.orderNumber));

      if (orderRows.length === 0) {
        return [];
      }

      const orderIds = orderRows.map((row) => row.id);
      const itemRows = await db
        .select()
        .from(orderItems)
        .where(inArray(orderItems.orderId, orderIds))
        .orderBy(asc(orderItems.createdAt), asc(orderItems.id));

      const itemsByOrderId = new Map<string, GuestOrderItemInfo[]>();
      for (const itemRow of itemRows) {
        const list = itemsByOrderId.get(itemRow.orderId) ?? [];
        list.push(toOrderItemInfo(itemRow));
        itemsByOrderId.set(itemRow.orderId, list);
      }

      return orderRows.map((orderRow) =>
        toOrderInfo(orderRow, itemsByOrderId.get(orderRow.id) ?? []),
      );
    },
  };
}
