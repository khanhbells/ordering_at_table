import { z } from "zod";

export const USER_ROLES = ["ADMIN", "STAFF"] as const;
export type UserRole = (typeof USER_ROLES)[number];
export const userRoleSchema = z.enum(USER_ROLES);

export const MODIFIER_SELECTION_TYPES = ["SINGLE", "MULTIPLE"] as const;
export type ModifierSelectionType = (typeof MODIFIER_SELECTION_TYPES)[number];
export const modifierSelectionTypeSchema = z.enum(MODIFIER_SELECTION_TYPES);

export const TABLE_SESSION_STATUSES = ["OPEN", "BILL_REQUESTED", "CLOSED", "CANCELLED"] as const;
export type TableSessionStatus = (typeof TABLE_SESSION_STATUSES)[number];
export const tableSessionStatusSchema = z.enum(TABLE_SESSION_STATUSES);

export const ORDER_STATUSES = [
  "PENDING",
  "CONFIRMED",
  "PREPARING",
  "READY",
  "SERVED",
  "REJECTED",
  "CANCELLED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const orderStatusSchema = z.enum(ORDER_STATUSES);

export const ORDER_ITEM_STATUSES = [
  "PENDING",
  "PREPARING",
  "READY",
  "SERVED",
  "CANCELLED",
] as const;
export type OrderItemStatus = (typeof ORDER_ITEM_STATUSES)[number];
export const orderItemStatusSchema = z.enum(ORDER_ITEM_STATUSES);

export const LOCATION_STATUSES = [
  "VERIFIED",
  "OUT_OF_RANGE",
  "GPS_UNAVAILABLE",
  "BYPASSED",
] as const;
export type LocationStatus = (typeof LOCATION_STATUSES)[number];
export const locationStatusSchema = z.enum(LOCATION_STATUSES);

export const GEOFENCE_FALLBACK_MODES = ["BLOCK", "REQUIRE_STAFF_CONFIRM", "PIN_BYPASS"] as const;
export type GeofenceFallbackMode = (typeof GEOFENCE_FALLBACK_MODES)[number];
export const geofenceFallbackModeSchema = z.enum(GEOFENCE_FALLBACK_MODES);

export const SERVICE_REQUEST_TYPES = ["CALL_STAFF", "REQUEST_BILL", "OTHER"] as const;
export type ServiceRequestType = (typeof SERVICE_REQUEST_TYPES)[number];
export const serviceRequestTypeSchema = z.enum(SERVICE_REQUEST_TYPES);

export const SERVICE_REQUEST_STATUSES = ["OPEN", "RESOLVED"] as const;
export type ServiceRequestStatus = (typeof SERVICE_REQUEST_STATUSES)[number];
export const serviceRequestStatusSchema = z.enum(SERVICE_REQUEST_STATUSES);

export const PAYMENT_METHODS = ["CASH", "BANK_TRANSFER"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const paymentMethodSchema = z.enum(PAYMENT_METHODS);

export const PAYMENT_STATUSES = ["PENDING", "PAID", "REFUNDED"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export const paymentStatusSchema = z.enum(PAYMENT_STATUSES);

export const DEFAULT_GEOFENCE_RADIUS_M = 100;
export const MIN_GEOFENCE_RADIUS_M = 20;
export const MAX_GEOFENCE_RADIUS_M = 5000;

/** PostgreSQL signed 32-bit integer upper bound (used to guard against SQLSTATE 22003). */
export const PG_INT4_MAX = 2_147_483_647;
export const MAX_GPS_ACCURACY_METERS = 100_000;
export const MAX_BASE_PRICE_VND = 10_000_000;
export const MAX_PRICE_DELTA_VND = 5_000_000;
export const MAX_SORT_ORDER = 100_000;
export const MAX_DISCOUNT_AMOUNT_VND = 100_000_000;

export const modifierSnapshotItemSchema = z.object({
  group: z.string().min(1),
  option: z.string().min(1),
  price_delta: z.number().int().nonnegative(),
});
export type ModifierSnapshotItem = z.infer<typeof modifierSnapshotItemSchema>;
