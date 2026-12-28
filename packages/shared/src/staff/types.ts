import type { VietQrConfig } from "../billing.js";
import type {
  LocationStatus,
  ModifierSelectionType,
  ModifierSnapshotItem,
  OrderItemStatus,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  ServiceRequestStatus,
  ServiceRequestType,
  TableSessionStatus,
  UserRole,
} from "../constants.js";
import type { StaffApiErrorCode } from "./schemas.js";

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

export interface StaffLogoutResponse {
  ok: true;
  allDevices: boolean;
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
