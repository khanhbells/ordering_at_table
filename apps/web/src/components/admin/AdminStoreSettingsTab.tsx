import {
  type AdminStoreSettingsInfo,
  GEOFENCE_FALLBACK_MODES,
  type GeofenceFallbackMode,
  MAX_GEOFENCE_RADIUS_M,
  MIN_GEOFENCE_RADIUS_M,
  buildVietQrImageUrl,
  buildVietQrInfo,
} from "@ordering-at-table/shared";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { AdminApiClientError, updateAdminStoreSettings } from "../../lib/adminApi.js";
import {
  parseIntInput,
  parseOptionalCoordinate,
  taxBpsToPercentString,
  taxPercentToBps,
} from "../../lib/adminView.js";

interface AdminStoreSettingsTabProps {
  token: string;
  store: AdminStoreSettingsInfo;
  onUpdated: (updated: AdminStoreSettingsInfo) => void;
  onSuccess: (message: string) => void;
  onAuthError: () => void;
  onForbiddenError: () => void;
}

const FALLBACK_MODE_LABELS: Record<GeofenceFallbackMode, string> = {
  REQUIRE_STAFF_CONFIRM: "REQUIRE_STAFF_CONFIRM — Cho đặt nhưng chờ nhân viên duyệt",
  PIN_BYPASS: "PIN_BYPASS — Nhập mã PIN bàn để bỏ qua kiểm tra GPS",
  BLOCK: "BLOCK — Chặn hoàn toàn nếu thiết bị không có GPS",
};

const TAX_PRESETS = [
  { label: "0%", value: "0" },
  { label: "8%", value: "8" },
  { label: "10%", value: "10" },
] as const;

export function AdminStoreSettingsTab({
  token,
  store,
  onUpdated,
  onSuccess,
  onAuthError,
  onForbiddenError,
}: AdminStoreSettingsTabProps) {
  const [name, setName] = useState(store.name);
  const [address, setAddress] = useState(store.address ?? "");
  const [phone, setPhone] = useState(store.phone ?? "");
  const [autoConfirmOrder, setAutoConfirmOrder] = useState(store.autoConfirmOrder);
  const [geofenceEnabled, setGeofenceEnabled] = useState(store.geofenceEnabled);
  const [latitude, setLatitude] = useState(store.latitude !== null ? String(store.latitude) : "");
  const [longitude, setLongitude] = useState(
    store.longitude !== null ? String(store.longitude) : "",
  );
  const [geofenceRadiusM, setGeofenceRadiusM] = useState(String(store.geofenceRadiusM));
  const [geofenceFallbackMode, setGeofenceFallbackMode] = useState<GeofenceFallbackMode>(
    store.geofenceFallbackMode,
  );
  const [taxPercent, setTaxPercent] = useState(() => taxBpsToPercentString(store.taxRateBps));
  const [vietqrBankCode, setVietqrBankCode] = useState(store.vietqrBankCode ?? "");
  const [vietqrAccountNo, setVietqrAccountNo] = useState(store.vietqrAccountNo ?? "");
  const [vietqrAccountName, setVietqrAccountName] = useState(store.vietqrAccountName ?? "");

  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [failedPreviewUrl, setFailedPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    setName(store.name);
    setAddress(store.address ?? "");
    setPhone(store.phone ?? "");
    setAutoConfirmOrder(store.autoConfirmOrder);
    setGeofenceEnabled(store.geofenceEnabled);
    setLatitude(store.latitude !== null ? String(store.latitude) : "");
    setLongitude(store.longitude !== null ? String(store.longitude) : "");
    setGeofenceRadiusM(String(store.geofenceRadiusM));
    setGeofenceFallbackMode(store.geofenceFallbackMode);
    setTaxPercent(taxBpsToPercentString(store.taxRateBps));
    setVietqrBankCode(store.vietqrBankCode ?? "");
    setVietqrAccountNo(store.vietqrAccountNo ?? "");
    setVietqrAccountName(store.vietqrAccountName ?? "");
  }, [store]);

  const taxPreview = useMemo(() => taxPercentToBps(taxPercent), [taxPercent]);

  const vietqrPreviewUrl = useMemo(() => {
    const info = buildVietQrInfo({
      bankCode: vietqrBankCode.trim().toUpperCase(),
      accountNo: vietqrAccountNo.trim(),
      accountName: vietqrAccountName.trim(),
    });
    return buildVietQrImageUrl(info, { amount: 10000, addInfo: "TEST" });
  }, [vietqrBankCode, vietqrAccountNo, vietqrAccountName]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);

    const trimmedName = name.trim();
    if (trimmedName.length === 0 || trimmedName.length > 150) {
      setFormError("Tên quán phải từ 1 đến 150 ký tự.");
      return;
    }

    const latParsed = parseOptionalCoordinate(latitude, "latitude");
    if (!latParsed.valid) {
      setFormError(latParsed.message);
      return;
    }
    const lngParsed = parseOptionalCoordinate(longitude, "longitude");
    if (!lngParsed.valid) {
      setFormError(lngParsed.message);
      return;
    }
    if ((latParsed.value === null) !== (lngParsed.value === null)) {
      setFormError("Vĩ độ và kinh độ phải cùng có giá trị hoặc cùng để trống.");
      return;
    }
    if (geofenceEnabled && (latParsed.value === null || lngParsed.value === null)) {
      setFormError("Không thể bật Geofencing khi quán chưa có tọa độ (latitude/longitude).");
      return;
    }

    const radiusParsed = parseIntInput(geofenceRadiusM, {
      fieldLabel: "Bán kính Geofencing (mét)",
      min: MIN_GEOFENCE_RADIUS_M,
      max: MAX_GEOFENCE_RADIUS_M,
    });
    if (!radiusParsed.valid) {
      setFormError(radiusParsed.message);
      return;
    }

    const taxParsed = taxPercentToBps(taxPercent);
    if (!taxParsed.valid) {
      setFormError(taxParsed.message);
      return;
    }

    const normalizedBank = vietqrBankCode.trim().toUpperCase();
    const normalizedAcc = vietqrAccountNo.trim();
    if ((normalizedBank.length === 0) !== (normalizedAcc.length === 0)) {
      setFormError("Mã ngân hàng và số tài khoản VietQR phải cùng có giá trị hoặc cùng để trống.");
      return;
    }
    if (normalizedBank.length > 0 && !/^[A-Z0-9]{2,20}$/.test(normalizedBank)) {
      setFormError("Mã ngân hàng VietQR chỉ gồm 2–20 ký tự chữ in hoa hoặc số (vd: MB, 970422).");
      return;
    }
    if (normalizedAcc.length > 0 && !/^[0-9A-Za-z]{4,50}$/.test(normalizedAcc)) {
      setFormError("Số tài khoản VietQR chỉ gồm 4–50 ký tự chữ hoặc số.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await updateAdminStoreSettings(token, {
        name: trimmedName,
        address: address.trim().length > 0 ? address.trim() : null,
        phone: phone.trim().length > 0 ? phone.trim() : null,
        autoConfirmOrder,
        geofenceEnabled,
        latitude: latParsed.value,
        longitude: lngParsed.value,
        geofenceRadiusM: radiusParsed.value,
        geofenceFallbackMode,
        taxRateBps: taxParsed.bps,
        vietqrBankCode: normalizedBank.length > 0 ? normalizedBank : null,
        vietqrAccountNo: normalizedAcc.length > 0 ? normalizedAcc : null,
        vietqrAccountName: vietqrAccountName.trim().length > 0 ? vietqrAccountName.trim() : null,
      });
      onUpdated(response.store);
      onSuccess("Đã lưu cấu hình quán thành công.");
    } catch (error) {
      if (error instanceof AdminApiClientError) {
        if (error.status === 401) {
          onAuthError();
          return;
        }
        if (error.status === 403) {
          onForbiddenError();
          return;
        }
        setFormError(error.message);
      } else {
        setFormError("Không thể kết nối máy chủ. Vui lòng thử lại.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-6">
      {formError ? (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
        >
          {formError}
        </div>
      ) : null}

      {/* General Store Info */}
      <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
        <h2 className="text-base font-bold text-stone-900">Thông tin quán</h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="store-name" className="text-xs font-semibold text-stone-700">
              Tên quán *
            </label>
            <input
              id="store-name"
              type="text"
              required
              maxLength={150}
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="store-slug" className="text-xs font-semibold text-stone-700">
              Slug định danh (chỉ đọc)
            </label>
            <input
              id="store-slug"
              type="text"
              readOnly
              disabled
              value={store.slug}
              className="w-full cursor-not-allowed rounded-xl border border-stone-200 bg-stone-100 px-3 py-2 font-mono text-sm text-stone-500"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="store-address" className="text-xs font-semibold text-stone-700">
              Địa chỉ
            </label>
            <input
              id="store-address"
              type="text"
              maxLength={500}
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="store-phone" className="text-xs font-semibold text-stone-700">
              Số điện thoại
            </label>
            <input
              id="store-phone"
              type="text"
              maxLength={30}
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
          </div>
        </div>
      </section>

      {/* Order Confirm & Geofencing */}
      <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
        <h2 className="text-base font-bold text-stone-900">Duyệt đơn & Geofencing</h2>

        <div className="space-y-2.5">
          <label className="flex items-start gap-2.5 text-sm text-stone-800">
            <input
              type="checkbox"
              checked={autoConfirmOrder}
              onChange={(event) => setAutoConfirmOrder(event.target.checked)}
              className="mt-0.5 h-4 w-4 accent-amber-600"
            />
            <span>
              <strong>Tự động duyệt đơn (autoConfirmOrder):</strong> Đơn khách đạt GPS sẽ tự chuyển
              sang trạng thái đã nhận (CONFIRMED) để bếp làm ngay.
            </span>
          </label>

          <label className="flex items-start gap-2.5 text-sm text-stone-800">
            <input
              type="checkbox"
              checked={geofenceEnabled}
              onChange={(event) => setGeofenceEnabled(event.target.checked)}
              className="mt-0.5 h-4 w-4 accent-amber-600"
            />
            <span>
              <strong>Bật kiểm tra bán kính quán (Geofencing):</strong> Yêu cầu thiết lập đủ vĩ độ &
              kinh độ bên dưới.
            </span>
          </label>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="space-y-1">
            <label htmlFor="store-lat" className="text-xs font-semibold text-stone-700">
              Vĩ độ (latitude, -90..90)
            </label>
            <input
              id="store-lat"
              type="text"
              inputMode="decimal"
              placeholder="10.776900"
              value={latitude}
              onChange={(event) => setLatitude(event.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="store-lng" className="text-xs font-semibold text-stone-700">
              Kinh độ (longitude, -180..180)
            </label>
            <input
              id="store-lng"
              type="text"
              inputMode="decimal"
              placeholder="106.700900"
              value={longitude}
              onChange={(event) => setLongitude(event.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="store-radius" className="text-xs font-semibold text-stone-700">
              Bán kính hợp lệ (mét, {MIN_GEOFENCE_RADIUS_M}..{MAX_GEOFENCE_RADIUS_M})
            </label>
            <input
              id="store-radius"
              type="number"
              min={MIN_GEOFENCE_RADIUS_M}
              max={MAX_GEOFENCE_RADIUS_M}
              step={1}
              value={geofenceRadiusM}
              onChange={(event) => setGeofenceRadiusM(event.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="store-fallback" className="text-xs font-semibold text-stone-700">
            Chế độ dự phòng khi khách không có GPS
          </label>
          <select
            id="store-fallback"
            value={geofenceFallbackMode}
            onChange={(event) =>
              setGeofenceFallbackMode(event.target.value as GeofenceFallbackMode)
            }
            className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600"
          >
            {GEOFENCE_FALLBACK_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {FALLBACK_MODE_LABELS[mode]}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Tax & VietQR */}
      <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
        <h2 className="text-base font-bold text-stone-900">Thuế VAT & Chuyển khoản VietQR</h2>

        <div className="space-y-2">
          <label htmlFor="store-tax-percent" className="text-xs font-semibold text-stone-700">
            Thuế suất (%)
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="store-tax-percent"
              type="text"
              inputMode="decimal"
              value={taxPercent}
              onChange={(event) => setTaxPercent(event.target.value)}
              className="w-32 rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
            {TAX_PRESETS.map((preset) => (
              <button
                key={preset.value}
                type="button"
                onClick={() => setTaxPercent(preset.value)}
                className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-amber-50 hover:border-amber-300"
              >
                {preset.label}
              </button>
            ))}
            <span className="text-xs text-stone-500">
              {taxPreview.valid
                ? `Quy đổi lưu DB: ${taxPreview.bps} basis points (bps)`
                : taxPreview.message}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-3">
          <div className="space-y-1">
            <label htmlFor="store-vietqr-bank" className="text-xs font-semibold text-stone-700">
              Mã ngân hàng / BIN (vietqr_bank_code)
            </label>
            <input
              id="store-vietqr-bank"
              type="text"
              maxLength={20}
              placeholder="MB, VCB, 970422"
              value={vietqrBankCode}
              onChange={(event) => {
                setVietqrBankCode(event.target.value);
                setFailedPreviewUrl(null);
              }}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm uppercase outline-none focus:border-amber-600"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="store-vietqr-account" className="text-xs font-semibold text-stone-700">
              Số tài khoản VietQR
            </label>
            <input
              id="store-vietqr-account"
              type="text"
              maxLength={50}
              placeholder="0123456789"
              value={vietqrAccountNo}
              onChange={(event) => {
                setVietqrAccountNo(event.target.value);
                setFailedPreviewUrl(null);
              }}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="store-vietqr-name" className="text-xs font-semibold text-stone-700">
              Tên chủ tài khoản
            </label>
            <input
              id="store-vietqr-name"
              type="text"
              maxLength={150}
              placeholder="NGUYEN VAN A"
              value={vietqrAccountName}
              onChange={(event) => {
                setVietqrAccountName(event.target.value);
                setFailedPreviewUrl(null);
              }}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
          </div>
        </div>

        {vietqrPreviewUrl ? (
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-stone-200 bg-stone-50 p-3">
            {failedPreviewUrl !== vietqrPreviewUrl ? (
              <img
                src={vietqrPreviewUrl}
                alt="Xem trước VietQR mẫu"
                onError={() => setFailedPreviewUrl(vietqrPreviewUrl)}
                className="h-32 w-32 rounded-lg border border-stone-200 bg-white object-contain"
              />
            ) : (
              <div className="flex h-32 w-32 items-center justify-center rounded-lg border border-stone-200 bg-white p-2 text-center text-xs text-stone-500">
                Không tải được ảnh VietQR mẫu (kiểm tra mã ngân hàng hoặc kết nối mạng)
              </div>
            )}
            <div className="text-xs text-stone-600">
              <p className="font-semibold text-stone-800">Xem trước VietQR mẫu (10.000đ · TEST)</p>
              <p className="mt-1">
                Ngân hàng: <strong>{vietqrBankCode.trim().toUpperCase()}</strong> · STK:{" "}
                <strong>{vietqrAccountNo.trim()}</strong>
              </p>
              {vietqrAccountName.trim() ? <p>Chủ TK: {vietqrAccountName.trim()}</p> : null}
            </div>
          </div>
        ) : null}
      </section>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={submitting}
          className="rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
        >
          {submitting ? "Đang lưu cấu hình..." : "Lưu cấu hình quán"}
        </button>
      </div>
    </form>
  );
}
