import { z } from "zod";
import {
  type LocationStatus,
  type ModifierSelectionType,
  type ServiceRequestStatus,
  type ServiceRequestType,
  type TableSessionStatus,
  locationStatusSchema,
  modifierSelectionTypeSchema,
  serviceRequestStatusSchema,
  serviceRequestTypeSchema,
  tableSessionStatusSchema,
} from "./constants.js";

export const CALL_STAFF_NOTE_MAX_LENGTH = 300;
export const GUEST_POLL_INTERVAL_MS = 8_000;

export const GUEST_API_ERROR_CODES = [
  "VALIDATION_ERROR",
  "TABLE_NOT_FOUND",
  "SESSION_NOT_FOUND",
  "SESSION_CLOSED",
  "GEOFENCE_OUT_OF_RANGE",
  "GEOFENCE_GPS_REQUIRED",
  "GEOFENCE_PIN_REQUIRED",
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
  categories: GuestMenuCategory[];
}

export interface CallStaffResponse {
  created: boolean;
  alreadyOpen: boolean;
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

export const guestModifierSelectionSchema = modifierSelectionTypeSchema;
export type GuestLocationStatus = LocationStatus;
