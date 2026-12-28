import type {
  LocationStatus,
  ModifierSnapshotItem,
  OrderItemStatus,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  ServiceRequestStatus,
  ServiceRequestType,
  StaffOrderInfo,
  StaffOrderItemInfo,
  StaffPaymentInfo,
  StaffServiceRequestInfo,
  TableSessionStatus,
} from "@ordering-at-table/shared";
import { and, asc, eq } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import {
  areas,
  orderItems,
  orders,
  type payments,
  serviceRequests,
  tableSessions,
  tables,
} from "../../db/schema.js";

export type DbExecutor = Pick<Database, "select" | "update">;

export interface OrderJoinRow {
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

export interface OrderItemSelectRow {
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
}

export interface ServiceRequestJoinRow {
  id: string;
  storeId: string;
  tableSessionId: string;
  tableId: string;
  tableCode: string;
  tableName: string;
  areaName: string | null;
  sessionCode: string;
  type: string;
  note: string | null;
  status: string;
  resolvedBy: string | null;
  createdAt: Date;
  resolvedAt: Date | null;
}

export const ORDER_JOIN_SELECT = {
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
};

export const ORDER_ITEM_SELECT = {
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
};

export const SERVICE_REQUEST_JOIN_SELECT = {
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
};

export function mapOrderItemRow(row: OrderItemSelectRow): StaffOrderItemInfo {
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

export function assembleOrders(
  orderRows: OrderJoinRow[],
  itemRows: OrderItemSelectRow[],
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

export function mapServiceRequestRow(row: ServiceRequestJoinRow): StaffServiceRequestInfo {
  return {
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
}

export function mapPaymentRow(row: typeof payments.$inferSelect): StaffPaymentInfo {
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

export async function fetchOrderWithItemsById(
  executor: DbExecutor,
  storeId: string,
  orderId: string,
): Promise<StaffOrderInfo | null> {
  const [orderRow] = await executor
    .select(ORDER_JOIN_SELECT)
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
    .select(ORDER_ITEM_SELECT)
    .from(orderItems)
    .where(eq(orderItems.orderId, orderRow.id))
    .orderBy(asc(orderItems.createdAt), asc(orderItems.id));

  return assembleOrders([orderRow], itemRows)[0] ?? null;
}
