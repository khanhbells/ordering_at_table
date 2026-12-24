import type { GuestGeoPoint } from "@ordering-at-table/shared";

/**
 * Attempts to read current browser GPS coordinates with a short timeout.
 * Resolves to null when Geolocation is unavailable, denied, or times out.
 */
export function getBrowserCoordinates(timeoutMs = 5000): Promise<GuestGeoPoint | null> {
  if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyMeters: Number.isFinite(position.coords.accuracy)
            ? Math.round(position.coords.accuracy)
            : null,
        });
      },
      () => {
        resolve(null);
      },
      {
        enableHighAccuracy: true,
        timeout: timeoutMs,
        maximumAge: 30_000,
      },
    );
  });
}
