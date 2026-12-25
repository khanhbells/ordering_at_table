import { z } from "zod";
import { PAYMENT_REFERENCE_MAX_LENGTH, type VietQrConfig } from "./billing.js";
import {
  type LocationStatus,
  type ModifierSelectionType,
  type ModifierSnapshotItem,
  type OrderItemStatus,
  type OrderStatus,
  type PaymentMethod,
  type PaymentStatus,
  type ServiceRequestStatus,
  type ServiceRequestType,
  type TableSessionStatus,
  type UserRole,
  orderItemStatusSchema,
  orderStatusSchema,
  paymentMethodSchema,
} from "./constants.js";

export const STAFF_POLL_INTERVAL_MS = 5_000;
export const CANCEL_REASON_MAX_LENGTH = 200;
export const STAFF_HISTORY_LIMIT = 50;
export const STAFF_JWT_TTL_SECONDS = 43_200;
export const STAFF_LOGIN_RATE_LIMIT_MAX_FAILURES = 5;
export const STAFF_LOGIN_RATE_LIMIT_WINDOW_MS = 60_000;

export const STAFF_ORDER_ACTIONS = [
  "CONFIRM",
  "REJECT",
  "START_PREPARING",
  "MARK_READY",
  "MARK_SERVED",
  "CANCEL",
] as const;
export type StaffOrderAction = (typeof STAFF_ORDER_ACTIONS)[number];
export const staffOrderActionSchema = z.enum(STAFF_ORDER_ACTIONS);

export const STAFF_API_ERROR_CODES = [
  "VALIDATION_ERROR",
  "AUTH_REQUIRED",
  "INVALID_CREDENTIALS",
  "ACCOUNT_DISABLED",
  "FORBIDDEN",
  "NOT_FOUND",
  "SESSION_CLOSED",
  "PENDING_ORDERS_EXIST",
  "TARGET_TABLE_OCCUPIED",
  "SESSION_ALREADY_PAID",
  "SESSION_HAS_SERVED_ITEMS",
  "ORDER_NOT_CONFIRMED",
  "INVALID_STATUS_TRANSITION",
  "STATUS_CONFLICT",
  "REQUEST_ALREADY_RESOLVED",
  "TOO_MANY_REQUESTS",
  "INTERNAL_ERROR",
] as const;
export type StaffApiErrorCode = (typeof STAFF_API_ERROR_CODES)[number];

export const staffLoginBodySchema = z.object({
  email: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .email()
    .transform((value) => value.toLowerCase()),
  password: z.string().min(1).max(200),
});
export type StaffLoginBody = z.infer<typeof staffLoginBodySchema>;

export const staffBoardQuerySchema = z.object({
  includeHistory: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === "true"),
});
export type StaffBoardQuery = z.infer<typeof staffBoardQuerySchema>;

export const orderIdParamsSchema = z.object({
  orderId: z.string().uuid(),
});

export const orderItemIdParamsSchema = z.object({
  itemId: z.string().uuid(),
});

export const serviceRequestIdParamsSchema = z.object({
  requestId: z.string().uuid(),
});

export const menuItemIdParamsSchema = z.object({
  itemId: z.string().uuid(),
});

export const modifierOptionIdParamsSchema = z.object({
  optionId: z.string().uuid(),
});

export const staffSessionIdParamsSchema = z.object({
  sessionId: z.string().uuid(),
});

export const checkoutSessionBodySchema = z.object({
  method: paymentMethodSchema,
  discountAmount: z.number().int().nonnegative().default(0),
  referenceCode: z
    .string()
    .trim()
    .max(PAYMENT_REFERENCE_MAX_LENGTH)
    .nullish()
    .transform((value) => (value && value.length > 0 ? value : null)),
});
export type CheckoutSessionBody = z.infer<typeof checkoutSessionBodySchema>;

export const transferSessionTableBodySchema = z.object({
  targetTableId: z.string().uuid(),
});
export type TransferSessionTableBody = z.infer<typeof transferSessionTableBodySchema>;

export const cancelSessionBodySchema = z.object({
  cancelReason: z.string().trim().min(1).max(CANCEL_REASON_MAX_LENGTH),
});
export type CancelSessionBody = z.infer<typeof cancelSessionBodySchema>;

export const updateOrderStatusBodySchema = z
  .object({
    action: staffOrderActionSchema,
    cancelReason: z.string().trim().max(CANCEL_REASON_MAX_LENGTH).optional(),
    expectedStatus: orderStatusSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.action === "REJECT" || value.action === "CANCEL") {
      if (!value.cancelReason || value.cancelReason.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Bắt buộc nhập lý do khi từ chối hoặc hủy đơn.",
          path: ["cancelReason"],
        });
      }
    }
  });
export type UpdateOrderStatusBody = z.infer<typeof updateOrderStatusBodySchema>;

export const updateOrderItemStatusBodySchema = z
  .object({
    status: orderItemStatusSchema,
    cancelReason: z.string().trim().max(CANCEL_REASON_MAX_LENGTH).optional(),
    expectedStatus: orderItemStatusSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.status === "CANCELLED") {
      if (!value.cancelReason || value.cancelReason.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Bắt buộc nhập lý do khi hủy món.",
          path: ["cancelReason"],
        });
      }
    }
  });
export type UpdateOrderItemStatusBody = z.infer<typeof updateOrderItemStatusBodySchema>;

export const updateAvailabilityBodySchema = z.object({
  isAvailable: z.boolean(),
});
export type UpdateAvailabilityBody = z.infer<typeof updateAvailabilityBodySchema>;

export interface StaffUserInfo {
  id: string;
  storeId: string;
  email: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
}

export interface StaffLoginResponse {
  accessToken: string;
  expiresAt: string;
  user: StaffUserInfo;
}

export interface StaffMeResponse {
  user: StaffUserInfo;
}

export interface StaffOrderItemInfo {
  id: string;
  orderId: string;
  menuItemId: string | null;
  itemNameSnapshot: string;
  unitPriceSnapshot: number;
  modifiersPriceTotal: number;
  modifiersSnapshot: ModifierSnapshotItem[];
  quantity: number;
  lineTotal: number;
  status: OrderItemStatus;
  note: string | null;
  cancelReason: string | null;
  createdAt: string;
}

export interface StaffOrderInfo {
  id: string;
  storeId: string;
  tableSessionId: string;
  tableId: string;
  tableCode: string;
  tableName: string;
  areaName: string | null;
  sessionCode: string;
  sessionStatus: TableSessionStatus;
  orderNumber: number;
  guestDeviceId: string | null;
  guestName: string | null;
  status: OrderStatus;
  locationStatus: LocationStatus;
  distanceMeters: number | null;
  gpsAccuracyM: number | null;
  note: string | null;
  confirmedBy: string | null;
  confirmedAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: StaffOrderItemInfo[];
}

export interface StaffServiceRequestInfo {
  id: string;
  storeId: string;
  tableSessionId: string;
  tableId: string;
  tableCode: string;
  tableName: string;
  areaName: string | null;
  sessionCode: string;
  type: ServiceRequestType;
  note: string | null;
  status: ServiceRequestStatus;
  resolvedBy: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface StaffTableActiveSession {
  id: string;
  sessionCode: string;
  status: Extract<TableSessionStatus, "OPEN" | "BILL_REQUESTED">;
  openedAt: string;
  activeOrdersCount: number;
  pendingOrdersCount: number;
  hasOpenCallStaff: boolean;
  hasOpenBillRequest: boolean;
  sessionSubtotalAmount: number;
}

export interface StaffTableStatusCard {
  id: string;
  code: string;
  name: string;
  capacity: number;
  areaId: string | null;
  areaName: string | null;
  activeSession: StaffTableActiveSession | null;
}

export interface StaffBoardCounts {
  pendingOrders: number;
  confirmedOrders: number;
  preparingOrders: number;
  readyOrders: number;
  openServiceRequests: number;
  occupiedTables: number;
  totalTables: number;
}

export interface StaffBoardResponse {
  storeId: string;
  generatedAt: string;
  orders: StaffOrderInfo[];
  historyOrders: StaffOrderInfo[];
  serviceRequests: StaffServiceRequestInfo[];
  tables: StaffTableStatusCard[];
  counts: StaffBoardCounts;
}

export interface StaffOrderMutationResponse {
  order: StaffOrderInfo;
}

export interface StaffOrderItemMutationResponse {
  order: StaffOrderInfo;
  item: StaffOrderItemInfo;
}

export interface StaffServiceRequestResolveResponse {
  request: StaffServiceRequestInfo;
}

export interface StaffMenuAvailabilityItem {
  id: string;
  categoryId: string;
  name: string;
  basePrice: number;
  isAvailable: boolean;
  sortOrder: number;
}

export interface StaffMenuAvailabilityCategory {
  id: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  items: StaffMenuAvailabilityItem[];
}

export interface StaffModifierOptionAvailability {
  id: string;
  groupId: string;
  name: string;
  priceDelta: number;
  isAvailable: boolean;
  sortOrder: number;
}

export interface StaffModifierGroupAvailability {
  id: string;
  name: string;
  selectionType: ModifierSelectionType;
  isRequired: boolean;
  minSelect: number;
  maxSelect: number;
  sortOrder: number;
  options: StaffModifierOptionAvailability[];
}

export interface StaffMenuAvailabilityResponse {
  categories: StaffMenuAvailabilityCategory[];
  modifierGroups: StaffModifierGroupAvailability[];
}

export interface StaffToggleMenuItemAvailabilityResponse {
  item: {
    id: string;
    isAvailable: boolean;
  };
}

export interface StaffToggleModifierOptionAvailabilityResponse {
  option: {
    id: string;
    groupId: string;
    isAvailable: boolean;
  };
}

export interface StaffPaymentInfo {
  id: string;
  storeId: string;
  tableSessionId: string;
  subtotalAmount: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  method: PaymentMethod;
  status: PaymentStatus;
  referenceCode: string | null;
  processedBy: string | null;
  paidAt: string;
  createdAt: string;
}

export interface StaffSessionBillResponse {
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
  orders: StaffOrderInfo[];
  openServiceRequests: StaffServiceRequestInfo[];
  subtotalAmount: number;
  taxRateBps: number;
  defaultTaxAmount: number;
  defaultTotalAmount: number;
  vietqr: VietQrConfig | null;
  existingPayment: StaffPaymentInfo | null;
  hasPendingOrders: boolean;
  unservedActiveItemsCount: number;
  canCancelSession: boolean;
}

export interface StaffCheckoutSessionResponse {
  payment: StaffPaymentInfo;
  session: {
    id: string;
    sessionCode: string;
    status: Extract<TableSessionStatus, "CLOSED">;
    openedAt: string;
    closedAt: string;
  };
  resolvedRequestsCount: number;
}

export interface StaffTransferTableResponse {
  session: {
    id: string;
    sessionCode: string;
    status: Extract<TableSessionStatus, "OPEN" | "BILL_REQUESTED">;
    tableId: string;
  };
  fromTableId: string;
  toTable: {
    id: string;
    code: string;
    name: string;
    areaName: string | null;
  };
}

export interface StaffCancelSessionResponse {
  session: {
    id: string;
    sessionCode: string;
    status: Extract<TableSessionStatus, "CANCELLED">;
    openedAt: string;
    closedAt: string;
  };
  cancelledOrdersCount: number;
  resolvedRequestsCount: number;
}

export interface StaffApiErrorResponse {
  error: {
    code: StaffApiErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
}

/**
 * Derives the parent order status from its current order_items statuses
 * so round-level and item-level updates never drift out of sync.
 */
export function deriveOrderStatusFromItems(
  currentOrderStatus: OrderStatus,
  itemStatuses: readonly OrderItemStatus[],
): OrderStatus {
  if (currentOrderStatus === "REJECTED") {
    return "REJECTED";
  }

  const activeItems = itemStatuses.filter((status) => status !== "CANCELLED");
  if (activeItems.length === 0) {
    return "CANCELLED";
  }

  if (currentOrderStatus === "PENDING") {
    return "PENDING";
  }

  if (activeItems.every((status) => status === "SERVED")) {
    return "SERVED";
  }

  if (
    activeItems.every((status) => status === "READY" || status === "SERVED") &&
    activeItems.some((status) => status === "READY")
  ) {
    return "READY";
  }

  if (
    activeItems.some(
      (status) => status === "PREPARING" || status === "READY" || status === "SERVED",
    )
  ) {
    return "PREPARING";
  }

  return "CONFIRMED";
}

/**
 * Lists valid round-level actions for an order given its status and item statuses.
 */
export function getAllowedOrderActions(
  orderStatus: OrderStatus,
  itemStatuses: readonly OrderItemStatus[],
): StaffOrderAction[] {
  const hasServedItem = itemStatuses.some((status) => status === "SERVED");

  switch (orderStatus) {
    case "PENDING":
      return ["CONFIRM", "REJECT"];
    case "CONFIRMED":
      return hasServedItem
        ? ["START_PREPARING", "MARK_READY"]
        : ["START_PREPARING", "MARK_READY", "CANCEL"];
    case "PREPARING":
      return hasServedItem
        ? ["MARK_READY", "MARK_SERVED"]
        : ["MARK_READY", "MARK_SERVED", "CANCEL"];
    case "READY":
      return hasServedItem ? ["MARK_SERVED"] : ["MARK_SERVED", "CANCEL"];
    case "SERVED":
    case "REJECTED":
    case "CANCELLED":
      return [];
  }
}

/**
 * Lists valid item-level target statuses given the parent order status and item status.
 * Per ADR-0002, items in a PENDING order cannot advance until the order is confirmed.
 */
export function getAllowedOrderItemTargets(
  orderStatus: OrderStatus,
  itemStatus: OrderItemStatus,
): OrderItemStatus[] {
  if (orderStatus === "REJECTED" || orderStatus === "CANCELLED" || orderStatus === "SERVED") {
    return [];
  }

  if (itemStatus === "SERVED" || itemStatus === "CANCELLED") {
    return [];
  }

  if (orderStatus === "PENDING") {
    return ["CANCELLED"];
  }

  switch (itemStatus) {
    case "PENDING":
      return ["PREPARING", "CANCELLED"];
    case "PREPARING":
      return ["READY", "CANCELLED"];
    case "READY":
      return ["SERVED", "CANCELLED"];
  }
}
