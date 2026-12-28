import type { OrderItemStatus, OrderStatus, StaffOrderAction } from "@ordering-at-table/shared";

export const ORDER_QUEUES: Array<{ status: OrderStatus; title: string; emptyText: string }> = [
  { status: "PENDING", title: "Chờ duyệt", emptyText: "Không có đơn chờ duyệt." },
  { status: "CONFIRMED", title: "Đã nhận", emptyText: "Không có đơn mới nhận." },
  { status: "PREPARING", title: "Đang làm", emptyText: "Không có đơn đang chế biến." },
  { status: "READY", title: "Sẵn sàng", emptyText: "Không có đơn chờ phục vụ." },
];

export function getOrderActionLabel(action: StaffOrderAction): string {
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

export function getOrderActionClass(action: StaffOrderAction): string {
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

export function getItemTargetLabel(target: OrderItemStatus): string {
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

export function getItemTargetClass(target: OrderItemStatus): string {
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
