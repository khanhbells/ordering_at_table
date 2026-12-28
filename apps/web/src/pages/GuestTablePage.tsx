import {
  CALL_STAFF_NOTE_MAX_LENGTH,
  GUEST_NAME_MAX_LENGTH,
  GUEST_POLL_INTERVAL_MS,
  type GuestGeofenceResult,
  type GuestMenuCategory,
  type GuestMenuItem,
  type GuestMenuResponse,
  type GuestServiceRequestInfo,
  type GuestTableSessionInfo,
  MAX_CART_ITEM_QUANTITY,
  ORDER_ITEM_NOTE_MAX_LENGTH,
  ORDER_NOTE_MAX_LENGTH,
  type PaymentMethod,
  type UnavailableOrderItemDetail,
  calculateBillBreakdown,
  calculateSessionSubtotalAmount,
  validateSafeHttpUrl,
} from "@ordering-at-table/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ModalDialog } from "../components/ModalDialog.js";
import { VietQrCard } from "../components/VietQrCard.js";
import {
  ApiClientError,
  fetchGuestMenu,
  openTableSession,
  requestCallStaff,
  requestGuestBill,
  submitGuestOrder,
} from "../lib/api.js";
import {
  type CartItem,
  addItemToCart,
  calculateCartTotals,
  clampGuestName,
  clampOrderItemNote,
  clampOrderNote,
  clearCartForSession,
  getOrCreateGuestDeviceId,
  loadCartForSession,
  loadStoredGuestName,
  removeCartItem,
  saveCartForSession,
  saveStoredGuestName,
  updateCartItemQuantity,
} from "../lib/cart.js";
import { formatVnd } from "../lib/currency.js";
import { getBrowserCoordinates } from "../lib/geolocation.js";
import {
  appendQuickStaffNote,
  findMenuItemById,
  formatPriceDelta,
  formatRequestTime,
  getGeofenceStatusBadge,
  getModifierRuleLabel,
  getOrderItemStatusBadge,
  getOrderStatusBadge,
} from "../lib/guestView.js";

interface GuestTablePageProps {
  qrToken: string;
}

interface BlockedState {
  code: ApiClientError["code"];
  message: string;
  details?: Record<string, unknown>;
}

interface CartSubmitErrorState {
  message: string;
  unavailableItems: UnavailableOrderItemDetail[];
}

const QUICK_STAFF_NOTES = [
  "Xin thêm khăn giấy",
  "Xin thêm bát / đũa",
  "Cần hỗ trợ gọi món",
  "Xin thêm đá / nước lọc",
] as const;

const QUICK_BILL_NOTES = [
  "Thanh toán chuyển khoản VietQR",
  "Thanh toán tiền mặt tại bàn",
  "Xuất hóa đơn công ty",
] as const;

function parseUnavailableItems(
  details: Record<string, unknown> | undefined,
): UnavailableOrderItemDetail[] {
  const raw = details?.unavailableItems;
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((entry): entry is UnavailableOrderItemDetail => {
    return typeof entry === "object" && entry !== null && "menuItemId" in entry;
  });
}

function computeDraftItemTotal(
  item: GuestMenuItem | null,
  selectedOptionIds: readonly string[],
  quantity: number,
): number {
  if (!item) {
    return 0;
  }
  const selectedSet = new Set(selectedOptionIds);
  let modifiersTotal = 0;
  for (const group of item.modifierGroups) {
    for (const option of group.options) {
      if (selectedSet.has(option.id)) {
        modifiersTotal += option.priceDelta;
      }
    }
  }
  return (item.basePrice + modifiersTotal) * quantity;
}

function GuestMenuItemThumbnail({ imageUrl, name }: { imageUrl: string | null; name: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (!imageUrl || !validateSafeHttpUrl(imageUrl) || failedUrl === imageUrl) {
    return null;
  }
  return (
    <img
      src={imageUrl}
      alt={name}
      loading="lazy"
      onError={() => setFailedUrl(imageUrl)}
      className="h-16 w-16 shrink-0 rounded-xl border border-stone-200 object-cover"
    />
  );
}

export function GuestTablePage({ qrToken }: GuestTablePageProps) {
  const guestDeviceId = useMemo(() => getOrCreateGuestDeviceId(), []);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [blocked, setBlocked] = useState<BlockedState | null>(null);
  const [pinInput, setPinInput] = useState("");

  const [menuData, setMenuData] = useState<GuestMenuResponse | null>(null);
  const [session, setSession] = useState<GuestTableSessionInfo | null>(null);
  const [geofence, setGeofence] = useState<GuestGeofenceResult | null>(null);
  const [activeCallStaff, setActiveCallStaff] = useState<GuestServiceRequestInfo | null>(null);
  const [activeBillRequest, setActiveBillRequest] = useState<GuestServiceRequestInfo | null>(null);

  const [activeTab, setActiveTab] = useState<"MENU" | "ORDERS">("MENU");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("ALL");

  // Item detail & modifier modal state (stores only ID per G2)
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [draftOptionIds, setDraftOptionIds] = useState<string[]>([]);
  const [draftQuantity, setDraftQuantity] = useState<number>(1);
  const [draftItemNote, setDraftItemNote] = useState<string>("");
  const [itemModalError, setItemModalError] = useState<string | null>(null);

  // Cart & submit order state
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartModalOpen, setCartModalOpen] = useState(false);
  const [guestName, setGuestName] = useState<string>(() => loadStoredGuestName());
  const [orderNote, setOrderNote] = useState<string>("");
  const [cartError, setCartError] = useState<CartSubmitErrorState | null>(null);
  const [submittingOrder, setSubmittingOrder] = useState(false);

  // Call staff modal state
  const [callModalOpen, setCallModalOpen] = useState(false);
  const [callNote, setCallNote] = useState("");
  const [callError, setCallError] = useState<string | null>(null);
  const [callingStaff, setCallingStaff] = useState(false);

  // Request bill modal state
  const [billModalOpen, setBillModalOpen] = useState(false);
  const [billMethod, setBillMethod] = useState<PaymentMethod>("BANK_TRANSFER");
  const [billNote, setBillNote] = useState("");
  const [billError, setBillError] = useState<string | null>(null);
  const [requestingBill, setRequestingBill] = useState(false);

  const [feedbackBanner, setFeedbackBanner] = useState<{
    tone: "success" | "info" | "error";
    text: string;
  } | null>(null);

  const sessionId = session?.id ?? null;

  useEffect(() => {
    if (!sessionId) {
      setCart([]);
      return;
    }
    setCart(loadCartForSession(sessionId));
  }, [sessionId]);

  const updateCart = useCallback(
    (updater: (prev: CartItem[]) => CartItem[]) => {
      setCart((prev) => {
        const next = updater(prev);
        if (sessionId) {
          saveCartForSession(sessionId, next);
        }
        return next;
      });
    },
    [sessionId],
  );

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
        setActiveBillRequest(menuResponse.activeBillRequest);
        if (!menuResponse.store.vietqr) {
          setBillMethod("CASH");
        }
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
        setActiveBillRequest(updated.activeBillRequest);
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

  const cartTotals = useMemo(() => calculateCartTotals(cart), [cart]);

  const guestBillBreakdown = useMemo(
    () =>
      calculateBillBreakdown({
        subtotalAmount: menuData?.sessionSubtotalAmount ?? 0,
        discountAmount: 0,
        taxRateBps: menuData?.store.taxRateBps ?? 0,
      }),
    [menuData?.sessionSubtotalAmount, menuData?.store.taxRateBps],
  );

  const draftItemTotal = useMemo(
    () => computeDraftItemTotal(selectedItem, draftOptionIds, draftQuantity),
    [selectedItem, draftOptionIds, draftQuantity],
  );

  const openItemModal = (item: GuestMenuItem) => {
    setSelectedItemId(item.id);
    setDraftOptionIds([]);
    setDraftQuantity(1);
    setDraftItemNote("");
    setItemModalError(null);
  };

  const closeItemModal = () => {
    setSelectedItemId(null);
    setItemModalError(null);
  };

  const handleToggleSingleOption = (groupId: string, optionId: string, isRequired: boolean) => {
    if (!selectedItem) {
      return;
    }
    const group = selectedItem.modifierGroups.find((g) => g.id === groupId);
    if (!group) {
      return;
    }
    const groupOptionIds = new Set(group.options.map((o) => o.id));
    setItemModalError(null);
    setDraftOptionIds((prev) => {
      const alreadySelected = prev.includes(optionId);
      const others = prev.filter((id) => !groupOptionIds.has(id));
      if (alreadySelected && !isRequired) {
        return others;
      }
      return [...others, optionId];
    });
  };

  const handleToggleMultipleOption = (optionId: string) => {
    setItemModalError(null);
    setDraftOptionIds((prev) =>
      prev.includes(optionId) ? prev.filter((id) => id !== optionId) : [...prev, optionId],
    );
  };

  const handleAddToCart = (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedItem) {
      return;
    }
    if (!session) {
      setItemModalError("Phiên bàn hiện đã đóng. Vui lòng mở phiên mới để gọi món.");
      return;
    }

    const result = addItemToCart(cart, {
      item: selectedItem,
      modifierOptionIds: draftOptionIds,
      quantity: draftQuantity,
      note: draftItemNote,
    });

    if (!result.ok) {
      setItemModalError(result.message);
      return;
    }

    updateCart(() => result.items);
    setSelectedItemId(null);
    setItemModalError(null);
    setFeedbackBanner({
      tone: "success",
      text: `Đã thêm ${draftQuantity} × ${selectedItem.name} vào giỏ hàng.`,
    });
  };

  const handleSubmitOrder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!session) {
      setCartModalOpen(false);
      setCartError(null);
      setFeedbackBanner({
        tone: "error",
        text: "Phiên bàn hiện không còn hoạt động. Vui lòng mở lại phiên bàn.",
      });
      return;
    }

    if (cart.length === 0) {
      setCartError({
        message: "Giỏ hàng đang trống. Vui lòng chọn ít nhất một món.",
        unavailableItems: [],
      });
      return;
    }

    if (orderNote.length > ORDER_NOTE_MAX_LENGTH) {
      setCartError({
        message: `Ghi chú lượt gọi không được vượt quá ${ORDER_NOTE_MAX_LENGTH} ký tự.`,
        unavailableItems: [],
      });
      return;
    }

    setSubmittingOrder(true);
    setCartError(null);
    setFeedbackBanner(null);

    try {
      saveStoredGuestName(guestName);
      const coords = await getBrowserCoordinates(3500);
      const response = await submitGuestOrder(session.id, {
        items: cart.map((line) => ({
          menuItemId: line.menuItemId,
          modifierOptionIds: line.modifierOptionIds,
          quantity: line.quantity,
          ...(line.note ? { note: line.note } : {}),
        })),
        guestDeviceId,
        ...(guestName.trim() ? { guestName: guestName.trim() } : {}),
        ...(orderNote.trim() ? { note: orderNote.trim() } : {}),
        ...(coords
          ? {
              latitude: coords.latitude,
              longitude: coords.longitude,
              accuracyMeters: coords.accuracyMeters ?? null,
            }
          : {}),
        ...(pinInput.trim() ? { sessionPin: pinInput.trim() } : {}),
      });

      clearCartForSession(session.id);
      setCart([]);
      setSession(response.session);
      setGeofence(response.geofence);
      setOrderNote("");
      setCartError(null);
      setCartModalOpen(false);
      setActiveTab("ORDERS");

      setMenuData((prev) => {
        if (!prev) {
          return prev;
        }
        const nextOrders = [...prev.orders, response.order].sort(
          (a, b) => a.orderNumber - b.orderNumber,
        );
        return {
          ...prev,
          session: response.session,
          orders: nextOrders,
          sessionSubtotalAmount: calculateSessionSubtotalAmount(nextOrders),
        };
      });

      setFeedbackBanner({
        tone: "success",
        text: `Đã gửi Đợt #${response.order.orderNumber} thành công!`,
      });
      void refreshMenuState(false);
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.code === "SESSION_CLOSED" || error.code === "SESSION_NOT_FOUND") {
          setSession(null);
          setActiveCallStaff(null);
          setActiveBillRequest(null);
          setCartModalOpen(false);
          setCartError(null);
          setFeedbackBanner({ tone: "error", text: error.message });
        } else {
          setCartError({
            message: error.message,
            unavailableItems: parseUnavailableItems(error.details),
          });
        }
      } else {
        setCartError({
          message: "Không thể gửi lượt gọi món. Vui lòng kiểm tra mạng và thử lại.",
          unavailableItems: [],
        });
      }
    } finally {
      setSubmittingOrder(false);
    }
  };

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
          setActiveBillRequest(null);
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

  const openBillModal = () => {
    setFeedbackBanner(null);
    setBillError(null);
    setBillMethod(menuData?.store.vietqr ? "BANK_TRANSFER" : "CASH");
    setBillModalOpen(true);
  };

  const handleSubmitRequestBill = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!session) {
      setBillModalOpen(false);
      setBillError(null);
      setFeedbackBanner({
        tone: "error",
        text: "Phiên bàn hiện không còn hoạt động. Vui lòng mở lại phiên bàn.",
      });
      return;
    }

    if (billNote.length > CALL_STAFF_NOTE_MAX_LENGTH) {
      setBillError(`Ghi chú không được vượt quá ${CALL_STAFF_NOTE_MAX_LENGTH} ký tự.`);
      return;
    }

    setRequestingBill(true);
    setBillError(null);
    setFeedbackBanner(null);

    try {
      const coords = await getBrowserCoordinates(3500);
      const response = await requestGuestBill(session.id, {
        preferredMethod: billMethod,
        ...(billNote.trim() ? { note: billNote.trim() } : {}),
        ...(coords
          ? {
              latitude: coords.latitude,
              longitude: coords.longitude,
              accuracyMeters: coords.accuracyMeters ?? null,
            }
          : {}),
        ...(pinInput.trim() ? { sessionPin: pinInput.trim() } : {}),
      });

      setSession(response.session);
      setActiveBillRequest(response.request);
      setGeofence(response.geofence);
      setBillModalOpen(false);
      setBillError(null);
      setBillNote("");
      setActiveTab("ORDERS");
      setFeedbackBanner({
        tone: response.alreadyOpen ? "info" : "success",
        text: response.alreadyOpen
          ? "Đã cập nhật yêu cầu thanh toán. Nhân viên sẽ ra hỗ trợ bạn ngay!"
          : "Đã gửi yêu cầu thanh toán! Nhân viên đang chuẩn bị hóa đơn cho bàn bạn.",
      });
      void refreshMenuState(false);
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.code === "SESSION_CLOSED" || error.code === "SESSION_NOT_FOUND") {
          setSession(null);
          setActiveCallStaff(null);
          setActiveBillRequest(null);
          setBillModalOpen(false);
          setBillError(null);
          setFeedbackBanner({ tone: "error", text: error.message });
        } else {
          setBillError(error.message);
        }
      } else {
        setBillError("Không thể gửi yêu cầu thanh toán. Vui lòng thử lại.");
      }
    } finally {
      setRequestingBill(false);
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
    <div className="min-h-screen bg-stone-50 pb-32">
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

            {(session?.status === "BILL_REQUESTED" || activeBillRequest) && (
              <span className="rounded-full bg-sky-100 px-2.5 py-1 font-semibold text-sky-900">
                Đã gọi thanh toán
              </span>
            )}
          </div>

          {/* Primary Switcher: Thực đơn / Món đã gọi */}
          <div
            role="tablist"
            aria-label="Chế độ xem tại bàn"
            className="mt-4 grid grid-cols-2 gap-2"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "MENU"}
              onClick={() => setActiveTab("MENU")}
              className={`rounded-xl px-3 py-2 text-xs font-semibold transition ${
                activeTab === "MENU"
                  ? "bg-amber-600 text-white shadow-xs"
                  : "border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100"
              }`}
            >
              Thực đơn
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "ORDERS"}
              onClick={() => setActiveTab("ORDERS")}
              className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                activeTab === "ORDERS"
                  ? "bg-amber-600 text-white shadow-xs"
                  : "border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100"
              }`}
            >
              <span>Món đã gọi</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                  activeTab === "ORDERS" ? "bg-white/20 text-white" : "bg-amber-100 text-amber-800"
                }`}
              >
                {menuData.orders.length} đợt
              </span>
            </button>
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

      {activeTab === "MENU" ? (
        <>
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
                        onClick={() => openItemModal(item)}
                        className={`flex w-full items-start justify-between gap-3 rounded-2xl border p-4 text-left transition ${
                          item.isAvailable
                            ? "border-stone-200 bg-white hover:border-amber-300"
                            : "border-stone-200 bg-stone-100/70 opacity-75"
                        }`}
                      >
                        <GuestMenuItemThumbnail imageUrl={item.imageUrl} name={item.name} />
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

                        <span
                          className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                            item.isAvailable
                              ? "border border-amber-200 bg-amber-50 text-amber-800"
                              : "border border-stone-200 bg-stone-50 text-stone-500"
                          }`}
                        >
                          {item.isAvailable ? "+ Chọn" : "Hết món"}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              ))
            )}
          </main>
        </>
      ) : (
        /* Ordered Rounds Tab */
        <main className="mx-auto max-w-2xl space-y-4 px-4 pt-4">
          <section className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-stone-500">Hóa đơn tạm tính cả bàn</p>
                <p className="mt-0.5 text-xl font-bold text-amber-700">
                  {formatVnd(guestBillBreakdown.totalAmount)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab("MENU")}
                  className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                >
                  + Gọi thêm món
                </button>
                <button
                  type="button"
                  disabled={!session}
                  onClick={openBillModal}
                  className="rounded-xl bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {activeBillRequest || session?.status === "BILL_REQUESTED"
                    ? "Xem / Cập nhật thanh toán"
                    : "Gọi thanh toán"}
                </button>
              </div>
            </div>

            <dl className="grid grid-cols-3 gap-2 rounded-xl bg-stone-50 p-3 text-xs">
              <div>
                <dt className="text-stone-500">Tạm tính</dt>
                <dd className="mt-0.5 font-semibold text-stone-900">
                  {formatVnd(guestBillBreakdown.subtotalAmount)}
                </dd>
              </div>
              <div>
                <dt className="text-stone-500">
                  Thuế ({(guestBillBreakdown.taxRateBps / 100).toFixed(0)}%)
                </dt>
                <dd className="mt-0.5 font-semibold text-stone-900">
                  {formatVnd(guestBillBreakdown.taxAmount)}
                </dd>
              </div>
              <div>
                <dt className="text-stone-500">Tổng dự kiến</dt>
                <dd className="mt-0.5 font-bold text-amber-700">
                  {formatVnd(guestBillBreakdown.totalAmount)}
                </dd>
              </div>
            </dl>

            {activeBillRequest && (
              <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                <span className="font-semibold">Đã gửi yêu cầu thanh toán</span>
                {activeBillRequest.createdAt
                  ? ` lúc ${formatRequestTime(activeBillRequest.createdAt)}`
                  : ""}
                {activeBillRequest.note ? ` · ${activeBillRequest.note}` : ""}
              </div>
            )}

            {session && menuData.store.vietqr && guestBillBreakdown.totalAmount > 0 && (
              <VietQrCard
                vietqr={menuData.store.vietqr}
                amount={guestBillBreakdown.totalAmount}
                addInfo={session.sessionCode}
                title="Quét VietQR để thanh toán"
              />
            )}

            <p className="text-[11px] text-stone-500">
              Hiển thị chung toàn bộ các đợt gọi trong phiên bàn hiện tại (không tính món hoặc đơn
              đã hủy). Tự động cập nhật mỗi 8 giây.
            </p>
          </section>

          {menuData.orders.length === 0 ? (
            <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
              <p className="text-sm font-medium text-stone-700">
                Chưa có lượt gọi món nào trong phiên bàn này.
              </p>
              <p className="mt-1 text-xs text-stone-500">
                Chọn món ở Thực đơn, thêm vào giỏ hàng rồi bấm Gửi lượt gọi món.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab("MENU")}
                className="mt-4 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
              >
                Xem thực đơn ngay
              </button>
            </div>
          ) : (
            menuData.orders.map((order) => {
              const orderBadge = getOrderStatusBadge(order.status);
              const roundInactive = order.status === "REJECTED" || order.status === "CANCELLED";

              return (
                <section
                  key={order.id}
                  className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm font-bold text-stone-900">
                          Đợt #{order.orderNumber}
                        </h2>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${orderBadge.className}`}
                        >
                          {orderBadge.label}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-stone-500">
                        {formatRequestTime(order.createdAt)}
                        {order.guestName ? ` · Người gọi: ${order.guestName}` : ""}
                      </p>
                    </div>
                  </div>

                  {order.note && (
                    <p className="mt-2.5 rounded-lg bg-stone-50 px-3 py-1.5 text-xs text-stone-600">
                      Ghi chú đợt: {order.note}
                    </p>
                  )}

                  <ul className="mt-3 divide-y divide-stone-100">
                    {order.items.map((item) => {
                      const itemBadge = getOrderItemStatusBadge(item.status);
                      const isLineExcluded = roundInactive || item.status === "CANCELLED";
                      return (
                        <li key={item.id} className="py-2.5 first:pt-0 last:pb-0">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`text-sm font-semibold ${
                                    isLineExcluded
                                      ? "text-stone-400 line-through"
                                      : "text-stone-900"
                                  }`}
                                >
                                  {item.quantity} × {item.itemNameSnapshot}
                                </span>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${itemBadge.className}`}
                                >
                                  {itemBadge.label}
                                </span>
                              </div>

                              {item.modifiersSnapshot.length > 0 && (
                                <p className="mt-0.5 text-xs text-stone-500">
                                  {item.modifiersSnapshot
                                    .map((mod) =>
                                      mod.price_delta > 0
                                        ? `${mod.option} (+${formatVnd(mod.price_delta)})`
                                        : mod.option,
                                    )
                                    .join(", ")}
                                </p>
                              )}

                              {item.note && (
                                <p className="mt-0.5 text-xs italic text-stone-500">
                                  Ghi chú: {item.note}
                                </p>
                              )}

                              {item.cancelReason && (
                                <p className="mt-0.5 text-xs text-rose-700">
                                  Lý do hủy: {item.cancelReason}
                                </p>
                              )}
                            </div>

                            <span
                              className={`shrink-0 text-sm font-semibold ${
                                isLineExcluded ? "text-stone-400 line-through" : "text-stone-800"
                              }`}
                            >
                              {formatVnd(item.lineTotal)}
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })
          )}
        </main>
      )}

      {/* Bottom Floating Bar: Call Staff + Cart */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-stone-200 bg-white/95 px-4 py-3 backdrop-blur-xs">
        <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-2.5">
          {activeCallStaff ? (
            <div className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-amber-900">
                  Đã gọi NV{" "}
                  {activeCallStaff.createdAt
                    ? `(${formatRequestTime(activeCallStaff.createdAt)})`
                    : ""}
                </p>
                <p className="truncate text-[11px] text-amber-800">
                  {activeCallStaff.note ? activeCallStaff.note : "Nhân viên đang tới bàn."}
                </p>
              </div>
              <span className="shrink-0 rounded-md bg-amber-200/70 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                Đang chờ
              </span>
            </div>
          ) : (
            <button
              type="button"
              disabled={!session}
              onClick={() => {
                setFeedbackBanner(null);
                setCallError(null);
                setCallModalOpen(true);
              }}
              className="shrink-0 rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-stone-800 hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Gọi nhân viên
            </button>
          )}

          <button
            type="button"
            disabled={!session}
            onClick={openBillModal}
            className={`shrink-0 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
              activeBillRequest || session?.status === "BILL_REQUESTED"
                ? "border border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100"
                : "border border-sky-200 bg-white text-sky-800 hover:bg-sky-50"
            }`}
          >
            {activeBillRequest || session?.status === "BILL_REQUESTED"
              ? "Đã gọi bill"
              : "Gọi tính tiền"}
          </button>

          <button
            type="button"
            disabled={!session}
            onClick={() => {
              setCartError(null);
              setCartModalOpen(true);
            }}
            className={`ml-auto flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold shadow-xs transition disabled:cursor-not-allowed disabled:bg-stone-300 ${
              cartTotals.totalQuantity > 0
                ? "bg-amber-600 text-white hover:bg-amber-700"
                : "border border-stone-300 bg-stone-100 text-stone-700 hover:bg-stone-200"
            }`}
          >
            <span>Giỏ hàng ({cartTotals.totalQuantity})</span>
            {cartTotals.totalQuantity > 0 && (
              <span className="rounded-lg bg-black/15 px-2 py-0.5 text-xs font-bold">
                {formatVnd(cartTotals.subtotalAmount)}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Item Detail & Add to Cart Modal */}
      <ModalDialog
        open={selectedItem !== null}
        onClose={closeItemModal}
        ariaLabelledBy="item-modal-title"
      >
        {selectedItem && (
          <form onSubmit={handleAddToCart}>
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
                onClick={closeItemModal}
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
              {selectedItem.modifierGroups.map((group) => {
                const groupOptionIds = new Set(group.options.map((o) => o.id));
                const selectedInGroup = draftOptionIds.filter((id) => groupOptionIds.has(id));
                const reachedMultipleMax =
                  group.selectionType === "MULTIPLE" && selectedInGroup.length >= group.maxSelect;

                return (
                  <fieldset
                    key={group.id}
                    className="rounded-xl border border-stone-200 bg-stone-50/60 p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <legend className="text-sm font-semibold text-stone-900">{group.name}</legend>
                      <span className="text-xs font-medium text-stone-500">
                        {getModifierRuleLabel(group)}
                      </span>
                    </div>

                    <ul className="mt-2.5 divide-y divide-stone-200/80">
                      {group.options.map((option) => {
                        const checked = draftOptionIds.includes(option.id);
                        const disabled =
                          !selectedItem.isAvailable ||
                          !option.isAvailable ||
                          (reachedMultipleMax && !checked);

                        const inputId = `mod-opt-${option.id}`;
                        return (
                          <li key={option.id} className="py-2">
                            <label
                              htmlFor={inputId}
                              className={`flex items-center justify-between gap-3 text-sm ${
                                disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"
                              }`}
                            >
                              <div className="flex items-center gap-2.5">
                                {group.selectionType === "SINGLE" ? (
                                  <input
                                    id={inputId}
                                    type="radio"
                                    name={`mod-group-${group.id}`}
                                    checked={checked}
                                    disabled={!selectedItem.isAvailable || !option.isAvailable}
                                    onChange={() =>
                                      handleToggleSingleOption(
                                        group.id,
                                        option.id,
                                        group.isRequired,
                                      )
                                    }
                                    onClick={() => {
                                      if (checked && !group.isRequired) {
                                        handleToggleSingleOption(
                                          group.id,
                                          option.id,
                                          group.isRequired,
                                        );
                                      }
                                    }}
                                    className="h-4 w-4 accent-amber-600"
                                  />
                                ) : (
                                  <input
                                    id={inputId}
                                    type="checkbox"
                                    checked={checked}
                                    disabled={disabled}
                                    onChange={() => handleToggleMultipleOption(option.id)}
                                    className="h-4 w-4 rounded-sm accent-amber-600"
                                  />
                                )}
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
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </fieldset>
                );
              })}
            </div>

            {/* Quantity & Item Note */}
            <div className="mt-4 space-y-3 border-t border-stone-200 pt-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-stone-800">Số lượng</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Giảm số lượng"
                    disabled={!selectedItem.isAvailable || draftQuantity <= 1}
                    onClick={() => setDraftQuantity((q) => Math.max(1, q - 1))}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-300 text-base font-bold text-stone-700 hover:bg-stone-100 disabled:opacity-40"
                  >
                    −
                  </button>
                  <span className="min-w-8 text-center text-sm font-bold text-stone-900">
                    {draftQuantity}
                  </span>
                  <button
                    type="button"
                    aria-label="Tăng số lượng"
                    disabled={!selectedItem.isAvailable || draftQuantity >= MAX_CART_ITEM_QUANTITY}
                    onClick={() => setDraftQuantity((q) => Math.min(MAX_CART_ITEM_QUANTITY, q + 1))}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-300 text-base font-bold text-stone-700 hover:bg-stone-100 disabled:opacity-40"
                  >
                    +
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="item-note-input"
                  className="mb-1 block text-xs font-medium text-stone-700"
                >
                  Ghi chú cho món (tùy chọn)
                </label>
                <input
                  id="item-note-input"
                  type="text"
                  maxLength={ORDER_ITEM_NOTE_MAX_LENGTH}
                  disabled={!selectedItem.isAvailable}
                  value={draftItemNote}
                  onChange={(event) => {
                    setItemModalError(null);
                    setDraftItemNote(clampOrderItemNote(event.target.value));
                  }}
                  placeholder="Ví dụ: Không hành, ít đá..."
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm outline-none focus:border-amber-600 disabled:bg-stone-100"
                />
                <p className="mt-1 text-right text-[11px] text-stone-400">
                  {draftItemNote.length}/{ORDER_ITEM_NOTE_MAX_LENGTH}
                </p>
              </div>
            </div>

            {itemModalError && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-900"
              >
                {itemModalError}
              </div>
            )}

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={closeItemModal}
                className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-100"
              >
                Đóng
              </button>
              <button
                type="submit"
                disabled={!selectedItem.isAvailable || !session}
                className="rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:bg-stone-300"
              >
                {selectedItem.isAvailable
                  ? `Thêm vào giỏ · ${formatVnd(draftItemTotal)}`
                  : "Món đã hết hàng"}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Cart & Submit Order Modal */}
      <ModalDialog
        open={cartModalOpen}
        onClose={() => {
          if (!submittingOrder) {
            setCartModalOpen(false);
            setCartError(null);
          }
        }}
        ariaLabelledBy="cart-modal-title"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="cart-modal-title" className="text-lg font-bold text-stone-900">
              Giỏ hàng của bạn
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              {menuData.table.name} · Kiểm tra món trước khi gửi lượt gọi
            </p>
          </div>
          <button
            type="button"
            disabled={submittingOrder}
            onClick={() => {
              setCartModalOpen(false);
              setCartError(null);
            }}
            aria-label="Đóng giỏ hàng"
            className="rounded-lg border border-stone-200 px-2.5 py-1 text-sm text-stone-600 hover:bg-stone-100 disabled:opacity-50"
          >
            ✕
          </button>
        </div>

        {cart.length === 0 ? (
          <div className="mt-5 rounded-xl bg-stone-50 p-6 text-center">
            <p className="text-sm font-medium text-stone-700">Giỏ hàng đang trống.</p>
            <p className="mt-1 text-xs text-stone-500">
              Hãy chọn món trên thực đơn để thêm vào giỏ hàng.
            </p>
            <button
              type="button"
              onClick={() => setCartModalOpen(false)}
              className="mt-4 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
            >
              Quay lại thực đơn
            </button>
          </div>
        ) : (
          <form className="mt-4 space-y-4" onSubmit={(event) => void handleSubmitOrder(event)}>
            <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-stone-50/40 px-3.5">
              {cart.map((line) => {
                const lineTotal = (line.unitPrice + line.modifiersPriceTotal) * line.quantity;
                return (
                  <li key={line.cartKey} className="py-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-stone-900">{line.menuItemName}</p>
                        {line.modifiersSummary.length > 0 && (
                          <p className="mt-0.5 text-xs text-stone-500">
                            {line.modifiersSummary
                              .map((m) =>
                                m.priceDelta > 0
                                  ? `${m.optionName} (+${formatVnd(m.priceDelta)})`
                                  : m.optionName,
                              )
                              .join(", ")}
                          </p>
                        )}
                        {line.note && (
                          <p className="mt-0.5 text-xs italic text-stone-500">
                            Ghi chú: {line.note}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={submittingOrder}
                        onClick={() => {
                          setCartError(null);
                          updateCart((prev) => removeCartItem(prev, line.cartKey));
                        }}
                        className="shrink-0 text-xs font-medium text-rose-600 hover:text-rose-700 disabled:opacity-50"
                      >
                        Xóa
                      </button>
                    </div>

                    <div className="mt-2.5 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          aria-label={`Giảm số lượng ${line.menuItemName}`}
                          disabled={submittingOrder}
                          onClick={() => {
                            setCartError(null);
                            updateCart((prev) =>
                              updateCartItemQuantity(prev, line.cartKey, line.quantity - 1),
                            );
                          }}
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-stone-300 bg-white text-sm font-bold text-stone-700 hover:bg-stone-100 disabled:opacity-50"
                        >
                          −
                        </button>
                        <span className="min-w-6 text-center text-xs font-bold text-stone-900">
                          {line.quantity}
                        </span>
                        <button
                          type="button"
                          aria-label={`Tăng số lượng ${line.menuItemName}`}
                          disabled={submittingOrder || line.quantity >= MAX_CART_ITEM_QUANTITY}
                          onClick={() => {
                            setCartError(null);
                            updateCart((prev) =>
                              updateCartItemQuantity(prev, line.cartKey, line.quantity + 1),
                            );
                          }}
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-stone-300 bg-white text-sm font-bold text-stone-700 hover:bg-stone-100 disabled:opacity-50"
                        >
                          +
                        </button>
                      </div>
                      <span className="text-sm font-bold text-amber-700">
                        {formatVnd(lineTotal)}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="guest-name-input"
                  className="mb-1 block text-xs font-medium text-stone-700"
                >
                  Tên của bạn (tùy chọn)
                </label>
                <input
                  id="guest-name-input"
                  type="text"
                  maxLength={GUEST_NAME_MAX_LENGTH}
                  value={guestName}
                  onChange={(event) => setGuestName(clampGuestName(event.target.value))}
                  placeholder="Ví dụ: Minh"
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                />
              </div>

              <div>
                <label
                  htmlFor="order-note-input"
                  className="mb-1 block text-xs font-medium text-stone-700"
                >
                  Ghi chú lượt gọi (tùy chọn)
                </label>
                <input
                  id="order-note-input"
                  type="text"
                  maxLength={ORDER_NOTE_MAX_LENGTH}
                  value={orderNote}
                  onChange={(event) => {
                    setCartError(null);
                    setOrderNote(clampOrderNote(event.target.value));
                  }}
                  placeholder="Ví dụ: Mang đồ uống ra trước"
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
                />
                <p className="mt-1 text-right text-[11px] text-stone-400">
                  {orderNote.length}/{ORDER_NOTE_MAX_LENGTH}
                </p>
              </div>
            </div>

            {cartError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900"
              >
                <p className="font-semibold">{cartError.message}</p>
                {cartError.unavailableItems.length > 0 && (
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
                    {cartError.unavailableItems.map((entry) => (
                      <li key={`${entry.type}:${entry.menuItemId}:${entry.modifierOptionId ?? ""}`}>
                        {entry.type === "MODIFIER_OPTION"
                          ? `${entry.itemName ?? "Món"} — Tùy chọn "${entry.optionName ?? ""}" đã hết`
                          : `${entry.itemName ?? "Món đã chọn"} hiện không còn phục vụ`}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="flex items-center justify-between border-t border-stone-200 pt-3">
              <div>
                <p className="text-xs text-stone-500">Tạm tính lượt này</p>
                <p className="text-base font-bold text-amber-700">
                  {formatVnd(cartTotals.subtotalAmount)}
                </p>
              </div>
              <button
                type="submit"
                disabled={submittingOrder || !session || orderNote.length > ORDER_NOTE_MAX_LENGTH}
                className="rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submittingOrder ? "Đang gửi đơn..." : "Gửi lượt gọi món"}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Call Staff Modal */}
      <ModalDialog
        open={callModalOpen}
        onClose={() => {
          if (!callingStaff) {
            setCallModalOpen(false);
            setCallError(null);
          }
        }}
        ariaLabelledBy="call-staff-title"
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
            disabled={callingStaff}
            onClick={() => {
              setCallModalOpen(false);
              setCallError(null);
            }}
            aria-label="Đóng hộp thoại gọi nhân viên"
            className="rounded-lg border border-stone-200 px-2.5 py-1 text-sm text-stone-600 hover:bg-stone-100 disabled:opacity-50"
          >
            ✕
          </button>
        </div>

        <form className="mt-4 space-y-4" onSubmit={(event) => void handleSubmitCallStaff(event)}>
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
              disabled={callingStaff}
              onClick={() => {
                setCallModalOpen(false);
                setCallError(null);
              }}
              className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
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
      </ModalDialog>

      {/* Request Bill Modal */}
      <ModalDialog
        open={billModalOpen}
        onClose={() => {
          if (!requestingBill) {
            setBillModalOpen(false);
            setBillError(null);
          }
        }}
        ariaLabelledBy="request-bill-title"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="request-bill-title" className="text-lg font-bold text-stone-900">
              Gọi thanh toán
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              {menuData.table.name} · Tổng dự kiến:{" "}
              <span className="font-bold text-amber-700">
                {formatVnd(guestBillBreakdown.totalAmount)}
              </span>
            </p>
          </div>
          <button
            type="button"
            disabled={requestingBill}
            onClick={() => {
              setBillModalOpen(false);
              setBillError(null);
            }}
            aria-label="Đóng hộp thoại thanh toán"
            className="rounded-lg border border-stone-200 px-2.5 py-1 text-sm text-stone-600 hover:bg-stone-100 disabled:opacity-50"
          >
            ✕
          </button>
        </div>

        <form className="mt-4 space-y-4" onSubmit={(event) => void handleSubmitRequestBill(event)}>
          <div>
            <p className="mb-2 text-xs font-semibold text-stone-700">
              Chọn hình thức thanh toán dự kiến
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setBillError(null);
                  setBillMethod("BANK_TRANSFER");
                }}
                className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                  billMethod === "BANK_TRANSFER"
                    ? "border-sky-600 bg-sky-50 text-sky-900"
                    : "border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
                }`}
              >
                Chuyển khoản VietQR
              </button>
              <button
                type="button"
                onClick={() => {
                  setBillError(null);
                  setBillMethod("CASH");
                }}
                className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                  billMethod === "CASH"
                    ? "border-amber-600 bg-amber-50 text-amber-900"
                    : "border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
                }`}
              >
                Tiền mặt
              </button>
            </div>
          </div>

          {billMethod === "BANK_TRANSFER" && session && (
            <VietQrCard
              vietqr={menuData.store.vietqr}
              amount={guestBillBreakdown.totalAmount}
              addInfo={session.sessionCode}
            />
          )}

          <div className="flex flex-wrap gap-2">
            {QUICK_BILL_NOTES.map((suggestion) => {
              const wouldExceed =
                appendQuickStaffNote(billNote, suggestion) === billNote &&
                billNote.trim().length > 0;
              return (
                <button
                  key={suggestion}
                  type="button"
                  disabled={wouldExceed}
                  onClick={() => {
                    setBillError(null);
                    setBillNote((prev) => appendQuickStaffNote(prev, suggestion));
                  }}
                  className="rounded-full border border-stone-200 bg-stone-50 px-3 py-1 text-xs text-stone-700 hover:border-sky-300 hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  + {suggestion}
                </button>
              );
            })}
          </div>

          <div>
            <label
              htmlFor="request-bill-note"
              className="mb-1.5 block text-xs font-medium text-stone-700"
            >
              Ghi chú thanh toán (tùy chọn)
            </label>
            <textarea
              id="request-bill-note"
              rows={2}
              maxLength={CALL_STAFF_NOTE_MAX_LENGTH}
              value={billNote}
              onChange={(event) => {
                setBillError(null);
                setBillNote(event.target.value);
              }}
              placeholder="Ví dụ: Mang máy POS / xuất hóa đơn VAT..."
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm outline-none focus:border-sky-600"
            />
            <p className="mt-1 text-right text-[11px] text-stone-400">
              {billNote.length}/{CALL_STAFF_NOTE_MAX_LENGTH}
            </p>
          </div>

          {billError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-900"
            >
              {billError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={requestingBill}
              onClick={() => {
                setBillModalOpen(false);
                setBillError(null);
              }}
              className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={requestingBill || billNote.length > CALL_STAFF_NOTE_MAX_LENGTH}
              className="rounded-xl bg-sky-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-60"
            >
              {requestingBill ? "Đang gửi..." : "Gửi yêu cầu thanh toán"}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
