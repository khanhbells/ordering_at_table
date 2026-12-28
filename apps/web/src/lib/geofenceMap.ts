/**
 * Pure domain helpers for the Admin Geofencing map picker and live radius controls.
 * Handles coordinate normalization (DECIMAL(9,6) precision + antimeridian wrapping),
 * two-way manual input parsing, piecewise non-linear slider stops (20..5000m), and
 * safe radius preview clamping so Leaflet never receives NaN or non-positive values.
 */
import {
  DEFAULT_GEOFENCE_RADIUS_M,
  type GeoPoint,
  MAX_GEOFENCE_RADIUS_M,
  MIN_GEOFENCE_RADIUS_M,
} from "@ordering-at-table/shared";
import { parseOptionalCoordinate } from "./adminView.js";

/** Default Ho Chi Minh City center used when a store has no coordinates configured yet. */
export const DEFAULT_MAP_CENTER: Readonly<GeoPoint> = {
  latitude: 10.776889,
  longitude: 106.700897,
};

/** Default zoom level when displaying the unpinned fallback map center. */
export const DEFAULT_MAP_ZOOM = 13;

/** Maximum zoom applied when auto-fitting a store's geofence coverage circle. */
export const PINNED_MAP_MAX_ZOOM = 18;

/** Quick radius presets (meters) optimized for typical coffee shops and restaurants. */
export const GEOFENCE_RADIUS_PRESETS = [50, 100, 200, 500] as const;

/** Fixed decimal precision matching PostgreSQL DECIMAL(9, 6) (~0.11m resolution). */
export const COORDINATE_DECIMALS = 6;

/**
 * Builds piecewise non-linear slider stops covering MIN_GEOFENCE_RADIUS_M..MAX_GEOFENCE_RADIUS_M:
 * - 20..200m in 10m increments (fine control for street-level shops)
 * - 200..1000m in 50m increments (malls / large compounds)
 * - 1000..5000m in 250m increments (wide delivery / campus areas)
 */
function buildRadiusSliderStops(): readonly number[] {
  const stops: number[] = [];
  for (let m = MIN_GEOFENCE_RADIUS_M; m <= 200; m += 10) {
    stops.push(m);
  }
  for (let m = 250; m <= 1000; m += 50) {
    stops.push(m);
  }
  for (let m = 1250; m <= MAX_GEOFENCE_RADIUS_M; m += 250) {
    stops.push(m);
  }
  return stops;
}

/** Ordered radius stops backing the piecewise range slider (`20..5000m`). */
export const GEOFENCE_RADIUS_SLIDER_STOPS: readonly number[] = buildRadiusSliderStops();

/** Parsed state of manual latitude/longitude text inputs for live map preview and inline hints. */
export type CoordinatePairState =
  | { status: "empty"; point: null; error: null; latInvalid: false; lngInvalid: false }
  | { status: "valid"; point: GeoPoint; error: null; latInvalid: false; lngInvalid: false }
  | { status: "incomplete"; point: null; error: string; latInvalid: boolean; lngInvalid: boolean }
  | { status: "invalid"; point: null; error: string; latInvalid: boolean; lngInvalid: boolean };

/**
 * Clamps latitude into the valid WGS-84 range [-90, 90], normalizing non-finite and -0 values.
 */
export function clampLatitude(latitude: number): number {
  if (!Number.isFinite(latitude)) {
    return 0;
  }
  const clamped = Math.min(90, Math.max(-90, latitude));
  return clamped === 0 ? 0 : clamped;
}

/**
 * Wraps any longitude into [-180, 180] so panning across the antimeridian never yields invalid DB values.
 */
export function wrapLongitude(longitude: number): number {
  if (!Number.isFinite(longitude)) {
    return 0;
  }
  if (longitude >= -180 && longitude <= 180) {
    return longitude === 0 ? 0 : longitude;
  }
  const wrapped = ((((longitude + 180) % 360) + 360) % 360) - 180;
  // Preserve +180 for positive odd multiples of 180 (e.g., 540 -> 180) instead of flipping to -180.
  if (wrapped === -180 && longitude > 0) {
    return 180;
  }
  return wrapped === 0 ? 0 : wrapped;
}

/**
 * Clamps latitude, wraps longitude, and rounds both to 6 decimal places to match DECIMAL(9, 6).
 */
export function normalizeMapCoordinate(latitude: number, longitude: number): GeoPoint {
  const lat = Number(clampLatitude(latitude).toFixed(COORDINATE_DECIMALS));
  const lng = Number(wrapLongitude(longitude).toFixed(COORDINATE_DECIMALS));
  return {
    latitude: lat === 0 ? 0 : lat,
    longitude: lng === 0 ? 0 : lng,
  };
}

/**
 * Formats a numeric coordinate to fixed 6-decimal notation without negative zero artifacts.
 */
export function formatCoordinateValue(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const rounded = Number(safe.toFixed(COORDINATE_DECIMALS));
  return (rounded === 0 ? 0 : rounded).toFixed(COORDINATE_DECIMALS);
}

/**
 * Formats a coordinate pair as `"lat, lng"` with 6 decimal places for badge display.
 */
export function formatCoordinatePair(point: GeoPoint): string {
  return `${formatCoordinateValue(point.latitude)}, ${formatCoordinateValue(point.longitude)}`;
}

/**
 * Parses manual latitude and longitude inputs using the shared adminView coordinate parser.
 * Reuses parseOptionalCoordinate so decimal commas and range checks stay consistent with form submit.
 */
export function parseCoordinatePair(
  latitudeRaw: string,
  longitudeRaw: string,
): CoordinatePairState {
  const latParsed = parseOptionalCoordinate(latitudeRaw, "latitude");
  const lngParsed = parseOptionalCoordinate(longitudeRaw, "longitude");

  if (!latParsed.valid || !lngParsed.valid) {
    const error = !latParsed.valid ? latParsed.message : lngParsed.valid ? "" : lngParsed.message;
    return {
      status: "invalid",
      point: null,
      error,
      latInvalid: !latParsed.valid,
      lngInvalid: !lngParsed.valid,
    };
  }

  if (latParsed.value === null && lngParsed.value === null) {
    return { status: "empty", point: null, error: null, latInvalid: false, lngInvalid: false };
  }

  if (latParsed.value === null || lngParsed.value === null) {
    return {
      status: "incomplete",
      point: null,
      error: "Vĩ độ và kinh độ phải cùng có giá trị để hiển thị ghim trên bản đồ.",
      // Mark whichever half of the pair is currently missing so screen readers target the empty field.
      latInvalid: latParsed.value === null,
      lngInvalid: lngParsed.value === null,
    };
  }

  return {
    status: "valid",
    point: { latitude: latParsed.value, longitude: lngParsed.value },
    error: null,
    latInvalid: false,
    lngInvalid: false,
  };
}

/**
 * Maps any radius (including custom numeric entries like 135m) to the nearest piecewise slider stop index.
 * Does not mutate the caller's numeric input value until the slider itself is moved.
 */
export function radiusToSliderIndex(radiusMeters: number): number {
  const target = Number.isFinite(radiusMeters) ? radiusMeters : DEFAULT_GEOFENCE_RADIUS_M;
  if (target <= MIN_GEOFENCE_RADIUS_M) {
    return 0;
  }
  const lastIndex = GEOFENCE_RADIUS_SLIDER_STOPS.length - 1;
  if (target >= MAX_GEOFENCE_RADIUS_M) {
    return lastIndex;
  }

  let bestIndex = 0;
  let bestDistance = Math.abs((GEOFENCE_RADIUS_SLIDER_STOPS[0] ?? MIN_GEOFENCE_RADIUS_M) - target);
  for (let i = 1; i <= lastIndex; i += 1) {
    const stop = GEOFENCE_RADIUS_SLIDER_STOPS[i];
    if (stop === undefined) {
      continue;
    }
    const distance = Math.abs(stop - target);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = i;
    }
  }
  return bestIndex;
}

/**
 * Resolves a slider index back to its meter radius value, clamped to valid stop bounds.
 */
export function sliderIndexToRadius(index: number): number {
  if (!Number.isFinite(index)) {
    return DEFAULT_GEOFENCE_RADIUS_M;
  }
  const lastIndex = GEOFENCE_RADIUS_SLIDER_STOPS.length - 1;
  const clampedIndex = Math.min(lastIndex, Math.max(0, Math.round(index)));
  return GEOFENCE_RADIUS_SLIDER_STOPS[clampedIndex] ?? DEFAULT_GEOFENCE_RADIUS_M;
}

/**
 * Safely parses the raw radius input string into a bounded meter value for Leaflet circle rendering.
 * Prevents NaN, empty strings, or mid-typing values (e.g., "5") from crashing L.circle.setRadius().
 */
export function parseRadiusPreviewMeters(
  rawValue: string,
  fallbackMeters = DEFAULT_GEOFENCE_RADIUS_M,
): number {
  const safeFallback = Math.min(
    MAX_GEOFENCE_RADIUS_M,
    Math.max(
      MIN_GEOFENCE_RADIUS_M,
      Number.isFinite(fallbackMeters) ? Math.round(fallbackMeters) : DEFAULT_GEOFENCE_RADIUS_M,
    ),
  );

  const trimmed = rawValue.trim();
  if (trimmed.length === 0) {
    return safeFallback;
  }

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return safeFallback;
  }

  return Math.min(MAX_GEOFENCE_RADIUS_M, Math.max(MIN_GEOFENCE_RADIUS_M, Math.round(parsed)));
}

/**
 * Parses an exact valid integer radius within [MIN_GEOFENCE_RADIUS_M, MAX_GEOFENCE_RADIUS_M],
 * returning null when empty, non-integer, or out of range (used for preset button active state).
 */
export function parseExactRadiusMeters(rawValue: string): number | null {
  const trimmed = rawValue.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < MIN_GEOFENCE_RADIUS_M ||
    parsed > MAX_GEOFENCE_RADIUS_M
  ) {
    return null;
  }
  return parsed;
}
