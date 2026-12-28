import type { StaffTableStatusCard } from "@ordering-at-table/shared";
import { formatVnd } from "../../lib/currency.js";
import { getStaffTableSessionBadge } from "../../lib/staffView.js";

interface TableAreaGroup {
  areaName: string;
  tables: StaffTableStatusCard[];
}

interface StaffTableCardProps {
  table: StaffTableStatusCard;
  onOpenCheckout: (sessionId: string) => void;
  onOpenTransfer: (sessionId: string) => void;
  onOpenCancelSession: (sessionId: string) => void;
}

function StaffTableCard({
  table,
  onOpenCheckout,
  onOpenTransfer,
  onOpenCancelSession,
}: StaffTableCardProps) {
  const sessionBadge = getStaffTableSessionBadge(table.activeSession);
  const activeSession = table.activeSession;

  return (
    <article
      className={`rounded-xl border p-3.5 ${
        activeSession ? "border-emerald-200 bg-emerald-50/40" : "border-stone-200 bg-stone-50"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-stone-900">{table.name}</h3>
          <p className="text-xs text-stone-500">
            {table.code} · {table.capacity} chỗ
          </p>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${sessionBadge.className}`}
        >
          {sessionBadge.label}
        </span>
      </div>

      {activeSession ? (
        <div className="mt-3 flex flex-col gap-1.5 border-t border-stone-200/70 pt-2.5 text-xs">
          <p className="text-stone-600">
            Phiên: <span className="font-semibold">{activeSession.sessionCode}</span>
          </p>
          <p className="text-stone-600">
            Đơn hoạt động: {activeSession.activeOrdersCount}
            {activeSession.pendingOrdersCount > 0
              ? ` (${activeSession.pendingOrdersCount} chờ duyệt)`
              : ""}
          </p>
          <div className="flex flex-wrap gap-1">
            {activeSession.hasOpenCallStaff ? (
              <span className="w-fit rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                Đang gọi nhân viên
              </span>
            ) : null}
            {activeSession.hasOpenBillRequest ? (
              <span className="w-fit rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-900">
                Đang gọi thanh toán
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 text-sm font-bold text-stone-900">
            Tạm tính: {formatVnd(activeSession.sessionSubtotalAmount)}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => onOpenCheckout(activeSession.id)}
              className="rounded-lg bg-sky-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-800"
            >
              Thanh toán / Hóa đơn
            </button>
            <button
              type="button"
              onClick={() => onOpenTransfer(activeSession.id)}
              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-100"
            >
              Chuyển bàn
            </button>
            <button
              type="button"
              onClick={() => onOpenCancelSession(activeSession.id)}
              className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
            >
              Hủy phiên
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-3 text-xs text-stone-400">Chưa có phiên mở.</p>
      )}
    </article>
  );
}

interface StaffTablesTabProps {
  groupedTables: TableAreaGroup[];
  onOpenCheckout: (sessionId: string) => void;
  onOpenTransfer: (sessionId: string) => void;
  onOpenCancelSession: (sessionId: string) => void;
}

export function StaffTablesTab({
  groupedTables,
  onOpenCheckout,
  onOpenTransfer,
  onOpenCancelSession,
}: StaffTablesTabProps) {
  return (
    <section className="flex flex-col gap-4">
      {groupedTables.map((group) => (
        <div
          key={group.areaName}
          className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
        >
          <h2 className="text-sm font-bold text-stone-900">{group.areaName}</h2>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {group.tables.map((table) => (
              <StaffTableCard
                key={table.id}
                table={table}
                onOpenCheckout={onOpenCheckout}
                onOpenTransfer={onOpenTransfer}
                onOpenCancelSession={onOpenCancelSession}
              />
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
