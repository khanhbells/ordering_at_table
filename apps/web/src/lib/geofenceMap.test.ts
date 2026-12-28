import { MAX_GEOFENCE_RADIUS_M, MIN_GEOFENCE_RADIUS_M } from "@ordering-at-table/shared";
import { describe, expect, it } from "vitest";
import {
  COORDINATE_DECIMALS,
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  GEOFENCE_RADIUS_PRESETS,
  GEOFENCE_RADIUS_SLIDER_STOPS,
  PINNED_MAP_MAX_ZOOM,
  clampLatitude,
  formatCoordinatePair,
  formatCoordinateValue,
  normalizeMapCoordinate,
  parseCoordinatePair,
  parseExactRadiusMeters,
  parseRadiusPreviewMeters,
  radiusToSliderIndex,
  sliderIndexToRadius,
  wrapLongitude,
} from "./geofenceMap.js";

describe("geofenceMap constants", () => {
  it("exposes expected viewport, precision, and preset constants", () => {
    expect(DEFAULT_MAP_CENTER).toEqual({ latitude: 10.776889, longitude: 106.700897 });
    expect(DEFAULT_MAP_ZOOM).toBe(13);
    expect(PINNED_MAP_MAX_ZOOM).toBe(18);
    expect(GEOFENCE_RADIUS_PRESETS).toEqual([50, 100, 200, 500]);
    expect(COORDINATE_DECIMALS).toBe(6);
  });
});

describe("geofenceMap coordinate normalization & formatting", () => {
  it("clamps latitude into [-90, 90] and normalizes non-finite or -0 values", () => {
    expect(clampLatitude(10.776889)).toBe(10.776889);
    expect(clampLatitude(95)).toBe(90);
    expect(clampLatitude(-120)).toBe(-90);
    expect(Object.is(clampLatitude(-0), 0)).toBe(true);
    expect(clampLatitude(Number.NaN)).toBe(0);
  });

  it("wraps longitudes across the antimeridian into [-180, 180]", () => {
    expect(wrapLongitude(106.700897)).toBe(106.700897);
    expect(wrapLongitude(180)).toBe(180);
    expect(wrapLongitude(-180)).toBe(-180);
    expect(wrapLongitude(181)).toBe(-179);
    expect(wrapLongitude(-181)).toBe(179);
    expect(wrapLongitude(466.700897)).toBeCloseTo(106.700897, 6);
    expect(wrapLongitude(-253.299103)).toBeCloseTo(106.700897, 6);
    expect(wrapLongitude(540)).toBe(180);
    expect(wrapLongitude(-540)).toBe(-180);
    expect(Object.is(wrapLongitude(-0), 0)).toBe(true);
    expect(wrapLongitude(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it("normalizes and formats coordinates to 6 decimal places for DECIMAL(9, 6)", () => {
    expect(normalizeMapCoordinate(10.7768894, 466.7008976)).toEqual({
      latitude: 10.776889,
      longitude: 106.700898,
    });
    expect(normalizeMapCoordinate(-91.2, -180.5)).toEqual({
      latitude: -90,
      longitude: 179.5,
    });
    expect(formatCoordinateValue(10.7769)).toBe("10.776900");
    expect(formatCoordinateValue(-0.0000001)).toBe("0.000000");
    expect(formatCoordinatePair({ latitude: 10.7769, longitude: 106.7009 })).toBe(
      "10.776900, 106.700900",
    );
  });
});

describe("geofenceMap manual coordinate pair parsing", () => {
  it("parses empty, valid, decimal-comma, incomplete, and out-of-range pairs with scoped field flags", () => {
    expect(parseCoordinatePair("", "  ")).toEqual({
      status: "empty",
      point: null,
      error: null,
      latInvalid: false,
      lngInvalid: false,
    });

    expect(parseCoordinatePair("10.7769", "106.7009")).toEqual({
      status: "valid",
      point: { latitude: 10.7769, longitude: 106.7009 },
      error: null,
      latInvalid: false,
      lngInvalid: false,
    });

    // Supports Vietnamese locale decimal commas via shared parseOptionalCoordinate
    expect(parseCoordinatePair("10,7769", "106,7009")).toEqual({
      status: "valid",
      point: { latitude: 10.7769, longitude: 106.7009 },
      error: null,
      latInvalid: false,
      lngInvalid: false,
    });

    const missingLng = parseCoordinatePair("10.7769", "");
    expect(missingLng.status).toBe("incomplete");
    expect(missingLng.point).toBeNull();
    expect(missingLng.latInvalid).toBe(false);
    expect(missingLng.lngInvalid).toBe(true);
    expect(missingLng.error).toBeTruthy();

    const missingLat = parseCoordinatePair("", "106.7009");
    expect(missingLat.status).toBe("incomplete");
    expect(missingLat.latInvalid).toBe(true);
    expect(missingLat.lngInvalid).toBe(false);

    const invalidLat = parseCoordinatePair("95", "106.7009");
    expect(invalidLat.status).toBe("invalid");
    expect(invalidLat.point).toBeNull();
    expect(invalidLat.latInvalid).toBe(true);
    expect(invalidLat.lngInvalid).toBe(false);
    expect(invalidLat.error).toContain("Vĩ độ");

    const invalidLng = parseCoordinatePair("10.7769", "abc");
    expect(invalidLng.status).toBe("invalid");
    expect(invalidLng.point).toBeNull();
    expect(invalidLng.latInvalid).toBe(false);
    expect(invalidLng.lngInvalid).toBe(true);
    expect(invalidLng.error).toContain("Kinh độ");

    const bothInvalid = parseCoordinatePair("95", "200");
    expect(bothInvalid.status).toBe("invalid");
    expect(bothInvalid.latInvalid).toBe(true);
    expect(bothInvalid.lngInvalid).toBe(true);
  });
});

describe("geofenceMap piecewise non-linear radius slider", () => {
  it("covers 20..5000m with exact piecewise steps and includes all presets", () => {
    expect(GEOFENCE_RADIUS_SLIDER_STOPS[0]).toBe(MIN_GEOFENCE_RADIUS_M);
    expect(GEOFENCE_RADIUS_SLIDER_STOPS[GEOFENCE_RADIUS_SLIDER_STOPS.length - 1]).toBe(
      MAX_GEOFENCE_RADIUS_M,
    );

    // Strictly ascending with expected step sizes across all 3 segments
    for (let i = 1; i < GEOFENCE_RADIUS_SLIDER_STOPS.length; i += 1) {
      const prev = GEOFENCE_RADIUS_SLIDER_STOPS[i - 1] ?? 0;
      const curr = GEOFENCE_RADIUS_SLIDER_STOPS[i] ?? 0;
      const diff = curr - prev;
      if (curr <= 200) {
        expect(diff).toBe(10);
      } else if (curr <= 1000) {
        expect(diff).toBe(50);
      } else {
        expect(diff).toBe(250);
      }
    }

    for (const preset of GEOFENCE_RADIUS_PRESETS) {
      const idx = radiusToSliderIndex(preset);
      expect(sliderIndexToRadius(idx)).toBe(preset);
    }
  });

  it("maps custom numeric inputs like 135m to nearest stop and clamps out-of-range values", () => {
    // 135 is equidistant from 130 and 140; deterministic tie-breaking picks 130
    expect(sliderIndexToRadius(radiusToSliderIndex(135))).toBe(130);
    expect(sliderIndexToRadius(radiusToSliderIndex(136))).toBe(140);
    expect(sliderIndexToRadius(radiusToSliderIndex(320))).toBe(300);
    expect(sliderIndexToRadius(radiusToSliderIndex(330))).toBe(350);
    expect(sliderIndexToRadius(radiusToSliderIndex(1100))).toBe(1000);
    expect(sliderIndexToRadius(radiusToSliderIndex(1200))).toBe(1250);

    expect(radiusToSliderIndex(5)).toBe(0);
    expect(radiusToSliderIndex(9999)).toBe(GEOFENCE_RADIUS_SLIDER_STOPS.length - 1);
    expect(sliderIndexToRadius(-10)).toBe(MIN_GEOFENCE_RADIUS_M);
    expect(sliderIndexToRadius(9999)).toBe(MAX_GEOFENCE_RADIUS_M);
    expect(sliderIndexToRadius(Number.NaN)).toBe(100);
  });
});

describe("geofenceMap safe radius preview parsing", () => {
  it("never produces NaN or out-of-bounds values for Leaflet L.circle", () => {
    expect(parseRadiusPreviewMeters("135")).toBe(135);
    expect(parseRadiusPreviewMeters("")).toBe(100);
    expect(parseRadiusPreviewMeters("", 250)).toBe(250);
    expect(parseRadiusPreviewMeters("5")).toBe(MIN_GEOFENCE_RADIUS_M);
    expect(parseRadiusPreviewMeters("-50")).toBe(MIN_GEOFENCE_RADIUS_M);
    expect(parseRadiusPreviewMeters("99999")).toBe(MAX_GEOFENCE_RADIUS_M);
    expect(parseRadiusPreviewMeters("abc")).toBe(100);
    expect(parseRadiusPreviewMeters("150.6")).toBe(151);
  });

  it("validates exact integer radius strings for preset active highlighting", () => {
    expect(parseExactRadiusMeters("50")).toBe(50);
    expect(parseExactRadiusMeters("5000")).toBe(5000);
    expect(parseExactRadiusMeters("")).toBeNull();
    expect(parseExactRadiusMeters("19")).toBeNull();
    expect(parseExactRadiusMeters("5001")).toBeNull();
    expect(parseExactRadiusMeters("100.5")).toBeNull();
  });
});
