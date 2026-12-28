import {
  type OrderItemStatus,
  type StaffOrderAction,
  type StaffOrderInfo,
  type StaffOrderItemInfo,
  getAllowedOrderActions,
  getAllowedOrderItemTargets,
} from "@ordering-at-table/shared";
import { formatVnd } from "../../lib/currency.js";
import { formatRequestTime } from "../../lib/guestView.js";
import {
  getStaffLocationNotice,
  getStaffOrderBadge,
  getStaffOrderItemBadge,
  isStaffSessionActionable,
} from "../../lib/staffView.js";
import {
  ORDER_QUEUES,
  getItemTargetClass,
  getItemTargetLabel,
  getOrderActionClass,
  getOrderActionLabel,
} from "./staffLabels.js";

interface StaffOrderItemRowProps {
  order: StaffOrderInfo;
  item: StaffOrderItemInfo;
  sessionActionable: boolean;
  busyKey: string | null;
  onItemTransition: (
    order: StaffOrderInfo,
    item: StaffOrderItemInfo,
    target: OrderItemStatus,
  ) => void;
}

function StaffOrderItemRow({
  order,
  item,
  sessionActionable,
  busyKey,
  onItemTransition,
}: StaffOrderItemRowProps) {
  const itemBadge = getStaffOrderItemBadge(item.status);
  const itemTargets = sessionActionable
    ? getAllowedOrderItemTargets(order.status, item.status)
    : [];

  return (
    <li className="rounded-lg border border-stone-200 bg-white p-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-stone-900">
            <span className="font-bold">{item.quantity}×</span> {item.itemNameSnapshot}
          </p>
          {item.modifiersSnapshot.length > 0 ? (
            <p className="mt-0.5 text-xs text-stone-500">
              {item.modifiersSnapshot.map((m) => `${m.group}: ${m.option}`).join(" · ")}
            </p>
          ) : null}
          {item.note ? <p className="mt-0.5 text-xs text-amber-800">Ghi chú: {item.note}</p> : null}
          {item.cancelReason ? (
            <p className="mt-0.5 text-xs text-rose-700">Lý do hủy: {item.cancelReason}</p>
          ) : null}
        </div>
        <div className="flex flex-col items-end gap-1">
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${itemBadge.className}`}
          >
            {itemBadge.label}
          </span>
          <span className="text-xs font-medium text-stone-600">{formatVnd(item.lineTotal)}</span>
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
                onClick={() => onItemTransition(order, item, target)}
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
}

interface StaffOrderCardProps {
  order: StaffOrderInfo;
  busyKey: string | null;
  onOrderAction: (order: StaffOrderInfo, action: StaffOrderAction) => void;
  onItemTransition: (
    order: StaffOrderInfo,
    item: StaffOrderItemInfo,
    target: OrderItemStatus,
  ) => void;
}

function StaffOrderCard({ order, busyKey, onOrderAction, onItemTransition }: StaffOrderCardProps) {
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
    <article className="rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-bold text-stone-900">
              {order.tableName} ({order.tableCode})
            </span>
            <span className="text-xs text-stone-500">· Đợt #{order.orderNumber}</span>
            {order.areaName ? (
              <span className="text-xs text-stone-500">· {order.areaName}</span>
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
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${badge.className}`}>
          {badge.label}
        </span>
      </div>

      {locationNotice ? (
        <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
          <p className="font-semibold">{locationNotice.label}</p>
          {locationNotice.meta ? (
            <p className="text-[11px] text-amber-800">{locationNotice.meta}</p>
          ) : null}
        </div>
      ) : null}

      {order.note ? (
        <p className="mt-2 rounded-lg bg-white px-2.5 py-1.5 text-xs text-stone-700">
          <span className="font-semibold">Ghi chú đợt:</span> {order.note}
        </p>
      ) : null}

      <ul className="mt-3 flex flex-col gap-2">
        {order.items.map((item) => (
          <StaffOrderItemRow
            key={item.id}
            order={order}
            item={item}
            sessionActionable={sessionActionable}
            busyKey={busyKey}
            onItemTransition={onItemTransition}
          />
        ))}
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
                onClick={() => onOrderAction(order, action)}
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
}

interface StaffOrdersTabProps {
  orders: StaffOrderInfo[];
  historyOrders: StaffOrderInfo[];
  includeHistory: boolean;
  busyKey: string | null;
  onToggleHistory: () => void;
  onOrderAction: (order: StaffOrderInfo, action: StaffOrderAction) => void;
  onItemTransition: (
    order: StaffOrderInfo,
    item: StaffOrderItemInfo,
    target: OrderItemStatus,
  ) => void;
}

export function StaffOrdersTab({
  orders,
  historyOrders,
  includeHistory,
  busyKey,
  onToggleHistory,
  onOrderAction,
  onItemTransition,
}: StaffOrdersTabProps) {
  return (
    <section className="flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <p className="text-xs text-stone-500">
          Hiển thị theo thứ tự FIFO (đơn vào trước nằm trên).
        </p>
        <button
          type="button"
          onClick={onToggleHistory}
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
          const queueOrders = orders.filter((order) => order.status === queue.status);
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
                  {queueOrders.map((order) => (
                    <StaffOrderCard
                      key={order.id}
                      order={order}
                      busyKey={busyKey}
                      onOrderAction={onOrderAction}
                      onItemTransition={onItemTransition}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {includeHistory ? (
        <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <h2 className="text-sm font-bold text-stone-900">
            Lịch sử đơn trong ngày ({historyOrders.length})
          </h2>
          {historyOrders.length === 0 ? (
            <p className="mt-3 text-xs text-stone-400">
              Chưa có đơn hoàn tất/từ chối/hủy nào trong ngày hôm nay.
            </p>
          ) : (
            <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {historyOrders.map((order) => {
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
                      <span className={`rounded-full px-2 py-0.5 font-semibold ${badge.className}`}>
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
  );
}
