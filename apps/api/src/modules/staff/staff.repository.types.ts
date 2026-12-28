import type {
  OrderItemStatus,
  OrderStatus,
  PaymentMethod,
  StaffCancelSessionResponse,
  StaffCheckoutSessionResponse,
  StaffMenuAvailabilityResponse,
  StaffOrderAction,
  StaffOrderInfo,
  StaffOrderItemInfo,
  StaffOrderMutationResponse,
  StaffPaymentInfo,
  StaffServiceRequestInfo,
  StaffTransferTableResponse,
  StaffUserInfo,
  TableSessionStatus,
  VietQrConfig,
} from "@ordering-at-table/shared";

export interface StaffAuthUserRecord extends StaffUserInfo {
  tokenVersion: number;
}

export interface StaffUserRecord extends StaffAuthUserRecord {
  passwordHash: string;
}

export type IncrementTokenVersionResult =
  | { ok: true; tokenVersion: number }
  | { ok: false; reason: "NOT_FOUND_OR_INACTIVE" };

export type ChangeUserPasswordResult =
  | { ok: true; user: StaffAuthUserRecord }
  | { ok: false; reason: "TOKEN_VERSION_CONFLICT_OR_INACTIVE" };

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
  findUserById(userId: string): Promise<StaffAuthUserRecord | null>;
  incrementTokenVersion(userId: string): Promise<IncrementTokenVersionResult>;
  changeUserPassword(input: {
    userId: string;
    passwordHash: string;
    expectedTokenVersion: number;
  }): Promise<ChangeUserPasswordResult>;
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

export type StaffOrderMutationPayload = StaffOrderMutationResponse;
