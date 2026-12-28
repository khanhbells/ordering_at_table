import type { AdminAreaInfo } from "@ordering-at-table/shared";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { AdminApiClientError, createAdminArea, updateAdminArea } from "../../lib/adminApi.js";
import { findAreaById, parseIntInput } from "../../lib/adminView.js";
import { ModalDialog } from "../ModalDialog.js";

export type AreaModalTarget = { mode: "create" } | { mode: "edit"; areaId: string } | null;

interface AdminAreaModalProps {
  target: AreaModalTarget;
  token: string;
  areas: AdminAreaInfo[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onSuccess: (message: string) => void;
  onAuthError: () => void;
  onForbiddenError: () => void;
}

export function AdminAreaModal({
  target,
  token,
  areas,
  onClose,
  onRefresh,
  onSuccess,
  onAuthError,
  onForbiddenError,
}: AdminAreaModalProps) {
  const [areaName, setAreaName] = useState("");
  const [areaSortOrder, setAreaSortOrder] = useState("0");
  const [areaIsActive, setAreaIsActive] = useState(true);
  const [areaError, setAreaError] = useState<string | null>(null);
  const [areaSubmitting, setAreaSubmitting] = useState(false);

  const editingArea = useMemo(
    () => (target?.mode === "edit" ? findAreaById(areas, target.areaId) : null),
    [areas, target],
  );

  const initializedKeyRef = useRef<string>("");
  const targetKey = target ? (target.mode === "edit" ? `edit:${target.areaId}` : "create") : "";

  useEffect(() => {
    if (!targetKey) {
      initializedKeyRef.current = "";
      return;
    }
    if (initializedKeyRef.current === targetKey) {
      return;
    }
    initializedKeyRef.current = targetKey;
    setAreaError(null);
    if (editingArea) {
      setAreaName(editingArea.name);
      setAreaSortOrder(String(editingArea.sortOrder));
      setAreaIsActive(editingArea.isActive);
      return;
    }
    setAreaName("");
    setAreaSortOrder(String(areas.length + 1));
    setAreaIsActive(true);
  }, [areas.length, editingArea, targetKey]);

  async function handleSubmit(event: FormEvent) {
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
      if (target?.mode === "edit") {
        await updateAdminArea(token, target.areaId, {
          name: trimmedName,
          sortOrder: sortParsed.value,
          isActive: areaIsActive,
        });
        await onRefresh();
        onClose();
        onSuccess(`Đã cập nhật khu vực "${trimmedName}".`);
      } else {
        await createAdminArea(token, {
          name: trimmedName,
          sortOrder: sortParsed.value,
          isActive: areaIsActive,
        });
        await onRefresh();
        onClose();
        onSuccess(`Đã tạo khu vực "${trimmedName}".`);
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
        setAreaError(error.message);
      } else {
        setAreaError("Không thể kết nối máy chủ. Vui lòng thử lại.");
      }
    } finally {
      setAreaSubmitting(false);
    }
  }

  return (
    <ModalDialog open={target !== null} onClose={onClose} ariaLabelledBy="admin-area-modal-title">
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
        <h3 id="admin-area-modal-title" className="text-base font-bold text-stone-900">
          {target?.mode === "edit"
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
            onClick={onClose}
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
  );
}
