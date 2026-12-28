/**
 * Guest Domain Zod Schemas & Anti-Abuse Constants.
 *
 * Responsibility:
 * - Centralizes request/response Zod schemas, error codes, input length bounds, and
 *   anti-abuse rate limit thresholds shared by `apps/api` and `apps/web`.
 *
 * Flow:
 * - Client payload -> route param/body schema validation -> paired geo-coordinate refinement -> service layer.
 *
 * Key Invariants / Edge Cases:
 * - `latitude` and `longitude` must always be supplied as a pair (never half-specified).
 * - `accuracyMeters` is capped at `MAX_GPS_ACCURACY_METERS` (<= `PG_INT4_MAX`) to prevent PG `22003` errors.
 * - `MAX_PENDING_ORDERS_PER_SESSION` and `PUBLIC_*` rate limit constants serve as the single source of truth
 *   across API enforcement, tests, and documentation exports.
 */

import { z } from "zod";
import {
  MAX_GPS_ACCURACY_METERS,
  locationStatusSchema,
  modifierSelectionTypeSchema,
  orderItemStatusSchema,
  orderStatusSchema,
  paymentMethodSchema,
  serviceRequestStatusSchema,
  serviceRequestTypeSchema,
  tableSessionStatusSchema,
} from "../constants.js";

export const CALL_STAFF_NOTE_MAX_LENGTH = 300;
export const ORDER_NOTE_MAX_LENGTH = 300;
export const ORDER_ITEM_NOTE_MAX_LENGTH = 200;
export const GUEST_NAME_MAX_LENGTH = 80;
export const GUEST_DEVICE_ID_MAX_LENGTH = 64;
export const MAX_CART_ITEM_QUANTITY = 99;
export const MAX_ORDER_ITEMS_PER_SUBMIT = 50;
export const GUEST_POLL_INTERVAL_MS = 8_000;

/** Maximum concurrent PENDING orders allowed on a single table session to protect kitchen boards. */
export const MAX_PENDING_ORDERS_PER_SESSION = 5;

/** Sliding window duration and per-route request caps for `/api/public/*` anti-abuse protection. */
export const PUBLIC_RATE_LIMIT_WINDOW_MS = 60_000;
export const PUBLIC_SESSION_OPEN_RATE_LIMIT_PER_IP = 20;
export const PUBLIC_MENU_RATE_LIMIT_PER_IP_TOKEN = 30;
export const PUBLIC_MENU_RATE_LIMIT_PER_IP = 300;
export const PUBLIC_ACTION_RATE_LIMIT_PER_SESSION = 10;
export const PUBLIC_ACTION_RATE_LIMIT_PER_IP = 30;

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
  "TOO_MANY_REQUESTS",
  "TOO_MANY_PENDING_ORDERS",
  "PAYLOAD_TOO_LARGE",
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
  accuracyMeters: z.number().int().nonnegative().max(MAX_GPS_ACCURACY_METERS).nullable().optional(),
  sessionPin: z.string().trim().min(1).max(10).optional(),
});

/**
 * Ensures optional GPS coordinates are provided together so geofencing never evaluates a half-point.
 */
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

// Response verification schemas re-exported for contract consumers and runtime tests.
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
