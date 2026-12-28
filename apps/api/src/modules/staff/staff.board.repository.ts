import {
  type OrderItemStatus,
  type OrderStatus,
  STAFF_HISTORY_LIMIT,
  type StaffServiceRequestInfo,
  type TableSessionStatus,
} from "@ordering-at-table/shared";
import { and, asc, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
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
  ORDER_ITEM_SELECT,
  ORDER_JOIN_SELECT,
  type OrderItemSelectRow,
  type OrderJoinRow,
  SERVICE_REQUEST_JOIN_SELECT,
  assembleOrders,
  mapServiceRequestRow,
} from "./staff.repository.mappers.js";
import type { StaffRepository, StaffTableBoardRow } from "./staff.repository.types.js";

const ACTIVE_ORDER_STATUSES: OrderStatus[] = ["PENDING", "CONFIRMED", "PREPARING", "READY"];
const HISTORY_ORDER_STATUSES: OrderStatus[] = ["SERVED", "REJECTED", "CANCELLED"];

export interface BoardTableJoinRow {
  id: string;
  code: string;
  name: string;
  capacity: number;
  areaId: string | null;
  areaName: string | null;
  sessionId: string | null;
  sessionCode: string | null;
  sessionStatus: string | null;
  sessionOpenedAt: Date | null;
}

export interface SessionOrderSummaryRow {
  id: string;
  tableSessionId: string;
  status: string;
}

export function buildBoardTableRows(
  tableRows: BoardTableJoinRow[],
  activeOrderRows: Array<Pick<OrderJoinRow, "id" | "tableSessionId" | "status">>,
  extraSessionOrderRows: SessionOrderSummaryRow[],
  itemRows: Array<Pick<OrderItemSelectRow, "orderId" | "status" | "lineTotal">>,
  mappedRequests: StaffServiceRequestInfo[],
): StaffTableBoardRow[] {
  const activeSessionIdSet = new Set(
    tableRows.map((row) => row.sessionId).filter((id): id is string => id !== null),
  );

  const itemsByOrder = new Map<string, Array<{ status: OrderItemStatus; lineTotal: number }>>();
  for (const item of itemRows) {
    const list = itemsByOrder.get(item.orderId) ?? [];
    list.push({ status: item.status as OrderItemStatus, lineTotal: item.lineTotal });
    itemsByOrder.set(item.orderId, list);
  }

  const seenSessionOrderIds = new Set<string>();
  const ordersBySession = new Map<
    string,
    Array<{
      id: string;
      status: OrderStatus;
      items: Array<{ status: OrderItemStatus; lineTotal: number }>;
    }>
  >();

  const appendOrderToSession = (order: SessionOrderSummaryRow) => {
    if (!activeSessionIdSet.has(order.tableSessionId) || seenSessionOrderIds.has(order.id)) {
      return;
    }
    seenSessionOrderIds.add(order.id);
    const list = ordersBySession.get(order.tableSessionId) ?? [];
    list.push({
      id: order.id,
      status: order.status as OrderStatus,
      items: itemsByOrder.get(order.id) ?? [],
    });
    ordersBySession.set(order.tableSessionId, list);
  };

  for (const order of activeOrderRows) {
    appendOrderToSession(order);
  }
  for (const order of extraSessionOrderRows) {
    appendOrderToSession(order);
  }

  const openCallStaffSessionIds = new Set(
    mappedRequests.filter((req) => req.type === "CALL_STAFF").map((req) => req.tableSessionId),
  );
  const openBillRequestSessionIds = new Set(
    mappedRequests.filter((req) => req.type === "REQUEST_BILL").map((req) => req.tableSessionId),
  );

  return tableRows.map((row) => ({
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
}

async function fetchActiveOrderRows(db: Database, storeId: string): Promise<OrderJoinRow[]> {
  return db
    .select(ORDER_JOIN_SELECT)
    .from(orders)
    .innerJoin(tableSessions, eq(orders.tableSessionId, tableSessions.id))
    .innerJoin(tables, eq(tableSessions.tableId, tables.id))
    .leftJoin(areas, eq(tables.areaId, areas.id))
    .where(and(eq(orders.storeId, storeId), inArray(orders.status, ACTIVE_ORDER_STATUSES)))
    .orderBy(asc(orders.createdAt), asc(orders.orderNumber));
}

async function fetchHistoryOrderRows(db: Database, storeId: string): Promise<OrderJoinRow[]> {
  return db
    .select(ORDER_JOIN_SELECT)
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

async function fetchOpenServiceRequests(db: Database, storeId: string) {
  return db
    .select(SERVICE_REQUEST_JOIN_SELECT)
    .from(serviceRequests)
    .innerJoin(tableSessions, eq(serviceRequests.tableSessionId, tableSessions.id))
    .innerJoin(tables, eq(tableSessions.tableId, tables.id))
    .leftJoin(areas, eq(tables.areaId, areas.id))
    .where(and(eq(serviceRequests.storeId, storeId), eq(serviceRequests.status, "OPEN")))
    .orderBy(asc(serviceRequests.createdAt), asc(serviceRequests.id));
}

async function fetchActiveTableRows(db: Database, storeId: string): Promise<BoardTableJoinRow[]> {
  return db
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
}

export function createStaffBoardRepository(
  db: Database,
): Pick<StaffRepository, "getBoardSnapshot"> {
  return {
    async getBoardSnapshot(storeId, includeHistory) {
      const [activeOrderRows, historyOrderRows, openRequestRows, tableRows] = await Promise.all([
        fetchActiveOrderRows(db, storeId),
        includeHistory ? fetchHistoryOrderRows(db, storeId) : Promise.resolve([]),
        fetchOpenServiceRequests(db, storeId),
        fetchActiveTableRows(db, storeId),
      ]);

      const activeSessionIds = tableRows
        .map((row) => row.sessionId)
        .filter((id): id is string => id !== null);

      const extraSessionOrderRows: SessionOrderSummaryRow[] =
        activeSessionIds.length === 0
          ? []
          : await db
              .select({
                id: orders.id,
                tableSessionId: orders.tableSessionId,
                status: orders.status,
              })
              .from(orders)
              .where(
                and(
                  eq(orders.storeId, storeId),
                  inArray(orders.tableSessionId, activeSessionIds),
                  notInArray(orders.status, ACTIVE_ORDER_STATUSES),
                ),
              );

      const allOrderIds = Array.from(
        new Set([
          ...activeOrderRows.map((row) => row.id),
          ...historyOrderRows.map((row) => row.id),
          ...extraSessionOrderRows.map((row) => row.id),
        ]),
      );

      const itemRows =
        allOrderIds.length === 0
          ? []
          : await db
              .select(ORDER_ITEM_SELECT)
              .from(orderItems)
              .where(inArray(orderItems.orderId, allOrderIds))
              .orderBy(asc(orderItems.createdAt), asc(orderItems.id));

      const mappedRequests = openRequestRows.map(mapServiceRequestRow);
      const assembledActive = assembleOrders(activeOrderRows, itemRows);
      const assembledHistory = assembleOrders(historyOrderRows, itemRows);
      const mappedTables = buildBoardTableRows(
        tableRows,
        activeOrderRows,
        extraSessionOrderRows,
        itemRows,
        mappedRequests,
      );

      return {
        orders: assembledActive,
        historyOrders: assembledHistory,
        serviceRequests: mappedRequests,
        tables: mappedTables,
      };
    },
  };
}
