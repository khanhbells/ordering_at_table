import type {
  AdminCategoryInfo,
  AdminMenuItemInfo,
  AdminMenuResponse,
} from "@ordering-at-table/shared";
import { useMemo, useState } from "react";
import {
  AdminApiClientError,
  updateAdminCategory,
  updateAdminMenuItem,
} from "../../lib/adminApi.js";
import { AdminCategoryModal, type CategoryModalTarget } from "./AdminCategoryModal.js";
import { AdminItemModifiersModal } from "./AdminItemModifiersModal.js";
import { AdminMenuDeleteModal, type MenuDeleteTarget } from "./AdminMenuDeleteModal.js";
import { AdminMenuItemModal, type ItemModalTarget } from "./AdminMenuItemModal.js";
import { AdminMenuItemRow } from "./AdminMenuItemRow.js";

interface AdminMenuTabProps {
  menuData: AdminMenuResponse;
  onRefresh: () => Promise<void>;
  onSuccess: (message: string) => void;
  onAuthError: () => void;
  onForbiddenError: () => void;
}

export function AdminMenuTab({
  menuData,
  onRefresh,
  onSuccess,
  onAuthError,
  onForbiddenError,
}: AdminMenuTabProps) {
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>("ALL");
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [categoryModal, setCategoryModal] = useState<CategoryModalTarget>(null);
  const [itemModal, setItemModal] = useState<ItemModalTarget>(null);
  const [attachItemId, setAttachItemId] = useState<string | null>(null);
  // Holds only the entity kind + ID for permanent deletion modal (G2).
  const [deleteTarget, setDeleteTarget] = useState<MenuDeleteTarget>(null);

  const categoryMap = useMemo(() => {
    const map = new Map<string, AdminCategoryInfo>();
    for (const cat of menuData.categories) {
      map.set(cat.id, cat);
    }
    return map;
  }, [menuData.categories]);

  const activeItemCountByCategory = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of menuData.items) {
      if (item.isActive) {
        counts.set(item.categoryId, (counts.get(item.categoryId) ?? 0) + 1);
      }
    }
    return counts;
  }, [menuData.items]);

  const visibleItems = useMemo(() => {
    if (selectedCategoryFilter === "ALL") {
      return menuData.items;
    }
    return menuData.items.filter((item) => item.categoryId === selectedCategoryFilter);
  }, [menuData.items, selectedCategoryFilter]);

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

  async function handleQuickToggleCategory(category: AdminCategoryInfo) {
    setInlineError(null);
    try {
      await updateAdminCategory(category.id, { isActive: !category.isActive });
      await onRefresh();
      onSuccess(
        category.isActive
          ? `Đã ẩn danh mục "${category.name}".`
          : `Đã khôi phục danh mục "${category.name}".`,
      );
    } catch (error) {
      handleApiError(error);
    }
  }

  async function handleQuickToggleItemActive(item: AdminMenuItemInfo) {
    setInlineError(null);
    try {
      await updateAdminMenuItem(item.id, { isActive: !item.isActive });
      await onRefresh();
      onSuccess(item.isActive ? `Đã ẩn món "${item.name}".` : `Đã khôi phục món "${item.name}".`);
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
              Danh mục món ({menuData.categories.length})
            </h2>
            <p className="text-xs text-stone-500">
              Danh mục bị ẩn không hiện cho khách; không thể ẩn khi còn món đang hoạt động.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCategoryModal({ mode: "create" })}
            className="rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
          >
            + Thêm danh mục
          </button>
        </div>

        {menuData.categories.length === 0 ? (
          <p className="py-6 text-center text-sm text-stone-500">Chưa có danh mục nào.</p>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {menuData.categories.map((category) => {
              const activeCount = activeItemCountByCategory.get(category.id) ?? 0;
              return (
                <article
                  key={category.id}
                  className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                    category.isActive
                      ? "border-stone-200 bg-stone-50/50"
                      : "border-stone-200 bg-stone-100/70 opacity-75"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="truncate text-sm font-bold text-stone-900">{category.name}</h3>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          category.isActive
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-stone-200 text-stone-600"
                        }`}
                      >
                        {category.isActive ? "Đang hiện" : "Đã ẩn"}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-stone-500">
                      Thứ tự #{category.sortOrder} · {activeCount} món hoạt động
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setCategoryModal({ mode: "edit", categoryId: category.id })}
                      className="rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                    >
                      Sửa
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleQuickToggleCategory(category)}
                      className="rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                    >
                      {category.isActive ? "Ẩn" : "Khôi phục"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget({ kind: "category", categoryId: category.id })}
                      className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      Xóa
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 pb-3">
          <div>
            <h2 className="text-base font-bold text-stone-900">
              Danh sách món ăn ({visibleItems.length}/{menuData.items.length})
            </h2>
            <p className="text-xs text-stone-500">
              Sửa giá hoặc ẩn món không làm thay đổi hóa đơn lịch sử (snapshot bất biến).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Lọc theo danh mục"
              value={selectedCategoryFilter}
              onChange={(event) => setSelectedCategoryFilter(event.target.value)}
              className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-700"
            >
              <option value="ALL">Tất cả danh mục</option>
              {menuData.categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                  {!cat.isActive ? " (Đã ẩn)" : ""}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setItemModal({ mode: "create" })}
              disabled={menuData.categories.length === 0}
              className="rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              + Thêm món
            </button>
          </div>
        </div>

        {visibleItems.length === 0 ? (
          <p className="py-6 text-center text-sm text-stone-500">Không có món nào phù hợp.</p>
        ) : (
          <div className="mt-3 space-y-2.5">
            {visibleItems.map((item) => (
              <AdminMenuItemRow
                key={item.id}
                item={item}
                categoryName={categoryMap.get(item.categoryId)?.name ?? "Không rõ danh mục"}
                onAttachModifiers={setAttachItemId}
                onEdit={(itemId) => setItemModal({ mode: "edit", itemId })}
                onToggleActive={(targetItem) => void handleQuickToggleItemActive(targetItem)}
                onDelete={(itemId) => setDeleteTarget({ kind: "item", itemId })}
              />
            ))}
          </div>
        )}
      </section>

      <AdminCategoryModal
        target={categoryModal}
        categories={menuData.categories}
        onClose={() => setCategoryModal(null)}
        onRefresh={onRefresh}
        onSuccess={onSuccess}
        onAuthError={onAuthError}
        onForbiddenError={onForbiddenError}
      />

      <AdminMenuItemModal
        target={itemModal}
        categories={menuData.categories}
        items={menuData.items}
        onClose={() => setItemModal(null)}
        onRefresh={onRefresh}
        onSuccess={onSuccess}
        onAuthError={onAuthError}
        onForbiddenError={onForbiddenError}
      />

      <AdminItemModifiersModal
        itemId={attachItemId}
        items={menuData.items}
        modifierGroups={menuData.modifierGroups}
        onClose={() => setAttachItemId(null)}
        onRefresh={onRefresh}
        onSuccess={onSuccess}
        onAuthError={onAuthError}
        onForbiddenError={onForbiddenError}
      />

      {/* Hard-delete confirmation modal for categories & menu items (SPEC-010) */}
      <AdminMenuDeleteModal
        target={deleteTarget}
        categories={menuData.categories}
        items={menuData.items}
        onClose={() => setDeleteTarget(null)}
        onRefresh={onRefresh}
        onDeletedCategory={(deletedCategoryId) => {
          // Reset category filter to "ALL" if the deleted category was actively selected.
          if (selectedCategoryFilter === deletedCategoryId) {
            setSelectedCategoryFilter("ALL");
          }
        }}
        onSuccess={onSuccess}
        onAuthError={onAuthError}
        onForbiddenError={onForbiddenError}
      />
    </div>
  );
}
