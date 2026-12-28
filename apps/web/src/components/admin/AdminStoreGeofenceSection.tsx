/**
 * Responsibility:
 *   Renders the "Order Auto-Confirm & Geofencing" card inside `AdminStoreSettingsTab`, acting
 *   as the single coordinator between the lazy-loaded Leaflet map, radius presets/slider/input,
 *   collapsible manual lat/lng fields, and fallback-mode selector.
 *
 * Data / Control Flow (2-Way Sync without Loops):
 *   - Form state (`form.latitude`, `form.longitude`, `form.geofenceRadiusM`) is the single source
 *     of truth owned by `AdminStoreSettingsTab`.
 *   - Downward flow: Raw string fields -> pure parsers (`parseCoordinatePair`,
 *     `parseRadiusPreviewMeters`) -> validated props passed into `AdminGeofenceMapPicker`.
 *   - Upward flow: Map click/drag -> `handleSelectCoordinate` formats to 6 decimals -> calls
 *     `onPatchCoordinates` -> updates parent draft -> re-renders badge, manual inputs, and map.
 *
 * Key Invariants / Edge Cases:
 *   - Leaflet is loaded via `React.lazy` + `MapChunkErrorBoundary` so guest/staff bundles never
 *     download map assets, and offline/chunk failures degrade cleanly to manual coordinate entry.
 *   - `previewRadiusMeters` (always clamped 20..5000m for safe Leaflet rendering) is deliberately
 *     separate from `exactRadiusMeters` (null when invalid or non-integer) so preset chips only
 *     highlight on exact matches and user-typed custom values (e.g., 135m) are never overwritten.
 */
import {
  GEOFENCE_FALLBACK_MODES,
  type GeoPoint,
  type GeofenceFallbackMode,
  MAX_GEOFENCE_RADIUS_M,
  MIN_GEOFENCE_RADIUS_M,
} from "@ordering-at-table/shared";
import {
  Component,
  type ReactNode,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  GEOFENCE_RADIUS_PRESETS,
  GEOFENCE_RADIUS_SLIDER_STOPS,
  formatCoordinatePair,
  formatCoordinateValue,
  parseCoordinatePair,
  parseExactRadiusMeters,
  parseRadiusPreviewMeters,
  radiusToSliderIndex,
  sliderIndexToRadius,
} from "../../lib/geofenceMap.js";
import type { StoreSettingsFormState } from "./adminStoreSettingsForm.js";

const AdminGeofenceMapPicker = lazy(() =>
  import("./AdminGeofenceMapPicker.js").then((module) => ({
    default: module.AdminGeofenceMapPicker,
  })),
);

const FALLBACK_MODE_LABELS: Record<GeofenceFallbackMode, string> = {
  REQUIRE_STAFF_CONFIRM: "REQUIRE_STAFF_CONFIRM — Cho đặt nhưng chờ nhân viên duyệt",
  PIN_BYPASS: "PIN_BYPASS — Nhập mã PIN bàn để bỏ qua kiểm tra GPS",
  BLOCK: "BLOCK — Chặn hoàn toàn nếu thiết bị không có GPS",
};

const MANUAL_COORDS_PANEL_ID = "store-manual-coordinates";
const MANUAL_COORDS_HINT_ID = "store-coords-hint";

export interface AdminStoreGeofenceSectionProps {
  form: StoreSettingsFormState;
  onPatch: <K extends keyof StoreSettingsFormState>(
    key: K,
    value: StoreSettingsFormState[K],
  ) => void;
  /** Atomically updates latitude and longitude form strings without touching address or submitting. */
  onPatchCoordinates: (latitude: string, longitude: string) => void;
  /** Incrementing signal from form submit validation to auto-expand manual coordinate inputs. */
  manualExpandSignal: number;
}

/**
 * Fixed-height placeholder rendered while the lazy Leaflet map chunk downloads (prevents CLS).
 */
function MapLoadingSkeleton() {
  return (
    <output className="flex h-72 w-full flex-col items-center justify-center gap-2 rounded-xl border border-stone-200 bg-stone-100 text-stone-500 sm:h-80">
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-amber-200 border-t-amber-600" />
      <p className="text-xs font-medium">Đang tải bản đồ OpenStreetMap...</p>
    </output>
  );
}

interface MapChunkErrorBoundaryProps {
  onChunkError: () => void;
  children: ReactNode;
}

interface MapChunkErrorBoundaryState {
  hasError: boolean;
}

/**
 * Isolates lazy-chunk load failures (offline / stale deploy) so `/admin` stays usable
 * with manual coordinate entry instead of crashing the entire page.
 */
class MapChunkErrorBoundary extends Component<
  MapChunkErrorBoundaryProps,
  MapChunkErrorBoundaryState
> {
  override state: MapChunkErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): MapChunkErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(): void {
    this.props.onChunkError();
  }

  override render() {
    if (this.state.hasError) {
      return (
        <output
          aria-live="polite"
          className="flex h-72 w-full flex-col items-center justify-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-5 text-center text-xs text-amber-900 sm:h-80"
        >
          <p className="font-semibold">Không thể tải bản đồ OpenStreetMap.</p>
          <p>
            Vui lòng kiểm tra kết nối mạng hoặc tải lại trang. Bạn vẫn có thể nhập tọa độ trong mục{" "}
            <strong>Chỉnh tọa độ thủ công</strong> bên dưới và lưu bình thường.
          </p>
        </output>
      );
    }
    return this.props.children;
  }
}

/**
 * Renders the "Order Auto-Confirm & Geofencing" settings card and coordinates all interactive
 * location controls (map picker, radius presets/slider/input, manual fallback inputs, and GPS fallback).
 */
export function AdminStoreGeofenceSection({
  form,
  onPatch,
  onPatchCoordinates,
  manualExpandSignal,
}: AdminStoreGeofenceSectionProps) {
  // Controls visibility of the collapsible manual lat/lng inputs (collapsed by default to reduce clutter;
  // auto-opened on coordinate submit error, tile load failure, or lazy chunk load failure).
  const [manualOpen, setManualOpen] = useState(false);
  // Monotonic counter incremented when Admin clicks "Recenter coverage" to trigger map.fitBounds().
  const [recenterTrigger, setRecenterTrigger] = useState(0);
  // Tracks whether OpenStreetMap tile requests are currently failing so a non-blocking banner appears.
  const [tileError, setTileError] = useState(false);

  // Step 1: Listen for parent submit-validation signals and auto-expand manual inputs on lat/lng errors.
  useEffect(() => {
    if (manualExpandSignal > 0) {
      setManualOpen(true);
    }
  }, [manualExpandSignal]);

  // Derived coordinate state ("empty" | "valid" | "incomplete" | "invalid") shared by the status
  // badge, the map pin, and inline validation hints inside the manual coordinate panel.
  const coordState = useMemo(
    () => parseCoordinatePair(form.latitude, form.longitude),
    [form.latitude, form.longitude],
  );

  // Clamped safe radius (20..5000m) for Leaflet circle & slider display so transient/invalid typing
  // (e.g., clearing the number box) never crashes Leaflet with NaN or a zero radius.
  const previewRadiusMeters = useMemo(
    () => parseRadiusPreviewMeters(form.geofenceRadiusM),
    [form.geofenceRadiusM],
  );

  // Strict integer radius (or null if out-of-range/incomplete) used ONLY to highlight active preset
  // buttons (50m/100m/200m/500m) without falsely highlighting when the user types e.g. "105".
  const exactRadiusMeters = useMemo(
    () => parseExactRadiusMeters(form.geofenceRadiusM),
    [form.geofenceRadiusM],
  );

  // Nearest index on the piecewise non-linear slider (fine 10m steps near 20..200m, wider steps up to 5000m).
  const sliderIndex = useMemo(
    () => radiusToSliderIndex(previewRadiusMeters),
    [previewRadiusMeters],
  );

  // Enables the "Clear coordinates" button even when only one half of the lat/lng pair is filled.
  const hasAnyCoordinateInput = form.latitude.trim().length > 0 || form.longitude.trim().length > 0;

  /** Converts a normalized map click/drag coordinate into fixed 6-decimal form strings. */
  const handleSelectCoordinate = useCallback(
    (coordinate: GeoPoint) => {
      onPatchCoordinates(
        formatCoordinateValue(coordinate.latitude),
        formatCoordinateValue(coordinate.longitude),
      );
    },
    [onPatchCoordinates],
  );

  /** Updates tile failure banner state and auto-reveals manual inputs when OSM tiles fail to load. */
  const handleTileErrorChange = useCallback((hasError: boolean) => {
    setTileError(hasError);
    if (hasError) {
      // Surface manual fallback inputs immediately so admin is never blocked by offline/firewall tiles.
      setManualOpen(true);
    }
  }, []);

  /** Auto-reveals manual coordinate inputs when the lazy Leaflet chunk itself fails to download. */
  const handleMapChunkError = useCallback(() => {
    setManualOpen(true);
  }, []);

  /** Clears both latitude and longitude draft fields atomically (removes pin & circle on map). */
  const handleClearCoordinates = () => {
    onPatchCoordinates("", "");
  };

  return (
    <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
      <h2 className="text-base font-bold text-stone-900">Duyệt đơn & Geofencing</h2>

      {/* Section 1: Auto-confirm & geofence master toggles */}

      <div className="space-y-2.5">
        <label className="flex items-start gap-2.5 text-sm text-stone-800">
          <input
            type="checkbox"
            checked={form.autoConfirmOrder}
            onChange={(event) => onPatch("autoConfirmOrder", event.target.checked)}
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
            onChange={(event) => onPatch("geofenceEnabled", event.target.checked)}
            className="mt-0.5 h-4 w-4 accent-amber-600"
          />
          <span>
            <strong>Bật kiểm tra bán kính quán (Geofencing):</strong> Yêu cầu thiết lập đủ vĩ độ &
            kinh độ bên dưới.
          </span>
        </label>
      </div>

      {/* Location status summary & quick actions bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5">
        <div className="min-w-0 text-xs">
          {coordState.status === "valid" ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-stone-700">Tọa độ đã ghim:</span>
              <span className="rounded-md bg-amber-100 px-2 py-0.5 font-mono font-semibold text-amber-900">
                {formatCoordinatePair(coordState.point)}
              </span>
            </div>
          ) : coordState.status === "empty" ? (
            <p className="text-stone-600">
              Chưa chọn vị trí trên bản đồ — nhấn trực tiếp lên bản đồ để ghim vị trí quán.
            </p>
          ) : (
            <p className="font-medium text-rose-700">{coordState.error}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={coordState.point === null}
            onClick={() => setRecenterTrigger((prev) => prev + 1)}
            className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 transition hover:border-amber-300 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Căn giữa vùng phủ
          </button>

          <button
            type="button"
            aria-expanded={manualOpen}
            aria-controls={MANUAL_COORDS_PANEL_ID}
            onClick={() => setManualOpen((prev) => !prev)}
            className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 transition hover:border-amber-300 hover:bg-amber-50"
          >
            Chỉnh tọa độ thủ công
          </button>

          <button
            type="button"
            disabled={!hasAnyCoordinateInput}
            onClick={handleClearCoordinates}
            className="rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Xóa tọa độ
          </button>
        </div>
      </div>

      {tileError ? (
        <output
          aria-live="polite"
          className="block rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
        >
          Không thể tải nền bản đồ OpenStreetMap (kiểm tra kết nối mạng hoặc tường lửa). Bạn vẫn có
          thể nhập tọa độ ở mục <strong>Chỉnh tọa độ thủ công</strong> bên dưới và lưu bình thường.
        </output>
      ) : null}

      {/* Interactive lazy-loaded Leaflet map */}
      <div className="space-y-1.5">
        <MapChunkErrorBoundary onChunkError={handleMapChunkError}>
          <Suspense fallback={<MapLoadingSkeleton />}>
            <AdminGeofenceMapPicker
              point={coordState.point}
              radiusMeters={previewRadiusMeters}
              geofenceEnabled={form.geofenceEnabled}
              recenterTrigger={recenterTrigger}
              onSelectCoordinate={handleSelectCoordinate}
              onTileErrorChange={handleTileErrorChange}
            />
          </Suspense>
        </MapChunkErrorBoundary>
        <p className="text-xs text-stone-500">
          Nhấn trực tiếp lên bản đồ để đặt ghim hoặc kéo-thả ghim để tinh chỉnh vị trí quán (không
          thay đổi ô Địa chỉ; chỉ lưu khi bấm <strong>Lưu cấu hình quán</strong>).
        </p>
      </div>

      {/* Radius controls: presets + piecewise slider + numeric input */}
      <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="store-radius" className="text-xs font-semibold text-stone-700">
            Bán kính hợp lệ (mét, {MIN_GEOFENCE_RADIUS_M}..{MAX_GEOFENCE_RADIUS_M})
          </label>
          <span className="text-xs font-semibold text-amber-800">
            Vòng phủ hiện tại: {previewRadiusMeters.toLocaleString("vi-VN")}m
          </span>
        </div>

        {!form.geofenceEnabled ? (
          <p className="text-xs font-medium text-stone-600">
            Geofencing đang tắt — vòng tròn nét đứt chỉ mang tính tham khảo.
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          {GEOFENCE_RADIUS_PRESETS.map((preset) => {
            const isSelected = exactRadiusMeters === preset;
            return (
              <button
                key={preset}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onPatch("geofenceRadiusM", String(preset))}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  isSelected
                    ? "border-amber-600 bg-amber-600 text-white"
                    : "border-stone-200 bg-white text-stone-700 hover:border-amber-300 hover:bg-amber-50"
                }`}
              >
                {preset}m
              </button>
            );
          })}

          <div className="ml-auto flex items-center gap-1.5">
            <input
              id="store-radius"
              type="number"
              min={MIN_GEOFENCE_RADIUS_M}
              max={MAX_GEOFENCE_RADIUS_M}
              step={1}
              value={form.geofenceRadiusM}
              onChange={(event) => onPatch("geofenceRadiusM", event.target.value)}
              className="w-28 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-amber-600"
            />
            <span className="text-xs font-medium text-stone-500">m</span>
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="store-radius-slider" className="sr-only">
            Thanh trượt bán kính Geofencing (mét)
          </label>
          <input
            id="store-radius-slider"
            type="range"
            min={0}
            max={GEOFENCE_RADIUS_SLIDER_STOPS.length - 1}
            step={1}
            value={sliderIndex}
            aria-valuetext={`${previewRadiusMeters} mét`}
            onChange={(event) =>
              onPatch("geofenceRadiusM", String(sliderIndexToRadius(Number(event.target.value))))
            }
            className="h-2 w-full cursor-pointer accent-amber-600"
          />
          <div className="flex justify-between text-[11px] text-stone-500">
            <span>20m</span>
            <span>200m</span>
            <span>1.000m</span>
            <span>5.000m</span>
          </div>
        </div>
      </div>

      {/* Collapsible manual coordinate entry synced 2-way with the map */}
      {manualOpen ? (
        <div
          id={MANUAL_COORDS_PANEL_ID}
          className="space-y-3 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
                aria-invalid={coordState.latInvalid ? true : undefined}
                aria-describedby={coordState.latInvalid ? MANUAL_COORDS_HINT_ID : undefined}
                onChange={(event) => onPatch("latitude", event.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600"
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
                aria-invalid={coordState.lngInvalid ? true : undefined}
                aria-describedby={coordState.lngInvalid ? MANUAL_COORDS_HINT_ID : undefined}
                onChange={(event) => onPatch("longitude", event.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600"
              />
            </div>
          </div>

          {coordState.error ? (
            <p id={MANUAL_COORDS_HINT_ID} className="text-xs font-medium text-rose-700">
              {coordState.error}
            </p>
          ) : (
            <p className="text-xs text-stone-500">
              Hỗ trợ dấu chấm hoặc dấu phẩy thập phân (vd: 10.776889). Khi nhập đủ cặp hợp lệ, ghim
              trên bản đồ sẽ tự cập nhật.
            </p>
          )}
        </div>
      ) : null}

      <div className="space-y-1">
        <label htmlFor="store-fallback" className="text-xs font-semibold text-stone-700">
          Chế độ dự phòng khi khách không có GPS
        </label>
        <select
          id="store-fallback"
          value={form.geofenceFallbackMode}
          onChange={(event) =>
            onPatch("geofenceFallbackMode", event.target.value as GeofenceFallbackMode)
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
  );
}
