import type { BillBreakdown, StaffSessionBillResponse } from "@ordering-at-table/shared";
import { formatVnd } from "../../lib/currency.js";
import { getStaffOrderBadge } from "../../lib/staffView.js";

export function BillOrdersPreview({ orders }: { orders: StaffSessionBillResponse["orders"] }) {
  if (orders.length === 0) {
    return (
      <p className="rounded-xl bg-stone-50 p-3 text-xs text-stone-500">
        Phiên bàn chưa có món nào. Có thể thu 0đ để đóng bàn hoặc dùng Hủy phiên.
      </p>
    );
  }

  return (
    <div className="max-h-52 overflow-y-auto rounded-xl border border-stone-200 bg-stone-50/70 p-3">
      <ul className="space-y-2 text-xs">
        {orders.map((order) => {
          const roundExcluded = order.status === "REJECTED" || order.status === "CANCELLED";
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
                    <span className="shrink-0 font-semibold">{formatVnd(item.lineTotal)}</span>
                  </div>
                );
              })}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function BillBreakdownCard({ breakdown }: { breakdown: BillBreakdown }) {
  return (
    <div className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs">
      <div className="flex justify-between text-stone-600">
        <span>Tạm tính:</span>
        <span className="font-semibold text-stone-900">{formatVnd(breakdown.subtotalAmount)}</span>
      </div>
      <div className="mt-1 flex justify-between text-stone-600">
        <span>Giảm giá:</span>
        <span className="font-semibold text-rose-700">-{formatVnd(breakdown.discountAmount)}</span>
      </div>
      <div className="mt-1 flex justify-between text-stone-600">
        <span>Thuế ({(breakdown.taxRateBps / 100).toFixed(0)}%):</span>
        <span className="font-semibold text-stone-900">{formatVnd(breakdown.taxAmount)}</span>
      </div>
      <div className="mt-1.5 flex justify-between border-t border-stone-200 pt-1.5 text-sm font-bold text-stone-900">
        <span>Tổng phải thu:</span>
        <span className="text-sky-800">{formatVnd(breakdown.totalAmount)}</span>
      </div>
    </div>
  );
}

export function BillStatusWarning({
  hasPendingOrders,
  unservedCount,
  confirmed,
  onToggleConfirm,
}: {
  hasPendingOrders: boolean;
  unservedCount: number;
  confirmed: boolean;
  onToggleConfirm: (next: boolean) => void;
}) {
  if (hasPendingOrders) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
      >
        Bàn vẫn còn đơn hàng đang chờ duyệt. Vui lòng duyệt hoặc từ chối hết đơn chờ trước khi thu
        tiền và đóng bàn.
      </div>
    );
  }
  if (unservedCount > 0) {
    return (
      <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(event) => onToggleConfirm(event.target.checked)}
          className="mt-0.5 h-4 w-4 accent-amber-600"
        />
        <span>
          Bàn vẫn còn <strong>{unservedCount}</strong> món chưa đánh dấu đã phục vụ. Tôi xác nhận
          vẫn thu tiền và đóng bàn.
        </span>
      </label>
    );
  }
  return null;
}
