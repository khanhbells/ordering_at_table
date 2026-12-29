/**
 * Admin Menu Hard-Delete Confirmation Modal (`SPEC-010`).
 *
 * Responsibility:
 * - Confirms permanent deletion of either a menu category (`categories`) or a menu item
 *   (`menu_items`) using the shared `ModalDialog` shell, displaying exact impact details
 *   and keeping API errors visible inside the modal (`G1`).
 *
 * Flow:
 * - `AdminMenuTab` sets `target` (ID only) -> modal derives fresh entity + counts via `useMemo` (`G2`)
 *   -> user clicks Confirm -> `deleteAdminCategory` / `deleteAdminMenuItem`
 *   -> notifies parent to reset category filter if needed -> `onRefresh()` -> `onClose()` -> `onSuccess()`.
 *
 * Key Invariants / Edge Cases:
 * - Never stores a stale entity snapshot in state (`G2`); always resolves the latest record by ID
 *   so background refreshes immediately update item counts or target names.
 * - Category deletion disables the confirm button in the UI when any item (active OR hidden)
 *   still belongs to the category, while the backend enforces the same rule atomically under `FOR UPDATE`.
 * - API errors (`409 CATEGORY_HAS_ITEMS`, `409 MENU_ITEM_IN_ACTIVE_ORDER`, network failures) stay
 *   inside the modal `role="alert"` banner (`G1`) so the backdrop never hides them.
 */

import type { AdminCategoryInfo, AdminMenuItemInfo } from "@ordering-at-table/shared";
import { useEffect, useMemo, useState } from "react";
import {
  AdminApiClientError,
  deleteAdminCategory,
  deleteAdminMenuItem,
} from "../../lib/adminApi.js";
import {
  type CategoryItemCounts,
  countItemsInCategory,
  findCategoryById,
  findMenuItemById,
} from "../../lib/adminView.js";
import { ModalDialog } from "../ModalDialog.js";

export type MenuDeleteTarget =
  | { kind: "category"; categoryId: string }
  | { kind: "item"; itemId: string }
  | null;

interface AdminMenuDeleteModalProps {
  target: MenuDeleteTarget;
  categories: AdminCategoryInfo[];
  items: AdminMenuItemInfo[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onDeletedCategory?: (categoryId: string) => void;
  onSuccess: (message: string) => void;
  onAuthError: () => void;
  onForbiddenError: () => void;
}

/**
 * Renders the category deletion summary and blocking warning when items still exist.
 */
function CategoryDeletePreview({
  category,
  counts,
}: {
  category: AdminCategoryInfo;
  counts: CategoryItemCounts;
}) {
  if (counts.total > 0) {
    return (
      <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
        <p>
          Danh mục <strong>{category.name}</strong> hiện còn <strong>{counts.total}</strong> món (
          <strong>{counts.active}</strong> đang hiện, <strong>{counts.inactive}</strong> đang ẩn).
        </p>
        <p className="font-medium">
          Không thể xóa danh mục khi vẫn còn món bên trong. Hãy chuyển các món sang danh mục khác
          hoặc xóa hết món trước khi xóa danh mục này.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-xs text-stone-700">
      <p>
        Bạn sắp xóa vĩnh viễn danh mục <strong>{category.name}</strong> (hiện có 0 món).
      </p>
      <p>
        Thao tác này không thể hoàn tác. Sau khi xóa, bạn có thể tạo lại danh mục mới với cùng tên
        này.
      </p>
    </div>
  );
}

/**
 * Renders the menu item deletion summary, including snapshot immutability and active-order guard info.
 */
function MenuItemDeletePreview({
  item,
  categoryName,
}: {
  item: AdminMenuItemInfo;
  categoryName: string;
}) {
  return (
    <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
      <p>
        Bạn sắp xóa vĩnh viễn món <strong>{item.name}</strong> thuộc danh mục{" "}
        <strong>{categoryName}</strong>.
      </p>
      <p>
        Món này hiện đang gắn <strong>{item.modifierGroupIds.length}</strong> nhóm tùy chọn (các
        liên kết modifier sẽ tự động được gỡ bỏ).
      </p>
      <p className="font-semibold text-emerald-900">
        Hóa đơn lịch sử không bị ảnh hưởng vì hệ thống đã lưu snapshot bất biến.
      </p>
      <p className="text-stone-700">
        Lưu ý: Hệ thống sẽ từ chối xóa nếu món đang nằm trong đơn hàng chưa hoàn tất (Chờ xác nhận,
        Đã xác nhận, Đang làm, hoặc Sẵn sàng).
      </p>
    </div>
  );
}

/**
 * Confirmation modal for permanently deleting an admin category or menu item.
 * Keeps target identity by ID (`G2`) and displays API conflicts inline (`G1`).
 */
export function AdminMenuDeleteModal({
  target,
  categories,
  items,
  onClose,
  onRefresh,
  onDeletedCategory,
  onSuccess,
  onAuthError,
  onForbiddenError,
}: AdminMenuDeleteModalProps) {
  // Local error banner rendered inside the modal dialog (G1) and request submission lock.
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);

  // Derived latest category record by ID (G2: never rely on a stale object snapshot).
  const targetCategory = useMemo(
    () => (target?.kind === "category" ? findCategoryById(categories, target.categoryId) : null),
    [categories, target],
  );

  // Live item counts (total/active/inactive) for the target category.
  const categoryItemCounts = useMemo(
    () =>
      target?.kind === "category"
        ? countItemsInCategory(items, target.categoryId)
        : { total: 0, active: 0, inactive: 0 },
    [items, target],
  );

  // Derived latest menu item record and its parent category name (G2).
  const targetItem = useMemo(
    () => (target?.kind === "item" ? findMenuItemById(items, target.itemId) : null),
    [items, target],
  );

  const targetItemCategoryName = useMemo(() => {
    if (!targetItem) {
      return "Không rõ danh mục";
    }
    return findCategoryById(categories, targetItem.categoryId)?.name ?? "Không rõ danh mục";
  }, [categories, targetItem]);

  // Clear previous modal errors whenever a new delete target is opened.
  useEffect(() => {
    if (target) {
      setDeleteError(null);
    }
  }, [target]);

  const isCategoryBlocked = target?.kind === "category" && categoryItemCounts.total > 0;
  const hasResolvedTarget =
    (target?.kind === "category" && targetCategory !== null) ||
    (target?.kind === "item" && targetItem !== null);

  /**
   * Routes 401/403 errors to global auth handlers and renders all other API or network errors
   * inside the modal's `role="alert"` banner (G1).
   */
  function handleModalError(error: unknown): void {
    if (error instanceof AdminApiClientError) {
      if (error.status === 401) {
        onAuthError();
        return;
      }
      if (error.status === 403) {
        onForbiddenError();
        return;
      }
      setDeleteError(error.message);
      return;
    }
    setDeleteError("Không thể kết nối máy chủ. Vui lòng thử lại.");
  }

  /**
   * Refreshes menu data after a server-side DELETE has already succeeded, then closes the modal.
   * Isolates `onRefresh()` failures so the modal never stays open inviting a duplicate DELETE (404).
   */
  async function finalizeAfterDelete(successMessage: string): Promise<void> {
    let refreshFailed = false;
    try {
      await onRefresh();
    } catch {
      refreshFailed = true;
    }
    onClose();
    onSuccess(
      refreshFailed
        ? `${successMessage} Không thể tự động tải lại danh sách — vui lòng tải lại trang.`
        : successMessage,
    );
  }

  /**
   * Executes the confirmed hard-delete API request, syncs filter/data on success,
   * or surfaces auth/conflict/network errors without hiding them behind the modal backdrop.
   */
  async function handleConfirmDelete() {
    if (!target || isCategoryBlocked) {
      return;
    }

    // Step 1: Reset previous error alert and lock submit button against double-click.
    setDeleteError(null);
    setDeleteSubmitting(true);

    try {
      // Step 2: Execute the entity-specific DELETE request on the server.
      let successMessage: string;
      if (target.kind === "category") {
        const deletedName = targetCategory?.name ?? "";
        await deleteAdminCategory(target.categoryId);
        onDeletedCategory?.(target.categoryId);
        successMessage = deletedName
          ? `Đã xóa vĩnh viễn danh mục "${deletedName}".`
          : "Đã xóa danh mục.";
      } else {
        const deletedName = targetItem?.name ?? "";
        await deleteAdminMenuItem(target.itemId);
        successMessage = deletedName
          ? `Đã xóa vĩnh viễn món "${deletedName}" (hóa đơn cũ không bị ảnh hưởng).`
          : "Đã xóa món ăn (hóa đơn cũ không bị ảnh hưởng).";
      }

      // Step 3: Refresh UI list in an isolated try/catch so a refresh hiccup never leaves the
      // modal open after a successful server deletion.
      await finalizeAfterDelete(successMessage);
    } catch (error) {
      // Step 4: Route 401/403 to global auth handlers; keep 409/404/network errors inside modal (G1).
      handleModalError(error);
    } finally {
      setDeleteSubmitting(false);
    }
  }

  return (
    <ModalDialog open={target !== null} onClose={onClose} ariaLabelledBy="admin-menu-delete-title">
      <div className="space-y-4">
        {/* Section 1: Modal title tailored to category vs menu item deletion */}
        <h3 id="admin-menu-delete-title" className="text-base font-bold text-stone-900">
          {target?.kind === "category" ? "Xác nhận xóa danh mục" : "Xác nhận xóa món ăn"}
        </h3>

        {/* Section 2: Inline API/network error banner inside modal (G1) */}
        {deleteError ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
          >
            {deleteError}
          </div>
        ) : null}

        {/* Section 3: Fresh derived entity preview and safety warnings (G2) */}
        {target !== null && !hasResolvedTarget ? (
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs text-stone-600">
            Bản ghi không còn tồn tại hoặc đã bị xóa.
          </div>
        ) : null}

        {target?.kind === "category" && targetCategory ? (
          <CategoryDeletePreview category={targetCategory} counts={categoryItemCounts} />
        ) : null}

        {target?.kind === "item" && targetItem ? (
          <MenuItemDeletePreview item={targetItem} categoryName={targetItemCategoryName} />
        ) : null}

        {/* Section 4: Cancel and Confirm action buttons */}
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={deleteSubmitting}
            onClick={onClose}
            className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-60"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={deleteSubmitting || isCategoryBlocked || !hasResolvedTarget}
            onClick={() => void handleConfirmDelete()}
            className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {deleteSubmitting ? "Đang xóa..." : "Xác nhận xóa"}
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
