/**
 * Guest Domain Shared TypeScript Contracts.
 *
 * Responsibility:
 * - Defines all wire-level request/response DTOs and domain value interfaces for the guest QR
 *   ordering flow across `apps/api` and `apps/web`.
 *
 * Flow:
 * - Repository/service builds typed DTOs -> serialized as JSON -> consumed by `apps/web` API client and UI views.
 *
 * Key Invariants / Edge Cases:
 * - All monetary fields (`basePrice`, `priceDelta`, `unitPriceSnapshot`, `lineTotal`, `sessionSubtotalAmount`)
 *   are integer VND amounts (never floats).
 * - Order items carry immutable snapshot fields (`itemNameSnapshot`, `unitPriceSnapshot`, `modifiersSnapshot`).
 */

import type { VietQrConfig } from "../billing.js";
import type {
  LocationStatus,
  ModifierSelectionType,
  ModifierSnapshotItem,
  OrderItemStatus,
  OrderStatus,
  ServiceRequestStatus,
  ServiceRequestType,
  TableSessionStatus,
} from "../constants.js";
import type { GuestApiErrorCode, GuestGeofenceResult } from "./schemas.js";

export type GuestLocationStatus = LocationStatus;

export interface GuestStoreInfo {
  id: string;
  name: string;
  slug: string;
  address: string | null;
  geofenceEnabled: boolean;
  geofenceRadiusM: number;
  taxRateBps: number;
  vietqr: VietQrConfig | null;
}

export interface GuestAreaInfo {
  id: string;
  name: string;
}

export interface GuestTableInfo {
  id: string;
  code: string;
  name: string;
  capacity: number;
  qrToken: string;
}

export interface GuestTableSessionInfo {
  id: string;
  sessionCode: string;
  status: TableSessionStatus;
  openedAt: string;
}

export interface GuestServiceRequestInfo {
  id: string;
  tableSessionId: string;
  type: ServiceRequestType;
  note: string | null;
  status: ServiceRequestStatus;
  createdAt: string;
}

export interface GuestModifierOption {
  id: string;
  name: string;
  priceDelta: number;
  isAvailable: boolean;
  sortOrder: number;
}

export interface GuestModifierGroup {
  id: string;
  name: string;
  selectionType: ModifierSelectionType;
  isRequired: boolean;
  minSelect: number;
  maxSelect: number;
  sortOrder: number;
  options: GuestModifierOption[];
}

export interface GuestMenuItem {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  basePrice: number;
  imageUrl: string | null;
  isAvailable: boolean;
  sortOrder: number;
  modifierGroups: GuestModifierGroup[];
}

export interface GuestMenuCategory {
  id: string;
  name: string;
  sortOrder: number;
  items: GuestMenuItem[];
}

export interface GuestOrderItemInfo {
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

export interface GuestOrderInfo {
  id: string;
  tableSessionId: string;
  orderNumber: number;
  guestDeviceId: string | null;
  guestName: string | null;
  status: OrderStatus;
  locationStatus: LocationStatus;
  distanceMeters: number | null;
  gpsAccuracyM: number | null;
  note: string | null;
  confirmedAt: string | null;
  createdAt: string;
  items: GuestOrderItemInfo[];
}

export interface UnavailableOrderItemDetail {
  type: "MENU_ITEM" | "MODIFIER_OPTION";
  menuItemId: string;
  itemName: string | null;
  modifierOptionId?: string;
  optionName?: string | null;
  reason: "NOT_FOUND" | "INACTIVE" | "OUT_OF_STOCK";
}

export interface OpenTableSessionResponse {
  created: boolean;
  store: GuestStoreInfo;
  area: GuestAreaInfo | null;
  table: GuestTableInfo;
  session: GuestTableSessionInfo;
  geofence: GuestGeofenceResult;
  activeCallStaffRequest: GuestServiceRequestInfo | null;
}

export interface GuestMenuResponse {
  store: GuestStoreInfo;
  area: GuestAreaInfo | null;
  table: GuestTableInfo;
  session: GuestTableSessionInfo | null;
  activeCallStaffRequest: GuestServiceRequestInfo | null;
  activeBillRequest: GuestServiceRequestInfo | null;
  categories: GuestMenuCategory[];
  orders: GuestOrderInfo[];
  sessionSubtotalAmount: number;
}

export interface CreateGuestOrderResponse {
  order: GuestOrderInfo;
  session: GuestTableSessionInfo;
  geofence: GuestGeofenceResult;
}

export interface CallStaffResponse {
  created: boolean;
  alreadyOpen: boolean;
  request: GuestServiceRequestInfo;
  geofence: GuestGeofenceResult;
}

export interface RequestBillResponse {
  created: boolean;
  alreadyOpen: boolean;
  session: GuestTableSessionInfo;
  request: GuestServiceRequestInfo;
  geofence: GuestGeofenceResult;
}

export interface GuestApiErrorResponse {
  error: {
    code: GuestApiErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
}

export type ModifierSelectionValidationResult =
  | {
      valid: true;
      selectedOptions: Array<{ group: GuestModifierGroup; option: GuestModifierOption }>;
    }
  | {
      valid: false;
      message: string;
      groupId?: string;
      groupName?: string;
      optionId?: string;
    };
