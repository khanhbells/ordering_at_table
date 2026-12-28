import {
  GUEST_POLL_INTERVAL_MS,
  type GuestGeofenceResult,
  type GuestMenuResponse,
  type GuestOrderInfo,
  type GuestServiceRequestInfo,
  type GuestTableSessionInfo,
  calculateSessionSubtotalAmount,
} from "@ordering-at-table/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiClientError, fetchGuestMenu, openTableSession } from "../lib/api.js";
import {
  type CartItem,
  clearCartForSession,
  loadCartForSession,
  saveCartForSession,
} from "../lib/cart.js";
import { getBrowserCoordinates } from "../lib/geolocation.js";
import { formatGuestApiErrorMessage } from "../lib/guestView.js";
import { useVisibilityPolling } from "./useVisibilityPolling.js";

export interface GuestBlockedState {
  code: ApiClientError["code"];
  message: string;
  details?: Record<string, unknown>;
}

export interface GuestFeedbackBanner {
  tone: "success" | "info" | "error";
  text: string;
}

export function useGuestTableSession(qrToken: string) {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [blocked, setBlocked] = useState<GuestBlockedState | null>(null);
  const [pinInput, setPinInput] = useState("");

  const [menuData, setMenuData] = useState<GuestMenuResponse | null>(null);
  const [session, setSession] = useState<GuestTableSessionInfo | null>(null);
  const [geofence, setGeofence] = useState<GuestGeofenceResult | null>(null);
  const [activeCallStaff, setActiveCallStaff] = useState<GuestServiceRequestInfo | null>(null);
  const [activeBillRequest, setActiveBillRequest] = useState<GuestServiceRequestInfo | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [feedbackBanner, setFeedbackBanner] = useState<GuestFeedbackBanner | null>(null);

  const seqRef = useRef(0);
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
      const requestSeq = ++seqRef.current;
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
        if (requestSeq !== seqRef.current) {
          return;
        }
        setMenuData(menuResponse);
        setSession(menuResponse.session ?? sessionResponse.session);
        setGeofence(sessionResponse.geofence);
        setActiveCallStaff(
          menuResponse.activeCallStaffRequest ?? sessionResponse.activeCallStaffRequest,
        );
        setActiveBillRequest(menuResponse.activeBillRequest);
      } catch (error) {
        if (requestSeq !== seqRef.current) {
          return;
        }
        if (error instanceof ApiClientError) {
          setBlocked({
            code: error.code,
            message: formatGuestApiErrorMessage(error),
            details: error.details,
          });
        } else {
          setBlocked({
            code: "INTERNAL_ERROR",
            message: "Không thể kết nối máy chủ. Vui lòng thử lại.",
          });
        }
      } finally {
        if (requestSeq === seqRef.current) {
          setLoading(false);
        }
      }
    },
    [qrToken],
  );

  const refreshMenuState = useCallback(
    async (manual = false) => {
      const requestSeq = ++seqRef.current;
      if (manual) {
        setRefreshing(true);
      }
      try {
        const updated = await fetchGuestMenu(qrToken);
        if (requestSeq !== seqRef.current) {
          return;
        }
        setMenuData(updated);
        setSession(updated.session);
        setActiveCallStaff(updated.activeCallStaffRequest);
        setActiveBillRequest(updated.activeBillRequest);
      } catch (error) {
        if (manual && requestSeq === seqRef.current) {
          const message =
            error instanceof ApiClientError
              ? formatGuestApiErrorMessage(error)
              : "Không thể làm mới thực đơn. Vui lòng thử lại.";
          setFeedbackBanner({ tone: "error", text: message });
        }
      } finally {
        if (manual && requestSeq === seqRef.current) {
          setRefreshing(false);
        }
      }
    },
    [qrToken],
  );

  useEffect(() => {
    void initializeTable();
  }, [initializeTable]);

  useVisibilityPolling(() => refreshMenuState(false), {
    intervalMs: GUEST_POLL_INTERVAL_MS,
    enabled: menuData !== null && blocked === null,
  });

  const markSessionClosed = useCallback((message: string) => {
    seqRef.current += 1;
    setSession(null);
    setActiveCallStaff(null);
    setActiveBillRequest(null);
    setFeedbackBanner({ tone: "error", text: message });
  }, []);

  const applySubmittedOrder = useCallback(
    (result: {
      session: GuestTableSessionInfo;
      order: GuestOrderInfo;
      geofence: GuestGeofenceResult;
    }) => {
      seqRef.current += 1;
      clearCartForSession(result.session.id);
      setCart([]);
      setSession(result.session);
      setGeofence(result.geofence);
      setMenuData((prev) => {
        if (!prev) {
          return prev;
        }
        const nextOrders = [...prev.orders, result.order].sort(
          (a, b) => a.orderNumber - b.orderNumber,
        );
        return {
          ...prev,
          session: result.session,
          orders: nextOrders,
          sessionSubtotalAmount: calculateSessionSubtotalAmount(nextOrders),
        };
      });
      setFeedbackBanner({
        tone: "success",
        text: `Đã gửi Đợt #${result.order.orderNumber} thành công!`,
      });
      void refreshMenuState(false);
    },
    [refreshMenuState],
  );

  const applyCallStaffResult = useCallback(
    (result: {
      request: GuestServiceRequestInfo;
      geofence: GuestGeofenceResult;
      alreadyOpen: boolean;
    }) => {
      seqRef.current += 1;
      setActiveCallStaff(result.request);
      setGeofence(result.geofence);
      setFeedbackBanner({
        tone: result.alreadyOpen ? "info" : "success",
        text: result.alreadyOpen
          ? "Bàn đã có yêu cầu gọi nhân viên đang chờ xử lý."
          : "Đã gửi yêu cầu gọi nhân viên. Nhân viên sẽ ra hỗ trợ bạn ngay!",
      });
    },
    [],
  );

  const applyBillRequestResult = useCallback(
    (result: {
      session: GuestTableSessionInfo;
      request: GuestServiceRequestInfo;
      geofence: GuestGeofenceResult;
      alreadyOpen: boolean;
    }) => {
      seqRef.current += 1;
      setSession(result.session);
      setActiveBillRequest(result.request);
      setGeofence(result.geofence);
      setFeedbackBanner({
        tone: result.alreadyOpen ? "info" : "success",
        text: result.alreadyOpen
          ? "Đã cập nhật yêu cầu thanh toán. Nhân viên sẽ ra hỗ trợ bạn ngay!"
          : "Đã gửi yêu cầu thanh toán! Nhân viên đang chuẩn bị hóa đơn cho bàn bạn.",
      });
      void refreshMenuState(false);
    },
    [refreshMenuState],
  );

  return {
    loading,
    refreshing,
    blocked,
    pinInput,
    setPinInput,
    menuData,
    session,
    geofence,
    activeCallStaff,
    activeBillRequest,
    cart,
    updateCart,
    feedbackBanner,
    setFeedbackBanner,
    initializeTable,
    refreshMenuState,
    markSessionClosed,
    applySubmittedOrder,
    applyCallStaffResult,
    applyBillRequestResult,
  };
}
