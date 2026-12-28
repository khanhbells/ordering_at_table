import { z } from "zod";
import type { VietQrConfig } from "./billing.js";
import {
  type LocationStatus,
  type ModifierSelectionType,
  type ModifierSnapshotItem,
  type OrderItemStatus,
  type OrderStatus,
  type ServiceRequestStatus,
  type ServiceRequestType,
  type TableSessionStatus,
  locationStatusSchema,
  modifierSelectionTypeSchema,
  orderItemStatusSchema,
  orderStatusSchema,
  paymentMethodSchema,
  serviceRequestStatusSchema,
  serviceRequestTypeSchema,
  tableSessionStatusSchema,
} from "./constants.js";

export const CALL_STAFF_NOTE_MAX_LENGTH = 300;
export const ORDER_NOTE_MAX_LENGTH = 300;
export const ORDER_ITEM_NOTE_MAX_LENGTH = 200;
export const GUEST_NAME_MAX_LENGTH = 80;
export const GUEST_DEVICE_ID_MAX_LENGTH = 64;
export const MAX_CART_ITEM_QUANTITY = 99;
export const MAX_ORDER_ITEMS_PER_SUBMIT = 50;
export const GUEST_POLL_INTERVAL_MS = 8_000;

export const GUEST_API_ERROR_CODES = [
  "VALIDATION_ERROR",
  "TABLE_NOT_FOUND",
  "SESSION_NOT_FOUND",
  "SESSION_CLOSED",
  "GEOFENCE_OUT_OF_RANGE",
  "GEOFENCE_GPS_REQUIRED",
  "GEOFENCE_PIN_REQUIRED",
  "INVALID_MODIFIER_SELECTION",
  "ITEM_UNAVAILABLE",
  "INTERNAL_ERROR",
] as const;

export type GuestApiErrorCode = (typeof GUEST_API_ERROR_CODES)[number];

export const qrTokenParamsSchema = z.object({
  qrToken: z.string().trim().min(1).max(64),
});

export const sessionIdParamsSchema = z.object({
  sessionId: z.string().uuid(),
});

const optionalGeoFieldsSchema = z.object({
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  accuracyMeters: z.number().int().nonnegative().nullable().optional(),
  sessionPin: z.string().trim().min(1).max(10).optional(),
});

function validatePairedCoordinates(
  value: { latitude?: number; longitude?: number },
  ctx: z.RefinementCtx,
): void {
  const hasLat = value.latitude !== undefined;
  const hasLng = value.longitude !== undefined;
  if (hasLat !== hasLng) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "latitude and longitude must both be provided together",
      path: [hasLat ? "longitude" : "latitude"],
    });
  }
}

export const openTableSessionBodySchema =
  optionalGeoFieldsSchema.superRefine(validatePairedCoordinates);

export type OpenTableSessionBody = z.infer<typeof openTableSessionBodySchema>;

export const callStaffBodySchema = optionalGeoFieldsSchema
  .extend({
    note: z.string().max(CALL_STAFF_NOTE_MAX_LENGTH).optional(),
  })
  .superRefine(validatePairedCoordinates);

export type CallStaffBody = z.infer<typeof callStaffBodySchema>;

export const requestBillBodySchema = optionalGeoFieldsSchema
  .extend({
    preferredMethod: paymentMethodSchema.optional(),
    note: z.string().max(CALL_STAFF_NOTE_MAX_LENGTH).optional(),
  })
  .superRefine(validatePairedCoordinates);

export type RequestBillBody = z.infer<typeof requestBillBodySchema>;

export const createGuestOrderItemSchema = z.object({
  menuItemId: z.string().uuid(),
  modifierOptionIds: z.array(z.string().uuid()).max(100).default([]),
  quantity: z.number().int().min(1).max(MAX_CART_ITEM_QUANTITY),
  note: z.string().max(ORDER_ITEM_NOTE_MAX_LENGTH).nullish(),
});

export type CreateGuestOrderItemInput = z.infer<typeof createGuestOrderItemSchema>;

export const createGuestOrderBodySchema = optionalGeoFieldsSchema
  .extend({
    items: z.array(createGuestOrderItemSchema).min(1).max(MAX_ORDER_ITEMS_PER_SUBMIT),
    note: z.string().max(ORDER_NOTE_MAX_LENGTH).nullish(),
    guestDeviceId: z.string().trim().min(1).max(GUEST_DEVICE_ID_MAX_LENGTH).nullish(),
    guestName: z.string().max(GUEST_NAME_MAX_LENGTH).nullish(),
  })
  .superRefine(validatePairedCoordinates);

export type CreateGuestOrderBody = z.infer<typeof createGuestOrderBodySchema>;

export const guestGeofenceResultSchema = z.object({
  allowed: z.boolean(),
  locationStatus: locationStatusSchema,
  distanceMeters: z.number().int().nonnegative().nullable(),
  requiresStaffConfirm: z.boolean(),
  requiresPin: z.boolean(),
});

export type GuestGeofenceResult = z.infer<typeof guestGeofenceResultSchema>;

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

function collectUniqueOptionIds(
  selectedOptionIds: readonly string[],
): { valid: true; uniqueIds: Set<string> } | { valid: false; optionId: string } {
  const uniqueIds = new Set<string>();
  for (const optionId of selectedOptionIds) {
    if (uniqueIds.has(optionId)) {
      return { valid: false, optionId };
    }
    uniqueIds.add(optionId);
  }
  return { valid: true, uniqueIds };
}

function findUnknownOptionId(
  modifierGroups: readonly GuestModifierGroup[],
  uniqueIds: ReadonlySet<string>,
): string | null {
  const knownOptionIds = new Set<string>();
  for (const group of modifierGroups) {
    for (const option of group.options) {
      knownOptionIds.add(option.id);
    }
  }
  for (const optionId of uniqueIds) {
    if (!knownOptionIds.has(optionId)) {
      return optionId;
    }
  }
  return null;
}

function validateModifierGroupSelection(
  group: GuestModifierGroup,
  uniqueIds: ReadonlySet<string>,
):
  | { valid: true; matched: GuestModifierOption[] }
  | { valid: false; message: string; groupId: string; groupName: string } {
  const matched = group.options.filter((option) => uniqueIds.has(option.id));
  if (group.selectionType === "SINGLE" && matched.length > 1) {
    return {
      valid: false,
      message: `Nhóm "${group.name}" chỉ được chọn tối đa 1 tùy chọn.`,
      groupId: group.id,
      groupName: group.name,
    };
  }

  const effectiveMin = Math.max(group.minSelect, group.isRequired ? 1 : 0);
  if (matched.length < effectiveMin) {
    return {
      valid: false,
      message: `Nhóm "${group.name}" yêu cầu chọn ít nhất ${effectiveMin} tùy chọn.`,
      groupId: group.id,
      groupName: group.name,
    };
  }

  if (matched.length > group.maxSelect) {
    return {
      valid: false,
      message: `Nhóm "${group.name}" chỉ được chọn tối đa ${group.maxSelect} tùy chọn.`,
      groupId: group.id,
      groupName: group.name,
    };
  }

  return { valid: true, matched };
}

/**
 * Validates selected modifierOptionIds against a menu item's modifierGroups rules
 * (unknown IDs, duplicates, SINGLE constraint, isRequired, minSelect, maxSelect).
 * Returns selected options ordered deterministically by group and option order.
 */
export function validateModifierGroupSelections(
  modifierGroups: GuestModifierGroup[],
  selectedOptionIds: readonly string[],
): ModifierSelectionValidationResult {
  const collected = collectUniqueOptionIds(selectedOptionIds);
  if (!collected.valid) {
    return {
      valid: false,
      message: "Tùy chọn bị trùng lặp trong cùng một món.",
      optionId: collected.optionId,
    };
  }

  const unknownOptionId = findUnknownOptionId(modifierGroups, collected.uniqueIds);
  if (unknownOptionId !== null) {
    return {
      valid: false,
      message: "Tùy chọn không thuộc danh sách tùy chọn của món này.",
      optionId: unknownOptionId,
    };
  }

  const selectedOptions: Array<{ group: GuestModifierGroup; option: GuestModifierOption }> = [];
  for (const group of modifierGroups) {
    const groupCheck = validateModifierGroupSelection(group, collected.uniqueIds);
    if (!groupCheck.valid) {
      return groupCheck;
    }
    for (const option of groupCheck.matched) {
      selectedOptions.push({ group, option });
    }
  }

  return { valid: true, selectedOptions };
}

/**
 * Computes the running subtotal (integer VND) across all active rounds and non-cancelled items.
 */
export function calculateSessionSubtotalAmount(
  orders: ReadonlyArray<{
    status: OrderStatus;
    items: ReadonlyArray<{ status: OrderItemStatus; lineTotal: number }>;
  }>,
): number {
  let subtotal = 0;
  for (const order of orders) {
    if (order.status === "REJECTED" || order.status === "CANCELLED") {
      continue;
    }
    for (const item of order.items) {
      if (item.status === "CANCELLED") {
        continue;
      }
      subtotal += item.lineTotal;
    }
  }
  return subtotal;
}

// Re-export schemas for consumers verifying response payloads
export const guestTableSessionInfoSchema = z.object({
  id: z.string().uuid(),
  sessionCode: z.string().min(1),
  status: tableSessionStatusSchema,
  openedAt: z.string(),
});

export const guestServiceRequestInfoSchema = z.object({
  id: z.string().uuid(),
  tableSessionId: z.string().uuid(),
  type: serviceRequestTypeSchema,
  note: z.string().nullable(),
  status: serviceRequestStatusSchema,
  createdAt: z.string(),
});

export const guestOrderStatusSchema = orderStatusSchema;
export const guestOrderItemStatusSchema = orderItemStatusSchema;
export const guestModifierSelectionSchema = modifierSelectionTypeSchema;
export type GuestLocationStatus = LocationStatus;
