import {
  ADMIN_TABLE_CAPACITY_MAX,
  type AdminAreaInfo,
  type AdminTableInfo,
} from "@ordering-at-table/shared";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { AdminApiClientError, createAdminTable, updateAdminTable } from "../../lib/adminApi.js";
import { findTableById, parseIntInput } from "../../lib/adminView.js";
import { ModalDialog } from "../ModalDialog.js";

export type TableModalTarget = { mode: "create" } | { mode: "edit"; tableId: string } | null;

function validateTableForm(input: {
  areaId: string;
  code: string;
  name: string;
  capacity: string;
  isActive: boolean;
}) {
  const normalizedCode = input.code.trim().toUpperCase();
  if (
    normalizedCode.length === 0 ||
    normalizedCode.length > 30 ||
    !/^[A-Z0-9_-]+$/.test(normalizedCode)
  ) {
    return {
      ok: false as const,
      error: "Mã bàn chỉ gồm chữ in hoa, số, gạch ngang hoặc gạch dưới (1–30 ký tự).",
    };
  }
  const trimmedName = input.name.trim();
  if (trimmedName.length === 0 || trimmedName.length > 100) {
    return { ok: false as const, error: "Tên bàn phải từ 1 đến 100 ký tự." };
  }
  const capParsed = parseIntInput(input.capacity, {
    fieldLabel: "Số chỗ ngồi",
    min: 1,
    max: ADMIN_TABLE_CAPACITY_MAX,
  });
  if (!capParsed.valid) {
    return { ok: false as const, error: capParsed.message };
  }
  return {
    ok: true as const,
    payload: {
      areaId: input.areaId.length > 0 ? input.areaId : null,
      code: normalizedCode,
      name: trimmedName,
      capacity: capParsed.value,
      isActive: input.isActive,
    },
  };
}

interface AdminTableModalProps {
  target: TableModalTarget;
  token: string;
  areas: AdminAreaInfo[];
  tables: AdminTableInfo[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onSuccess: (message: string) => void;
  onAuthError: () => void;
  onForbiddenError: () => void;
}

export function AdminTableModal({
  target,
  token,
  areas,
  tables,
  onClose,
  onRefresh,
  onSuccess,
  onAuthError,
  onForbiddenError,
}: AdminTableModalProps) {
  const [tableAreaId, setTableAreaId] = useState("");
  const [tableCode, setTableCode] = useState("");
  const [tableName, setTableName] = useState("");
  const [tableCapacity, setTableCapacity] = useState("4");
  const [tableIsActive, setTableIsActive] = useState(true);
  const [tableError, setTableError] = useState<string | null>(null);
  const [tableSubmitting, setTableSubmitting] = useState(false);

  const editingTable = useMemo(
    () => (target?.mode === "edit" ? findTableById(tables, target.tableId) : null),
    [tables, target],
  );

  const initializedKeyRef = useRef<string>("");
  const targetKey = target ? (target.mode === "edit" ? `edit:${target.tableId}` : "create") : "";

  useEffect(() => {
    if (!targetKey) {
      initializedKeyRef.current = "";
      return;
    }
    if (initializedKeyRef.current === targetKey) {
      return;
    }
    initializedKeyRef.current = targetKey;
    setTableError(null);
    if (editingTable) {
      setTableAreaId(editingTable.areaId ?? "");
      setTableCode(editingTable.code);
      setTableName(editingTable.name);
      setTableCapacity(String(editingTable.capacity));
      setTableIsActive(editingTable.isActive);
      return;
    }
    const firstActiveArea = areas.find((a) => a.isActive);
    setTableAreaId(firstActiveArea?.id ?? "");
    setTableCode("");
    setTableName("");
    setTableCapacity("4");
    setTableIsActive(true);
  }, [areas, editingTable, targetKey]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setTableError(null);

    const validated = validateTableForm({
      areaId: tableAreaId,
      code: tableCode,
      name: tableName,
      capacity: tableCapacity,
      isActive: tableIsActive,
    });
    if (!validated.ok) {
      setTableError(validated.error);
      return;
    }

    setTableSubmitting(true);
    try {
      if (target?.mode === "edit") {
        await updateAdminTable(token, target.tableId, validated.payload);
        await onRefresh();
        onClose();
        onSuccess(`Đã cập nhật bàn ${validated.payload.code}.`);
      } else {
        await createAdminTable(token, validated.payload);
        await onRefresh();
        onClose();
        onSuccess(`Đã tạo bàn ${validated.payload.code} kèm mã QR mới.`);
      }
    } catch (error) {
      if (error instanceof AdminApiClientError) {
        if (error.status === 401) {
          onAuthError();
          return;
        }
        if (error.status === 403) {
          onForbiddenError();
          return;
        }
        setTableError(error.message);
      } else {
        setTableError("Không thể kết nối máy chủ. Vui lòng thử lại.");
      }
    } finally {
      setTableSubmitting(false);
    }
  }

  return (
    <ModalDialog open={target !== null} onClose={onClose} ariaLabelledBy="admin-table-modal-title">
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-3.5">
        <h3 id="admin-table-modal-title" className="text-base font-bold text-stone-900">
          {target?.mode === "edit"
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
            {areas.map((area) => (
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
            <label htmlFor="admin-table-capacity" className="text-xs font-semibold text-stone-700">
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
            onClick={onClose}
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
  );
}
