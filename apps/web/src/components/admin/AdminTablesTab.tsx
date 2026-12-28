import {
  ADMIN_TABLE_CAPACITY_MAX,
  type AdminAreaInfo,
  type AdminTableInfo,
  type AdminTablesResponse,
} from "@ordering-at-table/shared";
import { type FormEvent, useMemo, useState } from "react";
import {
  AdminApiClientError,
  createAdminArea,
  createAdminTable,
  rotateAdminTableQr,
  updateAdminArea,
  updateAdminTable,
} from "../../lib/adminApi.js";
import { findAreaById, findTableById, parseIntInput } from "../../lib/adminView.js";
import { ModalDialog } from "../ModalDialog.js";

interface AdminTablesTabProps {
  token: string;
  tablesData: AdminTablesResponse;
  onRefresh: () => Promise<void>;
  onSuccess: (message: string) => void;
  onAuthError: () => void;
  onForbiddenError: () => void;
  onOpenQrPrintForTable: (tableId: string) => void;
}

type AreaModalTarget = { mode: "create" } | { mode: "edit"; areaId: string } | null;
type TableModalTarget = { mode: "create" } | { mode: "edit"; tableId: string } | null;

export function AdminTablesTab({
  token,
  tablesData,
  onRefresh,
  onSuccess,
  onAuthError,
  onForbiddenError,
  onOpenQrPrintForTable,
}: AdminTablesTabProps) {
  const [areaFilter, setAreaFilter] = useState<string>("ALL");
  const [inlineError, setInlineError] = useState<string | null>(null);

  // Area modal state (G1 + G2)
  const [areaModal, setAreaModal] = useState<AreaModalTarget>(null);
  const [areaName, setAreaName] = useState("");
  const [areaSortOrder, setAreaSortOrder] = useState("0");
  const [areaIsActive, setAreaIsActive] = useState(true);
  const [areaError, setAreaError] = useState<string | null>(null);
  const [areaSubmitting, setAreaSubmitting] = useState(false);

  // Table modal state (G1 + G2)
  const [tableModal, setTableModal] = useState<TableModalTarget>(null);
  const [tableAreaId, setTableAreaId] = useState("");
  const [tableCode, setTableCode] = useState("");
  const [tableName, setTableName] = useState("");
  const [tableCapacity, setTableCapacity] = useState("4");
  const [tableIsActive, setTableIsActive] = useState(true);
  const [tableError, setTableError] = useState<string | null>(null);
  const [tableSubmitting, setTableSubmitting] = useState(false);

  // Rotate QR modal state (G1 + G2)
  const [rotateTableId, setRotateTableId] = useState<string | null>(null);
  const [rotateError, setRotateError] = useState<string | null>(null);
  const [rotateSubmitting, setRotateSubmitting] = useState(false);

  const editingArea = useMemo(
    () => (areaModal?.mode === "edit" ? findAreaById(tablesData.areas, areaModal.areaId) : null),
    [areaModal, tablesData.areas],
  );

  const editingTable = useMemo(
    () =>
      tableModal?.mode === "edit" ? findTableById(tablesData.tables, tableModal.tableId) : null,
    [tableModal, tablesData.tables],
  );

  const rotatingTable = useMemo(
    () => findTableById(tablesData.tables, rotateTableId),
    [rotateTableId, tablesData.tables],
  );

  const visibleTables = useMemo(() => {
    if (areaFilter === "ALL") {
      return tablesData.tables;
    }
    if (areaFilter === "NONE") {
      return tablesData.tables.filter((t) => t.areaId === null);
    }
    return tablesData.tables.filter((t) => t.areaId === areaFilter);
  }, [areaFilter, tablesData.tables]);

  function handleApiError(error: unknown, setError: (message: string) => void): void {
    if (error instanceof AdminApiClientError) {
      if (error.status === 401) {
        onAuthError();
        return;
      }
      if (error.status === 403) {
        onForbiddenError();
        return;
      }
      setError(error.message);
      return;
    }
    setError("Không thể kết nối máy chủ. Vui lòng thử lại.");
  }

  function openCreateAreaModal() {
    setAreaName("");
    setAreaSortOrder(String(tablesData.areas.length + 1));
    setAreaIsActive(true);
    setAreaError(null);
    setAreaModal({ mode: "create" });
  }

  function openEditAreaModal(area: AdminAreaInfo) {
    setAreaName(area.name);
    setAreaSortOrder(String(area.sortOrder));
    setAreaIsActive(area.isActive);
    setAreaError(null);
    setAreaModal({ mode: "edit", areaId: area.id });
  }

  async function handleSubmitArea(event: FormEvent) {
    event.preventDefault();
    setAreaError(null);

    const trimmedName = areaName.trim();
    if (trimmedName.length === 0 || trimmedName.length > 100) {
      setAreaError("Tên khu vực phải từ 1 đến 100 ký tự.");
      return;
    }
    const sortParsed = parseIntInput(areaSortOrder, { fieldLabel: "Thứ tự hiển thị", min: 0 });
    if (!sortParsed.valid) {
      setAreaError(sortParsed.message);
      return;
    }

    setAreaSubmitting(true);
    try {
      if (areaModal?.mode === "edit") {
        await updateAdminArea(token, areaModal.areaId, {
          name: trimmedName,
          sortOrder: sortParsed.value,
          isActive: areaIsActive,
        });
        await onRefresh();
        setAreaModal(null);
        onSuccess(`Đã cập nhật khu vực "${trimmedName}".`);
      } else {
        await createAdminArea(token, {
          name: trimmedName,
          sortOrder: sortParsed.value,
          isActive: areaIsActive,
        });
        await onRefresh();
        setAreaModal(null);
        onSuccess(`Đã tạo khu vực "${trimmedName}".`);
      }
    } catch (error) {
      handleApiError(error, setAreaError);
    } finally {
      setAreaSubmitting(false);
    }
  }

  async function handleQuickToggleArea(area: AdminAreaInfo) {
    setInlineError(null);
    try {
      await updateAdminArea(token, area.id, { isActive: !area.isActive });
      await onRefresh();
      onSuccess(
        area.isActive ? `Đã ẩn khu vực "${area.name}".` : `Đã khôi phục khu vực "${area.name}".`,
      );
    } catch (error) {
      handleApiError(error, setInlineError);
    }
  }

  function openCreateTableModal() {
    const firstActiveArea = tablesData.areas.find((a) => a.isActive);
    setTableAreaId(firstActiveArea?.id ?? "");
    setTableCode("");
    setTableName("");
    setTableCapacity("4");
    setTableIsActive(true);
    setTableError(null);
    setTableModal({ mode: "create" });
  }

  function openEditTableModal(table: AdminTableInfo) {
    setTableAreaId(table.areaId ?? "");
    setTableCode(table.code);
    setTableName(table.name);
    setTableCapacity(String(table.capacity));
    setTableIsActive(table.isActive);
    setTableError(null);
    setTableModal({ mode: "edit", tableId: table.id });
  }

  async function handleSubmitTable(event: FormEvent) {
    event.preventDefault();
    setTableError(null);

    const normalizedCode = tableCode.trim().toUpperCase();
    if (
      normalizedCode.length === 0 ||
      normalizedCode.length > 30 ||
      !/^[A-Z0-9_-]+$/.test(normalizedCode)
    ) {
      setTableError("Mã bàn chỉ gồm chữ in hoa, số, gạch ngang hoặc gạch dưới (1–30 ký tự).");
      return;
    }
    const trimmedName = tableName.trim();
    if (trimmedName.length === 0 || trimmedName.length > 100) {
      setTableError("Tên bàn phải từ 1 đến 100 ký tự.");
      return;
    }
    const capParsed = parseIntInput(tableCapacity, {
      fieldLabel: "Số chỗ ngồi",
      min: 1,
      max: ADMIN_TABLE_CAPACITY_MAX,
    });
    if (!capParsed.valid) {
      setTableError(capParsed.message);
      return;
    }

    setTableSubmitting(true);
    try {
      const payload = {
        areaId: tableAreaId.length > 0 ? tableAreaId : null,
        code: normalizedCode,
        name: trimmedName,
        capacity: capParsed.value,
        isActive: tableIsActive,
      };
      if (tableModal?.mode === "edit") {
        await updateAdminTable(token, tableModal.tableId, payload);
        await onRefresh();
        setTableModal(null);
        onSuccess(`Đã cập nhật bàn ${normalizedCode}.`);
      } else {
        await createAdminTable(token, payload);
        await onRefresh();
        setTableModal(null);
        onSuccess(`Đã tạo bàn ${normalizedCode} kèm mã QR mới.`);
      }
    } catch (error) {
      handleApiError(error, setTableError);
    } finally {
      setTableSubmitting(false);
    }
  }

  async function handleQuickToggleTable(table: AdminTableInfo) {
    setInlineError(null);
    try {
      await updateAdminTable(token, table.id, { isActive: !table.isActive });
      await onRefresh();
      onSuccess(
        table.isActive
          ? `Đã ẩn bàn ${table.name} (${table.code}).`
          : `Đã khôi phục bàn ${table.name} (${table.code}).`,
      );
    } catch (error) {
      handleApiError(error, setInlineError);
    }
  }

  async function handleConfirmRotateQr() {
    if (!rotateTableId) {
      return;
    }
    setRotateError(null);
    setRotateSubmitting(true);
    try {
      const result = await rotateAdminTableQr(token, rotateTableId);
      await onRefresh();
      setRotateTableId(null);
      onSuccess(`Đã đổi mã QR mới cho ${result.table.name} (${result.table.code}).`);
    } catch (error) {
      handleApiError(error, setRotateError);
    } finally {
      setRotateSubmitting(false);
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

      {/* Areas Section */}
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
            onClick={openCreateAreaModal}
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
                    onClick={() => openEditAreaModal(area)}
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
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Tables Section */}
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
              onClick={openCreateTableModal}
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
              <article
                key={table.id}
                className={`rounded-xl border p-3.5 ${
                  table.isActive
                    ? "border-stone-200 bg-white"
                    : "border-stone-200 bg-stone-100/70 opacity-75"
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
                          table.isActive
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-stone-200 text-stone-600"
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
                      <code className="rounded bg-stone-100 px-1 py-0.5 text-[11px]">
                        {table.qrToken}
                      </code>
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditTableModal(table)}
                    className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                  >
                    Sửa
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleQuickToggleTable(table)}
                    className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                  >
                    {table.isActive ? "Ẩn bàn" : "Khôi phục"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRotateError(null);
                      setRotateTableId(table.id);
                    }}
                    className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    Đổi mã QR
                  </button>
                  {table.isActive ? (
                    <button
                      type="button"
                      onClick={() => onOpenQrPrintForTable(table.id)}
                      className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100"
                    >
                      In QR bàn này
                    </button>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Area Create/Edit Modal */}
      <ModalDialog
        open={areaModal !== null}
        onClose={() => setAreaModal(null)}
        ariaLabelledBy="admin-area-modal-title"
      >
        <form onSubmit={(event) => void handleSubmitArea(event)} className="space-y-4">
          <h3 id="admin-area-modal-title" className="text-base font-bold text-stone-900">
            {areaModal?.mode === "edit"
              ? `Sửa khu vực${editingArea ? `: ${editingArea.name}` : ""}`
              : "Thêm khu vực mới"}
          </h3>

          {areaError ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
            >
              {areaError}
            </div>
          ) : null}

          <div className="space-y-1">
            <label htmlFor="admin-area-name" className="text-xs font-semibold text-stone-700">
              Tên khu vực *
            </label>
            <input
              id="admin-area-name"
              type="text"
              required
              maxLength={100}
              value={areaName}
              onChange={(event) => setAreaName(event.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="admin-area-sort" className="text-xs font-semibold text-stone-700">
              Thứ tự hiển thị
            </label>
            <input
              id="admin-area-sort"
              type="number"
              min={0}
              step={1}
              value={areaSortOrder}
              onChange={(event) => setAreaSortOrder(event.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
          </div>

          <label className="flex items-center gap-2 text-sm text-stone-700">
            <input
              type="checkbox"
              checked={areaIsActive}
              onChange={(event) => setAreaIsActive(event.target.checked)}
              className="h-4 w-4 accent-amber-600"
            />
            <span>Đang hoạt động (isActive)</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAreaModal(null)}
              className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={areaSubmitting}
              className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
            >
              {areaSubmitting ? "Đang lưu..." : "Lưu khu vực"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Table Create/Edit Modal */}
      <ModalDialog
        open={tableModal !== null}
        onClose={() => setTableModal(null)}
        ariaLabelledBy="admin-table-modal-title"
      >
        <form onSubmit={(event) => void handleSubmitTable(event)} className="space-y-3.5">
          <h3 id="admin-table-modal-title" className="text-base font-bold text-stone-900">
            {tableModal?.mode === "edit"
              ? `Sửa bàn${editingTable ? `: ${editingTable.name} (${editingTable.code})` : ""}`
              : "Thêm bàn mới"}
          </h3>

          {tableError ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
            >
              {tableError}
            </div>
          ) : null}

          <div className="space-y-1">
            <label htmlFor="admin-table-area" className="text-xs font-semibold text-stone-700">
              Khu vực
            </label>
            <select
              id="admin-table-area"
              value={tableAreaId}
              onChange={(event) => setTableAreaId(event.target.value)}
              className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600"
            >
              <option value="">Khu vực chung (không gán khu vực)</option>
              {tablesData.areas.map((area) => (
                <option key={area.id} value={area.id}>
                  {area.name}
                  {!area.isActive ? " (Đang ẩn)" : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="admin-table-code" className="text-xs font-semibold text-stone-700">
                Mã bàn (tự viết hoa) *
              </label>
              <input
                id="admin-table-code"
                type="text"
                required
                maxLength={30}
                placeholder="B05"
                value={tableCode}
                onChange={(event) => setTableCode(event.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm uppercase outline-none focus:border-amber-600"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="admin-table-capacity"
                className="text-xs font-semibold text-stone-700"
              >
                Số chỗ ngồi *
              </label>
              <input
                id="admin-table-capacity"
                type="number"
                min={1}
                max={ADMIN_TABLE_CAPACITY_MAX}
                step={1}
                required
                value={tableCapacity}
                onChange={(event) => setTableCapacity(event.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="admin-table-name" className="text-xs font-semibold text-stone-700">
              Tên bàn hiển thị *
            </label>
            <input
              id="admin-table-name"
              type="text"
              required
              maxLength={100}
              placeholder="Bàn 05"
              value={tableName}
              onChange={(event) => setTableName(event.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
          </div>

          <label className="flex items-center gap-2 text-sm text-stone-700">
            <input
              type="checkbox"
              checked={tableIsActive}
              onChange={(event) => setTableIsActive(event.target.checked)}
              className="h-4 w-4 accent-amber-600"
            />
            <span>Đang hoạt động (isActive)</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTableModal(null)}
              className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={tableSubmitting}
              className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
            >
              {tableSubmitting ? "Đang lưu..." : "Lưu bàn"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Rotate QR Confirmation Modal */}
      <ModalDialog
        open={rotateTableId !== null}
        onClose={() => setRotateTableId(null)}
        ariaLabelledBy="admin-rotate-qr-title"
      >
        <div className="space-y-4">
          <h3 id="admin-rotate-qr-title" className="text-base font-bold text-stone-900">
            Xác nhận đổi mã QR bàn
            {rotatingTable ? ` ${rotatingTable.name} (${rotatingTable.code})` : ""}
          </h3>

          {rotateError ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
            >
              {rotateError}
            </div>
          ) : null}

          <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
            <p>
              Mã QR đã in trước đây sẽ ngừng cho phép mở phiên mới; khách đang có phiên mở tại bàn
              vẫn tiếp tục dùng bình thường.
            </p>
            {rotatingTable ? (
              <p className="text-stone-700">
                Mã hiện tại: <code className="font-mono">{rotatingTable.qrToken}</code>
              </p>
            ) : null}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRotateTableId(null)}
              className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={rotateSubmitting}
              onClick={() => void handleConfirmRotateQr()}
              className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
            >
              {rotateSubmitting ? "Đang đổi mã..." : "Đổi mã QR mới"}
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
