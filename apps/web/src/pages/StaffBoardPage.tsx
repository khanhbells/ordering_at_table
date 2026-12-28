import {
  type OrderItemStatus,
  type OrderStatus,
  type PaymentMethod,
  STAFF_POLL_INTERVAL_MS,
  type StaffBoardResponse,
  type StaffMenuAvailabilityResponse,
  type StaffOrderAction,
  type StaffOrderInfo,
  type StaffOrderItemInfo,
  type StaffUserInfo,
  getAllowedOrderActions,
  getAllowedOrderItemTargets,
} from "@ordering-at-table/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StaffCancelOrderModal } from "../components/staff/StaffCancelOrderModal.js";
import { StaffCancelSessionModal } from "../components/staff/StaffCancelSessionModal.js";
import {
  type CheckoutModalRequest,
  StaffCheckoutBillModal,
} from "../components/staff/StaffCheckoutBillModal.js";
import { StaffTransferTableModal } from "../components/staff/StaffTransferTableModal.js";
import { formatVnd } from "../lib/currency.js";
import { formatRequestTime } from "../lib/guestView.js";
import {
  StaffApiClientError,
  clearStoredStaffToken,
  fetchStaffBoard,
  fetchStaffMe,
  fetchStaffMenuAvailability,
  getStoredStaffToken,
  resolveStaffServiceRequest,
  toggleStaffMenuItemAvailability,
  toggleStaffModifierOptionAvailability,
  updateStaffOrderItemStatus,
  updateStaffOrderStatus,
} from "../lib/staffApi.js";
import {
  type StaffAlertSnapshot,
  type StaffCancelModalTarget,
  buildStaffAlertSnapshot,
  getServiceRequestTypeLabel,
  getStaffLocationNotice,
  getStaffOrderBadge,
  getStaffOrderItemBadge,
  getStaffTableSessionBadge,
  groupTablesByArea,
  hasNewStaffAlert,
  isStaffSessionActionable,
  playStaffNotificationBeep,
} from "../lib/staffView.js";

type StaffTabKey = "orders" | "requests" | "tables" | "availability";

interface StaffBoardPageProps {
  initialUser?: StaffUserInfo | null;
  initialNotice?: string | null;
  onConsumeInitialNotice?: () => void;
  onRequireLogin: () => void;
  onNavigateAdmin?: () => void;
  onNavigateHome: () => void;
}

const ORDER_QUEUES: Array<{ status: OrderStatus; title: string; emptyText: string }> = [
  { status: "PENDING", title: "Chờ duyệt", emptyText: "Không có đơn chờ duyệt." },
  { status: "CONFIRMED", title: "Đã nhận", emptyText: "Không có đơn mới nhận." },
  { status: "PREPARING", title: "Đang làm", emptyText: "Không có đơn đang chế biến." },
  { status: "READY", title: "Sẵn sàng", emptyText: "Không có đơn chờ phục vụ." },
];

function getOrderActionLabel(action: StaffOrderAction): string {
  switch (action) {
    case "CONFIRM":
      return "Duyệt đơn";
    case "REJECT":
      return "Từ chối";
    case "START_PREPARING":
      return "Bắt đầu làm";
    case "MARK_READY":
      return "Sẵn sàng";
    case "MARK_SERVED":
      return "Đã phục vụ";
    case "CANCEL":
      return "Hủy đơn";
  }
}

function getOrderActionClass(action: StaffOrderAction): string {
  switch (action) {
    case "CONFIRM":
      return "bg-emerald-600 text-white hover:bg-emerald-700";
    case "START_PREPARING":
      return "bg-indigo-600 text-white hover:bg-indigo-700";
    case "MARK_READY":
      return "bg-teal-600 text-white hover:bg-teal-700";
    case "MARK_SERVED":
      return "bg-stone-800 text-white hover:bg-stone-900";
    case "REJECT":
    case "CANCEL":
      return "border border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100";
  }
}

function getItemTargetLabel(target: OrderItemStatus): string {
  switch (target) {
    case "PREPARING":
      return "Làm";
    case "READY":
      return "Ra món";
    case "SERVED":
      return "Phục vụ";
    case "CANCELLED":
      return "Hủy món";
    case "PENDING":
      return "Chờ";
  }
}

function getItemTargetClass(target: OrderItemStatus): string {
  switch (target) {
    case "PREPARING":
      return "bg-indigo-100 text-indigo-800 hover:bg-indigo-200";
    case "READY":
      return "bg-teal-100 text-teal-800 hover:bg-teal-200";
    case "SERVED":
      return "bg-emerald-100 text-emerald-800 hover:bg-emerald-200";
    case "CANCELLED":
      return "bg-rose-50 text-rose-700 hover:bg-rose-100";
    case "PENDING":
      return "bg-stone-100 text-stone-700";
  }
}

export function StaffBoardPage({
  initialUser = null,
  initialNotice = null,
  onConsumeInitialNotice,
  onRequireLogin,
  onNavigateAdmin,
  onNavigateHome,
}: StaffBoardPageProps) {
  const [token] = useState<string | null>(() => getStoredStaffToken());
  const [currentUser, setCurrentUser] = useState<StaffUserInfo | null>(initialUser);
  const [activeTab, setActiveTab] = useState<StaffTabKey>("orders");
  const [includeHistory, setIncludeHistory] = useState(false);
  const [boardData, setBoardData] = useState<StaffBoardResponse | null>(null);
  const [menuAvailability, setMenuAvailability] = useState<StaffMenuAvailabilityResponse | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [boardNotice, setBoardNotice] = useState<string | null>(initialNotice);

  useEffect(() => {
    if (initialNotice) {
      setBoardNotice(initialNotice);
      onConsumeInitialNotice?.();
    }
  }, [initialNotice, onConsumeInitialNotice]);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Modal triggers store IDs only (G2); form state & inline error (G1) live in each modal component
  const [cancelModalTarget, setCancelModalTarget] = useState<StaffCancelModalTarget | null>(null);
  const [checkoutModalRequest, setCheckoutModalRequest] = useState<CheckoutModalRequest | null>(
    null,
  );
  const [transferSessionId, setTransferSessionId] = useState<string | null>(null);
  const [cancelSessionId, setCancelSessionId] = useState<string | null>(null);

  const alertSnapshotRef = useRef<StaffAlertSnapshot | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const includeHistoryRef = useRef(includeHistory);
  includeHistoryRef.current = includeHistory;

  const handleUnauthorized = useCallback(() => {
    clearStoredStaffToken();
    onRequireLogin();
  }, [onRequireLogin]);

  const loadBoard = useCallback(
    async (options: { showSpinner?: boolean; history?: boolean } = {}) => {
      if (!token) {
        handleUnauthorized();
        return;
      }
      if (options.showSpinner) {
        setRefreshing(true);
      }
      const nextHistory = options.history ?? includeHistoryRef.current;
      try {
        const data = await fetchStaffBoard(token, nextHistory);
        if (
          soundEnabledRef.current &&
          hasNewStaffAlert(alertSnapshotRef.current, data.orders, data.serviceRequests)
        ) {
          playStaffNotificationBeep();
        }
        alertSnapshotRef.current = buildStaffAlertSnapshot(data.orders, data.serviceRequests);
        setBoardData(data);
        setBoardError(null);
      } catch (error) {
        if (error instanceof StaffApiClientError) {
          if (error.status === 401) {
            handleUnauthorized();
            return;
          }
          setBoardError(error.message);
        } else {
          setBoardError("Mất kết nối tạm thời khi tải bảng điều phối. Sẽ tự thử lại sau 5 giây.");
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [handleUnauthorized, token],
  );

  const loadMenuAvailability = useCallback(async () => {
    if (!token) {
      handleUnauthorized();
      return;
    }
    try {
      const data = await fetchStaffMenuAvailability(token);
      setMenuAvailability(data);
      setBoardError(null);
    } catch (error) {
      if (error instanceof StaffApiClientError) {
        if (error.status === 401) {
          handleUnauthorized();
          return;
        }
        setBoardError(error.message);
      } else {
        setBoardError("Không thể tải danh sách món hết hàng.");
      }
    }
  }, [handleUnauthorized, token]);

  useEffect(() => {
    if (!token) {
      handleUnauthorized();
      return;
    }
    let cancelled = false;
    const bootstrap = async () => {
      try {
        const me = await fetchStaffMe(token);
        if (!cancelled) {
          setCurrentUser(me.user);
          await loadBoard({ history: includeHistoryRef.current });
        }
      } catch (error) {
        if (cancelled) {
          return;
        }
        if (error instanceof StaffApiClientError && error.status === 401) {
          handleUnauthorized();
          return;
        }
        setBoardError("Không thể xác thực phiên nhân viên.");
        setLoading(false);
      }
    };
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [handleUnauthorized, loadBoard, token]);

  useEffect(() => {
    if (!token) {
      return;
    }
    const tick = () => {
      if (document.hidden) {
        return;
      }
      void loadBoard();
    };
    const intervalId = window.setInterval(tick, STAFF_POLL_INTERVAL_MS);
    const handleVisibilityChange = () => {
      if (!document.hidden) {
        void loadBoard();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [loadBoard, token]);

  useEffect(() => {
    if (activeTab === "availability" && menuAvailability === null) {
      void loadMenuAvailability();
    }
  }, [activeTab, loadMenuAvailability, menuAvailability]);

  const closeCancelModal = useCallback(() => setCancelModalTarget(null), []);
  const closeCheckoutModal = useCallback(() => setCheckoutModalRequest(null), []);
  const closeTransferModal = useCallback(() => setTransferSessionId(null), []);
  const closeCancelSessionModal = useCallback(() => setCancelSessionId(null), []);
  const triggerBoardRefresh = useCallback(() => {
    void loadBoard();
  }, [loadBoard]);
  const handleSessionModalSuccess = useCallback(
    async (notice: string) => {
      setBoardNotice(notice);
      await loadBoard();
    },
    [loadBoard],
  );

  const openOrderCancelModal = (order: StaffOrderInfo, mode: "REJECT" | "CANCEL") => {
    setCancelModalTarget({ kind: "order", orderId: order.id, mode });
  };

  const openItemCancelModal = (order: StaffOrderInfo, item: StaffOrderItemInfo) => {
    setCancelModalTarget({ kind: "item", orderId: order.id, itemId: item.id });
  };

  const openCheckoutModal = (sessionId: string, preferredMethod: PaymentMethod = "CASH") => {
    if (!sessionId) {
      return;
    }
    setBoardNotice(null);
    setCheckoutModalRequest({ sessionId, preferredMethod });
  };

  const openTransferModal = (sessionId: string) => {
    if (!sessionId) {
      return;
    }
    setBoardNotice(null);
    setTransferSessionId(sessionId);
  };

  const openCancelSessionModal = (sessionId: string) => {
    if (!sessionId) {
      return;
    }
    setBoardNotice(null);
    setCancelSessionId(sessionId);
  };

  const handleOrderDirectAction = async (order: StaffOrderInfo, action: StaffOrderAction) => {
    if (action === "REJECT" || action === "CANCEL") {
      openOrderCancelModal(order, action);
      return;
    }
    if (!token) {
      handleUnauthorized();
      return;
    }
    const key = `order:${order.id}:${action}`;
    setBusyKey(key);
    setBoardError(null);
    try {
      await updateStaffOrderStatus(token, order.id, {
        action,
        expectedStatus: order.status,
      });
      await loadBoard();
    } catch (error) {
      if (error instanceof StaffApiClientError) {
        if (error.status === 401) {
          handleUnauthorized();
          return;
        }
        setBoardError(error.message);
        await loadBoard();
      } else {
        setBoardError("Không thể cập nhật trạng thái đơn hàng.");
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleItemDirectTransition = async (
    order: StaffOrderInfo,
    item: StaffOrderItemInfo,
    targetStatus: OrderItemStatus,
  ) => {
    if (targetStatus === "CANCELLED") {
      openItemCancelModal(order, item);
      return;
    }
    if (!token) {
      handleUnauthorized();
      return;
    }
    const key = `item:${item.id}:${targetStatus}`;
    setBusyKey(key);
    setBoardError(null);
    try {
      await updateStaffOrderItemStatus(token, item.id, {
        status: targetStatus,
        expectedStatus: item.status,
      });
      await loadBoard();
    } catch (error) {
      if (error instanceof StaffApiClientError) {
        if (error.status === 401) {
          handleUnauthorized();
          return;
        }
        setBoardError(error.message);
        await loadBoard();
      } else {
        setBoardError("Không thể cập nhật trạng thái món.");
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleResolveRequest = async (requestId: string) => {
    if (!token) {
      handleUnauthorized();
      return;
    }
    setBusyKey(`req:${requestId}`);
    setBoardError(null);
    try {
      await resolveStaffServiceRequest(token, requestId);
      await loadBoard();
    } catch (error) {
      if (error instanceof StaffApiClientError) {
        if (error.status === 401) {
          handleUnauthorized();
          return;
        }
        setBoardError(error.message);
        await loadBoard();
      } else {
        setBoardError("Không thể xử lý yêu cầu bàn.");
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleMenuItem = async (itemId: string, nextAvailable: boolean) => {
    if (!token) {
      handleUnauthorized();
      return;
    }
    setBusyKey(`menuItem:${itemId}`);
    setBoardError(null);
    try {
      const updated = await toggleStaffMenuItemAvailability(token, itemId, nextAvailable);
      setMenuAvailability((prev) =>
        prev
          ? {
              ...prev,
              categories: prev.categories.map((cat) => ({
                ...cat,
                items: cat.items.map((item) =>
                  item.id === updated.item.id
                    ? { ...item, isAvailable: updated.item.isAvailable }
                    : item,
                ),
              })),
            }
          : prev,
      );
    } catch (error) {
      if (error instanceof StaffApiClientError) {
        if (error.status === 401) {
          handleUnauthorized();
          return;
        }
        setBoardError(error.message);
      } else {
        setBoardError("Không thể cập nhật trạng thái món.");
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleModifierOption = async (optionId: string, nextAvailable: boolean) => {
    if (!token) {
      handleUnauthorized();
      return;
    }
    setBusyKey(`modOpt:${optionId}`);
    setBoardError(null);
    try {
      const updated = await toggleStaffModifierOptionAvailability(token, optionId, nextAvailable);
      setMenuAvailability((prev) =>
        prev
          ? {
              ...prev,
              modifierGroups: prev.modifierGroups.map((group) => ({
                ...group,
                options: group.options.map((opt) =>
                  opt.id === updated.option.id
                    ? { ...opt, isAvailable: updated.option.isAvailable }
                    : opt,
                ),
              })),
            }
          : prev,
      );
    } catch (error) {
      if (error instanceof StaffApiClientError) {
        if (error.status === 401) {
          handleUnauthorized();
          return;
        }
        setBoardError(error.message);
      } else {
        setBoardError("Không thể cập nhật trạng thái tùy chọn.");
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleHistory = () => {
    const next = !includeHistory;
    includeHistoryRef.current = next;
    setIncludeHistory(next);
    void loadBoard({ showSpinner: true, history: next });
  };

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    if (next) {
      playStaffNotificationBeep();
    }
  };

  const groupedTables = useMemo(
    () => groupTablesByArea(boardData?.tables ?? []),
    [boardData?.tables],
  );

  if (loading) {
    return (
      <main className="mx-auto flex min-h-screen max-w-6xl items-center justify-center px-4 py-12">
        <p className="text-sm font-medium text-stone-600">Đang tải bảng điều phối Bếp/Quầy...</p>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-stone-50 pb-12">
      <header className="sticky top-0 z-20 border-b border-stone-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold text-stone-900">Điều phối Bếp / Quầy</h1>
                {currentUser ? (
                  <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-semibold text-stone-700">
                    {currentUser.fullName} ({currentUser.role})
                  </span>
                ) : null}
              </div>
              <p className="text-xs text-stone-500">
                Tự động cập nhật mỗi 5s
                {boardData?.generatedAt
                  ? ` · Cập nhật lúc ${formatRequestTime(boardData.generatedAt)}`
                  : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleToggleSound}
              aria-pressed={soundEnabled}
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                soundEnabled
                  ? "border-amber-300 bg-amber-50 text-amber-900"
                  : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50"
              }`}
            >
              {soundEnabled ? "Âm báo: Bật" : "Âm báo: Tắt"}
            </button>
            <button
              type="button"
              disabled={refreshing}
              onClick={() => {
                void loadBoard({ showSpinner: true });
                if (activeTab === "availability") {
                  void loadMenuAvailability();
                }
              }}
              className="rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-60"
            >
              {refreshing ? "Đang làm mới..." : "Làm mới"}
            </button>
            {currentUser?.role === "ADMIN" && onNavigateAdmin ? (
              <button
                type="button"
                onClick={onNavigateAdmin}
                className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                Quản trị
              </button>
            ) : null}
            <button
              type="button"
              onClick={onNavigateHome}
              className="rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-100"
            >
              Trang chủ
            </button>
            <button
              type="button"
              onClick={() => {
                clearStoredStaffToken();
                onRequireLogin();
              }}
              className="rounded-xl bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800"
            >
              Đăng xuất
            </button>
          </div>
        </div>

        <nav className="mx-auto flex max-w-6xl gap-1.5 overflow-x-auto px-4 pb-2.5">
          <button
            type="button"
            onClick={() => setActiveTab("orders")}
            className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              activeTab === "orders"
                ? "bg-amber-600 text-white"
                : "bg-stone-100 text-stone-700 hover:bg-stone-200"
            }`}
          >
            Đơn hàng ({boardData?.orders.length ?? 0})
            {(boardData?.counts.pendingOrders ?? 0) > 0 ? (
              <span className="ml-1.5 rounded-full bg-white/25 px-1.5 py-0.5 text-[11px]">
                {boardData?.counts.pendingOrders} chờ duyệt
              </span>
            ) : null}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("requests")}
            className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              activeTab === "requests"
                ? "bg-amber-600 text-white"
                : "bg-stone-100 text-stone-700 hover:bg-stone-200"
            }`}
          >
            Yêu cầu bàn ({boardData?.counts.openServiceRequests ?? 0})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("tables")}
            className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              activeTab === "tables"
                ? "bg-amber-600 text-white"
                : "bg-stone-100 text-stone-700 hover:bg-stone-200"
            }`}
          >
            Sơ đồ bàn ({boardData?.counts.occupiedTables ?? 0}/{boardData?.counts.totalTables ?? 0})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("availability")}
            className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              activeTab === "availability"
                ? "bg-amber-600 text-white"
                : "bg-stone-100 text-stone-700 hover:bg-stone-200"
            }`}
          >
            Hết món
          </button>
        </nav>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-5 px-4 pt-5">
        {boardError ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          >
            <span>{boardError}</span>
            <button
              type="button"
              onClick={() => setBoardError(null)}
              className="shrink-0 text-xs font-semibold underline"
            >
              Đóng
            </button>
          </div>
        ) : null}

        {boardNotice ? (
          <output className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
            <span>{boardNotice}</span>
            <button
              type="button"
              onClick={() => setBoardNotice(null)}
              className="shrink-0 text-xs font-semibold underline"
            >
              Đóng
            </button>
          </output>
        ) : null}

        {activeTab === "orders" ? (
          <section className="flex flex-col gap-5">
            <div className="flex items-center justify-between">
              <p className="text-xs text-stone-500">
                Hiển thị theo thứ tự FIFO (đơn vào trước nằm trên).
              </p>
              <button
                type="button"
                onClick={handleToggleHistory}
                aria-pressed={includeHistory}
                className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  includeHistory
                    ? "border-stone-800 bg-stone-800 text-white"
                    : "border-stone-200 bg-white text-stone-700 hover:bg-stone-100"
                }`}
              >
                {includeHistory ? "Ẩn lịch sử trong ngày" : "Xem lịch sử trong ngày"}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {ORDER_QUEUES.map((queue) => {
                const queueOrders = (boardData?.orders ?? []).filter(
                  (order) => order.status === queue.status,
                );
                return (
                  <div
                    key={queue.status}
                    className="flex flex-col gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
                  >
                    <div className="flex items-center justify-between border-b border-stone-100 pb-2.5">
                      <h2 className="text-sm font-bold text-stone-900">{queue.title}</h2>
                      <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-semibold text-stone-700">
                        {queueOrders.length}
                      </span>
                    </div>

                    {queueOrders.length === 0 ? (
                      <p className="py-4 text-center text-xs text-stone-400">{queue.emptyText}</p>
                    ) : (
                      <div className="flex flex-col gap-3">
                        {queueOrders.map((order) => {
                          const badge = getStaffOrderBadge(order.status);
                          const locationNotice = getStaffLocationNotice(order);
                          const sessionActionable = isStaffSessionActionable(order.sessionStatus);
                          const allowedActions = sessionActionable
                            ? getAllowedOrderActions(
                                order.status,
                                order.items.map((item) => item.status),
                              )
                            : [];
                          return (
                            <article
                              key={order.id}
                              className="rounded-xl border border-stone-200 bg-stone-50/70 p-3.5"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-sm font-bold text-stone-900">
                                      {order.tableName} ({order.tableCode})
                                    </span>
                                    <span className="text-xs text-stone-500">
                                      · Đợt #{order.orderNumber}
                                    </span>
                                    {order.areaName ? (
                                      <span className="text-xs text-stone-500">
                                        · {order.areaName}
                                      </span>
                                    ) : null}
                                    {!sessionActionable ? (
                                      <span className="rounded-full bg-stone-200 px-2 py-0.5 text-[11px] font-medium text-stone-600">
                                        Phiên đã đóng
                                      </span>
                                    ) : null}
                                  </div>
                                  <p className="mt-0.5 text-xs text-stone-500">
                                    Phiên {order.sessionCode}
                                    {order.guestName ? ` · Khách: ${order.guestName}` : ""}
                                    {` · ${formatRequestTime(order.createdAt)}`}
                                  </p>
                                </div>
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${badge.className}`}
                                >
                                  {badge.label}
                                </span>
                              </div>

                              {locationNotice ? (
                                <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
                                  <p className="font-semibold">{locationNotice.label}</p>
                                  {locationNotice.meta ? (
                                    <p className="text-[11px] text-amber-800">
                                      {locationNotice.meta}
                                    </p>
                                  ) : null}
                                </div>
                              ) : null}

                              {order.note ? (
                                <p className="mt-2 rounded-lg bg-white px-2.5 py-1.5 text-xs text-stone-700">
                                  <span className="font-semibold">Ghi chú đợt:</span> {order.note}
                                </p>
                              ) : null}

                              <ul className="mt-3 flex flex-col gap-2">
                                {order.items.map((item) => {
                                  const itemBadge = getStaffOrderItemBadge(item.status);
                                  const itemTargets = sessionActionable
                                    ? getAllowedOrderItemTargets(order.status, item.status)
                                    : [];
                                  return (
                                    <li
                                      key={item.id}
                                      className="rounded-lg border border-stone-200 bg-white p-2.5"
                                    >
                                      <div className="flex flex-wrap items-start justify-between gap-2">
                                        <div className="min-w-0 flex-1">
                                          <p className="text-sm font-medium text-stone-900">
                                            <span className="font-bold">{item.quantity}×</span>{" "}
                                            {item.itemNameSnapshot}
                                          </p>
                                          {item.modifiersSnapshot.length > 0 ? (
                                            <p className="mt-0.5 text-xs text-stone-500">
                                              {item.modifiersSnapshot
                                                .map((m) => `${m.group}: ${m.option}`)
                                                .join(" · ")}
                                            </p>
                                          ) : null}
                                          {item.note ? (
                                            <p className="mt-0.5 text-xs text-amber-800">
                                              Ghi chú: {item.note}
                                            </p>
                                          ) : null}
                                          {item.cancelReason ? (
                                            <p className="mt-0.5 text-xs text-rose-700">
                                              Lý do hủy: {item.cancelReason}
                                            </p>
                                          ) : null}
                                        </div>
                                        <div className="flex flex-col items-end gap-1">
                                          <span
                                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${itemBadge.className}`}
                                          >
                                            {itemBadge.label}
                                          </span>
                                          <span className="text-xs font-medium text-stone-600">
                                            {formatVnd(item.lineTotal)}
                                          </span>
                                        </div>
                                      </div>

                                      {itemTargets.length > 0 ? (
                                        <div className="mt-2 flex flex-wrap gap-1.5">
                                          {itemTargets.map((target) => {
                                            const itemKey = `item:${item.id}:${target}`;
                                            return (
                                              <button
                                                key={target}
                                                type="button"
                                                disabled={busyKey === itemKey}
                                                onClick={() =>
                                                  void handleItemDirectTransition(
                                                    order,
                                                    item,
                                                    target,
                                                  )
                                                }
                                                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition disabled:opacity-50 ${getItemTargetClass(target)}`}
                                              >
                                                {getItemTargetLabel(target)}
                                              </button>
                                            );
                                          })}
                                        </div>
                                      ) : null}
                                    </li>
                                  );
                                })}
                              </ul>

                              {allowedActions.length > 0 ? (
                                <div className="mt-3 flex flex-wrap gap-2 border-t border-stone-200 pt-2.5">
                                  {allowedActions.map((action) => {
                                    const orderKey = `order:${order.id}:${action}`;
                                    return (
                                      <button
                                        key={action}
                                        type="button"
                                        disabled={busyKey === orderKey}
                                        onClick={() => void handleOrderDirectAction(order, action)}
                                        className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${getOrderActionClass(action)}`}
                                      >
                                        {getOrderActionLabel(action)}
                                      </button>
                                    );
                                  })}
                                </div>
                              ) : null}
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {includeHistory ? (
              <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
                <h2 className="text-sm font-bold text-stone-900">
                  Lịch sử đơn trong ngày ({boardData?.historyOrders.length ?? 0})
                </h2>
                {(boardData?.historyOrders.length ?? 0) === 0 ? (
                  <p className="mt-3 text-xs text-stone-400">
                    Chưa có đơn hoàn tất/từ chối/hủy nào trong ngày hôm nay.
                  </p>
                ) : (
                  <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    {(boardData?.historyOrders ?? []).map((order) => {
                      const badge = getStaffOrderBadge(order.status);
                      return (
                        <article
                          key={order.id}
                          className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-stone-800">
                              {order.tableName} · Đợt #{order.orderNumber} ({order.sessionCode})
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 font-semibold ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          </div>
                          <p className="mt-1 text-stone-500">
                            Tạo lúc {formatRequestTime(order.createdAt)} · {order.items.length} món
                          </p>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            ) : null}
          </section>
        ) : null}

        {activeTab === "requests" ? (
          <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
            <h2 className="text-sm font-bold text-stone-900">
              Yêu cầu phục vụ đang mở ({boardData?.serviceRequests.length ?? 0})
            </h2>
            {(boardData?.serviceRequests.length ?? 0) === 0 ? (
              <p className="py-8 text-center text-sm text-stone-400">
                Hiện không có bàn nào đang gọi nhân viên.
              </p>
            ) : (
              <div className="mt-3 flex flex-col gap-2.5">
                {(boardData?.serviceRequests ?? []).map((req) => (
                  <div
                    key={req.id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 ${
                      req.type === "REQUEST_BILL"
                        ? "border-sky-200 bg-sky-50/70"
                        : "border-amber-200 bg-amber-50/70"
                    }`}
                  >
                    <div>
                      <p className="text-sm font-bold text-stone-900">
                        {req.tableName} ({req.tableCode}){req.areaName ? ` · ${req.areaName}` : ""}
                      </p>
                      <p className="mt-0.5 text-xs text-stone-600">
                        Loại: {getServiceRequestTypeLabel(req.type)} · Phiên {req.sessionCode} ·{" "}
                        {formatRequestTime(req.createdAt)}
                      </p>
                      {req.note ? (
                        <p className="mt-1 text-sm text-stone-800">Ghi chú: {req.note}</p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {req.type === "REQUEST_BILL" ? (
                        <button
                          type="button"
                          onClick={() =>
                            openCheckoutModal(
                              req.tableSessionId,
                              req.note?.includes("Chuyển khoản") ? "BANK_TRANSFER" : "CASH",
                            )
                          }
                          className="rounded-xl bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-800"
                        >
                          Mở hóa đơn & Thu tiền
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={busyKey === `req:${req.id}`}
                        onClick={() => void handleResolveRequest(req.id)}
                        className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        Đã xử lý
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : null}

        {activeTab === "tables" ? (
          <section className="flex flex-col gap-4">
            {groupedTables.map((group) => (
              <div
                key={group.areaName}
                className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
              >
                <h2 className="text-sm font-bold text-stone-900">{group.areaName}</h2>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {group.tables.map((table) => {
                    const sessionBadge = getStaffTableSessionBadge(table.activeSession);
                    return (
                      <article
                        key={table.id}
                        className={`rounded-xl border p-3.5 ${
                          table.activeSession
                            ? "border-emerald-200 bg-emerald-50/40"
                            : "border-stone-200 bg-stone-50"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-bold text-stone-900">{table.name}</h3>
                            <p className="text-xs text-stone-500">
                              {table.code} · {table.capacity} chỗ
                            </p>
                          </div>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${sessionBadge.className}`}
                          >
                            {sessionBadge.label}
                          </span>
                        </div>

                        {table.activeSession ? (
                          <div className="mt-3 flex flex-col gap-1.5 border-t border-stone-200/70 pt-2.5 text-xs">
                            <p className="text-stone-600">
                              Phiên:{" "}
                              <span className="font-semibold">
                                {table.activeSession.sessionCode}
                              </span>
                            </p>
                            <p className="text-stone-600">
                              Đơn hoạt động: {table.activeSession.activeOrdersCount}
                              {table.activeSession.pendingOrdersCount > 0
                                ? ` (${table.activeSession.pendingOrdersCount} chờ duyệt)`
                                : ""}
                            </p>
                            <div className="flex flex-wrap gap-1">
                              {table.activeSession.hasOpenCallStaff ? (
                                <span className="w-fit rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                                  Đang gọi nhân viên
                                </span>
                              ) : null}
                              {table.activeSession.hasOpenBillRequest ? (
                                <span className="w-fit rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-900">
                                  Đang gọi thanh toán
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-0.5 text-sm font-bold text-stone-900">
                              Tạm tính: {formatVnd(table.activeSession.sessionSubtotalAmount)}
                            </p>
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => openCheckoutModal(table.activeSession?.id ?? "")}
                                className="rounded-lg bg-sky-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-800"
                              >
                                Thanh toán / Hóa đơn
                              </button>
                              <button
                                type="button"
                                onClick={() => openTransferModal(table.activeSession?.id ?? "")}
                                className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-100"
                              >
                                Chuyển bàn
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  openCancelSessionModal(table.activeSession?.id ?? "")
                                }
                                className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                              >
                                Hủy phiên
                              </button>
                            </div>
                          </div>
                        ) : (
                          <p className="mt-3 text-xs text-stone-400">Chưa có phiên mở.</p>
                        )}
                      </article>
                    );
                  })}
                </div>
              </div>
            ))}
          </section>
        ) : null}

        {activeTab === "availability" ? (
          <section className="flex flex-col gap-4">
            {!menuAvailability ? (
              <p className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
                Đang tải danh sách món và tùy chọn...
              </p>
            ) : (
              <>
                {menuAvailability.categories.map((category) => (
                  <div
                    key={category.id}
                    className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
                  >
                    <h2 className="text-sm font-bold text-stone-900">{category.name}</h2>
                    {category.items.length === 0 ? (
                      <p className="mt-2 text-xs text-stone-400">Không có món đang bán.</p>
                    ) : (
                      <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
                        {category.items.map((item) => (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 px-3.5 py-2.5"
                          >
                            <div>
                              <p className="text-sm font-semibold text-stone-900">{item.name}</p>
                              <p className="text-xs text-stone-500">{formatVnd(item.basePrice)}</p>
                            </div>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={item.isAvailable}
                              disabled={busyKey === `menuItem:${item.id}`}
                              onClick={() => void handleToggleMenuItem(item.id, !item.isAvailable)}
                              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                                item.isAvailable
                                  ? "bg-emerald-100 text-emerald-900 hover:bg-emerald-200"
                                  : "bg-rose-100 text-rose-800 hover:bg-rose-200"
                              }`}
                            >
                              {item.isAvailable ? "Còn món" : "Hết món"}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}

                <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
                  <h2 className="text-sm font-bold text-stone-900">Tùy chọn / Topping</h2>
                  <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
                    {menuAvailability.modifierGroups.map((group) => (
                      <div key={group.id} className="rounded-xl border border-stone-200 p-3">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-stone-500">
                          {group.name}
                        </h3>
                        <div className="mt-2 flex flex-col gap-2">
                          {group.options.map((opt) => (
                            <div
                              key={opt.id}
                              className="flex items-center justify-between gap-2 text-sm"
                            >
                              <span className="text-stone-800">
                                {opt.name}
                                {opt.priceDelta > 0 ? ` (+${formatVnd(opt.priceDelta)})` : ""}
                              </span>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={opt.isAvailable}
                                disabled={busyKey === `modOpt:${opt.id}`}
                                onClick={() =>
                                  void handleToggleModifierOption(opt.id, !opt.isAvailable)
                                }
                                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition disabled:opacity-50 ${
                                  opt.isAvailable
                                    ? "bg-emerald-100 text-emerald-900 hover:bg-emerald-200"
                                    : "bg-rose-100 text-rose-800 hover:bg-rose-200"
                                }`}
                              >
                                {opt.isAvailable ? "Còn" : "Hết"}
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </section>
        ) : null}
      </main>

      <StaffCancelOrderModal
        target={cancelModalTarget}
        orders={boardData?.orders ?? []}
        token={token}
        onClose={closeCancelModal}
        onUnauthorized={handleUnauthorized}
        onSuccess={loadBoard}
        onRefreshBoard={triggerBoardRefresh}
      />

      <StaffCheckoutBillModal
        request={checkoutModalRequest}
        token={token}
        onClose={closeCheckoutModal}
        onUnauthorized={handleUnauthorized}
        onSuccess={handleSessionModalSuccess}
        onRefreshBoard={triggerBoardRefresh}
      />

      <StaffTransferTableModal
        sessionId={transferSessionId}
        tables={boardData?.tables ?? []}
        token={token}
        onClose={closeTransferModal}
        onUnauthorized={handleUnauthorized}
        onSuccess={handleSessionModalSuccess}
        onRefreshBoard={triggerBoardRefresh}
      />

      <StaffCancelSessionModal
        sessionId={cancelSessionId}
        tables={boardData?.tables ?? []}
        token={token}
        onClose={closeCancelSessionModal}
        onUnauthorized={handleUnauthorized}
        onSuccess={handleSessionModalSuccess}
        onRefreshBoard={triggerBoardRefresh}
      />
    </div>
  );
}
