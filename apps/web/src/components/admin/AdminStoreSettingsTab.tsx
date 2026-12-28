/**
 * Responsibility:
 *   Top-level container for the Admin "Store Settings" tab (`PATCH /api/admin/store-settings`).
 *   Owns draft form state, client-side validation orchestration, submission lifecycle, and
 *   parent-to-child UI signals across all three settings cards.
 *
 * Data / Control Flow:
 *   1. `AdminPage` passes the latest server `store` snapshot down as a prop.
 *   2. User edits profile fields, interacts with the geofencing map/radius/manual inputs, or
 *      adjusts VAT/VietQR settings -> updates local draft `form` state (nothing is saved yet).
 *   3. On form submit -> `validateAndBuildStoreSettingsPayload(form)` validates all cross-field
 *      rules (lat/lng pair, geofence radius, tax bps, VietQR pair) -> if valid, sends `PATCH`
 *      and propagates the server-returned `store` back to `AdminPage` via `onUpdated`.
 *
 * Key Invariants / Edge Cases:
 *   - `store.slug` is strictly read-only and never submitted in the PATCH payload.
 *   - Coordinate updates from the map (`patchCoordinates`) mutate latitude & longitude atomically
 *     and never overwrite the human-readable `form.address` field.
 *   - If submit validation fails specifically on coordinates while the manual panel is collapsed,
 *     `manualExpandSignal` is incremented to auto-open the panel so the admin sees the invalid fields.
 */
import type { AdminStoreSettingsInfo } from "@ordering-at-table/shared";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { AdminApiClientError, updateAdminStoreSettings } from "../../lib/adminApi.js";
import { AdminStoreGeofenceSection } from "./AdminStoreGeofenceSection.js";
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

/**
 * Coordinates the editable store settings form across three dedicated UI sections:
 *   1. Store profile (name, read-only slug, address, phone)
 *   2. Order auto-confirmation & interactive geofencing (`AdminStoreGeofenceSection`)
 *   3. VAT tax rate & VietQR bank transfer configuration (`AdminStoreTaxVietQrSection`)
 */
export function AdminStoreSettingsTab({
  token,
  store,
  onUpdated,
  onSuccess,
  onAuthError,
  onForbiddenError,
}: AdminStoreSettingsTabProps) {
  // Local editable draft initialized from the latest server snapshot; changes stay local until submit.
  const [form, setForm] = useState<StoreSettingsFormState>(() =>
    createStoreSettingsFormState(store),
  );
  // Top-level form error banner for both client-side validation failures and API 4xx/network errors.
  const [formError, setFormError] = useState<string | null>(null);
  // Monotonic counter signal sent to AdminStoreGeofenceSection to force-expand the collapsible
  // manual coordinate panel when submit validation fails on lat/lng fields.
  const [manualExpandSignal, setManualExpandSignal] = useState(0);
  // Disables the submit button during an in-flight PATCH request to prevent duplicate submissions.
  const [submitting, setSubmitting] = useState(false);

  // Re-initialize local draft whenever AdminPage fetches a fresh `store` snapshot (e.g., manual
  // refresh button or after a successful save returns normalized server values).
  useEffect(() => {
    setForm(createStoreSettingsFormState(store));
  }, [store]);

  /** Updates a single form field by key while keeping sibling fields untouched. */
  const patchForm = useCallback(
    <K extends keyof StoreSettingsFormState>(key: K, value: StoreSettingsFormState[K]) => {
      setForm((prev) => ({ ...prev, [key]: value }));
    },
    [],
  );

  /**
   * Atomically updates both coordinate draft strings in one state transition.
   * Used by map click/drag and the "Clear Coordinates" action; intentionally never alters `address`.
   */
  const patchCoordinates = useCallback((latitude: string, longitude: string) => {
    setForm((prev) => ({ ...prev, latitude, longitude }));
  }, []);

  /**
   * Executes the full save pipeline for store settings:
   *   Step 1: Run pure client-side validation & build the normalized PATCH payload.
   *   Step 2: If coordinate validation failed, signal the geofence section to expand manual inputs.
   *   Step 3: Persist via PATCH /api/admin/store-settings and sync the authoritative server snapshot.
   *   Step 4: Route 401/403 auth errors to AdminPage guards; surface all other errors inline.
   */
  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);

    // Step 1: Validate all cross-field invariants (lat/lng pair, geofence toggle, tax bps, VietQR pair).
    const validated = validateAndBuildStoreSettingsPayload(form);
    if (!validated.ok) {
      setFormError(validated.error);
      // Step 2: Reveal the collapsible manual coordinate panel if the error is about coordinates,
      // so the admin immediately sees which input is incomplete or out of range.
      if (validated.errorField === "coordinates") {
        setManualExpandSignal((prev) => prev + 1);
      }
      return;
    }

    // Step 3: Submit the validated payload to the backend and sync AdminPage state on success.
    setSubmitting(true);
    try {
      const response = await updateAdminStoreSettings(token, validated.payload);
      onUpdated(response.store);
      onSuccess("Đã lưu cấu hình quán thành công.");
    } catch (error) {
      // Step 4: Distinguish expired session (401) & non-admin role (403) from form/network errors.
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

      <AdminStoreGeofenceSection
        form={form}
        onPatch={patchForm}
        onPatchCoordinates={patchCoordinates}
        manualExpandSignal={manualExpandSignal}
      />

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
