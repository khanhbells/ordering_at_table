import type {
  BillBreakdown,
  GuestOrderInfo,
  GuestServiceRequestInfo,
  GuestTableSessionInfo,
  VietQrConfig,
} from "@ordering-at-table/shared";
import { formatVnd } from "../../lib/currency.js";
import {
  formatRequestTime,
  getOrderItemStatusBadge,
  getOrderStatusBadge,
} from "../../lib/guestView.js";
import { VietQrCard } from "../VietQrCard.js";

function GuestOrderRoundCard({ order }: { order: GuestOrderInfo }) {
  const orderBadge = getOrderStatusBadge(order.status);
  const roundInactive = order.status === "REJECTED" || order.status === "CANCELLED";

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-stone-900">Đợt #{order.orderNumber}</h2>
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
                        isLineExcluded ? "text-stone-400 line-through" : "text-stone-900"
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
                    <p className="mt-0.5 text-xs italic text-stone-500">Ghi chú: {item.note}</p>
                  )}

                  {item.cancelReason && (
                    <p className="mt-0.5 text-xs text-rose-700">Lý do hủy: {item.cancelReason}</p>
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
}

interface GuestOrdersSectionProps {
  orders: GuestOrderInfo[];
  session: GuestTableSessionInfo | null;
  vietqr: VietQrConfig | null;
  activeBillRequest: GuestServiceRequestInfo | null;
  billBreakdown: BillBreakdown;
  onBackToMenu: () => void;
  onOpenBillModal: () => void;
}

export function GuestOrdersSection({
  orders,
  session,
  vietqr,
  activeBillRequest,
  billBreakdown,
  onBackToMenu,
  onOpenBillModal,
}: GuestOrdersSectionProps) {
  const hasBillRequest = Boolean(activeBillRequest || session?.status === "BILL_REQUESTED");

  return (
    <main className="mx-auto max-w-2xl space-y-4 px-4 pt-4">
      <section className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-stone-500">Hóa đơn tạm tính cả bàn</p>
            <p className="mt-0.5 text-xl font-bold text-amber-700">
              {formatVnd(billBreakdown.totalAmount)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onBackToMenu}
              className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              + Gọi thêm món
            </button>
            <button
              type="button"
              disabled={!session}
              onClick={onOpenBillModal}
              className="rounded-xl bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {hasBillRequest ? "Xem / Cập nhật thanh toán" : "Gọi thanh toán"}
            </button>
          </div>
        </div>

        <dl className="grid grid-cols-3 gap-2 rounded-xl bg-stone-50 p-3 text-xs">
          <div>
            <dt className="text-stone-500">Tạm tính</dt>
            <dd className="mt-0.5 font-semibold text-stone-900">
              {formatVnd(billBreakdown.subtotalAmount)}
            </dd>
          </div>
          <div>
            <dt className="text-stone-500">
              Thuế ({(billBreakdown.taxRateBps / 100).toFixed(0)}%)
            </dt>
            <dd className="mt-0.5 font-semibold text-stone-900">
              {formatVnd(billBreakdown.taxAmount)}
            </dd>
          </div>
          <div>
            <dt className="text-stone-500">Tổng dự kiến</dt>
            <dd className="mt-0.5 font-bold text-amber-700">
              {formatVnd(billBreakdown.totalAmount)}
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

        {session && vietqr && billBreakdown.totalAmount > 0 && (
          <VietQrCard
            vietqr={vietqr}
            amount={billBreakdown.totalAmount}
            addInfo={session.sessionCode}
            title="Quét VietQR để thanh toán"
          />
        )}

        <p className="text-[11px] text-stone-500">
          Hiển thị chung toàn bộ các đợt gọi trong phiên bàn hiện tại (không tính món hoặc đơn đã
          hủy). Tự động cập nhật mỗi 8 giây.
        </p>
      </section>

      {orders.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
          <p className="text-sm font-medium text-stone-700">
            Chưa có lượt gọi món nào trong phiên bàn này.
          </p>
          <p className="mt-1 text-xs text-stone-500">
            Chọn món ở Thực đơn, thêm vào giỏ hàng rồi bấm Gửi lượt gọi món.
          </p>
          <button
            type="button"
            onClick={onBackToMenu}
            className="mt-4 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
          >
            Xem thực đơn ngay
          </button>
        </div>
      ) : (
        orders.map((order) => <GuestOrderRoundCard key={order.id} order={order} />)
      )}
    </main>
  );
}
