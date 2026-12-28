import {
  type AdminStoreSettingsInfo,
  GEOFENCE_FALLBACK_MODES,
  type GeofenceFallbackMode,
  MAX_GEOFENCE_RADIUS_M,
  MIN_GEOFENCE_RADIUS_M,
} from "@ordering-at-table/shared";
import { type FormEvent, useEffect, useState } from "react";
import { AdminApiClientError, updateAdminStoreSettings } from "../../lib/adminApi.js";
import { AdminStoreTaxVietQrSection } from "./AdminStoreTaxVietQrSection.js";
import {
  type StoreSettingsFormState,
  createStoreSettingsFormState,
  validateAndBuildStoreSettingsPayload,
} from "./adminStoreSettingsForm.js";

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

export function AdminStoreSettingsTab({
  token,
  store,
  onUpdated,
  onSuccess,
  onAuthError,
  onForbiddenError,
}: AdminStoreSettingsTabProps) {
  const [form, setForm] = useState<StoreSettingsFormState>(() =>
    createStoreSettingsFormState(store),
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setForm(createStoreSettingsFormState(store));
  }, [store]);

  const patchForm = <K extends keyof StoreSettingsFormState>(
    key: K,
    value: StoreSettingsFormState[K],
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);

    const validated = validateAndBuildStoreSettingsPayload(form);
    if (!validated.ok) {
      setFormError(validated.error);
      return;
    }

    setSubmitting(true);
    try {
      const response = await updateAdminStoreSettings(token, validated.payload);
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
              value={form.name}
              onChange={(event) => patchForm("name", event.target.value)}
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
              value={form.address}
              onChange={(event) => patchForm("address", event.target.value)}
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
              value={form.phone}
              onChange={(event) => patchForm("phone", event.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
          </div>
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
        <h2 className="text-base font-bold text-stone-900">Duyệt đơn & Geofencing</h2>

        <div className="space-y-2.5">
          <label className="flex items-start gap-2.5 text-sm text-stone-800">
            <input
              type="checkbox"
              checked={form.autoConfirmOrder}
              onChange={(event) => patchForm("autoConfirmOrder", event.target.checked)}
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
              checked={form.geofenceEnabled}
              onChange={(event) => patchForm("geofenceEnabled", event.target.checked)}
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
              value={form.latitude}
              onChange={(event) => patchForm("latitude", event.target.value)}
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
              value={form.longitude}
              onChange={(event) => patchForm("longitude", event.target.value)}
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
              value={form.geofenceRadiusM}
              onChange={(event) => patchForm("geofenceRadiusM", event.target.value)}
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
            value={form.geofenceFallbackMode}
            onChange={(event) =>
              patchForm("geofenceFallbackMode", event.target.value as GeofenceFallbackMode)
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

      <AdminStoreTaxVietQrSection form={form} onPatch={patchForm} />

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
