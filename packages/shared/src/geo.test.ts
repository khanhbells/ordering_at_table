import { describe, expect, it } from "vitest";
import { evaluateGeofence, haversineDistanceMeters } from "./geo.js";

const STORE_HCMC = {
  latitude: 10.776889,
  longitude: 106.700806,
};

describe("haversineDistanceMeters", () => {
  it("returns 0 for identical coordinates", () => {
    expect(haversineDistanceMeters(STORE_HCMC, STORE_HCMC)).toBe(0);
  });

  it("computes approximate distance for a ~55m offset accurately", () => {
    // +0.0005 degree latitude is roughly 55.6 meters
    const nearbyGuest = {
      latitude: STORE_HCMC.latitude + 0.0005,
      longitude: STORE_HCMC.longitude,
    };
    const distance = haversineDistanceMeters(STORE_HCMC, nearbyGuest);

    expect(distance).toBeGreaterThanOrEqual(54);
    expect(distance).toBeLessThanOrEqual(57);
  });

  it("is symmetric between point A and point B", () => {
    const remotePoint = { latitude: 10.782, longitude: 106.705 };

    expect(haversineDistanceMeters(STORE_HCMC, remotePoint)).toBe(
      haversineDistanceMeters(remotePoint, STORE_HCMC),
    );
  });
});

describe("evaluateGeofence", () => {
  it("verifies guest inside store radius", () => {
    const result = evaluateGeofence({
      store: STORE_HCMC,
      guest: {
        latitude: STORE_HCMC.latitude + 0.0003,
        longitude: STORE_HCMC.longitude,
        accuracyMeters: 15,
      },
      radiusMeters: 100,
      fallbackMode: "REQUIRE_STAFF_CONFIRM",
    });

    expect(result.allowed).toBe(true);
    expect(result.locationStatus).toBe("VERIFIED");
    expect(result.requiresStaffConfirm).toBe(false);
    expect(result.requiresPin).toBe(false);
    expect(result.distanceMeters).toBeLessThanOrEqual(100);
  });

  it("blocks guest strictly outside store radius", () => {
    const result = evaluateGeofence({
      store: STORE_HCMC,
      guest: {
        latitude: STORE_HCMC.latitude + 0.003,
        longitude: STORE_HCMC.longitude,
      },
      radiusMeters: 100,
      fallbackMode: "REQUIRE_STAFF_CONFIRM",
    });

    expect(result.allowed).toBe(false);
    expect(result.locationStatus).toBe("OUT_OF_RANGE");
    expect(result.distanceMeters).toBeGreaterThan(100);
  });

  it("marks GPS_UNAVAILABLE and requires staff confirmation under REQUIRE_STAFF_CONFIRM fallback", () => {
    const result = evaluateGeofence({
      store: STORE_HCMC,
      guest: null,
      radiusMeters: 100,
      fallbackMode: "REQUIRE_STAFF_CONFIRM",
    });

    expect(result).toEqual({
      allowed: true,
      locationStatus: "GPS_UNAVAILABLE",
      distanceMeters: null,
      requiresStaffConfirm: true,
      requiresPin: false,
    });
  });

  it("blocks when GPS is unavailable under BLOCK fallback", () => {
    const result = evaluateGeofence({
      store: STORE_HCMC,
      guest: null,
      radiusMeters: 100,
      fallbackMode: "BLOCK",
    });

    expect(result).toEqual({
      allowed: false,
      locationStatus: "GPS_UNAVAILABLE",
      distanceMeters: null,
      requiresStaffConfirm: false,
      requiresPin: false,
    });
  });

  it("requests session PIN when GPS is unavailable under PIN_BYPASS fallback", () => {
    const result = evaluateGeofence({
      store: STORE_HCMC,
      guest: null,
      radiusMeters: 100,
      fallbackMode: "PIN_BYPASS",
    });

    expect(result).toEqual({
      allowed: true,
      locationStatus: "GPS_UNAVAILABLE",
      distanceMeters: null,
      requiresStaffConfirm: false,
      requiresPin: true,
    });
  });

  it("bypasses check when geofencing is disabled", () => {
    const result = evaluateGeofence({
      enabled: false,
      store: STORE_HCMC,
      guest: null,
      radiusMeters: 100,
      fallbackMode: "BLOCK",
    });

    expect(result).toEqual({
      allowed: true,
      locationStatus: "BYPASSED",
      distanceMeters: null,
      requiresStaffConfirm: false,
      requiresPin: false,
    });
  });
});
