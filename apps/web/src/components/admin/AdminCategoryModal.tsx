import type { AdminCategoryInfo } from "@ordering-at-table/shared";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  AdminApiClientError,
  createAdminCategory,
  updateAdminCategory,
} from "../../lib/adminApi.js";
import { findCategoryById, parseIntInput } from "../../lib/adminView.js";
import { ModalDialog } from "../ModalDialog.js";

export type CategoryModalTarget = { mode: "create" } | { mode: "edit"; categoryId: string } | null;

interface AdminCategoryModalProps {
  target: CategoryModalTarget;
  token: string;
  categories: AdminCategoryInfo[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onSuccess: (message: string) => void;
  onAuthError: () => void;
  onForbiddenError: () => void;
}

export function AdminCategoryModal({
  target,
  token,
  categories,
  onClose,
  onRefresh,
  onSuccess,
  onAuthError,
  onForbiddenError,
}: AdminCategoryModalProps) {
  const [catName, setCatName] = useState("");
  const [catSortOrder, setCatSortOrder] = useState("0");
  const [catIsActive, setCatIsActive] = useState(true);
  const [catError, setCatError] = useState<string | null>(null);
  const [catSubmitting, setCatSubmitting] = useState(false);

  const editingCategory = useMemo(
    () => (target?.mode === "edit" ? findCategoryById(categories, target.categoryId) : null),
    [categories, target],
  );

  const initializedKeyRef = useRef<string>("");
  const targetKey = target ? (target.mode === "edit" ? `edit:${target.categoryId}` : "create") : "";

  useEffect(() => {
    if (!targetKey) {
      initializedKeyRef.current = "";
      return;
    }
    if (initializedKeyRef.current === targetKey) {
      return;
    }
    initializedKeyRef.current = targetKey;
    setCatError(null);
    if (editingCategory) {
      setCatName(editingCategory.name);
      setCatSortOrder(String(editingCategory.sortOrder));
      setCatIsActive(editingCategory.isActive);
      return;
    }
    setCatName("");
    setCatSortOrder(String(categories.length + 1));
    setCatIsActive(true);
  }, [categories.length, editingCategory, targetKey]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setCatError(null);

    const trimmedName = catName.trim();
    if (trimmedName.length === 0 || trimmedName.length > 100) {
      setCatError("Tên danh mục phải từ 1 đến 100 ký tự.");
      return;
    }
    const sortParsed = parseIntInput(catSortOrder, { fieldLabel: "Thứ tự hiển thị", min: 0 });
    if (!sortParsed.valid) {
      setCatError(sortParsed.message);
      return;
    }

    setCatSubmitting(true);
    try {
      if (target?.mode === "edit") {
        await updateAdminCategory(token, target.categoryId, {
          name: trimmedName,
          sortOrder: sortParsed.value,
          isActive: catIsActive,
        });
        await onRefresh();
        onClose();
        onSuccess(`Đã cập nhật danh mục "${trimmedName}".`);
      } else {
        await createAdminCategory(token, {
          name: trimmedName,
          sortOrder: sortParsed.value,
          isActive: catIsActive,
        });
        await onRefresh();
        onClose();
        onSuccess(`Đã thêm danh mục "${trimmedName}".`);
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
        setCatError(error.message);
      } else {
        setCatError("Không thể kết nối máy chủ. Vui lòng thử lại.");
      }
    } finally {
      setCatSubmitting(false);
    }
  }

  return (
    <ModalDialog
      open={target !== null}
      onClose={onClose}
      ariaLabelledBy="admin-category-modal-title"
    >
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
        <div>
          <h3 id="admin-category-modal-title" className="text-base font-bold text-stone-900">
            {target?.mode === "edit"
              ? `Sửa danh mục${editingCategory ? `: ${editingCategory.name}` : ""}`
              : "Thêm danh mục mới"}
          </h3>
        </div>

        {catError ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
          >
            {catError}
          </div>
        ) : null}

        <div className="space-y-1">
          <label htmlFor="admin-cat-name" className="text-xs font-semibold text-stone-700">
            Tên danh mục *
          </label>
          <input
            id="admin-cat-name"
            type="text"
            required
            maxLength={100}
            value={catName}
            onChange={(event) => setCatName(event.target.value)}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="admin-cat-sort" className="text-xs font-semibold text-stone-700">
            Thứ tự hiển thị
          </label>
          <input
            id="admin-cat-sort"
            type="number"
            min={0}
            step={1}
            value={catSortOrder}
            onChange={(event) => setCatSortOrder(event.target.value)}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
          />
        </div>

        <label className="flex items-center gap-2 text-sm text-stone-700">
          <input
            type="checkbox"
            checked={catIsActive}
            onChange={(event) => setCatIsActive(event.target.checked)}
            className="h-4 w-4 accent-amber-600"
          />
          <span>Đang hiển thị trên thực đơn</span>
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
            disabled={catSubmitting}
            className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
          >
            {catSubmitting ? "Đang lưu..." : "Lưu danh mục"}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
