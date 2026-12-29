import type { AdminAreaInfo, AdminTableInfo, AdminTablesResponse } from "@ordering-at-table/shared";
import { useMemo, useState } from "react";
import { AdminApiClientError, updateAdminArea, updateAdminTable } from "../../lib/adminApi.js";
import { AdminAreaModal, type AreaModalTarget } from "./AdminAreaModal.js";
import { AdminRotateQrModal } from "./AdminRotateQrModal.js";
import { AdminTableCard } from "./AdminTableCard.js";
import { AdminTableDeleteModal, type TableDeleteTarget } from "./AdminTableDeleteModal.js";
import { AdminTableModal, type TableModalTarget } from "./AdminTableModal.js";

interface AdminTablesTabProps {
  tablesData: AdminTablesResponse;
  onRefresh: () => Promise<void>;
  onSuccess: (message: string) => void;
  onAuthError: () => void;
  onForbiddenError: () => void;
  onOpenQrPrintForTable: (tableId: string) => void;
}

export function AdminTablesTab({
  tablesData,
  onRefresh,
  onSuccess,
  onAuthError,
  onForbiddenError,
  onOpenQrPrintForTable,
}: AdminTablesTabProps) {
  const [areaFilter, setAreaFilter] = useState<string>("ALL");
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [areaModal, setAreaModal] = useState<AreaModalTarget>(null);
  const [tableModal, setTableModal] = useState<TableModalTarget>(null);
  const [rotateTableId, setRotateTableId] = useState<string | null>(null);
  // Holds only the entity kind + ID for permanent deletion modal (G2).
  const [deleteTarget, setDeleteTarget] = useState<TableDeleteTarget>(null);

  const visibleTables = useMemo(() => {
    if (areaFilter === "ALL") {
      return tablesData.tables;
    }
    if (areaFilter === "NONE") {
      return tablesData.tables.filter((t) => t.areaId === null);
    }
    return tablesData.tables.filter((t) => t.areaId === areaFilter);
  }, [areaFilter, tablesData.tables]);

  function handleApiError(error: unknown): void {
    if (error instanceof AdminApiClientError) {
      if (error.status === 401) {
        onAuthError();
        return;
      }
      if (error.status === 403) {
        onForbiddenError();
        return;
      }
      setInlineError(error.message);
      return;
    }
    setInlineError("Không thể kết nối máy chủ. Vui lòng thử lại.");
  }

  async function handleQuickToggleArea(area: AdminAreaInfo) {
    setInlineError(null);
    try {
      await updateAdminArea(area.id, { isActive: !area.isActive });
      await onRefresh();
      onSuccess(
        area.isActive ? `Đã ẩn khu vực "${area.name}".` : `Đã khôi phục khu vực "${area.name}".`,
      );
    } catch (error) {
      handleApiError(error);
    }
  }

  async function handleQuickToggleTable(table: AdminTableInfo) {
    setInlineError(null);
    try {
      await updateAdminTable(table.id, { isActive: !table.isActive });
      await onRefresh();
      onSuccess(
        table.isActive
          ? `Đã ẩn bàn ${table.name} (${table.code}).`
          : `Đã khôi phục bàn ${table.name} (${table.code}).`,
      );
    } catch (error) {
      handleApiError(error);
    }
  }

  return (
    <div className="space-y-6">
      {inlineError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <span>{inlineError}</span>
          <button
            type="button"
            onClick={() => setInlineError(null)}
            className="text-xs font-semibold underline"
          >
            Đóng
          </button>
        </div>
      ) : null}

      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 pb-3">
          <div>
            <h2 className="text-base font-bold text-stone-900">
              Khu vực ({tablesData.areas.length})
            </h2>
            <p className="text-xs text-stone-500">
              Chặn ẩn khu vực nếu bất kỳ bàn nào trong khu vực đang có phiên khách mở.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAreaModal({ mode: "create" })}
            className="rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
          >
            + Thêm khu vực
          </button>
        </div>

        {tablesData.areas.length === 0 ? (
          <p className="py-5 text-center text-sm text-stone-500">Chưa có khu vực nào.</p>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {tablesData.areas.map((area) => (
              <article
                key={area.id}
                className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                  area.isActive
                    ? "border-stone-200 bg-stone-50/50"
                    : "border-stone-200 bg-stone-100/70 opacity-75"
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="truncate text-sm font-bold text-stone-900">{area.name}</h3>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        area.isActive
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-stone-200 text-stone-600"
                      }`}
                    >
                      {area.isActive ? "Đang mở" : "Đã ẩn"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-stone-500">Thứ tự #{area.sortOrder}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAreaModal({ mode: "edit", areaId: area.id })}
                    className="rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                  >
                    Sửa
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleQuickToggleArea(area)}
                    className="rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                  >
                    {area.isActive ? "Ẩn" : "Khôi phục"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget({ kind: "area", areaId: area.id })}
                    className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    Xóa
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 pb-3">
          <div>
            <h2 className="text-base font-bold text-stone-900">
              Danh sách bàn ({visibleTables.length}/{tablesData.tables.length})
            </h2>
            <p className="text-xs text-stone-500">
              Trạng thái có khách được suy trực tiếp từ phiên bàn đang mở.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Lọc bàn theo khu vực"
              value={areaFilter}
              onChange={(event) => setAreaFilter(event.target.value)}
              className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-700"
            >
              <option value="ALL">Tất cả khu vực</option>
              <option value="NONE">Khu vực chung (chưa gán)</option>
              {tablesData.areas.map((area) => (
                <option key={area.id} value={area.id}>
                  {area.name}
                  {!area.isActive ? " (Đã ẩn)" : ""}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setTableModal({ mode: "create" })}
              className="rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
            >
              + Thêm bàn
            </button>
          </div>
        </div>

        {visibleTables.length === 0 ? (
          <p className="py-6 text-center text-sm text-stone-500">Không có bàn nào phù hợp.</p>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            {visibleTables.map((table) => (
              <AdminTableCard
                key={table.id}
                table={table}
                onEdit={(tableId) => setTableModal({ mode: "edit", tableId })}
                onToggleActive={(targetTable) => void handleQuickToggleTable(targetTable)}
                onRotateQr={setRotateTableId}
                onOpenQrPrint={onOpenQrPrintForTable}
                onDelete={(tableId) => setDeleteTarget({ kind: "table", tableId })}
              />
            ))}
          </div>
        )}
      </section>

      <AdminAreaModal
        target={areaModal}
        areas={tablesData.areas}
        onClose={() => setAreaModal(null)}
        onRefresh={onRefresh}
        onSuccess={onSuccess}
        onAuthError={onAuthError}
        onForbiddenError={onForbiddenError}
      />

      <AdminTableModal
        target={tableModal}
        areas={tablesData.areas}
        tables={tablesData.tables}
        onClose={() => setTableModal(null)}
        onRefresh={onRefresh}
        onSuccess={onSuccess}
        onAuthError={onAuthError}
        onForbiddenError={onForbiddenError}
      />

      <AdminRotateQrModal
        tableId={rotateTableId}
        tables={tablesData.tables}
        onClose={() => setRotateTableId(null)}
        onRefresh={onRefresh}
        onSuccess={onSuccess}
        onAuthError={onAuthError}
        onForbiddenError={onForbiddenError}
      />

      {/* Hard-delete confirmation modal for areas & tables (SPEC-010) */}
      <AdminTableDeleteModal
        target={deleteTarget}
        areas={tablesData.areas}
        tables={tablesData.tables}
        onClose={() => setDeleteTarget(null)}
        onRefresh={onRefresh}
        onDeletedArea={(deletedAreaId) => {
          // Reset area filter to "ALL" if the deleted area was actively selected.
          if (areaFilter === deletedAreaId) {
            setAreaFilter("ALL");
          }
        }}
        onSuccess={onSuccess}
        onAuthError={onAuthError}
        onForbiddenError={onForbiddenError}
      />
    </div>
  );
}
