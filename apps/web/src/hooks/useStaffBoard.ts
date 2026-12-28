/**
 * Staff Kitchen & Table Board State Hook (`HttpOnly` Cookie Session).
 *
 * Responsibility:
 * - Bootstraps the authenticated staff session via `fetchStaffMe()` (`credentials: "include"`)
 *   and cleans up any legacy `localStorage["oat_staff_token"]` key on mount.
 * - Manages live board polling (`5s` interval, enabled only once `currentUser` is authenticated),
 *   order/item status mutations, service request resolution, and menu availability toggles.
 * - Deduplicates concurrent `401` redirects via `redirectedRef` so simultaneous poll/mutation
 *   failures invoke `onRequireLogin()` at most once.
 *
 * Flow:
 * - Mount -> `clearLegacyStoredStaffToken()` -> `fetchStaffMe()` -> `setCurrentUser` -> `loadBoard()`
 *   -> `useVisibilityPolling` (every 5s while authenticated) -> user mutations -> reload board.
 *
 * Key Invariants / Edge Cases:
 * - Never reads or stores JWTs in JS memory or `localStorage`; all API requests rely on the
 *   browser's `HttpOnly` `oat_staff_session` cookie.
 * - `boardSeqRef` drops out-of-order board poll responses so slower older polls never overwrite
 *   fresher mutation results.
 * - `redirectedRef` guards `handleUnauthorized` against duplicate navigation calls on concurrent `401`s.
 */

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
  clearLegacyStoredStaffToken,
  fetchStaffBoard,
  fetchStaffMe,
  fetchStaffMenuAvailability,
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

/**
 * Coordinates staff session bootstrap, live board polling, sound alerts, and board mutations
 * without storing or passing raw JWT tokens in frontend state.
 */
export function useStaffBoard({
  initialUser,
  initialNotice,
  onConsumeInitialNotice,
  onRequireLogin,
}: UseStaffBoardOptions) {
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

  // Refs for stable alert diffing, latest toggles, sequence-numbered board responses, and 401 dedup.
  const alertSnapshotRef = useRef<StaffAlertSnapshot | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const includeHistoryRef = useRef(includeHistory);
  includeHistoryRef.current = includeHistory;
  const boardSeqRef = useRef(0);
  const redirectedRef = useRef(false);

  useEffect(() => {
    if (initialNotice) {
      setBoardNotice(initialNotice);
      onConsumeInitialNotice?.();
    }
  }, [initialNotice, onConsumeInitialNotice]);

  const handleUnauthorized = useCallback(() => {
    // Guard with redirectedRef so simultaneous 401s from polling + mutations redirect only once.
    if (redirectedRef.current) {
      return;
    }
    redirectedRef.current = true;
    clearLegacyStoredStaffToken();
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
      // Step 1: Stamp sequence number so stale in-flight polls cannot overwrite newer board state.
      const requestSeq = ++boardSeqRef.current;
      if (options.showSpinner) {
        setRefreshing(true);
      }
      const nextHistory = options.history ?? includeHistoryRef.current;

      // Step 2: Fetch board snapshot via HttpOnly cookie and play audio alert on new items/requests.
      try {
        const data = await fetchStaffBoard(nextHistory);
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
    [handleStaffError],
  );

  const loadMenuAvailability = useCallback(async () => {
    try {
      const data = await fetchStaffMenuAvailability();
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
  }, [handleUnauthorized]);

  useEffect(() => {
    let cancelled = false;

    const bootstrap = async () => {
      // Step 1: Remove any legacy localStorage token left from pre-SPEC-009 versions.
      clearLegacyStoredStaffToken();

      // Step 2: Verify live cookie session via /api/staff/auth/me before loading the board.
      try {
        const me = await fetchStaffMe();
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
  }, [handleUnauthorized, loadBoard]);

  // Poll every 5 seconds only while an authenticated staff user is active.
  useVisibilityPolling(() => loadBoard(), {
    intervalMs: STAFF_POLL_INTERVAL_MS,
    enabled: Boolean(currentUser),
  });

  const runBoardMutation = useCallback(
    async (key: string, action: () => Promise<void>, fallbackError: string) => {
      setBusyKey(key);
      setBoardError(null);
      try {
        await action();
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
    [handleUnauthorized, loadBoard],
  );

  const updateOrderStatusAction = useCallback(
    async (order: StaffOrderInfo, action: Exclude<StaffOrderAction, "REJECT" | "CANCEL">) => {
      await runBoardMutation(
        `order:${order.id}:${action}`,
        async () => {
          await updateStaffOrderStatus(order.id, {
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
        async () => {
          await updateStaffOrderItemStatus(item.id, {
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
        async () => {
          await resolveStaffServiceRequest(requestId);
        },
        "Không thể xử lý yêu cầu bàn.",
      );
    },
    [runBoardMutation],
  );

  const toggleMenuItemAction = useCallback(
    async (itemId: string, nextAvailable: boolean) => {
      setBusyKey(`menuItem:${itemId}`);
      setBoardError(null);
      try {
        const updated = await toggleStaffMenuItemAvailability(itemId, nextAvailable);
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
    [handleUnauthorized],
  );

  const toggleModifierOptionAction = useCallback(
    async (optionId: string, nextAvailable: boolean) => {
      setBusyKey(`modOpt:${optionId}`);
      setBoardError(null);
      try {
        const updated = await toggleStaffModifierOptionAvailability(optionId, nextAvailable);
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
    [handleUnauthorized],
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
