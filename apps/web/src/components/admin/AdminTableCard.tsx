import type { AdminTableInfo } from "@ordering-at-table/shared";

interface AdminTableCardProps {
  table: AdminTableInfo;
  onEdit: (tableId: string) => void;
  onToggleActive: (table: AdminTableInfo) => void;
  onRotateQr: (tableId: string) => void;
  onOpenQrPrint: (tableId: string) => void;
  onDelete: (tableId: string) => void;
}

export function AdminTableCard({
  table,
  onEdit,
  onToggleActive,
  onRotateQr,
  onOpenQrPrint,
  onDelete,
}: AdminTableCardProps) {
  return (
    <article
      className={`rounded-xl border p-3.5 ${
        table.isActive ? "border-stone-200 bg-white" : "border-stone-200 bg-stone-100/70 opacity-75"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="text-sm font-bold text-stone-900">
              {table.name} ({table.code})
            </h3>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                table.isActive ? "bg-emerald-100 text-emerald-800" : "bg-stone-200 text-stone-600"
              }`}
            >
              {table.isActive ? "Hoạt động" : "Đã ẩn"}
            </span>
            {table.activeSession ? (
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  table.activeSession.status === "BILL_REQUESTED"
                    ? "bg-amber-100 text-amber-900"
                    : "bg-sky-100 text-sky-900"
                }`}
              >
                {table.activeSession.status === "BILL_REQUESTED"
                  ? `Chờ thanh toán · ${table.activeSession.sessionCode}`
                  : `Đang có khách · ${table.activeSession.sessionCode}`}
              </span>
            ) : (
              <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-500">
                Bàn trống
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-stone-500">
            {table.areaName ?? "Khu vực chung"} · {table.capacity} chỗ · QR:{" "}
            <code className="rounded bg-stone-100 px-1 py-0.5 text-[11px]">{table.qrToken}</code>
          </p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => onEdit(table.id)}
          className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
        >
          Sửa
        </button>
        <button
          type="button"
          onClick={() => onToggleActive(table)}
          className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
        >
          {table.isActive ? "Ẩn bàn" : "Khôi phục"}
        </button>
        <button
          type="button"
          onClick={() => onRotateQr(table.id)}
          className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
        >
          Đổi mã QR
        </button>
        {table.isActive ? (
          <button
            type="button"
            onClick={() => onOpenQrPrint(table.id)}
            className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100"
          >
            In QR bàn này
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => onDelete(table.id)}
          className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
        >
          Xóa
        </button>
      </div>
    </article>
  );
}
