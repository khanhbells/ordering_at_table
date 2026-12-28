import type { PaymentMethod, StaffServiceRequestInfo } from "@ordering-at-table/shared";
import { formatRequestTime } from "../../lib/guestView.js";
import { getServiceRequestTypeLabel } from "../../lib/staffView.js";

interface StaffRequestsTabProps {
  requests: StaffServiceRequestInfo[];
  busyKey: string | null;
  onOpenCheckout: (sessionId: string, preferredMethod: PaymentMethod) => void;
  onResolveRequest: (requestId: string) => void;
}

export function StaffRequestsTab({
  requests,
  busyKey,
  onOpenCheckout,
  onResolveRequest,
}: StaffRequestsTabProps) {
  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
      <h2 className="text-sm font-bold text-stone-900">
        Yêu cầu phục vụ đang mở ({requests.length})
      </h2>
      {requests.length === 0 ? (
        <p className="py-8 text-center text-sm text-stone-400">
          Hiện không có bàn nào đang gọi nhân viên.
        </p>
      ) : (
        <div className="mt-3 flex flex-col gap-2.5">
          {requests.map((req) => (
            <div
              key={req.id}
              className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 ${
                req.type === "REQUEST_BILL"
                  ? "border-sky-200 bg-sky-50/70"
                  : "border-amber-200 bg-amber-50/70"
              }`}
            >
              <div>
                <p className="text-sm font-bold text-stone-900">
                  {req.tableName} ({req.tableCode}){req.areaName ? ` · ${req.areaName}` : ""}
                </p>
                <p className="mt-0.5 text-xs text-stone-600">
                  Loại: {getServiceRequestTypeLabel(req.type)} · Phiên {req.sessionCode} ·{" "}
                  {formatRequestTime(req.createdAt)}
                </p>
                {req.note ? (
                  <p className="mt-1 text-sm text-stone-800">Ghi chú: {req.note}</p>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {req.type === "REQUEST_BILL" ? (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenCheckout(
                        req.tableSessionId,
                        req.note?.includes("Chuyển khoản") ? "BANK_TRANSFER" : "CASH",
                      )
                    }
                    className="rounded-xl bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-800"
                  >
                    Mở hóa đơn & Thu tiền
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={busyKey === `req:${req.id}`}
                  onClick={() => onResolveRequest(req.id)}
                  className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  Đã xử lý
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
