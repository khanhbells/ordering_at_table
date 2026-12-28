import {
  type OrderItemStatus,
  type OrderStatus,
  type StaffOrderAction,
  type StaffOrderInfo,
  type StaffOrderItemInfo,
  deriveOrderStatusFromItems,
  getAllowedOrderActions,
  getAllowedOrderItemTargets,
} from "@ordering-at-table/shared";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import {
  areas,
  orderItems,
  orders,
  serviceRequests,
  tableSessions,
  tables,
} from "../../db/schema.js";
import {
  SERVICE_REQUEST_JOIN_SELECT,
  fetchOrderWithItemsById,
  mapServiceRequestRow,
} from "./staff.repository.mappers.js";
import type {
  OrderItemTransitionTxResult,
  OrderTransitionTxResult,
  StaffRepository,
} from "./staff.repository.types.js";

type PgTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

async function applyOrderActionUpdate(
  tx: PgTransaction,
  input: { orderId: string; userId: string; action: StaffOrderAction; cancelReason?: string },
  now: Date,
): Promise<void> {
  switch (input.action) {
    case "CONFIRM":
      await tx
        .update(orders)
        .set({
          status: "CONFIRMED",
          confirmedBy: input.userId,
          confirmedAt: now,
          updatedAt: now,
        })
        .where(and(eq(orders.id, input.orderId), eq(orders.status, "PENDING")));
      return;
    case "REJECT":
      await tx
        .update(orders)
        .set({
          status: "REJECTED",
          confirmedBy: input.userId,
          confirmedAt: now,
          updatedAt: now,
        })
        .where(and(eq(orders.id, input.orderId), eq(orders.status, "PENDING")));
      await tx
        .update(orderItems)
        .set({
          status: "CANCELLED",
          cancelReason: input.cancelReason ?? null,
          updatedAt: now,
        })
        .where(and(eq(orderItems.orderId, input.orderId), ne(orderItems.status, "CANCELLED")));
      return;
    case "START_PREPARING":
      await tx
        .update(orders)
        .set({ status: "PREPARING", updatedAt: now })
        .where(and(eq(orders.id, input.orderId), eq(orders.status, "CONFIRMED")));
      await tx
        .update(orderItems)
        .set({ status: "PREPARING", updatedAt: now })
        .where(and(eq(orderItems.orderId, input.orderId), eq(orderItems.status, "PENDING")));
      return;
    case "MARK_READY":
      await tx
        .update(orders)
        .set({ status: "READY", updatedAt: now })
        .where(
          and(eq(orders.id, input.orderId), inArray(orders.status, ["CONFIRMED", "PREPARING"])),
        );
      await tx
        .update(orderItems)
        .set({ status: "READY", updatedAt: now })
        .where(
          and(
            eq(orderItems.orderId, input.orderId),
            inArray(orderItems.status, ["PENDING", "PREPARING"]),
          ),
        );
      return;
    case "MARK_SERVED":
      await tx
        .update(orders)
        .set({ status: "SERVED", updatedAt: now })
        .where(and(eq(orders.id, input.orderId), inArray(orders.status, ["PREPARING", "READY"])));
      await tx
        .update(orderItems)
        .set({ status: "SERVED", updatedAt: now })
        .where(
          and(
            eq(orderItems.orderId, input.orderId),
            inArray(orderItems.status, ["PENDING", "PREPARING", "READY"]),
          ),
        );
      return;
    case "CANCEL":
      await tx
        .update(orders)
        .set({ status: "CANCELLED", updatedAt: now })
        .where(
          and(
            eq(orders.id, input.orderId),
            inArray(orders.status, ["CONFIRMED", "PREPARING", "READY"]),
          ),
        );
      await tx
        .update(orderItems)
        .set({
          status: "CANCELLED",
          cancelReason: input.cancelReason ?? null,
          updatedAt: now,
        })
        .where(and(eq(orderItems.orderId, input.orderId), ne(orderItems.status, "CANCELLED")));
      return;
  }
}

function validateOrderItemTransition(
  currentOrder: StaffOrderInfo,
  targetItem: StaffOrderItemInfo,
  input: { targetStatus: OrderItemStatus; expectedStatus?: OrderItemStatus },
): OrderItemTransitionTxResult | null {
  if (currentOrder.sessionStatus === "CLOSED" || currentOrder.sessionStatus === "CANCELLED") {
    return {
      ok: false,
      reason: "SESSION_CLOSED",
      latestOrder: currentOrder,
      latestItem: targetItem,
    };
  }

  if (input.expectedStatus !== undefined && targetItem.status !== input.expectedStatus) {
    return {
      ok: false,
      reason: "STATUS_CONFLICT",
      latestOrder: currentOrder,
      latestItem: targetItem,
    };
  }

  if (currentOrder.status === "PENDING" && input.targetStatus !== "CANCELLED") {
    return {
      ok: false,
      reason: "ORDER_NOT_CONFIRMED",
      latestOrder: currentOrder,
      latestItem: targetItem,
    };
  }

  const allowedTargets = getAllowedOrderItemTargets(currentOrder.status, targetItem.status);
  if (!allowedTargets.includes(input.targetStatus)) {
    return {
      ok: false,
      reason: "INVALID_STATUS_TRANSITION",
      latestOrder: currentOrder,
      latestItem: targetItem,
    };
  }

  return null;
}

async function executeOrderTransitionTx(
  tx: PgTransaction,
  input: {
    storeId: string;
    orderId: string;
    userId: string;
    action: StaffOrderAction;
    cancelReason?: string;
    expectedStatus?: OrderStatus;
  },
): Promise<OrderTransitionTxResult> {
  const lockResult = await tx.execute<{ id: string }>(sql`
    SELECT id
    FROM orders
    WHERE id = ${input.orderId} AND store_id = ${input.storeId}
    FOR UPDATE
  `);

  if (!lockResult.rows[0]) {
    return { ok: false, reason: "NOT_FOUND" };
  }

  const currentOrder = await fetchOrderWithItemsById(tx, input.storeId, input.orderId);
  if (!currentOrder) {
    return { ok: false, reason: "NOT_FOUND" };
  }

  if (currentOrder.sessionStatus === "CLOSED" || currentOrder.sessionStatus === "CANCELLED") {
    return { ok: false, reason: "SESSION_CLOSED", latestOrder: currentOrder };
  }

  if (input.expectedStatus !== undefined && currentOrder.status !== input.expectedStatus) {
    return { ok: false, reason: "STATUS_CONFLICT", latestOrder: currentOrder };
  }

  const allowedActions = getAllowedOrderActions(
    currentOrder.status,
    currentOrder.items.map((item) => item.status),
  );
  if (!allowedActions.includes(input.action)) {
    return { ok: false, reason: "INVALID_STATUS_TRANSITION", latestOrder: currentOrder };
  }

  await applyOrderActionUpdate(tx, input, new Date());

  const updatedOrder = await fetchOrderWithItemsById(tx, input.storeId, input.orderId);
  return updatedOrder ? { ok: true, order: updatedOrder } : { ok: false, reason: "NOT_FOUND" };
}

async function executeOrderItemTransitionTx(
  tx: PgTransaction,
  input: {
    storeId: string;
    itemId: string;
    targetStatus: OrderItemStatus;
    cancelReason?: string;
    expectedStatus?: OrderItemStatus;
  },
): Promise<OrderItemTransitionTxResult> {
  const [itemLookup] = await tx
    .select({ itemId: orderItems.id, orderId: orders.id })
    .from(orderItems)
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .where(and(eq(orderItems.id, input.itemId), eq(orders.storeId, input.storeId)))
    .limit(1);

  if (!itemLookup) {
    return { ok: false, reason: "NOT_FOUND" };
  }

  await tx.execute(sql`
    SELECT id
    FROM orders
    WHERE id = ${itemLookup.orderId} AND store_id = ${input.storeId}
    FOR UPDATE
  `);

  const currentOrder = await fetchOrderWithItemsById(tx, input.storeId, itemLookup.orderId);
  const targetItem = currentOrder?.items.find((item) => item.id === input.itemId);
  if (!currentOrder || !targetItem) {
    return { ok: false, reason: "NOT_FOUND" };
  }

  const validationError = validateOrderItemTransition(currentOrder, targetItem, input);
  if (validationError) {
    return validationError;
  }

  const now = new Date();
  await tx
    .update(orderItems)
    .set({
      status: input.targetStatus,
      ...(input.targetStatus === "CANCELLED" ? { cancelReason: input.cancelReason ?? null } : {}),
      updatedAt: now,
    })
    .where(and(eq(orderItems.id, input.itemId), eq(orderItems.status, targetItem.status)));

  const nextStatuses = currentOrder.items.map((item) =>
    item.id === input.itemId ? input.targetStatus : item.status,
  );
  const derivedStatus = deriveOrderStatusFromItems(currentOrder.status, nextStatuses);

  await tx
    .update(orders)
    .set({ status: derivedStatus, updatedAt: now })
    .where(eq(orders.id, currentOrder.id));

  const updatedOrder = await fetchOrderWithItemsById(tx, input.storeId, currentOrder.id);
  const updatedItem = updatedOrder?.items.find((item) => item.id === input.itemId);
  if (!updatedOrder || !updatedItem) {
    return { ok: false, reason: "NOT_FOUND" };
  }

  return { ok: true, order: updatedOrder, item: updatedItem };
}

export function createStaffOrderRepository(
  db: Database,
): Pick<
  StaffRepository,
  | "transitionOrderStatusInTransaction"
  | "transitionOrderItemStatusInTransaction"
  | "resolveServiceRequest"
> {
  return {
    async transitionOrderStatusInTransaction(input) {
      return db.transaction((tx) => executeOrderTransitionTx(tx, input));
    },

    async transitionOrderItemStatusInTransaction(input) {
      return db.transaction((tx) => executeOrderItemTransitionTx(tx, input));
    },

    async resolveServiceRequest(input) {
      const now = new Date();
      const [updated] = await db
        .update(serviceRequests)
        .set({
          status: "RESOLVED",
          resolvedBy: input.userId,
          resolvedAt: now,
        })
        .where(
          and(
            eq(serviceRequests.id, input.requestId),
            eq(serviceRequests.storeId, input.storeId),
            eq(serviceRequests.status, "OPEN"),
          ),
        )
        .returning({ id: serviceRequests.id });

      const [row] = await db
        .select(SERVICE_REQUEST_JOIN_SELECT)
        .from(serviceRequests)
        .innerJoin(tableSessions, eq(serviceRequests.tableSessionId, tableSessions.id))
        .innerJoin(tables, eq(tableSessions.tableId, tables.id))
        .leftJoin(areas, eq(tables.areaId, areas.id))
        .where(
          and(eq(serviceRequests.id, input.requestId), eq(serviceRequests.storeId, input.storeId)),
        )
        .limit(1);

      if (!row) {
        return { ok: false, reason: "NOT_FOUND" };
      }

      const mapped = mapServiceRequestRow(row);
      if (!updated) {
        return { ok: false, reason: "ALREADY_RESOLVED", latestRequest: mapped };
      }

      return { ok: true, request: mapped };
    },
  };
}
