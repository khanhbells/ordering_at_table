import {
  CANCEL_REASON_MAX_LENGTH,
  type OrderItemStatus,
  type OrderStatus,
  PAYMENT_REFERENCE_MAX_LENGTH,
  type PaymentMethod,
  STAFF_POLL_INTERVAL_MS,
  type StaffBoardResponse,
  type StaffMenuAvailabilityResponse,
  type StaffOrderAction,
  type StaffOrderInfo,
  type StaffOrderItemInfo,
  type StaffSessionBillResponse,
  type StaffUserInfo,
  calculateBillBreakdown,
  getAllowedOrderActions,
  getAllowedOrderItemTargets,
} from "@ordering-at-table/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ModalDialog } from "../components/ModalDialog.js";
import { VietQrCard } from "../components/VietQrCard.js";
import { formatVnd } from "../lib/currency.js";
import { formatRequestTime } from "../lib/guestView.js";
import {
  StaffApiClientError,
  cancelStaffSession,
  checkoutStaffSession,
  clearStoredStaffToken,
  fetchStaffBoard,
  fetchStaffMe,
  fetchStaffMenuAvailability,
  fetchStaffSessionBill,
  getStoredStaffToken,
  resolveStaffServiceRequest,
  toggleStaffMenuItemAvailability,
  toggleStaffModifierOptionAvailability,
  transferStaffSessionTable,
  updateStaffOrderItemStatus,
  updateStaffOrderStatus,
} from "../lib/staffApi.js";
import {
  QUICK_CANCEL_REASON_CHIPS,
  QUICK_SESSION_CANCEL_CHIPS,
  type StaffAlertSnapshot,
  type StaffCancelModalTarget,
  appendQuickCancelReason,
  buildStaffAlertSnapshot,
  findStaffOrderById,
  findStaffOrderItemById,
  findStaffTableBySessionId,
  getServiceRequestTypeLabel,
  getStaffLocationNotice,
  getStaffOrderBadge,
  getStaffOrderItemBadge,
  getStaffTableSessionBadge,
  getTransferTargetTables,
  groupTablesByArea,
  hasNewStaffAlert,
  isStaffSessionActionable,
  parseDiscountInput,
  playStaffNotificationBeep,
} from "../lib/staffView.js";

type StaffTabKey = "orders" | "requests" | "tables" | "availability";

interface StaffBoardPageProps {
  initialUser?: StaffUserInfo | null;
  onRequireLogin: () => void;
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
  onRequireLogin,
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
  const [boardNotice, setBoardNotice] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Modal state stores IDs only (G2) with inline modal error state (G1)
  const [cancelModalTarget, setCancelModalTarget] = useState<StaffCancelModalTarget | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalSubmitting, setModalSubmitting] = useState(false);

  // Checkout / Bill modal state
  const [checkoutSessionId, setCheckoutSessionId] = useState<string | null>(null);
  const [billData, setBillData] = useState<StaffSessionBillResponse | null>(null);
  const [billLoading, setBillLoading] = useState(false);
  const [billError, setBillError] = useState<string | null>(null);
  const [checkoutMethod, setCheckoutMethod] = useState<PaymentMethod>("CASH");
  const [discountInput, setDiscountInput] = useState("");
  const [referenceCodeInput, setReferenceCodeInput] = useState("");
  const [confirmUnservedCheckout, setConfirmUnservedCheckout] = useState(false);
  const [checkoutSubmitting, setCheckoutSubmitting] = useState(false);

  // Transfer table modal state (stores sessionId only per G2)
  const [transferSessionId, setTransferSessionId] = useState<string | null>(null);
  const [targetTableId, setTargetTableId] = useState("");
  const [transferError, setTransferError] = useState<string | null>(null);
  const [transferSubmitting, setTransferSubmitting] = useState(false);

  // Cancel session modal state (stores sessionId only per G2)
  const [cancelSessionId, setCancelSessionId] = useState<string | null>(null);
  const [cancelSessionReason, setCancelSessionReason] = useState("");
  const [cancelSessionError, setCancelSessionError] = useState<string | null>(null);
  const [cancelSessionSubmitting, setCancelSessionSubmitting] = useState(false);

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

  // Look up latest order/item snapshot from boardData by ID (G2)
  const modalContext = useMemo(() => {
    if (!cancelModalTarget || !boardData) {
      return null;
    }
    if (cancelModalTarget.kind === "order") {
      const order = findStaffOrderById(boardData.orders, cancelModalTarget.orderId);
      if (!order || !isStaffSessionActionable(order.sessionStatus)) {
        return { kind: "stale" as const };
      }
      const allowed = getAllowedOrderActions(
        order.status,
        order.items.map((item) => item.status),
      );
      if (!allowed.includes(cancelModalTarget.mode)) {
        return { kind: "stale" as const };
      }
      return {
        kind: "order" as const,
        mode: cancelModalTarget.mode,
        order,
      };
    }
    const match = findStaffOrderItemById(boardData.orders, cancelModalTarget.itemId);
    if (!match || !isStaffSessionActionable(match.order.sessionStatus)) {
      return { kind: "stale" as const };
    }
    const allowedTargets = getAllowedOrderItemTargets(match.order.status, match.item.status);
    if (!allowedTargets.includes("CANCELLED")) {
      return { kind: "stale" as const };
    }
    return {
      kind: "item" as const,
      order: match.order,
      item: match.item,
    };
  }, [boardData, cancelModalTarget]);

  const openOrderCancelModal = (order: StaffOrderInfo, mode: "REJECT" | "CANCEL") => {
    setCancelModalTarget({ kind: "order", orderId: order.id, mode });
    setCancelReason("");
    setModalError(null);
  };

  const openItemCancelModal = (order: StaffOrderInfo, item: StaffOrderItemInfo) => {
    setCancelModalTarget({ kind: "item", orderId: order.id, itemId: item.id });
    setCancelReason("");
    setModalError(null);
  };

  const closeCancelModal = () => {
    if (modalSubmitting) {
      return;
    }
    setCancelModalTarget(null);
    setCancelReason("");
    setModalError(null);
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

  const handleSubmitCancelModal = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) {
      handleUnauthorized();
      return;
    }
    if (!cancelModalTarget || !modalContext || modalContext.kind === "stale") {
      setModalError("Đơn hoặc món đã thay đổi trạng thái. Vui lòng đóng và tải lại.");
      return;
    }

    const trimmedReason = cancelReason.trim();
    if (trimmedReason.length === 0) {
      setModalError("Vui lòng nhập lý do hủy/từ chối.");
      return;
    }
    if (trimmedReason.length > CANCEL_REASON_MAX_LENGTH) {
      setModalError(`Lý do tối đa ${CANCEL_REASON_MAX_LENGTH} ký tự.`);
      return;
    }

    setModalSubmitting(true);
    setModalError(null);
    try {
      if (modalContext.kind === "order") {
        await updateStaffOrderStatus(token, modalContext.order.id, {
          action: modalContext.mode,
          cancelReason: trimmedReason,
          expectedStatus: modalContext.order.status,
        });
      } else {
        await updateStaffOrderItemStatus(token, modalContext.item.id, {
          status: "CANCELLED",
          cancelReason: trimmedReason,
          expectedStatus: modalContext.item.status,
        });
      }
      setCancelModalTarget(null);
      setCancelReason("");
      await loadBoard();
    } catch (error) {
      if (error instanceof StaffApiClientError) {
        if (error.status === 401) {
          setCancelModalTarget(null);
          handleUnauthorized();
          return;
        }
        // Display error inline inside modal (G1)
        setModalError(error.message);
        void loadBoard();
      } else {
        setModalError("Không thể gửi yêu cầu. Vui lòng thử lại.");
      }
    } finally {
      setModalSubmitting(false);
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

  const transferSourceTable = useMemo(
    () => findStaffTableBySessionId(boardData?.tables ?? [], transferSessionId),
    [boardData?.tables, transferSessionId],
  );

  const transferTargetTables = useMemo(
    () =>
      transferSourceTable
        ? getTransferTargetTables(boardData?.tables ?? [], transferSourceTable.id)
        : [],
    [boardData?.tables, transferSourceTable],
  );

  const cancelSessionTable = useMemo(
    () => findStaffTableBySessionId(boardData?.tables ?? [], cancelSessionId),
    [boardData?.tables, cancelSessionId],
  );

  const discountParse = useMemo(
    () => parseDiscountInput(discountInput, billData?.subtotalAmount ?? 0),
    [discountInput, billData?.subtotalAmount],
  );

  const liveCheckoutBreakdown = useMemo(
    () =>
      calculateBillBreakdown({
        subtotalAmount: billData?.subtotalAmount ?? 0,
        discountAmount: discountParse.valid ? discountParse.amount : 0,
        taxRateBps: billData?.taxRateBps ?? 0,
      }),
    [billData?.subtotalAmount, billData?.taxRateBps, discountParse],
  );

  const openCheckoutModal = async (sessionId: string, preferredMethod: PaymentMethod = "CASH") => {
    if (!token) {
      handleUnauthorized();
      return;
    }
    setCheckoutSessionId(sessionId);
    setBillData(null);
    setBillError(null);
    setBillLoading(true);
    setCheckoutMethod(preferredMethod);
    setDiscountInput("");
    setReferenceCodeInput("");
    setConfirmUnservedCheckout(false);
    setBoardNotice(null);

    try {
      const data = await fetchStaffSessionBill(token, sessionId);
      setBillData(data);
      const hasBankRequest = data.openServiceRequests.some(
        (req) => req.type === "REQUEST_BILL" && req.note?.includes("Chuyển khoản"),
      );
      if (hasBankRequest && data.vietqr) {
        setCheckoutMethod("BANK_TRANSFER");
      }
    } catch (error) {
      if (error instanceof StaffApiClientError) {
        if (error.status === 401) {
          setCheckoutSessionId(null);
          handleUnauthorized();
          return;
        }
        setBillError(error.message);
      } else {
        setBillError("Không thể tải chi tiết hóa đơn. Vui lòng thử lại.");
      }
    } finally {
      setBillLoading(false);
    }
  };

  const closeCheckoutModal = () => {
    if (checkoutSubmitting) {
      return;
    }
    setCheckoutSessionId(null);
    setBillData(null);
    setBillError(null);
  };

  const handleSubmitCheckout = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) {
      handleUnauthorized();
      return;
    }
    if (!billData || !checkoutSessionId) {
      setBillError("Không có dữ liệu hóa đơn để thanh toán.");
      return;
    }
    if (billData.hasPendingOrders) {
      setBillError(
        "Còn đơn hàng đang chờ duyệt. Vui lòng duyệt hoặc từ chối hết trước khi thu tiền.",
      );
      return;
    }
    if (!discountParse.valid) {
      setBillError(discountParse.message);
      return;
    }
    if (billData.unservedActiveItemsCount > 0 && !confirmUnservedCheckout) {
      setBillError(
        `Vui lòng tích xác nhận vẫn thu tiền khi còn ${billData.unservedActiveItemsCount} món chưa phục vụ.`,
      );
      return;
    }

    setCheckoutSubmitting(true);
    setBillError(null);
    try {
      const result = await checkoutStaffSession(token, checkoutSessionId, {
        method: checkoutMethod,
        discountAmount: discountParse.amount,
        referenceCode: referenceCodeInput.trim() || null,
      });
      setCheckoutSessionId(null);
      setBillData(null);
      setBoardNotice(
        `Đã thu ${formatVnd(result.payment.totalAmount)} (${result.payment.method === "BANK_TRANSFER" ? "VietQR" : "Tiền mặt"}) và đóng phiên ${result.session.sessionCode}.`,
      );
      await loadBoard();
    } catch (error) {
      if (error instanceof StaffApiClientError) {
        if (error.status === 401) {
          setCheckoutSessionId(null);
          handleUnauthorized();
          return;
        }
        setBillError(error.message);
        void loadBoard();
      } else {
        setBillError("Không thể ghi nhận thanh toán. Vui lòng thử lại.");
      }
    } finally {
      setCheckoutSubmitting(false);
    }
  };

  const openTransferModal = (sessionId: string) => {
    const source = findStaffTableBySessionId(boardData?.tables ?? [], sessionId);
    const candidates = source ? getTransferTargetTables(boardData?.tables ?? [], source.id) : [];
    setTransferSessionId(sessionId);
    setTargetTableId(candidates[0]?.id ?? "");
    setTransferError(null);
    setBoardNotice(null);
  };

  const closeTransferModal = () => {
    if (transferSubmitting) {
      return;
    }
    setTransferSessionId(null);
    setTargetTableId("");
    setTransferError(null);
  };

  const handleSubmitTransfer = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) {
      handleUnauthorized();
      return;
    }
    if (!transferSessionId || !transferSourceTable) {
      setTransferError("Phiên bàn vừa đóng hoặc không còn hoạt động.");
      return;
    }
    if (!targetTableId) {
      setTransferError("Vui lòng chọn bàn đích còn trống.");
      return;
    }

    setTransferSubmitting(true);
    setTransferError(null);
    try {
      const result = await transferStaffSessionTable(token, transferSessionId, { targetTableId });
      setTransferSessionId(null);
      setTargetTableId("");
      setBoardNotice(
        `Đã chuyển phiên ${result.session.sessionCode} từ ${transferSourceTable.name} sang ${result.toTable.name}.`,
      );
      await loadBoard();
    } catch (error) {
      if (error instanceof StaffApiClientError) {
        if (error.status === 401) {
          setTransferSessionId(null);
          handleUnauthorized();
          return;
        }
        setTransferError(error.message);
        void loadBoard();
      } else {
        setTransferError("Không thể chuyển bàn. Vui lòng thử lại.");
      }
    } finally {
      setTransferSubmitting(false);
    }
  };

  const openCancelSessionModal = (sessionId: string) => {
    setCancelSessionId(sessionId);
    setCancelSessionReason("");
    setCancelSessionError(null);
    setBoardNotice(null);
  };

  const closeCancelSessionModal = () => {
    if (cancelSessionSubmitting) {
      return;
    }
    setCancelSessionId(null);
    setCancelSessionReason("");
    setCancelSessionError(null);
  };

  const handleSubmitCancelSession = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) {
      handleUnauthorized();
      return;
    }
    if (!cancelSessionId || !cancelSessionTable) {
      setCancelSessionError("Phiên bàn vừa đóng hoặc không còn hoạt động.");
      return;
    }
    const trimmedReason = cancelSessionReason.trim();
    if (trimmedReason.length === 0) {
      setCancelSessionError("Vui lòng nhập lý do hủy phiên bàn.");
      return;
    }
    if (trimmedReason.length > CANCEL_REASON_MAX_LENGTH) {
      setCancelSessionError(`Lý do tối đa ${CANCEL_REASON_MAX_LENGTH} ký tự.`);
      return;
    }

    setCancelSessionSubmitting(true);
    setCancelSessionError(null);
    try {
      const result = await cancelStaffSession(token, cancelSessionId, {
        cancelReason: trimmedReason,
      });
      setCancelSessionId(null);
      setCancelSessionReason("");
      setBoardNotice(
        `Đã hủy phiên ${result.session.sessionCode} (${cancelSessionTable.name}) và giải phóng bàn.`,
      );
      await loadBoard();
    } catch (error) {
      if (error instanceof StaffApiClientError) {
        if (error.status === 401) {
          setCancelSessionId(null);
          handleUnauthorized();
          return;
        }
        setCancelSessionError(error.message);
        void loadBoard();
      } else {
        setCancelSessionError("Không thể hủy phiên bàn. Vui lòng thử lại.");
      }
    } finally {
      setCancelSessionSubmitting(false);
    }
  };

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
                            void openCheckoutModal(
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
                                onClick={() =>
                                  void openCheckoutModal(table.activeSession?.id ?? "")
                                }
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

      <ModalDialog
        open={cancelModalTarget !== null}
        onClose={closeCancelModal}
        ariaLabelledBy="staff-cancel-modal-title"
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <h2 id="staff-cancel-modal-title" className="text-lg font-bold text-stone-900">
              {modalContext?.kind === "order"
                ? modalContext.mode === "REJECT"
                  ? `Từ chối đợt #${modalContext.order.orderNumber} (${modalContext.order.tableName})`
                  : `Hủy đợt #${modalContext.order.orderNumber} (${modalContext.order.tableName})`
                : modalContext?.kind === "item"
                  ? `Hủy món: ${modalContext.item.itemNameSnapshot}`
                  : "Xác nhận hủy"}
            </h2>
            <button
              type="button"
              onClick={closeCancelModal}
              className="rounded-lg px-2 py-1 text-xs font-semibold text-stone-500 hover:bg-stone-100"
            >
              Đóng
            </button>
          </div>

          {modalContext?.kind === "stale" ? (
            <div className="flex flex-col gap-3">
              <div
                role="alert"
                className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900"
              >
                Trạng thái đơn/món vừa được cập nhật và không thể thao tác hủy nữa.
              </div>
              <button
                type="button"
                onClick={closeCancelModal}
                className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white"
              >
                Đóng
              </button>
            </div>
          ) : (
            <form
              className="flex flex-col gap-3"
              onSubmit={(event) => void handleSubmitCancelModal(event)}
            >
              {modalError ? (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
                >
                  {modalError}
                </div>
              ) : null}

              <div className="flex flex-wrap gap-1.5">
                {QUICK_CANCEL_REASON_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setCancelReason((prev) => appendQuickCancelReason(prev, chip))}
                    className="rounded-full border border-stone-200 bg-stone-50 px-3 py-1 text-xs font-medium text-stone-700 hover:border-amber-300 hover:bg-amber-50"
                  >
                    + {chip}
                  </button>
                ))}
              </div>

              <label className="flex flex-col gap-1 text-sm font-medium text-stone-700">
                Lý do bắt buộc
                <textarea
                  rows={3}
                  maxLength={CANCEL_REASON_MAX_LENGTH}
                  value={cancelReason}
                  onChange={(event) => setCancelReason(event.target.value)}
                  placeholder="Nhập lý do từ chối hoặc hủy..."
                  className="rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 outline-none focus:border-amber-600"
                />
                <span className="text-right text-xs text-stone-400">
                  {cancelReason.length}/{CANCEL_REASON_MAX_LENGTH}
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={modalSubmitting}
                  onClick={closeCancelModal}
                  className="rounded-xl border border-stone-200 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-100"
                >
                  Bỏ qua
                </button>
                <button
                  type="submit"
                  disabled={modalSubmitting}
                  className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  {modalSubmitting ? "Đang xử lý..." : "Xác nhận"}
                </button>
              </div>
            </form>
          )}
        </div>
      </ModalDialog>

      {/* Checkout & Bill Modal */}
      <ModalDialog
        open={checkoutSessionId !== null}
        onClose={closeCheckoutModal}
        ariaLabelledBy="staff-checkout-modal-title"
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 id="staff-checkout-modal-title" className="text-lg font-bold text-stone-900">
                {billData
                  ? `Hóa đơn ${billData.table.name} (${billData.session.sessionCode})`
                  : "Chi tiết hóa đơn & Thanh toán"}
              </h2>
              {billData ? (
                <p className="text-xs text-stone-500">
                  {billData.table.areaName ? `${billData.table.areaName} · ` : ""}
                  Mở lúc {formatRequestTime(billData.session.openedAt)}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              disabled={checkoutSubmitting}
              onClick={closeCheckoutModal}
              className="rounded-lg px-2 py-1 text-xs font-semibold text-stone-500 hover:bg-stone-100"
            >
              Đóng
            </button>
          </div>

          {billLoading ? (
            <p className="py-8 text-center text-sm text-stone-500">Đang tải hóa đơn...</p>
          ) : !billData ? (
            <div className="space-y-3">
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800"
              >
                {billError ?? "Không thể tải hóa đơn."}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={closeCheckoutModal}
                  className="rounded-xl bg-stone-900 px-4 py-2 text-xs font-semibold text-white"
                >
                  Đóng
                </button>
              </div>
            </div>
          ) : (
            <form
              className="flex flex-col gap-3"
              onSubmit={(event) => void handleSubmitCheckout(event)}
            >
              {billData.orders.length === 0 ? (
                <p className="rounded-xl bg-stone-50 p-3 text-xs text-stone-500">
                  Phiên bàn chưa có món nào. Có thể thu 0đ để đóng bàn hoặc dùng Hủy phiên.
                </p>
              ) : (
                <div className="max-h-52 overflow-y-auto rounded-xl border border-stone-200 bg-stone-50/70 p-3">
                  <ul className="space-y-2 text-xs">
                    {billData.orders.map((order) => {
                      const roundExcluded =
                        order.status === "REJECTED" || order.status === "CANCELLED";
                      return (
                        <li
                          key={order.id}
                          className="space-y-1 border-b border-stone-200 pb-2 last:border-b-0 last:pb-0"
                        >
                          <div className="flex items-center justify-between font-semibold text-stone-700">
                            <span>
                              Đợt #{order.orderNumber} ({getStaffOrderBadge(order.status).label})
                            </span>
                          </div>
                          {order.items.map((item) => {
                            const excluded = roundExcluded || item.status === "CANCELLED";
                            return (
                              <div
                                key={item.id}
                                className={`flex items-start justify-between gap-2 ${
                                  excluded ? "text-stone-400 line-through" : "text-stone-800"
                                }`}
                              >
                                <span>
                                  {item.quantity} × {item.itemNameSnapshot}
                                  {item.modifiersSnapshot.length > 0
                                    ? ` (${item.modifiersSnapshot.map((m) => m.option).join(", ")})`
                                    : ""}
                                </span>
                                <span className="shrink-0 font-semibold">
                                  {formatVnd(item.lineTotal)}
                                </span>
                              </div>
                            );
                          })}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-xs font-medium text-stone-700">
                  Giảm giá (VND)
                  <input
                    type="text"
                    inputMode="numeric"
                    value={discountInput}
                    onChange={(event) => {
                      setBillError(null);
                      setDiscountInput(event.target.value);
                    }}
                    placeholder="0"
                    className="rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 outline-none focus:border-sky-600"
                  />
                </label>
                <div className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs">
                  <div className="flex justify-between text-stone-600">
                    <span>Tạm tính:</span>
                    <span className="font-semibold text-stone-900">
                      {formatVnd(liveCheckoutBreakdown.subtotalAmount)}
                    </span>
                  </div>
                  <div className="mt-1 flex justify-between text-stone-600">
                    <span>Giảm giá:</span>
                    <span className="font-semibold text-rose-700">
                      -{formatVnd(liveCheckoutBreakdown.discountAmount)}
                    </span>
                  </div>
                  <div className="mt-1 flex justify-between text-stone-600">
                    <span>Thuế ({(liveCheckoutBreakdown.taxRateBps / 100).toFixed(0)}%):</span>
                    <span className="font-semibold text-stone-900">
                      {formatVnd(liveCheckoutBreakdown.taxAmount)}
                    </span>
                  </div>
                  <div className="mt-1.5 flex justify-between border-t border-stone-200 pt-1.5 text-sm font-bold text-stone-900">
                    <span>Tổng phải thu:</span>
                    <span className="text-sky-800">
                      {formatVnd(liveCheckoutBreakdown.totalAmount)}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-semibold text-stone-700">
                  Phương thức thanh toán
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setBillError(null);
                      setCheckoutMethod("CASH");
                    }}
                    className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      checkoutMethod === "CASH"
                        ? "border-emerald-600 bg-emerald-50 text-emerald-900"
                        : "border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
                    }`}
                  >
                    Tiền mặt (CASH)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBillError(null);
                      setCheckoutMethod("BANK_TRANSFER");
                    }}
                    className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      checkoutMethod === "BANK_TRANSFER"
                        ? "border-sky-600 bg-sky-50 text-sky-900"
                        : "border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
                    }`}
                  >
                    Chuyển khoản VietQR
                  </button>
                </div>
              </div>

              {checkoutMethod === "BANK_TRANSFER" ? (
                <div className="space-y-2.5">
                  <VietQrCard
                    vietqr={billData.vietqr}
                    amount={liveCheckoutBreakdown.totalAmount}
                    addInfo={billData.session.sessionCode}
                    title="VietQR thu tiền tại quầy"
                  />
                  <label className="flex flex-col gap-1 text-xs font-medium text-stone-700">
                    Mã giao dịch / Tham chiếu (tùy chọn)
                    <input
                      type="text"
                      maxLength={PAYMENT_REFERENCE_MAX_LENGTH}
                      value={referenceCodeInput}
                      onChange={(event) => setReferenceCodeInput(event.target.value)}
                      placeholder="Ví dụ: FT26359..."
                      className="rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 outline-none focus:border-sky-600"
                    />
                  </label>
                </div>
              ) : null}

              {billData.hasPendingOrders ? (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
                >
                  Bàn vẫn còn đơn hàng đang chờ duyệt. Vui lòng duyệt hoặc từ chối hết đơn chờ trước
                  khi thu tiền và đóng bàn.
                </div>
              ) : billData.unservedActiveItemsCount > 0 ? (
                <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                  <input
                    type="checkbox"
                    checked={confirmUnservedCheckout}
                    onChange={(event) => {
                      setBillError(null);
                      setConfirmUnservedCheckout(event.target.checked);
                    }}
                    className="mt-0.5 h-4 w-4 accent-amber-600"
                  />
                  <span>
                    Bàn vẫn còn <strong>{billData.unservedActiveItemsCount}</strong> món chưa đánh
                    dấu đã phục vụ. Tôi xác nhận vẫn thu tiền và đóng bàn.
                  </span>
                </label>
              ) : null}

              {billError ? (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
                >
                  {billError}
                </div>
              ) : null}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={checkoutSubmitting}
                  onClick={closeCheckoutModal}
                  className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={
                    checkoutSubmitting ||
                    billData.hasPendingOrders ||
                    !discountParse.valid ||
                    billData.session.status === "CLOSED" ||
                    billData.session.status === "CANCELLED"
                  }
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {checkoutSubmitting ? "Đang xử lý..." : "Xác nhận đã thu tiền & Đóng bàn"}
                </button>
              </div>
            </form>
          )}
        </div>
      </ModalDialog>

      {/* Transfer Table Modal */}
      <ModalDialog
        open={transferSessionId !== null}
        onClose={closeTransferModal}
        ariaLabelledBy="staff-transfer-modal-title"
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <h2 id="staff-transfer-modal-title" className="text-lg font-bold text-stone-900">
              {transferSourceTable
                ? `Chuyển bàn từ ${transferSourceTable.name} (${transferSourceTable.activeSession?.sessionCode ?? ""})`
                : "Chuyển bàn"}
            </h2>
            <button
              type="button"
              disabled={transferSubmitting}
              onClick={closeTransferModal}
              className="rounded-lg px-2 py-1 text-xs font-semibold text-stone-500 hover:bg-stone-100"
            >
              Đóng
            </button>
          </div>

          {!transferSourceTable ? (
            <div className="space-y-3">
              <div
                role="alert"
                className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
              >
                Phiên bàn vừa đóng hoặc không còn hoạt động.
              </div>
              <button
                type="button"
                onClick={closeTransferModal}
                className="rounded-xl bg-stone-900 px-4 py-2 text-xs font-semibold text-white"
              >
                Đóng
              </button>
            </div>
          ) : (
            <form
              className="flex flex-col gap-3"
              onSubmit={(event) => void handleSubmitTransfer(event)}
            >
              {transferError ? (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
                >
                  {transferError}
                </div>
              ) : null}

              {transferTargetTables.length === 0 ? (
                <p className="rounded-xl bg-stone-50 p-3 text-xs text-stone-600">
                  Hiện không còn bàn trống nào khả dụng để chuyển.
                </p>
              ) : (
                <label className="flex flex-col gap-1 text-xs font-medium text-stone-700">
                  Chọn bàn trống đích
                  <select
                    value={targetTableId}
                    onChange={(event) => {
                      setTransferError(null);
                      setTargetTableId(event.target.value);
                    }}
                    className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-sky-600"
                  >
                    {transferTargetTables.map((candidate) => (
                      <option key={candidate.id} value={candidate.id}>
                        {candidate.name} ({candidate.code})
                        {candidate.areaName ? ` · ${candidate.areaName}` : ""} ·{" "}
                        {candidate.capacity} chỗ
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={transferSubmitting}
                  onClick={closeTransferModal}
                  className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                >
                  Bỏ qua
                </button>
                <button
                  type="submit"
                  disabled={
                    transferSubmitting || transferTargetTables.length === 0 || !targetTableId
                  }
                  className="rounded-xl bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                >
                  {transferSubmitting ? "Đang chuyển..." : "Xác nhận chuyển bàn"}
                </button>
              </div>
            </form>
          )}
        </div>
      </ModalDialog>

      {/* Cancel Session Modal */}
      <ModalDialog
        open={cancelSessionId !== null}
        onClose={closeCancelSessionModal}
        ariaLabelledBy="staff-cancel-session-modal-title"
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <h2 id="staff-cancel-session-modal-title" className="text-lg font-bold text-stone-900">
              {cancelSessionTable
                ? `Hủy phiên ${cancelSessionTable.name} (${cancelSessionTable.activeSession?.sessionCode ?? ""})`
                : "Hủy phiên bàn"}
            </h2>
            <button
              type="button"
              disabled={cancelSessionSubmitting}
              onClick={closeCancelSessionModal}
              className="rounded-lg px-2 py-1 text-xs font-semibold text-stone-500 hover:bg-stone-100"
            >
              Đóng
            </button>
          </div>

          {!cancelSessionTable ? (
            <div className="space-y-3">
              <div
                role="alert"
                className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
              >
                Phiên bàn vừa đóng hoặc không còn hoạt động.
              </div>
              <button
                type="button"
                onClick={closeCancelSessionModal}
                className="rounded-xl bg-stone-900 px-4 py-2 text-xs font-semibold text-white"
              >
                Đóng
              </button>
            </div>
          ) : (
            <form
              className="flex flex-col gap-3"
              onSubmit={(event) => void handleSubmitCancelSession(event)}
            >
              <p className="text-xs text-stone-600">
                Chỉ hủy được phiên chưa có món nào đã phục vụ (SERVED). Toàn bộ đơn/món chưa hủy và
                yêu cầu phục vụ đang mở sẽ được đóng sạch sẽ.
              </p>

              {cancelSessionError ? (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
                >
                  {cancelSessionError}
                </div>
              ) : null}

              <div className="flex flex-wrap gap-1.5">
                {QUICK_SESSION_CANCEL_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() =>
                      setCancelSessionReason((prev) => appendQuickCancelReason(prev, chip))
                    }
                    className="rounded-full border border-stone-200 bg-stone-50 px-3 py-1 text-xs font-medium text-stone-700 hover:border-rose-300 hover:bg-rose-50"
                  >
                    + {chip}
                  </button>
                ))}
              </div>

              <label className="flex flex-col gap-1 text-xs font-medium text-stone-700">
                Lý do hủy phiên bắt buộc
                <textarea
                  rows={3}
                  maxLength={CANCEL_REASON_MAX_LENGTH}
                  value={cancelSessionReason}
                  onChange={(event) => {
                    setCancelSessionError(null);
                    setCancelSessionReason(event.target.value);
                  }}
                  placeholder="Nhập lý do hủy phiên bàn..."
                  className="rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 outline-none focus:border-rose-600"
                />
                <span className="text-right text-xs text-stone-400">
                  {cancelSessionReason.length}/{CANCEL_REASON_MAX_LENGTH}
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={cancelSessionSubmitting}
                  onClick={closeCancelSessionModal}
                  className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                >
                  Bỏ qua
                </button>
                <button
                  type="submit"
                  disabled={cancelSessionSubmitting}
                  className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  {cancelSessionSubmitting ? "Đang hủy..." : "Xác nhận hủy phiên"}
                </button>
              </div>
            </form>
          )}
        </div>
      </ModalDialog>
    </div>
  );
}
