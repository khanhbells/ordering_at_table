import {
  type OrderItemStatus,
  type OrderStatus,
  type PaymentMethod,
  type TableSessionStatus,
  buildVietQrInfo,
  calculateBillBreakdown,
  calculateSessionSubtotalAmount,
} from "@ordering-at-table/shared";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import {
  areas,
  orderItems,
  orders,
  payments,
  serviceRequests,
  stores,
  tableSessions,
  tables,
} from "../../db/schema.js";
import { isPgUniqueViolation } from "../../lib/pgError.js";
import {
  ORDER_ITEM_SELECT,
  ORDER_JOIN_SELECT,
  SERVICE_REQUEST_JOIN_SELECT,
  assembleOrders,
  mapPaymentRow,
  mapServiceRequestRow,
} from "./staff.repository.mappers.js";
import type { CheckoutSessionTxResult, StaffRepository } from "./staff.repository.types.js";

export type PgTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export type LockedSessionRow = {
  id: string;
  table_id: string;
  session_code: string;
  status: string;
  opened_at: Date;
};

export async function lockSessionForUpdate(
  tx: PgTransaction,
  storeId: string,
  sessionId: string,
): Promise<LockedSessionRow | null> {
  const res = await tx.execute<LockedSessionRow>(sql`
    SELECT id, table_id, session_code, status, opened_at
    FROM table_sessions
    WHERE id = ${sessionId} AND store_id = ${storeId}
    FOR UPDATE
  `);
  return res.rows[0] ?? null;
}

export function isOpenSessionStatus(status: string): boolean {
  return status === "OPEN" || status === "BILL_REQUESTED";
}

export async function hasPaidPayment(tx: PgTransaction, sessionId: string): Promise<boolean> {
  const [existingPaid] = await tx
    .select({ id: payments.id })
    .from(payments)
    .where(and(eq(payments.tableSessionId, sessionId), eq(payments.status, "PAID")))
    .limit(1);
  return Boolean(existingPaid);
}

export async function resolveOpenSessionRequests(
  tx: PgTransaction,
  sessionId: string,
  userId: string,
  now: Date,
): Promise<number> {
  const resolvedRows = await tx
    .update(serviceRequests)
    .set({ status: "RESOLVED", resolvedBy: userId, resolvedAt: now })
    .where(and(eq(serviceRequests.tableSessionId, sessionId), eq(serviceRequests.status, "OPEN")))
    .returning({ id: serviceRequests.id });
  return resolvedRows.length;
}

async function computeCheckoutSubtotalTx(
  tx: PgTransaction,
  storeId: string,
  sessionId: string,
): Promise<{ ok: true; subtotalAmount: number } | { ok: false; reason: "PENDING_ORDERS_EXIST" }> {
  const orderRows = await tx
    .select({ id: orders.id, status: orders.status })
    .from(orders)
    .where(and(eq(orders.tableSessionId, sessionId), eq(orders.storeId, storeId)));

  if (orderRows.some((order) => order.status === "PENDING")) {
    return { ok: false, reason: "PENDING_ORDERS_EXIST" };
  }

  const orderIds = orderRows.map((o) => o.id);
  const itemRows =
    orderIds.length === 0
      ? []
      : await tx
          .select({
            orderId: orderItems.orderId,
            status: orderItems.status,
            lineTotal: orderItems.lineTotal,
          })
          .from(orderItems)
          .where(inArray(orderItems.orderId, orderIds));

  const itemsByOrder = new Map<string, Array<{ status: OrderItemStatus; lineTotal: number }>>();
  for (const item of itemRows) {
    const list = itemsByOrder.get(item.orderId) ?? [];
    list.push({ status: item.status as OrderItemStatus, lineTotal: item.lineTotal });
    itemsByOrder.set(item.orderId, list);
  }

  return {
    ok: true,
    subtotalAmount: calculateSessionSubtotalAmount(
      orderRows.map((order) => ({
        status: order.status as OrderStatus,
        items: itemsByOrder.get(order.id) ?? [],
      })),
    ),
  };
}

async function executeCheckoutSessionTx(
  tx: PgTransaction,
  input: {
    storeId: string;
    sessionId: string;
    userId: string;
    method: PaymentMethod;
    discountAmount: number;
    referenceCode: string | null;
  },
): Promise<CheckoutSessionTxResult> {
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

  const [storeRow] = await tx
    .select({ taxRateBps: stores.taxRateBps })
    .from(stores)
    .where(eq(stores.id, input.storeId))
    .limit(1);

  const subtotalCheck = await computeCheckoutSubtotalTx(tx, input.storeId, input.sessionId);
  if (!subtotalCheck.ok) {
    return subtotalCheck;
  }

  const { subtotalAmount } = subtotalCheck;
  if (input.discountAmount < 0 || input.discountAmount > subtotalAmount) {
    return { ok: false, reason: "INVALID_DISCOUNT", subtotalAmount };
  }

  const breakdown = calculateBillBreakdown({
    subtotalAmount,
    discountAmount: input.discountAmount,
    taxRateBps: storeRow?.taxRateBps ?? 0,
  });

  const now = new Date();
  const [insertedPayment] = await tx
    .insert(payments)
    .values({
      storeId: input.storeId,
      tableSessionId: input.sessionId,
      subtotalAmount: breakdown.subtotalAmount,
      discountAmount: breakdown.discountAmount,
      taxAmount: breakdown.taxAmount,
      totalAmount: breakdown.totalAmount,
      method: input.method,
      status: "PAID",
      referenceCode: input.referenceCode,
      processedBy: input.userId,
      paidAt: now,
    })
    .returning();

  if (!insertedPayment) {
    throw new Error("Failed to insert payment");
  }

  const [closedSession] = await tx
    .update(tableSessions)
    .set({ status: "CLOSED", closedAt: now })
    .where(eq(tableSessions.id, input.sessionId))
    .returning();

  const resolvedRequestsCount = await resolveOpenSessionRequests(
    tx,
    input.sessionId,
    input.userId,
    now,
  );

  return {
    ok: true,
    payment: mapPaymentRow(insertedPayment),
    session: {
      id: lockedSession.id,
      sessionCode: lockedSession.session_code,
      status: "CLOSED",
      openedAt: (closedSession?.openedAt ?? lockedSession.opened_at).toISOString(),
      closedAt: (closedSession?.closedAt ?? now).toISOString(),
    },
    resolvedRequestsCount,
  };
}

export function createStaffBillingRepository(
  db: Database,
): Pick<StaffRepository, "getSessionBillRecord" | "checkoutSessionInTransaction"> {
  return {
    async getSessionBillRecord(storeId, sessionId) {
      const [sessionRow] = await db
        .select({
          session: tableSessions,
          table: tables,
          areaName: areas.name,
          store: stores,
        })
        .from(tableSessions)
        .innerJoin(tables, eq(tableSessions.tableId, tables.id))
        .innerJoin(stores, eq(tableSessions.storeId, stores.id))
        .leftJoin(areas, eq(tables.areaId, areas.id))
        .where(and(eq(tableSessions.id, sessionId), eq(tableSessions.storeId, storeId)))
        .limit(1);

      if (!sessionRow) {
        return null;
      }

      const [orderRows, openRequestRows, paidPaymentRows] = await Promise.all([
        db
          .select(ORDER_JOIN_SELECT)
          .from(orders)
          .innerJoin(tableSessions, eq(orders.tableSessionId, tableSessions.id))
          .innerJoin(tables, eq(tableSessions.tableId, tables.id))
          .leftJoin(areas, eq(tables.areaId, areas.id))
          .where(and(eq(orders.tableSessionId, sessionId), eq(orders.storeId, storeId)))
          .orderBy(asc(orders.orderNumber)),
        db
          .select(SERVICE_REQUEST_JOIN_SELECT)
          .from(serviceRequests)
          .innerJoin(tableSessions, eq(serviceRequests.tableSessionId, tableSessions.id))
          .innerJoin(tables, eq(tableSessions.tableId, tables.id))
          .leftJoin(areas, eq(tables.areaId, areas.id))
          .where(
            and(
              eq(serviceRequests.tableSessionId, sessionId),
              eq(serviceRequests.storeId, storeId),
              eq(serviceRequests.status, "OPEN"),
            ),
          )
          .orderBy(asc(serviceRequests.createdAt), asc(serviceRequests.id)),
        db
          .select()
          .from(payments)
          .where(and(eq(payments.tableSessionId, sessionId), eq(payments.status, "PAID")))
          .limit(1),
      ]);

      const orderIds = orderRows.map((o) => o.id);
      const itemRows =
        orderIds.length === 0
          ? []
          : await db
              .select(ORDER_ITEM_SELECT)
              .from(orderItems)
              .where(inArray(orderItems.orderId, orderIds))
              .orderBy(asc(orderItems.createdAt), asc(orderItems.id));

      return {
        session: {
          id: sessionRow.session.id,
          sessionCode: sessionRow.session.sessionCode,
          status: sessionRow.session.status as TableSessionStatus,
          openedAt: sessionRow.session.openedAt.toISOString(),
          closedAt: sessionRow.session.closedAt ? sessionRow.session.closedAt.toISOString() : null,
        },
        table: {
          id: sessionRow.table.id,
          code: sessionRow.table.code,
          name: sessionRow.table.name,
          capacity: sessionRow.table.capacity,
          areaName: sessionRow.areaName,
        },
        taxRateBps: sessionRow.store.taxRateBps,
        vietqr: buildVietQrInfo({
          bankCode: sessionRow.store.vietqrBankCode,
          accountNo: sessionRow.store.vietqrAccountNo,
          accountName: sessionRow.store.vietqrAccountName,
        }),
        orders: assembleOrders(orderRows, itemRows),
        openServiceRequests: openRequestRows.map(mapServiceRequestRow),
        existingPayment: paidPaymentRows[0] ? mapPaymentRow(paidPaymentRows[0]) : null,
      };
    },

    async checkoutSessionInTransaction(input) {
      try {
        return await db.transaction((tx) => executeCheckoutSessionTx(tx, input));
      } catch (error) {
        if (isPgUniqueViolation(error)) {
          return { ok: false, reason: "SESSION_CLOSED" };
        }
        throw error;
      }
    },
  };
}
