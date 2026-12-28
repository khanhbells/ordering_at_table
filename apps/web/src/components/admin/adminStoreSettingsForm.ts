/**
 * Pure form state builders and validators for Admin Store Settings.
 * Enforces store coordinate invariants (both present or both null; required when geofencing
 * is enabled), radius bounds, integer VAT basis points, and VietQR field formats.
 */
import {
  type AdminStoreSettingsInfo,
  type GeofenceFallbackMode,
  MAX_GEOFENCE_RADIUS_M,
  MIN_GEOFENCE_RADIUS_M,
  type UpdateStoreSettingsBody,
} from "@ordering-at-table/shared";
import {
  parseIntInput,
  parseOptionalCoordinate,
  taxBpsToPercentString,
  taxPercentToBps,
} from "../../lib/adminView.js";

export type StoreSettingsErrorField = "coordinates";

export type StoreSettingsValidationResult =
  | { ok: true; payload: UpdateStoreSettingsBody }
  | { ok: false; error: string; errorField?: StoreSettingsErrorField };

export interface StoreSettingsFormState {
  name: string;
  address: string;
  phone: string;
  autoConfirmOrder: boolean;
  geofenceEnabled: boolean;
  latitude: string;
  longitude: string;
  geofenceRadiusM: string;
  geofenceFallbackMode: GeofenceFallbackMode;
  taxPercent: string;
  vietqrBankCode: string;
  vietqrAccountNo: string;
  vietqrAccountName: string;
}

/**
 * Maps server store settings DTO into editable form strings.
 */
export function createStoreSettingsFormState(
  store: AdminStoreSettingsInfo,
): StoreSettingsFormState {
  return {
    name: store.name,
    address: store.address ?? "",
    phone: store.phone ?? "",
    autoConfirmOrder: store.autoConfirmOrder,
    geofenceEnabled: store.geofenceEnabled,
    latitude: store.latitude !== null ? String(store.latitude) : "",
    longitude: store.longitude !== null ? String(store.longitude) : "",
    geofenceRadiusM: String(store.geofenceRadiusM),
    geofenceFallbackMode: store.geofenceFallbackMode,
    taxPercent: taxBpsToPercentString(store.taxRateBps),
    vietqrBankCode: store.vietqrBankCode ?? "",
    vietqrAccountNo: store.vietqrAccountNo ?? "",
    vietqrAccountName: store.vietqrAccountName ?? "",
  };
}

function validateGeofenceCoordinates(
  latitude: string,
  longitude: string,
  geofenceEnabled: boolean,
):
  | { ok: true; lat: number | null; lng: number | null }
  | { ok: false; error: string; errorField: "coordinates" } {
  const latParsed = parseOptionalCoordinate(latitude, "latitude");
  if (!latParsed.valid) {
    return { ok: false, error: latParsed.message, errorField: "coordinates" };
  }
  const lngParsed = parseOptionalCoordinate(longitude, "longitude");
  if (!lngParsed.valid) {
    return { ok: false, error: lngParsed.message, errorField: "coordinates" };
  }
  if ((latParsed.value === null) !== (lngParsed.value === null)) {
    return {
      ok: false,
      error: "Vĩ độ và kinh độ phải cùng có giá trị hoặc cùng để trống.",
      errorField: "coordinates",
    };
  }
  if (geofenceEnabled && (latParsed.value === null || lngParsed.value === null)) {
    return {
      ok: false,
      error: "Không thể bật Geofencing khi quán chưa có tọa độ (latitude/longitude).",
      errorField: "coordinates",
    };
  }
  return { ok: true, lat: latParsed.value, lng: lngParsed.value };
}

function validateVietQrFields(
  bankCodeRaw: string,
  accountNoRaw: string,
  accountNameRaw: string,
):
  | {
      ok: true;
      vietqrBankCode: string | null;
      vietqrAccountNo: string | null;
      vietqrAccountName: string | null;
    }
  | { ok: false; error: string } {
  const bankCode = bankCodeRaw.trim().toUpperCase();
  const accountNo = accountNoRaw.trim();
  if ((bankCode.length === 0) !== (accountNo.length === 0)) {
    return {
      ok: false,
      error: "Mã ngân hàng và số tài khoản VietQR phải cùng có giá trị hoặc cùng để trống.",
    };
  }
  if (bankCode.length > 0 && !/^[A-Z0-9]{2,20}$/.test(bankCode)) {
    return {
      ok: false,
      error: "Mã ngân hàng VietQR chỉ gồm 2–20 ký tự chữ in hoa hoặc số (vd: MB, 970422).",
    };
  }
  if (accountNo.length > 0 && !/^[0-9A-Za-z]{4,50}$/.test(accountNo)) {
    return { ok: false, error: "Số tài khoản VietQR chỉ gồm 4–50 ký tự chữ hoặc số." };
  }
  const accountName = accountNameRaw.trim();
  return {
    ok: true,
    vietqrBankCode: bankCode.length > 0 ? bankCode : null,
    vietqrAccountNo: accountNo.length > 0 ? accountNo : null,
    vietqrAccountName: accountName.length > 0 ? accountName : null,
  };
}

/**
 * Validates all store settings form fields and builds the PATCH /api/admin/store-settings payload.
 * Tags coordinate failures with `errorField: "coordinates"` so the UI can auto-expand manual inputs.
 */
export function validateAndBuildStoreSettingsPayload(
  form: StoreSettingsFormState,
): StoreSettingsValidationResult {
  const trimmedName = form.name.trim();
  if (trimmedName.length === 0 || trimmedName.length > 150) {
    return { ok: false, error: "Tên quán phải từ 1 đến 150 ký tự." };
  }

  const coords = validateGeofenceCoordinates(form.latitude, form.longitude, form.geofenceEnabled);
  if (!coords.ok) {
    return coords;
  }

  const radiusParsed = parseIntInput(form.geofenceRadiusM, {
    fieldLabel: "Bán kính Geofencing (mét)",
    min: MIN_GEOFENCE_RADIUS_M,
    max: MAX_GEOFENCE_RADIUS_M,
  });
  if (!radiusParsed.valid) {
    return { ok: false, error: radiusParsed.message };
  }

  const taxParsed = taxPercentToBps(form.taxPercent);
  if (!taxParsed.valid) {
    return { ok: false, error: taxParsed.message };
  }

  const vietqr = validateVietQrFields(
    form.vietqrBankCode,
    form.vietqrAccountNo,
    form.vietqrAccountName,
  );
  if (!vietqr.ok) {
    return vietqr;
  }

  return {
    ok: true,
    payload: {
      name: trimmedName,
      address: form.address.trim().length > 0 ? form.address.trim() : null,
      phone: form.phone.trim().length > 0 ? form.phone.trim() : null,
      autoConfirmOrder: form.autoConfirmOrder,
      geofenceEnabled: form.geofenceEnabled,
      latitude: coords.lat,
      longitude: coords.lng,
      geofenceRadiusM: radiusParsed.value,
      geofenceFallbackMode: form.geofenceFallbackMode,
      taxRateBps: taxParsed.bps,
      vietqrBankCode: vietqr.vietqrBankCode,
      vietqrAccountNo: vietqr.vietqrAccountNo,
      vietqrAccountName: vietqr.vietqrAccountName,
    },
  };
}
