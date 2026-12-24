import {
  CALL_STAFF_NOTE_MAX_LENGTH,
  GUEST_POLL_INTERVAL_MS,
  type GuestGeofenceResult,
  type GuestMenuCategory,
  type GuestMenuResponse,
  type GuestServiceRequestInfo,
  type GuestTableSessionInfo,
} from "@ordering-at-table/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiClientError, fetchGuestMenu, openTableSession, requestCallStaff } from "../lib/api.js";
import { formatVnd } from "../lib/currency.js";
import { getBrowserCoordinates } from "../lib/geolocation.js";
import {
  appendQuickStaffNote,
  findMenuItemById,
  formatPriceDelta,
  formatRequestTime,
  getGeofenceStatusBadge,
  getModifierRuleLabel,
} from "../lib/guestView.js";

interface GuestTablePageProps {
  qrToken: string;
}

interface BlockedState {
  code: ApiClientError["code"];
  message: string;
  details?: Record<string, unknown>;
}

const QUICK_STAFF_NOTES = [
  "Xin thêm khăn giấy",
  "Xin thêm bát / đũa",
  "Cần hỗ trợ gọi món",
  "Xin thêm đá / nước lọc",
] as const;

export function GuestTablePage({ qrToken }: GuestTablePageProps) {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [blocked, setBlocked] = useState<BlockedState | null>(null);
  const [pinInput, setPinInput] = useState("");

  const [menuData, setMenuData] = useState<GuestMenuResponse | null>(null);
  const [session, setSession] = useState<GuestTableSessionInfo | null>(null);
  const [geofence, setGeofence] = useState<GuestGeofenceResult | null>(null);
  const [activeCallStaff, setActiveCallStaff] = useState<GuestServiceRequestInfo | null>(null);

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("ALL");
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  const [callModalOpen, setCallModalOpen] = useState(false);
  const [callNote, setCallNote] = useState("");
  const [callError, setCallError] = useState<string | null>(null);
  const [callingStaff, setCallingStaff] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    tone: "success" | "info" | "error";
    text: string;
  } | null>(null);

  const initializeTable = useCallback(
    async (sessionPin?: string) => {
      setLoading(true);
      setBlocked(null);

      try {
        const coords = await getBrowserCoordinates();
        const sessionResponse = await openTableSession(qrToken, {
          ...(coords
            ? {
                latitude: coords.latitude,
                longitude: coords.longitude,
                accuracyMeters: coords.accuracyMeters ?? null,
              }
            : {}),
          ...(sessionPin ? { sessionPin } : {}),
        });

        const menuResponse = await fetchGuestMenu(qrToken);
        setMenuData(menuResponse);
        setSession(menuResponse.session ?? sessionResponse.session);
        setGeofence(sessionResponse.geofence);
        setActiveCallStaff(
          menuResponse.activeCallStaffRequest ?? sessionResponse.activeCallStaffRequest,
        );
      } catch (error) {
        if (error instanceof ApiClientError) {
          setBlocked({
            code: error.code,
            message: error.message,
            details: error.details,
          });
        } else {
          setBlocked({
            code: "INTERNAL_ERROR",
            message: "Không thể kết nối máy chủ. Vui lòng thử lại.",
          });
        }
      } finally {
        setLoading(false);
      }
    },
    [qrToken],
  );

  const refreshMenuState = useCallback(
    async (manual = false) => {
      if (manual) {
        setRefreshing(true);
      }
      try {
        const updated = await fetchGuestMenu(qrToken);
        setMenuData(updated);
        setSession(updated.session);
        setActiveCallStaff(updated.activeCallStaffRequest);
      } catch (error) {
        if (manual) {
          const message =
            error instanceof ApiClientError
              ? error.message
              : "Không thể làm mới thực đơn. Vui lòng thử lại.";
          setFeedbackBanner({ tone: "error", text: message });
        }
      } finally {
        if (manual) {
          setRefreshing(false);
        }
      }
    },
    [qrToken],
  );

  useEffect(() => {
    void initializeTable();
  }, [initializeTable]);

  useEffect(() => {
    if (!menuData) {
      return;
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshMenuState(false);
      }
    }, GUEST_POLL_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [menuData, refreshMenuState]);

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedItemId(null);
        setCallModalOpen(false);
        setCallError(null);
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, []);

  const selectedItem = useMemo(
    () => findMenuItemById(menuData?.categories ?? [], selectedItemId),
    [menuData, selectedItemId],
  );

  const geofenceBadge = useMemo(() => getGeofenceStatusBadge(geofence), [geofence]);

  const visibleCategories: GuestMenuCategory[] = useMemo(() => {
    if (!menuData) {
      return [];
    }
    if (selectedCategoryId === "ALL") {
      return menuData.categories;
    }
    return menuData.categories.filter((category) => category.id === selectedCategoryId);
  }, [menuData, selectedCategoryId]);

  const handleSubmitCallStaff = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!session) {
      setCallModalOpen(false);
      setCallError(null);
      setFeedbackBanner({
        tone: "error",
        text: "Phiên bàn hiện không còn hoạt động. Vui lòng mở lại phiên bàn.",
      });
      return;
    }

    if (callNote.length > CALL_STAFF_NOTE_MAX_LENGTH) {
      setCallError(`Ghi chú không được vượt quá ${CALL_STAFF_NOTE_MAX_LENGTH} ký tự.`);
      return;
    }

    setCallingStaff(true);
    setCallError(null);
    setFeedbackBanner(null);

    try {
      const coords = await getBrowserCoordinates(3500);
      const response = await requestCallStaff(session.id, {
        ...(callNote.trim() ? { note: callNote.trim() } : {}),
        ...(coords
          ? {
              latitude: coords.latitude,
              longitude: coords.longitude,
              accuracyMeters: coords.accuracyMeters ?? null,
            }
          : {}),
        ...(pinInput.trim() ? { sessionPin: pinInput.trim() } : {}),
      });

      setActiveCallStaff(response.request);
      setGeofence(response.geofence);
      setCallModalOpen(false);
      setCallError(null);
      setCallNote("");
      setFeedbackBanner({
        tone: response.alreadyOpen ? "info" : "success",
        text: response.alreadyOpen
          ? "Bàn đã có yêu cầu gọi nhân viên đang chờ xử lý."
          : "Đã gửi yêu cầu gọi nhân viên. Nhân viên sẽ ra hỗ trợ bạn ngay!",
      });
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.code === "SESSION_CLOSED" || error.code === "SESSION_NOT_FOUND") {
          setSession(null);
          setActiveCallStaff(null);
          setCallModalOpen(false);
          setCallError(null);
          setFeedbackBanner({ tone: "error", text: error.message });
        } else {
          setCallError(error.message);
        }
      } else {
        setCallError("Không thể gửi yêu cầu gọi nhân viên. Vui lòng thử lại.");
      }
    } finally {
      setCallingStaff(false);
    }
  };

  if (loading) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center gap-3 px-6 text-center">
        <div className="h-9 w-9 animate-spin rounded-full border-4 border-stone-200 border-t-amber-600" />
        <p className="text-sm font-medium text-stone-700">Đang mở phiên bàn và tải thực đơn...</p>
        <p className="text-xs text-stone-500">
          Vui lòng chờ giây lát (đang kiểm tra vị trí tại quán)
        </p>
      </main>
    );
  }

  if (blocked) {
    const distance =
      typeof blocked.details?.distanceMeters === "number" ? blocked.details.distanceMeters : null;
    const allowedRadius =
      typeof blocked.details?.allowedRadiusM === "number" ? blocked.details.allowedRadiusM : null;

    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-4 px-6 py-10">
        <div className="rounded-2xl border border-rose-200 bg-white p-6 shadow-xs">
          <span className="inline-block rounded-full bg-rose-100 px-3 py-1 text-xs font-semibold text-rose-700">
            {blocked.code}
          </span>
          <h1 className="mt-3 text-xl font-bold text-stone-900">Không thể mở phiên bàn</h1>
          <p className="mt-2 text-sm leading-relaxed text-stone-600">{blocked.message}</p>

          {distance !== null && allowedRadius !== null && (
            <p className="mt-2 text-xs text-stone-500">
              Khoảng cách hiện tại: ~{distance}m (bán kính cho phép: {allowedRadius}m).
            </p>
          )}

          {blocked.code === "GEOFENCE_PIN_REQUIRED" ? (
            <form
              className="mt-4 flex flex-col gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                void initializeTable(pinInput.trim());
              }}
            >
              <input
                type="text"
                inputMode="numeric"
                maxLength={10}
                value={pinInput}
                onChange={(event) => setPinInput(event.target.value)}
                placeholder="Nhập mã PIN bàn"
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-amber-600"
              />
              <button
                type="submit"
                className="rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-700"
              >
                Xác nhận mã PIN
              </button>
            </form>
          ) : (
            <div className="mt-5 flex flex-wrap gap-2">
              {blocked.code !== "TABLE_NOT_FOUND" && (
                <button
                  type="button"
                  onClick={() => void initializeTable()}
                  className="rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-700"
                >
                  Thử lại
                </button>
              )}
              <a
                href="/"
                className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-100"
              >
                Về trang chủ
              </a>
            </div>
          )}
        </div>
      </main>
    );
  }

  if (!menuData) {
    return null;
  }

  return (
    <div className="min-h-screen bg-stone-50 pb-28">
      {/* Header */}
      <header className="border-b border-stone-200 bg-white px-4 py-4">
        <div className="mx-auto max-w-2xl">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-amber-700">
                {menuData.store.name}
              </p>
              <h1 className="mt-0.5 text-xl font-bold text-stone-900">
                {menuData.table.name}
                {menuData.area ? ` · ${menuData.area.name}` : ""}
              </h1>
              {menuData.store.address && (
                <p className="mt-0.5 text-xs text-stone-500">{menuData.store.address}</p>
              )}
            </div>

            <button
              type="button"
              onClick={() => void refreshMenuState(true)}
              disabled={refreshing}
              className="shrink-0 rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-60"
            >
              {refreshing ? "Đang tải..." : "Làm mới"}
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            {session ? (
              <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-medium text-emerald-800">
                Phiên bàn: {session.sessionCode}
              </span>
            ) : (
              <span className="rounded-full bg-rose-100 px-2.5 py-1 font-medium text-rose-700">
                Phiên bàn đã đóng
              </span>
            )}

            <span className="rounded-full bg-stone-100 px-2.5 py-1 text-stone-600">
              {menuData.table.capacity} chỗ ngồi
            </span>

            {geofenceBadge && (
              <span className="rounded-full bg-amber-100 px-2.5 py-1 font-medium text-amber-800">
                {geofenceBadge}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Session closed notice */}
      {!session && (
        <div className="mx-auto mt-4 max-w-2xl px-4">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            <span>Phiên bàn hiện tại đã kết thúc. Bạn có thể mở phiên mới để tiếp tục.</span>
            <button
              type="button"
              onClick={() => void initializeTable()}
              className="shrink-0 rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700"
            >
              Mở phiên mới
            </button>
          </div>
        </div>
      )}

      {/* Feedback banner */}
      {feedbackBanner && (
        <div className="mx-auto mt-4 max-w-2xl px-4">
          <output
            className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
              feedbackBanner.tone === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : feedbackBanner.tone === "info"
                  ? "border-amber-200 bg-amber-50 text-amber-900"
                  : "border-rose-200 bg-rose-50 text-rose-900"
            }`}
          >
            <span>{feedbackBanner.text}</span>
            <button
              type="button"
              onClick={() => setFeedbackBanner(null)}
              className="text-current opacity-70 hover:opacity-100"
              aria-label="Đóng thông báo"
            >
              ✕
            </button>
          </output>
        </div>
      )}

      {/* Sticky Category Tabs */}
      <nav
        aria-label="Danh mục thực đơn"
        className="sticky top-0 z-10 border-b border-stone-200 bg-stone-50/95 px-4 py-3 backdrop-blur-xs"
      >
        <div className="mx-auto flex max-w-2xl gap-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setSelectedCategoryId("ALL")}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              selectedCategoryId === "ALL"
                ? "bg-stone-900 text-white"
                : "border border-stone-200 bg-white text-stone-700 hover:bg-stone-100"
            }`}
          >
            Tất cả
          </button>
          {menuData.categories.map((category) => (
            <button
              key={category.id}
              type="button"
              onClick={() => setSelectedCategoryId(category.id)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                selectedCategoryId === category.id
                  ? "bg-stone-900 text-white"
                  : "border border-stone-200 bg-white text-stone-700 hover:bg-stone-100"
              }`}
            >
              {category.name}
            </button>
          ))}
        </div>
      </nav>

      {/* Menu Content */}
      <main className="mx-auto max-w-2xl space-y-6 px-4 pt-4">
        {visibleCategories.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
            Thực đơn hiện chưa có món nào đang phục vụ.
          </div>
        ) : (
          visibleCategories.map((category) => (
            <section key={category.id} aria-labelledby={`cat-${category.id}`}>
              <div className="mb-3 flex items-baseline justify-between">
                <h2 id={`cat-${category.id}`} className="text-base font-bold text-stone-900">
                  {category.name}
                </h2>
                <span className="text-xs text-stone-500">{category.items.length} món</span>
              </div>

              <div className="space-y-3">
                {category.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedItemId(item.id)}
                    className={`flex w-full items-start justify-between gap-4 rounded-2xl border p-4 text-left transition ${
                      item.isAvailable
                        ? "border-stone-200 bg-white hover:border-amber-300"
                        : "border-stone-200 bg-stone-100/70 opacity-75"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-stone-900">{item.name}</h3>
                        {!item.isAvailable && (
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                            Hết món
                          </span>
                        )}
                        {item.modifierGroups.length > 0 && (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                            {item.modifierGroups.length} nhóm tùy chọn
                          </span>
                        )}
                      </div>

                      {item.description && (
                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-stone-500">
                          {item.description}
                        </p>
                      )}

                      <p className="mt-2 text-sm font-bold text-amber-700">
                        {formatVnd(item.basePrice)}
                      </p>
                    </div>

                    <span className="shrink-0 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs font-medium text-stone-600">
                      Chi tiết
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ))
        )}
      </main>

      {/* Bottom Floating Bar: Call Staff */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-stone-200 bg-white/95 px-4 py-3 backdrop-blur-xs">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
          {activeCallStaff ? (
            <div className="flex w-full items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-xs font-bold text-amber-900">
                  Đã gọi nhân viên{" "}
                  {activeCallStaff.createdAt
                    ? `(${formatRequestTime(activeCallStaff.createdAt)})`
                    : ""}
                </p>
                <p className="truncate text-xs text-amber-800">
                  {activeCallStaff.note
                    ? `Ghi chú: ${activeCallStaff.note}`
                    : "Nhân viên đang tới hỗ trợ bàn của bạn."}
                </p>
              </div>
              <span className="shrink-0 rounded-lg bg-amber-200/70 px-2.5 py-1 text-[11px] font-semibold text-amber-900">
                Đang chờ
              </span>
            </div>
          ) : (
            <>
              <div className="text-xs text-stone-500">
                Cần hỗ trợ thêm bát đũa, khăn giấy hoặc gọi món?
              </div>
              <button
                type="button"
                disabled={!session}
                onClick={() => {
                  setFeedbackBanner(null);
                  setCallError(null);
                  setCallModalOpen(true);
                }}
                className="shrink-0 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-amber-700 disabled:cursor-not-allowed disabled:bg-stone-300"
              >
                Gọi nhân viên phục vụ
              </button>
            </>
          )}
        </div>
      </div>

      {/* Item Detail & Modifiers Modal */}
      {selectedItem && (
        <div className="fixed inset-0 z-30 flex items-end justify-center p-0 sm:items-center sm:p-4">
          <button
            type="button"
            aria-label="Đóng chi tiết món"
            onClick={() => setSelectedItemId(null)}
            className="fixed inset-0 bg-stone-950/50"
          />
          <dialog
            open
            aria-modal="true"
            aria-labelledby="item-modal-title"
            className="relative z-10 m-0 max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 text-left shadow-xl sm:rounded-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 id="item-modal-title" className="text-lg font-bold text-stone-900">
                    {selectedItem.name}
                  </h2>
                  {!selectedItem.isAvailable && (
                    <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
                      Hết món
                    </span>
                  )}
                </div>
                <p className="mt-1 text-base font-bold text-amber-700">
                  {formatVnd(selectedItem.basePrice)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItemId(null)}
                aria-label="Đóng chi tiết món"
                className="rounded-lg border border-stone-200 px-2.5 py-1 text-sm text-stone-600 hover:bg-stone-100"
              >
                ✕
              </button>
            </div>

            {selectedItem.description && (
              <p className="mt-3 text-sm leading-relaxed text-stone-600">
                {selectedItem.description}
              </p>
            )}

            <div className="mt-5 space-y-4">
              {selectedItem.modifierGroups.length === 0 ? (
                <p className="rounded-xl bg-stone-50 p-3 text-xs text-stone-500">
                  Món này không có tùy chọn thêm.
                </p>
              ) : (
                selectedItem.modifierGroups.map((group) => (
                  <div
                    key={group.id}
                    className="rounded-xl border border-stone-200 bg-stone-50/60 p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-stone-900">{group.name}</h3>
                      <span className="text-xs font-medium text-stone-500">
                        {getModifierRuleLabel(group)}
                      </span>
                    </div>
                    <ul className="mt-2.5 divide-y divide-stone-200/80">
                      {group.options.map((option) => (
                        <li
                          key={option.id}
                          className="flex items-center justify-between py-2 text-sm"
                        >
                          <div className="flex items-center gap-2">
                            <span
                              className={
                                option.isAvailable
                                  ? "text-stone-800"
                                  : "text-stone-400 line-through"
                              }
                            >
                              {option.name}
                            </span>
                            {!option.isAvailable && (
                              <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                                Hết
                              </span>
                            )}
                          </div>
                          <span className="text-xs font-semibold text-stone-700">
                            {formatPriceDelta(option.priceDelta)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))
              )}
            </div>

            <p className="mt-5 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
              Bạn đang xem thực đơn tại bàn. Nếu cần gọi món hoặc tư vấn, hãy bấm nút{" "}
              <strong>Gọi nhân viên phục vụ</strong> ở thanh dưới màn hình.
            </p>
          </dialog>
        </div>
      )}

      {/* Call Staff Modal */}
      {callModalOpen && (
        <div className="fixed inset-0 z-30 flex items-end justify-center p-0 sm:items-center sm:p-4">
          <button
            type="button"
            aria-label="Đóng hộp thoại gọi nhân viên"
            onClick={() => {
              setCallModalOpen(false);
              setCallError(null);
            }}
            className="fixed inset-0 bg-stone-950/50"
          />
          <dialog
            open
            aria-modal="true"
            aria-labelledby="call-staff-title"
            className="relative z-10 m-0 w-full max-w-lg rounded-t-2xl bg-white p-5 text-left shadow-xl sm:rounded-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="call-staff-title" className="text-lg font-bold text-stone-900">
                  Gọi nhân viên phục vụ
                </h2>
                <p className="mt-0.5 text-xs text-stone-500">
                  {menuData.table.name} · Nhập ghi chú nếu bạn cần chuẩn bị sẵn đồ
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCallModalOpen(false);
                  setCallError(null);
                }}
                aria-label="Đóng hộp thoại gọi nhân viên"
                className="rounded-lg border border-stone-200 px-2.5 py-1 text-sm text-stone-600 hover:bg-stone-100"
              >
                ✕
              </button>
            </div>

            <form
              className="mt-4 space-y-4"
              onSubmit={(event) => void handleSubmitCallStaff(event)}
            >
              <div className="flex flex-wrap gap-2">
                {QUICK_STAFF_NOTES.map((suggestion) => {
                  const wouldExceed =
                    appendQuickStaffNote(callNote, suggestion) === callNote &&
                    callNote.trim().length > 0;
                  return (
                    <button
                      key={suggestion}
                      type="button"
                      disabled={wouldExceed}
                      onClick={() => {
                        setCallError(null);
                        setCallNote((prev) => appendQuickStaffNote(prev, suggestion));
                      }}
                      className="rounded-full border border-stone-200 bg-stone-50 px-3 py-1 text-xs text-stone-700 hover:border-amber-300 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      + {suggestion}
                    </button>
                  );
                })}
              </div>

              <div>
                <label
                  htmlFor="call-staff-note"
                  className="mb-1.5 block text-xs font-medium text-stone-700"
                >
                  Ghi chú tùy chọn
                </label>
                <textarea
                  id="call-staff-note"
                  rows={3}
                  maxLength={CALL_STAFF_NOTE_MAX_LENGTH}
                  value={callNote}
                  onChange={(event) => {
                    setCallError(null);
                    setCallNote(event.target.value);
                  }}
                  placeholder="Ví dụ: Xin thêm 2 đôi đũa và khăn giấy..."
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-amber-600"
                />
                <p className="mt-1 text-right text-[11px] text-stone-400">
                  {callNote.length}/{CALL_STAFF_NOTE_MAX_LENGTH}
                </p>
              </div>

              {callError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-900"
                >
                  {callError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCallModalOpen(false);
                    setCallError(null);
                  }}
                  className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-100"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={callingStaff || callNote.length > CALL_STAFF_NOTE_MAX_LENGTH}
                  className="rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
                >
                  {callingStaff ? "Đang gửi..." : "Xác nhận gọi nhân viên"}
                </button>
              </div>
            </form>
          </dialog>
        </div>
      )}
    </div>
  );
}
