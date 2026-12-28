import type { StaffBoardResponse, StaffUserInfo } from "@ordering-at-table/shared";
import { formatRequestTime } from "../../lib/guestView.js";

export type StaffTabKey = "orders" | "requests" | "tables" | "availability";

interface StaffBoardHeaderProps {
  currentUser: StaffUserInfo | null;
  boardData: StaffBoardResponse | null;
  activeTab: StaffTabKey;
  soundEnabled: boolean;
  refreshing: boolean;
  onToggleSound: () => void;
  onRefresh: () => void;
  onNavigateAdmin?: () => void;
  onNavigateHome: () => void;
  onOpenAccountModal: () => void;
  onLogout: () => void;
  onSelectTab: (tab: StaffTabKey) => void;
}

export function StaffBoardHeader({
  currentUser,
  boardData,
  activeTab,
  soundEnabled,
  refreshing,
  onToggleSound,
  onRefresh,
  onNavigateAdmin,
  onNavigateHome,
  onOpenAccountModal,
  onLogout,
  onSelectTab,
}: StaffBoardHeaderProps) {
  return (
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
            onClick={onToggleSound}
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
            onClick={onRefresh}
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
            onClick={onOpenAccountModal}
            className="rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
          >
            Đổi mật khẩu
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="rounded-xl bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800"
          >
            Đăng xuất
          </button>
        </div>
      </div>

      <nav className="mx-auto flex max-w-6xl gap-1.5 overflow-x-auto px-4 pb-2.5">
        <button
          type="button"
          onClick={() => onSelectTab("orders")}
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
          onClick={() => onSelectTab("requests")}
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
          onClick={() => onSelectTab("tables")}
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
          onClick={() => onSelectTab("availability")}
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
  );
}
