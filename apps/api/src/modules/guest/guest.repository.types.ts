import type {
  GeofenceFallbackMode,
  GuestAreaInfo,
  GuestMenuCategory,
  GuestModifierGroup,
  GuestOrderInfo,
  GuestServiceRequestInfo,
  GuestStoreInfo,
  GuestTableInfo,
  GuestTableSessionInfo,
  LocationStatus,
  ModifierSnapshotItem,
  OrderStatus,
} from "@ordering-at-table/shared";

export interface StoreGeofenceConfig extends GuestStoreInfo {
  autoConfirmOrder: boolean;
  latitude: number | null;
  longitude: number | null;
  geofenceFallbackMode: GeofenceFallbackMode;
}

export interface GuestTableContext {
  store: StoreGeofenceConfig;
  area: GuestAreaInfo | null;
  table: GuestTableInfo & { isActive: boolean };
}

export interface GuestSessionRecord extends GuestTableSessionInfo {
  storeId: string;
  tableId: string;
  sessionPin: string | null;
}

export interface GuestSessionContext {
  store: StoreGeofenceConfig;
  table: GuestTableInfo & { isActive: boolean };
  session: GuestSessionRecord;
}

export interface OrderableMenuItemRecord {
  id: string;
  name: string;
  basePrice: number;
  isAvailable: boolean;
  isActive: boolean;
  categoryIsActive: boolean;
  modifierGroups: GuestModifierGroup[];
}

export interface CreateOrderItemRecordInput {
  menuItemId: string;
  itemNameSnapshot: string;
  unitPriceSnapshot: number;
  modifiersPriceTotal: number;
  modifiersSnapshot: ModifierSnapshotItem[];
  quantity: number;
  lineTotal: number;
  note: string | null;
}

export interface CreateOrderTransactionInput {
  storeId: string;
  tableSessionId: string;
  guestDeviceId: string | null;
  guestName: string | null;
  status: OrderStatus;
  locationStatus: LocationStatus;
  distanceMeters: number | null;
  gpsAccuracyM: number | null;
  note: string | null;
  confirmedAt: Date | null;
  items: CreateOrderItemRecordInput[];
}

export type OpenOrReuseSessionResult =
  | { ok: true; created: boolean; session: GuestSessionRecord }
  | { ok: false; reason: "TABLE_NOT_FOUND" };

export type CreateOrderTransactionResult =
  | { ok: true; order: GuestOrderInfo; session: GuestSessionRecord }
  | { ok: false; reason: "SESSION_NOT_FOUND" | "SESSION_CLOSED" | "ITEM_UNAVAILABLE" }
  | { ok: false; reason: "TOO_MANY_PENDING_ORDERS"; maxPendingOrders: number };

export type RequestBillTransactionResult =
  | {
      ok: true;
      created: boolean;
      session: GuestSessionRecord;
      request: GuestServiceRequestInfo;
    }
  | { ok: false; reason: "SESSION_NOT_FOUND" | "SESSION_CLOSED" };

export interface GuestRepository {
  findTableContextByQrToken(qrToken: string): Promise<GuestTableContext | null>;
  findActiveSessionByTableId(tableId: string): Promise<GuestSessionRecord | null>;
  openOrReuseActiveSession(input: {
    storeId: string;
    tableId: string;
    tableCode: string;
  }): Promise<OpenOrReuseSessionResult>;
  findActiveCallStaffRequest(tableSessionId: string): Promise<GuestServiceRequestInfo | null>;
  findActiveBillRequest(tableSessionId: string): Promise<GuestServiceRequestInfo | null>;
  getMenuByStoreId(storeId: string): Promise<GuestMenuCategory[]>;
  findSessionContextById(sessionId: string): Promise<GuestSessionContext | null>;
  createOrGetOpenCallStaffRequest(input: {
    storeId: string;
    tableSessionId: string;
    note: string | null;
  }): Promise<{ created: boolean; request: GuestServiceRequestInfo }>;
  requestBillInTransaction(input: {
    storeId: string;
    tableSessionId: string;
    note: string | null;
  }): Promise<RequestBillTransactionResult>;
  findOrderableMenuItemsByIds(
    storeId: string,
    menuItemIds: string[],
  ): Promise<OrderableMenuItemRecord[]>;
  createOrderInTransaction(
    input: CreateOrderTransactionInput,
  ): Promise<CreateOrderTransactionResult>;
  listOrdersBySessionId(tableSessionId: string): Promise<GuestOrderInfo[]>;
}
