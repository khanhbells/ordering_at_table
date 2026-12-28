import {
  type OrderItemStatus,
  STAFF_POLL_INTERVAL_MS,
  type StaffBoardResponse,
  type StaffMenuAvailabilityResponse,
  type StaffOrderAction,
  type StaffOrderInfo,
  type StaffOrderItemInfo,
  type StaffUserInfo,
} from "@ordering-at-table/shared";
import { useCallback, useEffect, useRef, useState } from "react";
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
  buildStaffAlertSnapshot,
  hasNewStaffAlert,
  playStaffNotificationBeep,
} from "../lib/staffView.js";
import { useVisibilityPolling } from "./useVisibilityPolling.js";

interface UseStaffBoardOptions {
  initialUser: StaffUserInfo | null;
  initialNotice: string | null;
  onConsumeInitialNotice?: () => void;
  onRequireLogin: () => void;
}

export function useStaffBoard({
  initialUser,
  initialNotice,
  onConsumeInitialNotice,
  onRequireLogin,
}: UseStaffBoardOptions) {
  const [token] = useState<string | null>(() => getStoredStaffToken());
  const [currentUser, setCurrentUser] = useState<StaffUserInfo | null>(initialUser);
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
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const alertSnapshotRef = useRef<StaffAlertSnapshot | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const includeHistoryRef = useRef(includeHistory);
  includeHistoryRef.current = includeHistory;
  const boardSeqRef = useRef(0);

  useEffect(() => {
    if (initialNotice) {
      setBoardNotice(initialNotice);
      onConsumeInitialNotice?.();
    }
  }, [initialNotice, onConsumeInitialNotice]);

  const handleUnauthorized = useCallback(() => {
    clearStoredStaffToken();
    onRequireLogin();
  }, [onRequireLogin]);

  const handleStaffError = useCallback(
    (error: unknown, fallbackMessage: string): boolean => {
      if (error instanceof StaffApiClientError) {
        if (error.status === 401) {
          handleUnauthorized();
          return true;
        }
        setBoardError(error.message);
        return false;
      }
      setBoardError(fallbackMessage);
      return false;
    },
    [handleUnauthorized],
  );

  const loadBoard = useCallback(
    async (options: { showSpinner?: boolean; history?: boolean } = {}) => {
      if (!token) {
        handleUnauthorized();
        return;
      }
      const requestSeq = ++boardSeqRef.current;
      if (options.showSpinner) {
        setRefreshing(true);
      }
      const nextHistory = options.history ?? includeHistoryRef.current;
      try {
        const data = await fetchStaffBoard(token, nextHistory);
        if (requestSeq !== boardSeqRef.current) {
          return;
        }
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
        if (requestSeq === boardSeqRef.current) {
          handleStaffError(
            error,
            "Mất kết nối tạm thời khi tải bảng điều phối. Sẽ tự thử lại sau 5 giây.",
          );
        }
      } finally {
        if (requestSeq === boardSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [handleStaffError, handleUnauthorized, token],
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

  useVisibilityPolling(() => loadBoard(), {
    intervalMs: STAFF_POLL_INTERVAL_MS,
    enabled: Boolean(token),
  });

  const runBoardMutation = useCallback(
    async (key: string, action: (activeToken: string) => Promise<void>, fallbackError: string) => {
      if (!token) {
        handleUnauthorized();
        return;
      }
      setBusyKey(key);
      setBoardError(null);
      try {
        await action(token);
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
          setBoardError(fallbackError);
        }
      } finally {
        setBusyKey(null);
      }
    },
    [handleUnauthorized, loadBoard, token],
  );

  const updateOrderStatusAction = useCallback(
    async (order: StaffOrderInfo, action: Exclude<StaffOrderAction, "REJECT" | "CANCEL">) => {
      await runBoardMutation(
        `order:${order.id}:${action}`,
        async (activeToken) => {
          await updateStaffOrderStatus(activeToken, order.id, {
            action,
            expectedStatus: order.status,
          });
        },
        "Không thể cập nhật trạng thái đơn hàng.",
      );
    },
    [runBoardMutation],
  );

  const updateOrderItemStatusAction = useCallback(
    async (item: StaffOrderItemInfo, targetStatus: Exclude<OrderItemStatus, "CANCELLED">) => {
      await runBoardMutation(
        `item:${item.id}:${targetStatus}`,
        async (activeToken) => {
          await updateStaffOrderItemStatus(activeToken, item.id, {
            status: targetStatus,
            expectedStatus: item.status,
          });
        },
        "Không thể cập nhật trạng thái món.",
      );
    },
    [runBoardMutation],
  );

  const resolveRequestAction = useCallback(
    async (requestId: string) => {
      await runBoardMutation(
        `req:${requestId}`,
        async (activeToken) => {
          await resolveStaffServiceRequest(activeToken, requestId);
        },
        "Không thể xử lý yêu cầu bàn.",
      );
    },
    [runBoardMutation],
  );

  const toggleMenuItemAction = useCallback(
    async (itemId: string, nextAvailable: boolean) => {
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
    },
    [handleUnauthorized, token],
  );

  const toggleModifierOptionAction = useCallback(
    async (optionId: string, nextAvailable: boolean) => {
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
    },
    [handleUnauthorized, token],
  );

  const toggleHistory = useCallback(() => {
    const next = !includeHistoryRef.current;
    includeHistoryRef.current = next;
    setIncludeHistory(next);
    void loadBoard({ showSpinner: true, history: next });
  }, [loadBoard]);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      if (next) {
        playStaffNotificationBeep();
      }
      return next;
    });
  }, []);

  return {
    token,
    currentUser,
    includeHistory,
    boardData,
    menuAvailability,
    loading,
    refreshing,
    soundEnabled,
    boardError,
    setBoardError,
    boardNotice,
    setBoardNotice,
    busyKey,
    handleUnauthorized,
    loadBoard,
    loadMenuAvailability,
    updateOrderStatusAction,
    updateOrderItemStatusAction,
    resolveRequestAction,
    toggleMenuItemAction,
    toggleModifierOptionAction,
    toggleHistory,
    toggleSound,
  };
}
