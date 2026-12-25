import {
  type LocationStatus,
  type ModifierSelectionType,
  type ModifierSnapshotItem,
  type OrderItemStatus,
  type OrderStatus,
  type PaymentMethod,
  type PaymentStatus,
  STAFF_HISTORY_LIMIT,
  type ServiceRequestStatus,
  type ServiceRequestType,
  type StaffCancelSessionResponse,
  type StaffCheckoutSessionResponse,
  type StaffMenuAvailabilityCategory,
  type StaffMenuAvailabilityResponse,
  type StaffModifierGroupAvailability,
  type StaffOrderAction,
  type StaffOrderInfo,
  type StaffOrderItemInfo,
  type StaffOrderMutationResponse,
  type StaffPaymentInfo,
  type StaffServiceRequestInfo,
  type StaffTransferTableResponse,
  type StaffUserInfo,
  type TableSessionStatus,
  type UserRole,
  type VietQrConfig,
  buildVietQrInfo,
  calculateBillBreakdown,
  calculateSessionSubtotalAmount,
  deriveOrderStatusFromItems,
  getAllowedOrderActions,
  getAllowedOrderItemTargets,
} from "@ordering-at-table/shared";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import {
  areas,
  categories,
  menuItems,
  modifierGroups,
  modifierOptions,
  orderItems,
  orders,
  payments,
  serviceRequests,
  stores,
  tableSessions,
  tables,
  users,
} from "../../db/schema.js";

export interface StaffUserRecord extends StaffUserInfo {
  passwordHash: string;
}

export interface StaffTableBoardRow {
  id: string;
  code: string;
  name: string;
  capacity: number;
  areaId: string | null;
  areaName: string | null;
  activeSession: {
    id: string;
    sessionCode: string;
    status: Extract<TableSessionStatus, "OPEN" | "BILL_REQUESTED">;
    openedAt: string;
    orders: Array<{
      id: string;
      status: OrderStatus;
      items: Array<{ status: OrderItemStatus; lineTotal: number }>;
    }>;
    hasOpenCallStaff: boolean;
    hasOpenBillRequest: boolean;
  } | null;
}

export interface StaffSessionBillRecord {
  session: {
    id: string;
    sessionCode: string;
    status: TableSessionStatus;
    openedAt: string;
    closedAt: string | null;
  };
  table: {
    id: string;
    code: string;
    name: string;
    capacity: number;
    areaName: string | null;
  };
  taxRateBps: number;
  vietqr: VietQrConfig | null;
  orders: StaffOrderInfo[];
  openServiceRequests: StaffServiceRequestInfo[];
  existingPayment: StaffPaymentInfo | null;
}

export type CheckoutSessionTxResult =
  | ({ ok: true } & StaffCheckoutSessionResponse)
  | {
      ok: false;
      reason:
        | "NOT_FOUND"
        | "SESSION_CLOSED"
        | "PENDING_ORDERS_EXIST"
        | "SESSION_ALREADY_PAID"
        | "INVALID_DISCOUNT";
      subtotalAmount?: number;
    };

export type TransferTableTxResult =
  | ({ ok: true } & StaffTransferTableResponse)
  | {
      ok: false;
      reason:
        | "NOT_FOUND"
        | "SESSION_CLOSED"
        | "SAME_TABLE"
        | "TARGET_TABLE_NOT_FOUND"
        | "TARGET_TABLE_OCCUPIED";
    };

export type CancelSessionTxResult =
  | ({ ok: true } & StaffCancelSessionResponse)
  | {
      ok: false;
      reason: "NOT_FOUND" | "SESSION_CLOSED" | "SESSION_ALREADY_PAID" | "SESSION_HAS_SERVED_ITEMS";
    };

export interface StaffBoardSnapshotData {
  orders: StaffOrderInfo[];
  historyOrders: StaffOrderInfo[];
  serviceRequests: StaffServiceRequestInfo[];
  tables: StaffTableBoardRow[];
}

export type OrderTransitionTxResult =
  | { ok: true; order: StaffOrderInfo }
  | {
      ok: false;
      reason: "NOT_FOUND" | "SESSION_CLOSED" | "STATUS_CONFLICT" | "INVALID_STATUS_TRANSITION";
      latestOrder?: StaffOrderInfo;
    };

export type OrderItemTransitionTxResult =
  | { ok: true; order: StaffOrderInfo; item: StaffOrderItemInfo }
  | {
      ok: false;
      reason:
        | "NOT_FOUND"
        | "SESSION_CLOSED"
        | "STATUS_CONFLICT"
        | "ORDER_NOT_CONFIRMED"
        | "INVALID_STATUS_TRANSITION";
      latestOrder?: StaffOrderInfo;
      latestItem?: StaffOrderItemInfo;
    };

export type ResolveServiceRequestResult =
  | { ok: true; request: StaffServiceRequestInfo }
  | {
      ok: false;
      reason: "NOT_FOUND" | "ALREADY_RESOLVED";
      latestRequest?: StaffServiceRequestInfo;
    };

export interface StaffRepository {
  findUserByEmail(normalizedEmail: string): Promise<StaffUserRecord | null>;
  findUserById(userId: string): Promise<StaffUserInfo | null>;
  getBoardSnapshot(storeId: string, includeHistory: boolean): Promise<StaffBoardSnapshotData>;
  transitionOrderStatusInTransaction(input: {
    storeId: string;
    orderId: string;
    userId: string;
    action: StaffOrderAction;
    cancelReason?: string;
    expectedStatus?: OrderStatus;
  }): Promise<OrderTransitionTxResult>;
  transitionOrderItemStatusInTransaction(input: {
    storeId: string;
    itemId: string;
    targetStatus: OrderItemStatus;
    cancelReason?: string;
    expectedStatus?: OrderItemStatus;
  }): Promise<OrderItemTransitionTxResult>;
  resolveServiceRequest(input: {
    storeId: string;
    requestId: string;
    userId: string;
  }): Promise<ResolveServiceRequestResult>;
  getMenuAvailability(storeId: string): Promise<StaffMenuAvailabilityResponse>;
  toggleMenuItemAvailability(input: {
    storeId: string;
    itemId: string;
    isAvailable: boolean;
  }): Promise<{ id: string; isAvailable: boolean } | null>;
  toggleModifierOptionAvailability(input: {
    storeId: string;
    optionId: string;
    isAvailable: boolean;
  }): Promise<{ id: string; groupId: string; isAvailable: boolean } | null>;
  getSessionBillRecord(storeId: string, sessionId: string): Promise<StaffSessionBillRecord | null>;
  checkoutSessionInTransaction(input: {
    storeId: string;
    sessionId: string;
    userId: string;
    method: PaymentMethod;
    discountAmount: number;
    referenceCode: string | null;
  }): Promise<CheckoutSessionTxResult>;
  transferSessionTableInTransaction(input: {
    storeId: string;
    sessionId: string;
    targetTableId: string;
  }): Promise<TransferTableTxResult>;
  cancelSessionInTransaction(input: {
    storeId: string;
    sessionId: string;
    userId: string;
    cancelReason: string;
  }): Promise<CancelSessionTxResult>;
}

function mapOrderItemRow(row: {
  id: string;
  orderId: string;
  menuItemId: string | null;
  itemNameSnapshot: string;
  unitPriceSnapshot: number;
  modifiersPriceTotal: number;
  modifiersSnapshot: ModifierSnapshotItem[];
  quantity: number;
  lineTotal: number;
  status: string;
  note: string | null;
  cancelReason: string | null;
  createdAt: Date;
}): StaffOrderItemInfo {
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

interface OrderJoinRow {
  id: string;
  storeId: string;
  tableSessionId: string;
  tableId: string;
  tableCode: string;
  tableName: string;
  areaName: string | null;
  sessionCode: string;
  sessionStatus: string;
  orderNumber: number;
  guestDeviceId: string | null;
  guestName: string | null;
  status: string;
  locationStatus: string;
  distanceMeters: number | null;
  gpsAccuracyM: number | null;
  note: string | null;
  confirmedBy: string | null;
  confirmedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

function assembleOrders(
  orderRows: OrderJoinRow[],
  itemRows: Array<{
    id: string;
    orderId: string;
    menuItemId: string | null;
    itemNameSnapshot: string;
    unitPriceSnapshot: number;
    modifiersPriceTotal: number;
    modifiersSnapshot: ModifierSnapshotItem[];
    quantity: number;
    lineTotal: number;
    status: string;
    note: string | null;
    cancelReason: string | null;
    createdAt: Date;
  }>,
): StaffOrderInfo[] {
  const itemsByOrder = new Map<string, StaffOrderItemInfo[]>();
  for (const item of itemRows) {
    const mapped = mapOrderItemRow(item);
    const list = itemsByOrder.get(item.orderId) ?? [];
    list.push(mapped);
    itemsByOrder.set(item.orderId, list);
  }

  return orderRows.map((row) => ({
    id: row.id,
    storeId: row.storeId,
    tableSessionId: row.tableSessionId,
    tableId: row.tableId,
    tableCode: row.tableCode,
    tableName: row.tableName,
    areaName: row.areaName,
    sessionCode: row.sessionCode,
    sessionStatus: row.sessionStatus as TableSessionStatus,
    orderNumber: row.orderNumber,
    guestDeviceId: row.guestDeviceId,
    guestName: row.guestName,
    status: row.status as OrderStatus,
    locationStatus: row.locationStatus as LocationStatus,
    distanceMeters: row.distanceMeters,
    gpsAccuracyM: row.gpsAccuracyM,
    note: row.note,
    confirmedBy: row.confirmedBy,
    confirmedAt: row.confirmedAt ? row.confirmedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    items: itemsByOrder.get(row.id) ?? [],
  }));
}

function mapPaymentRow(row: typeof payments.$inferSelect): StaffPaymentInfo {
  return {
    id: row.id,
    storeId: row.storeId,
    tableSessionId: row.tableSessionId,
    subtotalAmount: row.subtotalAmount,
    discountAmount: row.discountAmount,
    taxAmount: row.taxAmount,
    totalAmount: row.totalAmount,
    method: row.method as PaymentMethod,
    status: row.status as PaymentStatus,
    referenceCode: row.referenceCode,
    processedBy: row.processedBy,
    paidAt: row.paidAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

function getPgErrorCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null) {
    const err = error as { code?: string; cause?: { code?: string } };
    return err.code ?? err.cause?.code;
  }
  return undefined;
}

type DbExecutor = Pick<Database, "select" | "update">;

async function fetchOrderWithItemsById(
  executor: DbExecutor,
  storeId: string,
  orderId: string,
): Promise<StaffOrderInfo | null> {
  const [orderRow] = await executor
    .select({
      id: orders.id,
      storeId: orders.storeId,
      tableSessionId: orders.tableSessionId,
      tableId: tables.id,
      tableCode: tables.code,
      tableName: tables.name,
      areaName: areas.name,
      sessionCode: tableSessions.sessionCode,
      sessionStatus: tableSessions.status,
      orderNumber: orders.orderNumber,
      guestDeviceId: orders.guestDeviceId,
      guestName: orders.guestName,
      status: orders.status,
      locationStatus: orders.locationStatus,
      distanceMeters: orders.distanceMeters,
      gpsAccuracyM: orders.gpsAccuracyM,
      note: orders.note,
      confirmedBy: orders.confirmedBy,
      confirmedAt: orders.confirmedAt,
      createdAt: orders.createdAt,
      updatedAt: orders.updatedAt,
    })
    .from(orders)
    .innerJoin(tableSessions, eq(orders.tableSessionId, tableSessions.id))
    .innerJoin(tables, eq(tableSessions.tableId, tables.id))
    .leftJoin(areas, eq(tables.areaId, areas.id))
    .where(and(eq(orders.id, orderId), eq(orders.storeId, storeId)))
    .limit(1);

  if (!orderRow) {
    return null;
  }

  const itemRows = await executor
    .select({
      id: orderItems.id,
      orderId: orderItems.orderId,
      menuItemId: orderItems.menuItemId,
      itemNameSnapshot: orderItems.itemNameSnapshot,
      unitPriceSnapshot: orderItems.unitPriceSnapshot,
      modifiersPriceTotal: orderItems.modifiersPriceTotal,
      modifiersSnapshot: orderItems.modifiersSnapshot,
      quantity: orderItems.quantity,
      lineTotal: orderItems.lineTotal,
      status: orderItems.status,
      note: orderItems.note,
      cancelReason: orderItems.cancelReason,
      createdAt: orderItems.createdAt,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, orderRow.id))
    .orderBy(asc(orderItems.createdAt), asc(orderItems.id));

  return assembleOrders([orderRow], itemRows)[0] ?? null;
}

const ACTIVE_ORDER_STATUSES: OrderStatus[] = ["PENDING", "CONFIRMED", "PREPARING", "READY"];
const HISTORY_ORDER_STATUSES: OrderStatus[] = ["SERVED", "REJECTED", "CANCELLED"];

export function createPgStaffRepository(db: Database): StaffRepository {
  return {
    async findUserByEmail(normalizedEmail) {
      const [row] = await db
        .select({
          id: users.id,
          storeId: users.storeId,
          email: users.email,
          passwordHash: users.passwordHash,
          fullName: users.fullName,
          role: users.role,
          isActive: users.isActive,
        })
        .from(users)
        .where(eq(users.email, normalizedEmail))
        .limit(1);

      if (!row) {
        return null;
      }

      return {
        id: row.id,
        storeId: row.storeId,
        email: row.email,
        passwordHash: row.passwordHash,
        fullName: row.fullName,
        role: row.role as UserRole,
        isActive: row.isActive,
      };
    },

    async findUserById(userId) {
      const [row] = await db
        .select({
          id: users.id,
          storeId: users.storeId,
          email: users.email,
          fullName: users.fullName,
          role: users.role,
          isActive: users.isActive,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      if (!row) {
        return null;
      }

      return {
        id: row.id,
        storeId: row.storeId,
        email: row.email,
        fullName: row.fullName,
        role: row.role as UserRole,
        isActive: row.isActive,
      };
    },

    async getBoardSnapshot(storeId, includeHistory) {
      const activeOrderRows = await db
        .select({
          id: orders.id,
          storeId: orders.storeId,
          tableSessionId: orders.tableSessionId,
          tableId: tables.id,
          tableCode: tables.code,
          tableName: tables.name,
          areaName: areas.name,
          sessionCode: tableSessions.sessionCode,
          sessionStatus: tableSessions.status,
          orderNumber: orders.orderNumber,
          guestDeviceId: orders.guestDeviceId,
          guestName: orders.guestName,
          status: orders.status,
          locationStatus: orders.locationStatus,
          distanceMeters: orders.distanceMeters,
          gpsAccuracyM: orders.gpsAccuracyM,
          note: orders.note,
          confirmedBy: orders.confirmedBy,
          confirmedAt: orders.confirmedAt,
          createdAt: orders.createdAt,
          updatedAt: orders.updatedAt,
        })
        .from(orders)
        .innerJoin(tableSessions, eq(orders.tableSessionId, tableSessions.id))
        .innerJoin(tables, eq(tableSessions.tableId, tables.id))
        .leftJoin(areas, eq(tables.areaId, areas.id))
        .where(and(eq(orders.storeId, storeId), inArray(orders.status, ACTIVE_ORDER_STATUSES)))
        .orderBy(asc(orders.createdAt), asc(orders.orderNumber));

      let historyOrderRows: OrderJoinRow[] = [];
      if (includeHistory) {
        historyOrderRows = await db
          .select({
            id: orders.id,
            storeId: orders.storeId,
            tableSessionId: orders.tableSessionId,
            tableId: tables.id,
            tableCode: tables.code,
            tableName: tables.name,
            areaName: areas.name,
            sessionCode: tableSessions.sessionCode,
            sessionStatus: tableSessions.status,
            orderNumber: orders.orderNumber,
            guestDeviceId: orders.guestDeviceId,
            guestName: orders.guestName,
            status: orders.status,
            locationStatus: orders.locationStatus,
            distanceMeters: orders.distanceMeters,
            gpsAccuracyM: orders.gpsAccuracyM,
            note: orders.note,
            confirmedBy: orders.confirmedBy,
            confirmedAt: orders.confirmedAt,
            createdAt: orders.createdAt,
            updatedAt: orders.updatedAt,
          })
          .from(orders)
          .innerJoin(tableSessions, eq(orders.tableSessionId, tableSessions.id))
          .innerJoin(tables, eq(tableSessions.tableId, tables.id))
          .leftJoin(areas, eq(tables.areaId, areas.id))
          .where(
            and(
              eq(orders.storeId, storeId),
              inArray(orders.status, HISTORY_ORDER_STATUSES),
              sql`(${orders.createdAt} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = (NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`,
            ),
          )
          .orderBy(desc(orders.createdAt), desc(orders.orderNumber))
          .limit(STAFF_HISTORY_LIMIT);
      }

      const allOrderIds = [...activeOrderRows, ...historyOrderRows].map((row) => row.id);
      const itemRows =
        allOrderIds.length === 0
          ? []
          : await db
              .select({
                id: orderItems.id,
                orderId: orderItems.orderId,
                menuItemId: orderItems.menuItemId,
                itemNameSnapshot: orderItems.itemNameSnapshot,
                unitPriceSnapshot: orderItems.unitPriceSnapshot,
                modifiersPriceTotal: orderItems.modifiersPriceTotal,
                modifiersSnapshot: orderItems.modifiersSnapshot,
                quantity: orderItems.quantity,
                lineTotal: orderItems.lineTotal,
                status: orderItems.status,
                note: orderItems.note,
                cancelReason: orderItems.cancelReason,
                createdAt: orderItems.createdAt,
              })
              .from(orderItems)
              .where(inArray(orderItems.orderId, allOrderIds))
              .orderBy(asc(orderItems.createdAt), asc(orderItems.id));

      const assembledActive = assembleOrders(activeOrderRows, itemRows);
      const assembledHistory = assembleOrders(historyOrderRows, itemRows);

      const openRequestRows = await db
        .select({
          id: serviceRequests.id,
          storeId: serviceRequests.storeId,
          tableSessionId: serviceRequests.tableSessionId,
          tableId: tables.id,
          tableCode: tables.code,
          tableName: tables.name,
          areaName: areas.name,
          sessionCode: tableSessions.sessionCode,
          type: serviceRequests.type,
          note: serviceRequests.note,
          status: serviceRequests.status,
          resolvedBy: serviceRequests.resolvedBy,
          createdAt: serviceRequests.createdAt,
          resolvedAt: serviceRequests.resolvedAt,
        })
        .from(serviceRequests)
        .innerJoin(tableSessions, eq(serviceRequests.tableSessionId, tableSessions.id))
        .innerJoin(tables, eq(tableSessions.tableId, tables.id))
        .leftJoin(areas, eq(tables.areaId, areas.id))
        .where(and(eq(serviceRequests.storeId, storeId), eq(serviceRequests.status, "OPEN")))
        .orderBy(asc(serviceRequests.createdAt), asc(serviceRequests.id));

      const mappedRequests: StaffServiceRequestInfo[] = openRequestRows.map((row) => ({
        id: row.id,
        storeId: row.storeId,
        tableSessionId: row.tableSessionId,
        tableId: row.tableId,
        tableCode: row.tableCode,
        tableName: row.tableName,
        areaName: row.areaName,
        sessionCode: row.sessionCode,
        type: row.type as ServiceRequestType,
        note: row.note,
        status: row.status as ServiceRequestStatus,
        resolvedBy: row.resolvedBy,
        createdAt: row.createdAt.toISOString(),
        resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
      }));

      const tableRows = await db
        .select({
          id: tables.id,
          code: tables.code,
          name: tables.name,
          capacity: tables.capacity,
          areaId: tables.areaId,
          areaName: areas.name,
          sessionId: tableSessions.id,
          sessionCode: tableSessions.sessionCode,
          sessionStatus: tableSessions.status,
          sessionOpenedAt: tableSessions.openedAt,
        })
        .from(tables)
        .leftJoin(areas, eq(tables.areaId, areas.id))
        .leftJoin(
          tableSessions,
          and(
            eq(tableSessions.tableId, tables.id),
            inArray(tableSessions.status, ["OPEN", "BILL_REQUESTED"]),
          ),
        )
        .where(and(eq(tables.storeId, storeId), eq(tables.isActive, true)))
        .orderBy(sql`${areas.sortOrder} ASC NULLS LAST`, asc(tables.code));

      const activeSessionIds = tableRows
        .map((row) => row.sessionId)
        .filter((id): id is string => id !== null);

      const sessionOrderRows =
        activeSessionIds.length === 0
          ? []
          : await db
              .select({
                id: orders.id,
                tableSessionId: orders.tableSessionId,
                status: orders.status,
              })
              .from(orders)
              .where(inArray(orders.tableSessionId, activeSessionIds));

      const sessionOrderIds = sessionOrderRows.map((o) => o.id);
      const sessionItemRows =
        sessionOrderIds.length === 0
          ? []
          : await db
              .select({
                orderId: orderItems.orderId,
                status: orderItems.status,
                lineTotal: orderItems.lineTotal,
              })
              .from(orderItems)
              .where(inArray(orderItems.orderId, sessionOrderIds));

      const itemsBySessionOrder = new Map<
        string,
        Array<{ status: OrderItemStatus; lineTotal: number }>
      >();
      for (const item of sessionItemRows) {
        const list = itemsBySessionOrder.get(item.orderId) ?? [];
        list.push({ status: item.status as OrderItemStatus, lineTotal: item.lineTotal });
        itemsBySessionOrder.set(item.orderId, list);
      }

      const ordersBySession = new Map<
        string,
        Array<{
          id: string;
          status: OrderStatus;
          items: Array<{ status: OrderItemStatus; lineTotal: number }>;
        }>
      >();
      for (const order of sessionOrderRows) {
        const list = ordersBySession.get(order.tableSessionId) ?? [];
        list.push({
          id: order.id,
          status: order.status as OrderStatus,
          items: itemsBySessionOrder.get(order.id) ?? [],
        });
        ordersBySession.set(order.tableSessionId, list);
      }

      const openCallStaffSessionIds = new Set(
        mappedRequests.filter((req) => req.type === "CALL_STAFF").map((req) => req.tableSessionId),
      );
      const openBillRequestSessionIds = new Set(
        mappedRequests
          .filter((req) => req.type === "REQUEST_BILL")
          .map((req) => req.tableSessionId),
      );

      const mappedTables: StaffTableBoardRow[] = tableRows.map((row) => ({
        id: row.id,
        code: row.code,
        name: row.name,
        capacity: row.capacity,
        areaId: row.areaId,
        areaName: row.areaName,
        activeSession:
          row.sessionId && row.sessionCode && row.sessionStatus && row.sessionOpenedAt
            ? {
                id: row.sessionId,
                sessionCode: row.sessionCode,
                status: row.sessionStatus as Extract<TableSessionStatus, "OPEN" | "BILL_REQUESTED">,
                openedAt: row.sessionOpenedAt.toISOString(),
                orders: ordersBySession.get(row.sessionId) ?? [],
                hasOpenCallStaff: openCallStaffSessionIds.has(row.sessionId),
                hasOpenBillRequest: openBillRequestSessionIds.has(row.sessionId),
              }
            : null,
      }));

      return {
        orders: assembledActive,
        historyOrders: assembledHistory,
        serviceRequests: mappedRequests,
        tables: mappedTables,
      };
    },

    async transitionOrderStatusInTransaction(input) {
      return db.transaction(async (tx) => {
        const lockResult = await tx.execute<{
          id: string;
          status: string;
          table_session_id: string;
        }>(sql`
          SELECT id, status, table_session_id
          FROM orders
          WHERE id = ${input.orderId} AND store_id = ${input.storeId}
          FOR UPDATE
        `);

        const lockedOrder = lockResult.rows[0];
        if (!lockedOrder) {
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

        const now = new Date();
        switch (input.action) {
          case "CONFIRM": {
            await tx
              .update(orders)
              .set({
                status: "CONFIRMED",
                confirmedBy: input.userId,
                confirmedAt: now,
                updatedAt: now,
              })
              .where(and(eq(orders.id, input.orderId), eq(orders.status, "PENDING")));
            break;
          }
          case "REJECT": {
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
              .where(
                and(eq(orderItems.orderId, input.orderId), ne(orderItems.status, "CANCELLED")),
              );
            break;
          }
          case "START_PREPARING": {
            await tx
              .update(orders)
              .set({ status: "PREPARING", updatedAt: now })
              .where(and(eq(orders.id, input.orderId), eq(orders.status, "CONFIRMED")));
            await tx
              .update(orderItems)
              .set({ status: "PREPARING", updatedAt: now })
              .where(and(eq(orderItems.orderId, input.orderId), eq(orderItems.status, "PENDING")));
            break;
          }
          case "MARK_READY": {
            await tx
              .update(orders)
              .set({ status: "READY", updatedAt: now })
              .where(
                and(
                  eq(orders.id, input.orderId),
                  inArray(orders.status, ["CONFIRMED", "PREPARING"]),
                ),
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
            break;
          }
          case "MARK_SERVED": {
            await tx
              .update(orders)
              .set({ status: "SERVED", updatedAt: now })
              .where(
                and(eq(orders.id, input.orderId), inArray(orders.status, ["PREPARING", "READY"])),
              );
            await tx
              .update(orderItems)
              .set({ status: "SERVED", updatedAt: now })
              .where(
                and(
                  eq(orderItems.orderId, input.orderId),
                  inArray(orderItems.status, ["PENDING", "PREPARING", "READY"]),
                ),
              );
            break;
          }
          case "CANCEL": {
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
              .where(
                and(eq(orderItems.orderId, input.orderId), ne(orderItems.status, "CANCELLED")),
              );
            break;
          }
        }

        const updatedOrder = await fetchOrderWithItemsById(tx, input.storeId, input.orderId);
        if (!updatedOrder) {
          return { ok: false, reason: "NOT_FOUND" };
        }

        return { ok: true, order: updatedOrder };
      });
    },

    async transitionOrderItemStatusInTransaction(input) {
      return db.transaction(async (tx) => {
        const [itemLookup] = await tx
          .select({
            itemId: orderItems.id,
            orderId: orders.id,
          })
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
        if (!currentOrder) {
          return { ok: false, reason: "NOT_FOUND" };
        }

        const targetItem = currentOrder.items.find((item) => item.id === input.itemId);
        if (!targetItem) {
          return { ok: false, reason: "NOT_FOUND" };
        }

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

        const now = new Date();
        await tx
          .update(orderItems)
          .set({
            status: input.targetStatus,
            ...(input.targetStatus === "CANCELLED"
              ? { cancelReason: input.cancelReason ?? null }
              : {}),
            updatedAt: now,
          })
          .where(and(eq(orderItems.id, input.itemId), eq(orderItems.status, targetItem.status)));

        const nextStatuses = currentOrder.items.map((item) =>
          item.id === input.itemId ? input.targetStatus : item.status,
        );
        const derivedStatus = deriveOrderStatusFromItems(currentOrder.status, nextStatuses);

        await tx
          .update(orders)
          .set({
            status: derivedStatus,
            updatedAt: now,
          })
          .where(eq(orders.id, currentOrder.id));

        const updatedOrder = await fetchOrderWithItemsById(tx, input.storeId, currentOrder.id);
        const updatedItem = updatedOrder?.items.find((item) => item.id === input.itemId);
        if (!updatedOrder || !updatedItem) {
          return { ok: false, reason: "NOT_FOUND" };
        }

        return { ok: true, order: updatedOrder, item: updatedItem };
      });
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
        .select({
          id: serviceRequests.id,
          storeId: serviceRequests.storeId,
          tableSessionId: serviceRequests.tableSessionId,
          tableId: tables.id,
          tableCode: tables.code,
          tableName: tables.name,
          areaName: areas.name,
          sessionCode: tableSessions.sessionCode,
          type: serviceRequests.type,
          note: serviceRequests.note,
          status: serviceRequests.status,
          resolvedBy: serviceRequests.resolvedBy,
          createdAt: serviceRequests.createdAt,
          resolvedAt: serviceRequests.resolvedAt,
        })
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

      const mapped: StaffServiceRequestInfo = {
        id: row.id,
        storeId: row.storeId,
        tableSessionId: row.tableSessionId,
        tableId: row.tableId,
        tableCode: row.tableCode,
        tableName: row.tableName,
        areaName: row.areaName,
        sessionCode: row.sessionCode,
        type: row.type as ServiceRequestType,
        note: row.note,
        status: row.status as ServiceRequestStatus,
        resolvedBy: row.resolvedBy,
        createdAt: row.createdAt.toISOString(),
        resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
      };

      if (!updated) {
        return { ok: false, reason: "ALREADY_RESOLVED", latestRequest: mapped };
      }

      return { ok: true, request: mapped };
    },

    async getMenuAvailability(storeId) {
      const categoryRows = await db
        .select({
          id: categories.id,
          name: categories.name,
          sortOrder: categories.sortOrder,
          isActive: categories.isActive,
        })
        .from(categories)
        .where(and(eq(categories.storeId, storeId), eq(categories.isActive, true)))
        .orderBy(asc(categories.sortOrder), asc(categories.name));

      const itemRows = await db
        .select({
          id: menuItems.id,
          categoryId: menuItems.categoryId,
          name: menuItems.name,
          basePrice: menuItems.basePrice,
          isAvailable: menuItems.isAvailable,
          sortOrder: menuItems.sortOrder,
        })
        .from(menuItems)
        .where(and(eq(menuItems.storeId, storeId), eq(menuItems.isActive, true)))
        .orderBy(asc(menuItems.sortOrder), asc(menuItems.name));

      const categoryMap = new Map<string, StaffMenuAvailabilityCategory>();
      for (const category of categoryRows) {
        categoryMap.set(category.id, {
          id: category.id,
          name: category.name,
          sortOrder: category.sortOrder,
          isActive: category.isActive,
          items: [],
        });
      }

      for (const item of itemRows) {
        const category = categoryMap.get(item.categoryId);
        if (!category) {
          continue;
        }
        category.items.push({
          id: item.id,
          categoryId: item.categoryId,
          name: item.name,
          basePrice: item.basePrice,
          isAvailable: item.isAvailable,
          sortOrder: item.sortOrder,
        });
      }

      const groupRows = await db
        .select({
          id: modifierGroups.id,
          name: modifierGroups.name,
          selectionType: modifierGroups.selectionType,
          isRequired: modifierGroups.isRequired,
          minSelect: modifierGroups.minSelect,
          maxSelect: modifierGroups.maxSelect,
          sortOrder: modifierGroups.sortOrder,
        })
        .from(modifierGroups)
        .where(eq(modifierGroups.storeId, storeId))
        .orderBy(asc(modifierGroups.sortOrder), asc(modifierGroups.name));

      const groupIds = groupRows.map((group) => group.id);
      const optionRows =
        groupIds.length === 0
          ? []
          : await db
              .select({
                id: modifierOptions.id,
                groupId: modifierOptions.groupId,
                name: modifierOptions.name,
                priceDelta: modifierOptions.priceDelta,
                isAvailable: modifierOptions.isAvailable,
                sortOrder: modifierOptions.sortOrder,
              })
              .from(modifierOptions)
              .where(inArray(modifierOptions.groupId, groupIds))
              .orderBy(asc(modifierOptions.sortOrder), asc(modifierOptions.name));

      const groupMap = new Map<string, StaffModifierGroupAvailability>();
      for (const group of groupRows) {
        groupMap.set(group.id, {
          id: group.id,
          name: group.name,
          selectionType: group.selectionType as ModifierSelectionType,
          isRequired: group.isRequired,
          minSelect: group.minSelect,
          maxSelect: group.maxSelect,
          sortOrder: group.sortOrder,
          options: [],
        });
      }

      for (const option of optionRows) {
        const group = groupMap.get(option.groupId);
        if (!group) {
          continue;
        }
        group.options.push({
          id: option.id,
          groupId: option.groupId,
          name: option.name,
          priceDelta: option.priceDelta,
          isAvailable: option.isAvailable,
          sortOrder: option.sortOrder,
        });
      }

      return {
        categories: Array.from(categoryMap.values()),
        modifierGroups: Array.from(groupMap.values()),
      };
    },

    async toggleMenuItemAvailability(input) {
      const [updated] = await db
        .update(menuItems)
        .set({
          isAvailable: input.isAvailable,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(menuItems.id, input.itemId),
            eq(menuItems.storeId, input.storeId),
            eq(menuItems.isActive, true),
          ),
        )
        .returning({
          id: menuItems.id,
          isAvailable: menuItems.isAvailable,
        });

      return updated ?? null;
    },

    async toggleModifierOptionAvailability(input) {
      const [updated] = await db
        .update(modifierOptions)
        .set({
          isAvailable: input.isAvailable,
        })
        .from(modifierGroups)
        .where(
          and(
            eq(modifierOptions.id, input.optionId),
            eq(modifierOptions.groupId, modifierGroups.id),
            eq(modifierGroups.storeId, input.storeId),
          ),
        )
        .returning({
          id: modifierOptions.id,
          groupId: modifierOptions.groupId,
          isAvailable: modifierOptions.isAvailable,
        });

      return updated ?? null;
    },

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

      const orderRows = await db
        .select({
          id: orders.id,
          storeId: orders.storeId,
          tableSessionId: orders.tableSessionId,
          tableId: tables.id,
          tableCode: tables.code,
          tableName: tables.name,
          areaName: areas.name,
          sessionCode: tableSessions.sessionCode,
          sessionStatus: tableSessions.status,
          orderNumber: orders.orderNumber,
          guestDeviceId: orders.guestDeviceId,
          guestName: orders.guestName,
          status: orders.status,
          locationStatus: orders.locationStatus,
          distanceMeters: orders.distanceMeters,
          gpsAccuracyM: orders.gpsAccuracyM,
          note: orders.note,
          confirmedBy: orders.confirmedBy,
          confirmedAt: orders.confirmedAt,
          createdAt: orders.createdAt,
          updatedAt: orders.updatedAt,
        })
        .from(orders)
        .innerJoin(tableSessions, eq(orders.tableSessionId, tableSessions.id))
        .innerJoin(tables, eq(tableSessions.tableId, tables.id))
        .leftJoin(areas, eq(tables.areaId, areas.id))
        .where(and(eq(orders.tableSessionId, sessionId), eq(orders.storeId, storeId)))
        .orderBy(asc(orders.orderNumber));

      const orderIds = orderRows.map((o) => o.id);
      const itemRows =
        orderIds.length === 0
          ? []
          : await db
              .select({
                id: orderItems.id,
                orderId: orderItems.orderId,
                menuItemId: orderItems.menuItemId,
                itemNameSnapshot: orderItems.itemNameSnapshot,
                unitPriceSnapshot: orderItems.unitPriceSnapshot,
                modifiersPriceTotal: orderItems.modifiersPriceTotal,
                modifiersSnapshot: orderItems.modifiersSnapshot,
                quantity: orderItems.quantity,
                lineTotal: orderItems.lineTotal,
                status: orderItems.status,
                note: orderItems.note,
                cancelReason: orderItems.cancelReason,
                createdAt: orderItems.createdAt,
              })
              .from(orderItems)
              .where(inArray(orderItems.orderId, orderIds))
              .orderBy(asc(orderItems.createdAt), asc(orderItems.id));

      const openRequestRows = await db
        .select({
          id: serviceRequests.id,
          storeId: serviceRequests.storeId,
          tableSessionId: serviceRequests.tableSessionId,
          tableId: tables.id,
          tableCode: tables.code,
          tableName: tables.name,
          areaName: areas.name,
          sessionCode: tableSessions.sessionCode,
          type: serviceRequests.type,
          note: serviceRequests.note,
          status: serviceRequests.status,
          resolvedBy: serviceRequests.resolvedBy,
          createdAt: serviceRequests.createdAt,
          resolvedAt: serviceRequests.resolvedAt,
        })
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
        .orderBy(asc(serviceRequests.createdAt), asc(serviceRequests.id));

      const [paidPaymentRow] = await db
        .select()
        .from(payments)
        .where(and(eq(payments.tableSessionId, sessionId), eq(payments.status, "PAID")))
        .limit(1);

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
        openServiceRequests: openRequestRows.map((row) => ({
          id: row.id,
          storeId: row.storeId,
          tableSessionId: row.tableSessionId,
          tableId: row.tableId,
          tableCode: row.tableCode,
          tableName: row.tableName,
          areaName: row.areaName,
          sessionCode: row.sessionCode,
          type: row.type as ServiceRequestType,
          note: row.note,
          status: row.status as ServiceRequestStatus,
          resolvedBy: row.resolvedBy,
          createdAt: row.createdAt.toISOString(),
          resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
        })),
        existingPayment: paidPaymentRow ? mapPaymentRow(paidPaymentRow) : null,
      };
    },

    async checkoutSessionInTransaction(input) {
      try {
        return await db.transaction(async (tx) => {
          const lockRes = await tx.execute<{
            id: string;
            session_code: string;
            status: string;
            opened_at: Date;
          }>(sql`
            SELECT id, session_code, status, opened_at
            FROM table_sessions
            WHERE id = ${input.sessionId} AND store_id = ${input.storeId}
            FOR UPDATE
          `);

          const lockedSession = lockRes.rows[0];
          if (!lockedSession) {
            return { ok: false, reason: "NOT_FOUND" };
          }

          if (lockedSession.status !== "OPEN" && lockedSession.status !== "BILL_REQUESTED") {
            return { ok: false, reason: "SESSION_CLOSED" };
          }

          const [existingPaid] = await tx
            .select({ id: payments.id })
            .from(payments)
            .where(and(eq(payments.tableSessionId, input.sessionId), eq(payments.status, "PAID")))
            .limit(1);

          if (existingPaid) {
            return { ok: false, reason: "SESSION_ALREADY_PAID" };
          }

          const [storeRow] = await tx
            .select({ taxRateBps: stores.taxRateBps })
            .from(stores)
            .where(eq(stores.id, input.storeId))
            .limit(1);

          const orderRows = await tx
            .select({ id: orders.id, status: orders.status })
            .from(orders)
            .where(
              and(eq(orders.tableSessionId, input.sessionId), eq(orders.storeId, input.storeId)),
            );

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

          const itemsByOrder = new Map<
            string,
            Array<{ status: OrderItemStatus; lineTotal: number }>
          >();
          for (const item of itemRows) {
            const list = itemsByOrder.get(item.orderId) ?? [];
            list.push({ status: item.status as OrderItemStatus, lineTotal: item.lineTotal });
            itemsByOrder.set(item.orderId, list);
          }

          const subtotalAmount = calculateSessionSubtotalAmount(
            orderRows.map((order) => ({
              status: order.status as OrderStatus,
              items: itemsByOrder.get(order.id) ?? [],
            })),
          );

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

          const resolvedRows = await tx
            .update(serviceRequests)
            .set({
              status: "RESOLVED",
              resolvedBy: input.userId,
              resolvedAt: now,
            })
            .where(
              and(
                eq(serviceRequests.tableSessionId, input.sessionId),
                eq(serviceRequests.status, "OPEN"),
              ),
            )
            .returning({ id: serviceRequests.id });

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
            resolvedRequestsCount: resolvedRows.length,
          };
        });
      } catch (error) {
        if (getPgErrorCode(error) === "23505") {
          return { ok: false, reason: "SESSION_CLOSED" };
        }
        throw error;
      }
    },

    async transferSessionTableInTransaction(input) {
      try {
        return await db.transaction(async (tx) => {
          const sessionLock = await tx.execute<{
            id: string;
            table_id: string;
            session_code: string;
            status: string;
          }>(sql`
            SELECT id, table_id, session_code, status
            FROM table_sessions
            WHERE id = ${input.sessionId} AND store_id = ${input.storeId}
            FOR UPDATE
          `);

          const lockedSession = sessionLock.rows[0];
          if (!lockedSession) {
            return { ok: false, reason: "NOT_FOUND" };
          }

          if (lockedSession.status !== "OPEN" && lockedSession.status !== "BILL_REQUESTED") {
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
              status: lockedSession.status as Extract<
                TableSessionStatus,
                "OPEN" | "BILL_REQUESTED"
              >,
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
        });
      } catch (error) {
        if (getPgErrorCode(error) === "23505") {
          return { ok: false, reason: "TARGET_TABLE_OCCUPIED" };
        }
        throw error;
      }
    },

    async cancelSessionInTransaction(input) {
      return db.transaction(async (tx) => {
        const lockRes = await tx.execute<{
          id: string;
          session_code: string;
          status: string;
          opened_at: Date;
        }>(sql`
          SELECT id, session_code, status, opened_at
          FROM table_sessions
          WHERE id = ${input.sessionId} AND store_id = ${input.storeId}
          FOR UPDATE
        `);

        const lockedSession = lockRes.rows[0];
        if (!lockedSession) {
          return { ok: false, reason: "NOT_FOUND" };
        }

        if (lockedSession.status !== "OPEN" && lockedSession.status !== "BILL_REQUESTED") {
          return { ok: false, reason: "SESSION_CLOSED" };
        }

        const [existingPaid] = await tx
          .select({ id: payments.id })
          .from(payments)
          .where(and(eq(payments.tableSessionId, input.sessionId), eq(payments.status, "PAID")))
          .limit(1);

        if (existingPaid) {
          return { ok: false, reason: "SESSION_ALREADY_PAID" };
        }

        const orderRows = await tx
          .select({ id: orders.id, status: orders.status })
          .from(orders)
          .where(
            and(eq(orders.tableSessionId, input.sessionId), eq(orders.storeId, input.storeId)),
          );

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
            .set({
              status: "CANCELLED",
              cancelReason: input.cancelReason,
              updatedAt: now,
            })
            .where(and(inArray(orderItems.orderId, orderIds), ne(orderItems.status, "CANCELLED")));
        }

        const resolvedRows = await tx
          .update(serviceRequests)
          .set({
            status: "RESOLVED",
            resolvedBy: input.userId,
            resolvedAt: now,
          })
          .where(
            and(
              eq(serviceRequests.tableSessionId, input.sessionId),
              eq(serviceRequests.status, "OPEN"),
            ),
          )
          .returning({ id: serviceRequests.id });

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
          resolvedRequestsCount: resolvedRows.length,
        };
      });
    },
  };
}

export type StaffOrderMutationPayload = StaffOrderMutationResponse;
