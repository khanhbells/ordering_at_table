import {
  CANCEL_REASON_MAX_LENGTH,
  type OrderItemStatus,
  type OrderStatus,
  type ServiceRequestType,
  type StaffOrderInfo,
  type StaffOrderItemInfo,
  type StaffServiceRequestInfo,
  type StaffTableStatusCard,
  type TableSessionStatus,
} from "@ordering-at-table/shared";
import { type StatusBadgeStyle, extractQrTokenFromPath } from "./guestView.js";

export type AppRoute =
  | { kind: "home" }
  | { kind: "guest"; qrToken: string }
  | { kind: "staff_login" }
  | { kind: "staff_board" }
  | { kind: "admin" };

export function parseAppRoute(pathname: string): AppRoute {
  if (/^\/admin\/?$/.test(pathname)) {
    return { kind: "admin" };
  }
  if (/^\/staff\/login\/?$/.test(pathname)) {
    return { kind: "staff_login" };
  }
  if (/^\/staff\/?$/.test(pathname)) {
    return { kind: "staff_board" };
  }
  const qrToken = extractQrTokenFromPath(pathname);
  if (qrToken) {
    return { kind: "guest", qrToken };
  }
  return { kind: "home" };
}

export const QUICK_CANCEL_REASON_CHIPS = [
  "Hết nguyên liệu",
  "Khách báo hủy",
  "Nghi đơn ảo",
] as const;

export const QUICK_SESSION_CANCEL_CHIPS = [
  "Mở nhầm bàn",
  "Khách đổi ý rời đi",
  "Gộp nhóm sang bàn khác",
] as const;

/**
 * Appends a quick cancel/reject reason chip without exceeding CANCEL_REASON_MAX_LENGTH (G3).
 */
export function appendQuickCancelReason(
  currentReason: string,
  chip: string,
  maxLength = CANCEL_REASON_MAX_LENGTH,
): string {
  const trimmed = currentReason.trim();
  const next = trimmed ? `${trimmed}, ${chip}` : chip;
  if (next.length > maxLength) {
    return currentReason;
  }
  return next;
}

export type StaffCancelModalTarget =
  | { kind: "order"; orderId: string; mode: "REJECT" | "CANCEL" }
  | { kind: "item"; orderId: string; itemId: string };

/**
 * Looks up the latest order snapshot by ID so open modals stay fresh after polling (G2).
 */
export function findStaffOrderById(
  orders: readonly StaffOrderInfo[],
  orderId: string | null,
): StaffOrderInfo | null {
  if (!orderId) {
    return null;
  }
  return orders.find((order) => order.id === orderId) ?? null;
}

/**
 * Looks up the latest order + item snapshot by item ID so open modals stay fresh after polling (G2).
 */
export function findStaffOrderItemById(
  orders: readonly StaffOrderInfo[],
  itemId: string | null,
): { order: StaffOrderInfo; item: StaffOrderItemInfo } | null {
  if (!itemId) {
    return null;
  }
  for (const order of orders) {
    const item = order.items.find((entry) => entry.id === itemId);
    if (item) {
      return { order, item };
    }
  }
  return null;
}

export interface StaffAlertSnapshot {
  pendingOrderIds: Set<string>;
  openServiceRequestIds: Set<string>;
}

export function buildStaffAlertSnapshot(
  orders: readonly StaffOrderInfo[],
  requests: readonly StaffServiceRequestInfo[],
): StaffAlertSnapshot {
  return {
    pendingOrderIds: new Set(
      orders.filter((order) => order.status === "PENDING").map((order) => order.id),
    ),
    openServiceRequestIds: new Set(
      requests
        .filter(
          (req) =>
            req.status === "OPEN" && (req.type === "CALL_STAFF" || req.type === "REQUEST_BILL"),
        )
        .map((req) => req.id),
    ),
  };
}

/**
 * Detects newly arrived PENDING orders or OPEN CALL_STAFF/REQUEST_BILL requests relative to the previous poll.
 * Returns false on the initial load (previous === null).
 */
export function hasNewStaffAlert(
  previous: StaffAlertSnapshot | null,
  nextOrders: readonly StaffOrderInfo[],
  nextRequests: readonly StaffServiceRequestInfo[],
): boolean {
  if (!previous) {
    return false;
  }
  const hasNewPending = nextOrders.some(
    (order) => order.status === "PENDING" && !previous.pendingOrderIds.has(order.id),
  );
  if (hasNewPending) {
    return true;
  }
  return nextRequests.some(
    (req) =>
      req.status === "OPEN" &&
      (req.type === "CALL_STAFF" || req.type === "REQUEST_BILL") &&
      !previous.openServiceRequestIds.has(req.id),
  );
}

/**
 * Plays a short Web Audio chime safely; never throws when AudioContext or autoplay is blocked.
 */
export function playStaffNotificationBeep(): void {
  try {
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return;
    }
    const ctx = new AudioCtx();
    const triggerTone = () => {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start();
      oscillator.stop(ctx.currentTime + 0.25);
      oscillator.onended = () => {
        void ctx.close().catch(() => {});
      };
    };

    if (ctx.state === "suspended") {
      void ctx
        .resume()
        .then(triggerTone)
        .catch(() => {
          void ctx.close().catch(() => {});
        });
      return;
    }
    triggerTone();
  } catch {
    // Ignore audio errors when browser blocks autoplay before user gesture
  }
}

const STAFF_ORDER_BADGES: Record<OrderStatus, StatusBadgeStyle> = {
  PENDING: { label: "Chờ duyệt", className: "bg-amber-100 text-amber-900 border border-amber-300" },
  CONFIRMED: { label: "Đã nhận", className: "bg-sky-100 text-sky-900 border border-sky-200" },
  PREPARING: {
    label: "Đang làm",
    className: "bg-indigo-100 text-indigo-900 border border-indigo-200",
  },
  READY: { label: "Sẵn sàng", className: "bg-teal-100 text-teal-900 border border-teal-200" },
  SERVED: { label: "Đã phục vụ", className: "bg-emerald-100 text-emerald-900" },
  REJECTED: { label: "Từ chối", className: "bg-rose-100 text-rose-800" },
  CANCELLED: { label: "Đã hủy", className: "bg-stone-200 text-stone-700" },
};

const STAFF_ITEM_BADGES: Record<OrderItemStatus, StatusBadgeStyle> = {
  PENDING: { label: "Chờ làm", className: "bg-amber-50 text-amber-800" },
  PREPARING: { label: "Đang làm", className: "bg-indigo-50 text-indigo-800" },
  READY: { label: "Sẵn sàng", className: "bg-teal-50 text-teal-800" },
  SERVED: { label: "Đã phục vụ", className: "bg-emerald-50 text-emerald-800" },
  CANCELLED: { label: "Đã hủy", className: "bg-rose-50 text-rose-700" },
};

export function getStaffOrderBadge(status: OrderStatus): StatusBadgeStyle {
  return STAFF_ORDER_BADGES[status];
}

export function getStaffOrderItemBadge(status: OrderItemStatus): StatusBadgeStyle {
  return STAFF_ITEM_BADGES[status];
}

export function getStaffLocationNotice(
  order: Pick<StaffOrderInfo, "locationStatus" | "distanceMeters" | "gpsAccuracyM">,
): { label: string; meta: string | null; isWarning: boolean } | null {
  if (order.locationStatus === "GPS_UNAVAILABLE") {
    const parts: string[] = [];
    if (order.distanceMeters !== null) {
      parts.push(`Khoảng cách ${order.distanceMeters}m`);
    }
    if (order.gpsAccuracyM !== null) {
      parts.push(`Sai số GPS ±${order.gpsAccuracyM}m`);
    }
    return {
      label: "Chưa có GPS · Cần xác nhận tại bàn",
      meta: parts.length > 0 ? parts.join(" · ") : null,
      isWarning: true,
    };
  }
  if (order.locationStatus === "OUT_OF_RANGE") {
    return {
      label: "Ngoài bán kính quán",
      meta: order.distanceMeters !== null ? `Cách quán ${order.distanceMeters}m` : null,
      isWarning: true,
    };
  }
  return null;
}

export function getStaffTableSessionBadge(
  activeSession: StaffTableStatusCard["activeSession"],
): StatusBadgeStyle {
  if (!activeSession) {
    return { label: "Trống", className: "bg-stone-100 text-stone-600" };
  }
  if (activeSession.status === "BILL_REQUESTED") {
    return { label: "Chờ thanh toán", className: "bg-amber-100 text-amber-900" };
  }
  return { label: "Đang phục vụ", className: "bg-emerald-100 text-emerald-800" };
}

/**
 * Staff can only mutate orders/items while the parent table session is still OPEN or BILL_REQUESTED.
 */
export function isStaffSessionActionable(sessionStatus: TableSessionStatus): boolean {
  return sessionStatus === "OPEN" || sessionStatus === "BILL_REQUESTED";
}

const SERVICE_REQUEST_TYPE_LABELS: Record<ServiceRequestType, string> = {
  CALL_STAFF: "Gọi nhân viên",
  REQUEST_BILL: "Gọi thanh toán",
  OTHER: "Yêu cầu khác",
};

export function getServiceRequestTypeLabel(type: ServiceRequestType): string {
  return SERVICE_REQUEST_TYPE_LABELS[type];
}

export function groupTablesByArea(
  tables: readonly StaffTableStatusCard[],
): Array<{ areaName: string; tables: StaffTableStatusCard[] }> {
  const groups = new Map<string, StaffTableStatusCard[]>();
  for (const table of tables) {
    const areaName = table.areaName ?? "Khu vực chung";
    const list = groups.get(areaName) ?? [];
    list.push(table);
    groups.set(areaName, list);
  }
  return Array.from(groups.entries()).map(([areaName, areaTables]) => ({
    areaName,
    tables: areaTables,
  }));
}

export type DiscountParseResult =
  | { valid: true; amount: number }
  | { valid: false; message: string };

/**
 * Parses and validates an integer VND discount input string against subtotalAmount.
 */
export function parseDiscountInput(rawValue: string, subtotalAmount: number): DiscountParseResult {
  const trimmed = rawValue.trim();
  if (trimmed.length === 0) {
    return { valid: true, amount: 0 };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { valid: false, message: "Giảm giá phải là số nguyên không âm (VND)." };
  }
  const amount = Number(trimmed);
  if (!Number.isSafeInteger(amount)) {
    return { valid: false, message: "Số tiền giảm giá không hợp lệ." };
  }
  if (amount > subtotalAmount) {
    return { valid: false, message: "Số tiền giảm giá không được vượt quá tạm tính." };
  }
  return { valid: true, amount };
}

/**
 * Lists empty active tables eligible as transfer destinations for a session.
 */
export function getTransferTargetTables(
  tables: readonly StaffTableStatusCard[],
  currentTableId: string,
): StaffTableStatusCard[] {
  return tables.filter((table) => table.id !== currentTableId && table.activeSession === null);
}

/**
 * Finds the active table card for a session ID so modals stay synced with polled boardData (G2).
 */
export function findStaffTableBySessionId(
  tables: readonly StaffTableStatusCard[],
  sessionId: string | null,
): StaffTableStatusCard | null {
  if (!sessionId) {
    return null;
  }
  return tables.find((table) => table.activeSession?.id === sessionId) ?? null;
}
