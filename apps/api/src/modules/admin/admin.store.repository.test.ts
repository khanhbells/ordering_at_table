import { describe, expect, it } from "vitest";
import {
  type LockedStoreSettingsRow,
  buildStoreSettingsUpdatePatch,
  validateMergedStoreSettings,
} from "./admin.store.repository.js";

const LOCKED_STORE: LockedStoreSettingsRow = {
  id: "store-1",
  latitude: "10.776889",
  longitude: "106.700806",
  geofence_enabled: true,
  vietqr_bank_code: "VCB",
  vietqr_account_no: "0123456789",
};

describe("admin.store.repository helpers", () => {
  it("validates paired coordinates, geofence requirement, and VietQR pair", () => {
    expect(validateMergedStoreSettings(LOCKED_STORE, { name: "Quán Mới" })).toBeNull();

    expect(validateMergedStoreSettings(LOCKED_STORE, { latitude: null })).toContain(
      "Vĩ độ và kinh độ",
    );

    expect(
      validateMergedStoreSettings(LOCKED_STORE, { latitude: null, longitude: null }),
    ).toContain("Không thể bật Geofencing");

    expect(
      validateMergedStoreSettings(LOCKED_STORE, {
        latitude: null,
        longitude: null,
        geofenceEnabled: false,
      }),
    ).toBeNull();

    expect(validateMergedStoreSettings(LOCKED_STORE, { vietqrBankCode: null })).toContain(
      "Mã ngân hàng và số tài khoản VietQR",
    );
  });

  it("builds patch with fixed 6-decimal coordinates and only defined fields", () => {
    const patch = buildStoreSettingsUpdatePatch({
      name: "Bún Bò Huế",
      latitude: 10.7,
      longitude: null,
      taxRateBps: 800,
    });

    expect(patch.name).toBe("Bún Bò Huế");
    expect(patch.latitude).toBe("10.700000");
    expect(patch.longitude).toBeNull();
    expect(patch.taxRateBps).toBe(800);
    expect(patch.updatedAt).toBeInstanceOf(Date);
    expect("address" in patch).toBe(false);
  });
});
