import type {
  GuestMenuResponse,
  GuestServiceRequestInfo,
  GuestTableSessionInfo,
} from "@ordering-at-table/shared";
import type { GuestFeedbackBanner } from "../../hooks/useGuestTableSession.js";
import { formatVnd } from "../../lib/currency.js";
import { formatRequestTime } from "../../lib/guestView.js";

interface GuestTableHeaderProps {
  menuData: GuestMenuResponse;
  session: GuestTableSessionInfo | null;
  geofenceBadge: string | null;
  hasBillRequest: boolean;
  refreshing: boolean;
  activeTab: "MENU" | "ORDERS";
  onRefresh: () => void;
  onSelectTab: (tab: "MENU" | "ORDERS") => void;
}

export function GuestTableHeader({
  menuData,
  session,
  geofenceBadge,
  hasBillRequest,
  refreshing,
  activeTab,
  onRefresh,
  onSelectTab,
}: GuestTableHeaderProps) {
  return (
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
            onClick={onRefresh}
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

          {hasBillRequest && (
            <span className="rounded-full bg-sky-100 px-2.5 py-1 font-semibold text-sky-900">
              Đã gọi thanh toán
            </span>
          )}
        </div>

        <div role="tablist" aria-label="Chế độ xem tại bàn" className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "MENU"}
            onClick={() => onSelectTab("MENU")}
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
            onClick={() => onSelectTab("ORDERS")}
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
  );
}

interface GuestFeedbackBannerBarProps {
  banner: GuestFeedbackBanner;
  onDismiss: () => void;
}

export function GuestFeedbackBannerBar({ banner, onDismiss }: GuestFeedbackBannerBarProps) {
  const toneClass =
    banner.tone === "success"
      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
      : banner.tone === "info"
        ? "border-amber-200 bg-amber-50 text-amber-900"
        : "border-rose-200 bg-rose-50 text-rose-900";

  return (
    <div className="mx-auto mt-4 max-w-2xl px-4">
      <output
        className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${toneClass}`}
      >
        <span>{banner.text}</span>
        <button
          type="button"
          onClick={onDismiss}
          className="text-current opacity-70 hover:opacity-100"
          aria-label="Đóng thông báo"
        >
          ✕
        </button>
      </output>
    </div>
  );
}

interface GuestBottomBarProps {
  sessionActive: boolean;
  activeCallStaff: GuestServiceRequestInfo | null;
  hasBillRequest: boolean;
  totalQuantity: number;
  subtotalAmount: number;
  onOpenCallStaff: () => void;
  onOpenBill: () => void;
  onOpenCart: () => void;
}

export function GuestBottomBar({
  sessionActive,
  activeCallStaff,
  hasBillRequest,
  totalQuantity,
  subtotalAmount,
  onOpenCallStaff,
  onOpenBill,
  onOpenCart,
}: GuestBottomBarProps) {
  return (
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
            disabled={!sessionActive}
            onClick={onOpenCallStaff}
            className="shrink-0 rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-stone-800 hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Gọi nhân viên
          </button>
        )}

        <button
          type="button"
          disabled={!sessionActive}
          onClick={onOpenBill}
          className={`shrink-0 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
            hasBillRequest
              ? "border border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100"
              : "border border-sky-200 bg-white text-sky-800 hover:bg-sky-50"
          }`}
        >
          {hasBillRequest ? "Đã gọi bill" : "Gọi tính tiền"}
        </button>

        <button
          type="button"
          disabled={!sessionActive}
          onClick={onOpenCart}
          className={`ml-auto flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold shadow-xs transition disabled:cursor-not-allowed disabled:bg-stone-300 ${
            totalQuantity > 0
              ? "bg-amber-600 text-white hover:bg-amber-700"
              : "border border-stone-300 bg-stone-100 text-stone-700 hover:bg-stone-200"
          }`}
        >
          <span>Giỏ hàng ({totalQuantity})</span>
          {totalQuantity > 0 && (
            <span className="rounded-lg bg-black/15 px-2 py-0.5 text-xs font-bold">
              {formatVnd(subtotalAmount)}
            </span>
          )}
        </button>
      </div>
    </div>
  );
}
