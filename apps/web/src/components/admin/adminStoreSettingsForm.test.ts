import { describe, expect, it } from "vitest";
import {
  type StoreSettingsFormState,
  validateAndBuildStoreSettingsPayload,
} from "./adminStoreSettingsForm.js";

function createBaseForm(overrides: Partial<StoreSettingsFormState> = {}): StoreSettingsFormState {
  return {
    name: "Bếp Nhà Demo",
    address: "123 Lê Lợi, Quận 1",
    phone: "0901234567",
    autoConfirmOrder: true,
    geofenceEnabled: true,
    latitude: "10.776889",
    longitude: "106.700897",
    geofenceRadiusM: "100",
    geofenceFallbackMode: "REQUIRE_STAFF_CONFIRM",
    taxPercent: "8",
    vietqrBankCode: "",
    vietqrAccountNo: "",
    vietqrAccountName: "",
    ...overrides,
  };
}

describe("validateAndBuildStoreSettingsPayload geofencing rules", () => {
  it("allows clearing both coordinates to null when geofenceEnabled is false", () => {
    const result = validateAndBuildStoreSettingsPayload(
      createBaseForm({
        geofenceEnabled: false,
        latitude: "",
        longitude: "",
      }),
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.payload.latitude).toBeNull();
      expect(result.payload.longitude).toBeNull();
      expect(result.payload.address).toBe("123 Lê Lợi, Quận 1");
    }
  });

  it("blocks saving empty coordinates when geofenceEnabled is true and tags errorField", () => {
    const result = validateAndBuildStoreSettingsPayload(
      createBaseForm({
        geofenceEnabled: true,
        latitude: "",
        longitude: "",
      }),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errorField).toBe("coordinates");
      expect(result.error).toContain("Geofencing");
    }
  });

  it("blocks incomplete or out-of-range manual coordinates and tags errorField", () => {
    const halfFilled = validateAndBuildStoreSettingsPayload(
      createBaseForm({
        geofenceEnabled: false,
        latitude: "10.776889",
        longitude: "",
      }),
    );
    expect(halfFilled.ok).toBe(false);
    if (!halfFilled.ok) {
      expect(halfFilled.errorField).toBe("coordinates");
    }

    const outOfRange = validateAndBuildStoreSettingsPayload(
      createBaseForm({
        latitude: "95",
        longitude: "106.700897",
      }),
    );
    expect(outOfRange.ok).toBe(false);
    if (!outOfRange.ok) {
      expect(outOfRange.errorField).toBe("coordinates");
    }
  });

  it("accepts decimal-comma manual coordinates and valid custom radius", () => {
    const result = validateAndBuildStoreSettingsPayload(
      createBaseForm({
        latitude: "10,776889",
        longitude: "106,700897",
        geofenceRadiusM: "135",
      }),
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.payload.latitude).toBe(10.776889);
      expect(result.payload.longitude).toBe(106.700897);
      expect(result.payload.geofenceRadiusM).toBe(135);
    }
  });
});
