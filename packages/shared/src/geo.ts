import { z } from "zod";
import {
  DEFAULT_GEOFENCE_RADIUS_M,
  type GeofenceFallbackMode,
  type LocationStatus,
} from "./constants.js";

const EARTH_RADIUS_METERS = 6_371_000;

export const geoPointSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export type GeoPoint = z.infer<typeof geoPointSchema>;

export interface GuestGeoPoint extends GeoPoint {
  accuracyMeters?: number | null;
}

export interface EvaluateGeofenceInput {
  enabled?: boolean;
  store: GeoPoint | null;
  guest: GuestGeoPoint | null;
  radiusMeters?: number;
  fallbackMode?: GeofenceFallbackMode;
}

export interface GeofenceEvaluationResult {
  allowed: boolean;
  locationStatus: LocationStatus;
  distanceMeters: number | null;
  requiresStaffConfirm: boolean;
  requiresPin: boolean;
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * Computes great-circle distance between two coordinates using the Haversine formula.
 * Returns an integer distance rounded to the nearest meter.
 */
export function haversineDistanceMeters(a: GeoPoint, b: GeoPoint): number {
  const latDiff = toRadians(b.latitude - a.latitude);
  const lngDiff = toRadians(b.longitude - a.longitude);
  const latA = toRadians(a.latitude);
  const latB = toRadians(b.latitude);

  const sinHalfLat = Math.sin(latDiff / 2);
  const sinHalfLng = Math.sin(lngDiff / 2);

  const h = sinHalfLat * sinHalfLat + Math.cos(latA) * Math.cos(latB) * sinHalfLng * sinHalfLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));

  return Math.round(EARTH_RADIUS_METERS * c);
}

/**
 * Evaluates guest coordinates against the store's geofence configuration.
 * - Disabled geofence or unconfigured store coordinates -> BYPASSED (allowed).
 * - Missing guest GPS -> GPS_UNAVAILABLE, handled according to fallbackMode.
 * - Distance within radius -> VERIFIED (allowed).
 * - Distance beyond radius -> OUT_OF_RANGE (blocked).
 */
export function evaluateGeofence(input: EvaluateGeofenceInput): GeofenceEvaluationResult {
  const enabled = input.enabled ?? true;
  const radiusMeters = input.radiusMeters ?? DEFAULT_GEOFENCE_RADIUS_M;
  const fallbackMode = input.fallbackMode ?? "REQUIRE_STAFF_CONFIRM";

  if (!enabled || input.store === null) {
    return {
      allowed: true,
      locationStatus: "BYPASSED",
      distanceMeters: null,
      requiresStaffConfirm: false,
      requiresPin: false,
    };
  }

  if (input.guest === null) {
    if (fallbackMode === "BLOCK") {
      return {
        allowed: false,
        locationStatus: "GPS_UNAVAILABLE",
        distanceMeters: null,
        requiresStaffConfirm: false,
        requiresPin: false,
      };
    }

    if (fallbackMode === "PIN_BYPASS") {
      return {
        allowed: true,
        locationStatus: "GPS_UNAVAILABLE",
        distanceMeters: null,
        requiresStaffConfirm: false,
        requiresPin: true,
      };
    }

    return {
      allowed: true,
      locationStatus: "GPS_UNAVAILABLE",
      distanceMeters: null,
      requiresStaffConfirm: true,
      requiresPin: false,
    };
  }

  const distanceMeters = haversineDistanceMeters(input.store, input.guest);
  if (distanceMeters <= radiusMeters) {
    return {
      allowed: true,
      locationStatus: "VERIFIED",
      distanceMeters,
      requiresStaffConfirm: false,
      requiresPin: false,
    };
  }

  return {
    allowed: false,
    locationStatus: "OUT_OF_RANGE",
    distanceMeters,
    requiresStaffConfirm: false,
    requiresPin: false,
  };
}
