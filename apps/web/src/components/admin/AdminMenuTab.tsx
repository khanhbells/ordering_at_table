import {
  ADMIN_IMAGE_URL_MAX_LENGTH,
  ADMIN_ITEM_DESCRIPTION_MAX_LENGTH,
  type AdminCategoryInfo,
  type AdminMenuItemInfo,
  type AdminMenuResponse,
  validateSafeHttpUrl,
} from "@ordering-at-table/shared";
import { type FormEvent, useMemo, useState } from "react";
import {
  AdminApiClientError,
  createAdminCategory,
  createAdminMenuItem,
  replaceAdminMenuItemModifierGroups,
  updateAdminCategory,
  updateAdminMenuItem,
} from "../../lib/adminApi.js";
import { findCategoryById, findMenuItemById, parseIntInput } from "../../lib/adminView.js";
import { formatVnd } from "../../lib/currency.js";
import { ModalDialog } from "../ModalDialog.js";

interface AdminMenuTabProps {
  token: string;
  menuData: AdminMenuResponse;
  onRefresh: () => Promise<void>;
  onSuccess: (message: string) => void;
  onAuthError: () => void;
  onForbiddenError: () => void;
}

type CategoryModalTarget = { mode: "create" } | { mode: "edit"; categoryId: string } | null;
type ItemModalTarget = { mode: "create" } | { mode: "edit"; itemId: string } | null;

function MenuThumbnail({ imageUrl, name }: { imageUrl: string | null; name: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const canShowImage = Boolean(imageUrl && validateSafeHttpUrl(imageUrl) && failedUrl !== imageUrl);

  if (canShowImage && imageUrl) {
    return (
      <img
        src={imageUrl}
        alt={name}
        onError={() => setFailedUrl(imageUrl)}
        className="h-14 w-14 shrink-0 rounded-xl border border-stone-200 object-cover"
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-stone-100 text-sm font-bold text-stone-500"
    >
      {name.trim().slice(0, 2).toUpperCase() || "MN"}
    </div>
  );
}

export function AdminMenuTab({
  token,
  menuData,
  onRefresh,
  onSuccess,
  onAuthError,
  onForbiddenError,
}: AdminMenuTabProps) {
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>("ALL");
  const [inlineError, setInlineError] = useState<string | null>(null);

  // Category modal state (G1 + G2)
  const [categoryModal, setCategoryModal] = useState<CategoryModalTarget>(null);
  const [catName, setCatName] = useState("");
  const [catSortOrder, setCatSortOrder] = useState("0");
  const [catIsActive, setCatIsActive] = useState(true);
  const [catError, setCatError] = useState<string | null>(null);
  const [catSubmitting, setCatSubmitting] = useState(false);

  // Menu item modal state (G1 + G2)
  const [itemModal, setItemModal] = useState<ItemModalTarget>(null);
  const [itemCategoryId, setItemCategoryId] = useState("");
  const [itemName, setItemName] = useState("");
  const [itemDescription, setItemDescription] = useState("");
  const [itemBasePrice, setItemBasePrice] = useState("0");
  const [itemImageUrl, setItemImageUrl] = useState("");
  const [itemPreviewFailedUrl, setItemPreviewFailedUrl] = useState<string | null>(null);
  const [itemIsAvailable, setItemIsAvailable] = useState(true);
  const [itemIsActive, setItemIsActive] = useState(true);
  const [itemSortOrder, setItemSortOrder] = useState("0");
  const [itemError, setItemError] = useState<string | null>(null);
  const [itemSubmitting, setItemSubmitting] = useState(false);

  // Attach modifier groups modal state (G1 + G2)
  const [attachItemId, setAttachItemId] = useState<string | null>(null);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [attachSubmitting, setAttachSubmitting] = useState(false);

  const editingCategory = useMemo(
    () =>
      categoryModal?.mode === "edit"
        ? findCategoryById(menuData.categories, categoryModal.categoryId)
        : null,
    [categoryModal, menuData.categories],
  );

  const editingItem = useMemo(
    () => (itemModal?.mode === "edit" ? findMenuItemById(menuData.items, itemModal.itemId) : null),
    [itemModal, menuData.items],
  );

  const attachTargetItem = useMemo(
    () => findMenuItemById(menuData.items, attachItemId),
    [attachItemId, menuData.items],
  );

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

  function handleApiError(error: unknown, setTargetError: (message: string) => void): void {
    if (error instanceof AdminApiClientError) {
      if (error.status === 401) {
        onAuthError();
        return;
      }
      if (error.status === 403) {
        onForbiddenError();
        return;
      }
      setTargetError(error.message);
      return;
    }
    setTargetError("Không thể kết nối máy chủ. Vui lòng thử lại.");
  }

  function openCreateCategoryModal() {
    setCatName("");
    setCatSortOrder(String(menuData.categories.length + 1));
    setCatIsActive(true);
    setCatError(null);
    setCategoryModal({ mode: "create" });
  }

  function openEditCategoryModal(category: AdminCategoryInfo) {
    setCatName(category.name);
    setCatSortOrder(String(category.sortOrder));
    setCatIsActive(category.isActive);
    setCatError(null);
    setCategoryModal({ mode: "edit", categoryId: category.id });
  }

  async function handleSubmitCategory(event: FormEvent) {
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
      if (categoryModal?.mode === "edit") {
        await updateAdminCategory(token, categoryModal.categoryId, {
          name: trimmedName,
          sortOrder: sortParsed.value,
          isActive: catIsActive,
        });
        await onRefresh();
        setCategoryModal(null);
        onSuccess(`Đã cập nhật danh mục "${trimmedName}".`);
      } else {
        await createAdminCategory(token, {
          name: trimmedName,
          sortOrder: sortParsed.value,
          isActive: catIsActive,
        });
        await onRefresh();
        setCategoryModal(null);
        onSuccess(`Đã thêm danh mục "${trimmedName}".`);
      }
    } catch (error) {
      handleApiError(error, setCatError);
    } finally {
      setCatSubmitting(false);
    }
  }

  async function handleQuickToggleCategory(category: AdminCategoryInfo) {
    setInlineError(null);
    try {
      await updateAdminCategory(token, category.id, { isActive: !category.isActive });
      await onRefresh();
      onSuccess(
        category.isActive
          ? `Đã ẩn danh mục "${category.name}".`
          : `Đã khôi phục danh mục "${category.name}".`,
      );
    } catch (error) {
      handleApiError(error, setInlineError);
    }
  }

  function openCreateItemModal() {
    const defaultCategory =
      menuData.categories.find((c) => c.isActive) ?? menuData.categories[0] ?? null;
    setItemCategoryId(defaultCategory?.id ?? "");
    setItemName("");
    setItemDescription("");
    setItemBasePrice("35000");
    setItemImageUrl("");
    setItemPreviewFailedUrl(null);
    setItemIsAvailable(true);
    setItemIsActive(true);
    setItemSortOrder(String(menuData.items.length + 1));
    setItemError(null);
    setItemModal({ mode: "create" });
  }

  function openEditItemModal(item: AdminMenuItemInfo) {
    setItemCategoryId(item.categoryId);
    setItemName(item.name);
    setItemDescription(item.description ?? "");
    setItemBasePrice(String(item.basePrice));
    setItemImageUrl(item.imageUrl ?? "");
    setItemPreviewFailedUrl(null);
    setItemIsAvailable(item.isAvailable);
    setItemIsActive(item.isActive);
    setItemSortOrder(String(item.sortOrder));
    setItemError(null);
    setItemModal({ mode: "edit", itemId: item.id });
  }

  async function handleSubmitItem(event: FormEvent) {
    event.preventDefault();
    setItemError(null);

    if (!itemCategoryId) {
      setItemError("Vui lòng chọn danh mục cho món ăn.");
      return;
    }
    const trimmedName = itemName.trim();
    if (trimmedName.length === 0 || trimmedName.length > 200) {
      setItemError("Tên món phải từ 1 đến 200 ký tự.");
      return;
    }
    const trimmedDesc = itemDescription.trim();
    if (trimmedDesc.length > ADMIN_ITEM_DESCRIPTION_MAX_LENGTH) {
      setItemError(`Mô tả tối đa ${ADMIN_ITEM_DESCRIPTION_MAX_LENGTH} ký tự.`);
      return;
    }
    const priceParsed = parseIntInput(itemBasePrice, { fieldLabel: "Giá bán (VND)", min: 0 });
    if (!priceParsed.valid) {
      setItemError(priceParsed.message);
      return;
    }
    const sortParsed = parseIntInput(itemSortOrder, { fieldLabel: "Thứ tự hiển thị", min: 0 });
    if (!sortParsed.valid) {
      setItemError(sortParsed.message);
      return;
    }
    const trimmedImage = itemImageUrl.trim();
    if (trimmedImage.length > 0 && !validateSafeHttpUrl(trimmedImage, ADMIN_IMAGE_URL_MAX_LENGTH)) {
      setItemError("URL ảnh phải bắt đầu bằng http:// hoặc https:// và tối đa 2048 ký tự.");
      return;
    }

    setItemSubmitting(true);
    try {
      const payload = {
        categoryId: itemCategoryId,
        name: trimmedName,
        description: trimmedDesc.length > 0 ? trimmedDesc : null,
        basePrice: priceParsed.value,
        imageUrl: trimmedImage.length > 0 ? trimmedImage : null,
        isAvailable: itemIsAvailable,
        isActive: itemIsActive,
        sortOrder: sortParsed.value,
      };
      if (itemModal?.mode === "edit") {
        await updateAdminMenuItem(token, itemModal.itemId, payload);
        await onRefresh();
        setItemModal(null);
        onSuccess(`Đã cập nhật món "${trimmedName}".`);
      } else {
        await createAdminMenuItem(token, payload);
        await onRefresh();
        setItemModal(null);
        onSuccess(`Đã thêm món "${trimmedName}".`);
      }
    } catch (error) {
      handleApiError(error, setItemError);
    } finally {
      setItemSubmitting(false);
    }
  }

  async function handleQuickToggleItemActive(item: AdminMenuItemInfo) {
    setInlineError(null);
    try {
      await updateAdminMenuItem(token, item.id, { isActive: !item.isActive });
      await onRefresh();
      onSuccess(item.isActive ? `Đã ẩn món "${item.name}".` : `Đã khôi phục món "${item.name}".`);
    } catch (error) {
      handleApiError(error, setInlineError);
    }
  }

  function openAttachModifiersModal(item: AdminMenuItemInfo) {
    setSelectedGroupIds([...item.modifierGroupIds]);
    setAttachError(null);
    setAttachItemId(item.id);
  }

  function toggleGroupSelection(groupId: string) {
    setSelectedGroupIds((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId],
    );
  }

  async function handleSubmitAttachModifiers(event: FormEvent) {
    event.preventDefault();
    if (!attachItemId) {
      return;
    }
    setAttachError(null);
    setAttachSubmitting(true);
    try {
      await replaceAdminMenuItemModifierGroups(token, attachItemId, {
        groupIds: selectedGroupIds,
      });
      await onRefresh();
      setAttachItemId(null);
      onSuccess("Đã cập nhật danh sách nhóm tùy chọn cho món.");
    } catch (error) {
      handleApiError(error, setAttachError);
    } finally {
      setAttachSubmitting(false);
    }
  }

  const trimmedPreviewUrl = itemImageUrl.trim();
  const canRenderModalPreview =
    trimmedPreviewUrl.length > 0 &&
    validateSafeHttpUrl(trimmedPreviewUrl, ADMIN_IMAGE_URL_MAX_LENGTH) &&
    itemPreviewFailedUrl !== trimmedPreviewUrl;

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

      {/* Categories Section */}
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
            onClick={openCreateCategoryModal}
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
                      onClick={() => openEditCategoryModal(category)}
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
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Menu Items Section */}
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
              onClick={openCreateItemModal}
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
            {visibleItems.map((item) => {
              const category = categoryMap.get(item.categoryId);
              return (
                <article
                  key={item.id}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 ${
                    item.isActive
                      ? "border-stone-200 bg-white"
                      : "border-stone-200 bg-stone-100/70 opacity-75"
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <MenuThumbnail imageUrl={item.imageUrl} name={item.name} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="text-sm font-bold text-stone-900">{item.name}</h3>
                        <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-700">
                          {category?.name ?? "Không rõ danh mục"}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            item.isActive
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-stone-200 text-stone-600"
                          }`}
                        >
                          {item.isActive ? "Đang hiện" : "Đã ẩn"}
                        </span>
                        {!item.isAvailable ? (
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                            Hết món
                          </span>
                        ) : null}
                      </div>
                      {item.description ? (
                        <p className="mt-0.5 line-clamp-1 text-xs text-stone-500">
                          {item.description}
                        </p>
                      ) : null}
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-xs">
                        <span className="font-bold text-amber-700">
                          {formatVnd(item.basePrice)}
                        </span>
                        <span className="text-stone-500">Thứ tự #{item.sortOrder}</span>
                        <span className="text-stone-500">
                          {item.modifierGroupIds.length} nhóm tùy chọn
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openAttachModifiersModal(item)}
                      className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                    >
                      Gán Modifier ({item.modifierGroupIds.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditItemModal(item)}
                      className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                    >
                      Sửa
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleQuickToggleItemActive(item)}
                      className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                    >
                      {item.isActive ? "Ẩn món" : "Khôi phục"}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Category Modal */}
      <ModalDialog
        open={categoryModal !== null}
        onClose={() => setCategoryModal(null)}
        ariaLabelledBy="admin-category-modal-title"
      >
        <form onSubmit={(event) => void handleSubmitCategory(event)} className="space-y-4">
          <div>
            <h3 id="admin-category-modal-title" className="text-base font-bold text-stone-900">
              {categoryModal?.mode === "edit"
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
              onClick={() => setCategoryModal(null)}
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

      {/* Menu Item Modal */}
      <ModalDialog
        open={itemModal !== null}
        onClose={() => setItemModal(null)}
        ariaLabelledBy="admin-item-modal-title"
      >
        <form onSubmit={(event) => void handleSubmitItem(event)} className="space-y-3.5">
          <h3 id="admin-item-modal-title" className="text-base font-bold text-stone-900">
            {itemModal?.mode === "edit"
              ? `Sửa món${editingItem ? `: ${editingItem.name}` : ""}`
              : "Thêm món mới"}
          </h3>

          {itemError ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
            >
              {itemError}
            </div>
          ) : null}

          <div className="space-y-1">
            <label htmlFor="admin-item-cat" className="text-xs font-semibold text-stone-700">
              Danh mục *
            </label>
            <select
              id="admin-item-cat"
              value={itemCategoryId}
              onChange={(event) => setItemCategoryId(event.target.value)}
              className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600"
            >
              {menuData.categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                  {!cat.isActive ? " (Đang ẩn)" : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="admin-item-name" className="text-xs font-semibold text-stone-700">
              Tên món *
            </label>
            <input
              id="admin-item-name"
              type="text"
              required
              maxLength={200}
              value={itemName}
              onChange={(event) => setItemName(event.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="admin-item-price" className="text-xs font-semibold text-stone-700">
                Giá bán (VND nguyên) *
              </label>
              <input
                id="admin-item-price"
                type="number"
                min={0}
                step={1}
                required
                value={itemBasePrice}
                onChange={(event) => setItemBasePrice(event.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="admin-item-sort" className="text-xs font-semibold text-stone-700">
                Thứ tự hiển thị
              </label>
              <input
                id="admin-item-sort"
                type="number"
                min={0}
                step={1}
                value={itemSortOrder}
                onChange={(event) => setItemSortOrder(event.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="admin-item-desc" className="text-xs font-semibold text-stone-700">
              Mô tả món
            </label>
            <textarea
              id="admin-item-desc"
              rows={2}
              maxLength={ADMIN_ITEM_DESCRIPTION_MAX_LENGTH}
              value={itemDescription}
              onChange={(event) => setItemDescription(event.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="admin-item-image" className="text-xs font-semibold text-stone-700">
              URL hình ảnh (http:// hoặc https://)
            </label>
            <input
              id="admin-item-image"
              type="url"
              placeholder="https://example.com/mon-an.jpg"
              value={itemImageUrl}
              onChange={(event) => {
                setItemImageUrl(event.target.value);
                setItemPreviewFailedUrl(null);
              }}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
            {trimmedPreviewUrl.length > 0 ? (
              <div className="mt-2 flex items-center gap-3 rounded-xl border border-stone-200 bg-stone-50 p-2">
                {canRenderModalPreview ? (
                  <img
                    src={trimmedPreviewUrl}
                    alt="Xem trước ảnh món"
                    onError={() => setItemPreviewFailedUrl(trimmedPreviewUrl)}
                    className="h-12 w-12 rounded-lg object-cover"
                  />
                ) : (
                  <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-stone-200 text-xs font-semibold text-stone-600">
                    Ảnh lỗi
                  </div>
                )}
                <p className="text-xs text-stone-600">
                  {canRenderModalPreview
                    ? "Xem trước ảnh món ăn."
                    : "Không tải được ảnh hoặc URL không hợp lệ (chỉ chấp nhận http/https)."}
                </p>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-4 pt-1 text-sm text-stone-700">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={itemIsAvailable}
                onChange={(event) => setItemIsAvailable(event.target.checked)}
                className="h-4 w-4 accent-amber-600"
              />
              <span>Còn món (isAvailable)</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={itemIsActive}
                onChange={(event) => setItemIsActive(event.target.checked)}
                className="h-4 w-4 accent-amber-600"
              />
              <span>Hiển thị trên menu (isActive)</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setItemModal(null)}
              className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={itemSubmitting}
              className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
            >
              {itemSubmitting ? "Đang lưu..." : "Lưu món ăn"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Attach Modifier Groups Modal */}
      <ModalDialog
        open={attachItemId !== null}
        onClose={() => setAttachItemId(null)}
        ariaLabelledBy="admin-attach-modifiers-title"
      >
        <form onSubmit={(event) => void handleSubmitAttachModifiers(event)} className="space-y-4">
          <div>
            <h3 id="admin-attach-modifiers-title" className="text-base font-bold text-stone-900">
              Gán nhóm tùy chọn cho món
            </h3>
            {attachTargetItem ? (
              <p className="mt-0.5 text-xs text-stone-500">{attachTargetItem.name}</p>
            ) : null}
          </div>

          {attachError ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
            >
              {attachError}
            </div>
          ) : null}

          {menuData.modifierGroups.length === 0 ? (
            <p className="rounded-xl bg-stone-50 p-3 text-xs text-stone-600">
              Chưa có nhóm tùy chọn nào. Hãy tạo ở tab Modifier trước.
            </p>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {menuData.modifierGroups.map((group) => {
                const checked = selectedGroupIds.includes(group.id);
                return (
                  <label
                    key={group.id}
                    className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 text-sm ${
                      checked ? "border-amber-400 bg-amber-50/70" : "border-stone-200 bg-white"
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleGroupSelection(group.id)}
                        className="h-4 w-4 accent-amber-600"
                      />
                      <div>
                        <p className="font-semibold text-stone-900">{group.name}</p>
                        <p className="text-xs text-stone-500">
                          {group.selectionType === "SINGLE" ? "Chọn 1" : "Chọn nhiều"} ·{" "}
                          {group.isRequired ? "Bắt buộc" : "Tùy chọn"} · {group.options.length} lựa
                          chọn
                        </p>
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAttachItemId(null)}
              className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={attachSubmitting}
              className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
            >
              {attachSubmitting ? "Đang lưu..." : "Lưu gán Modifier"}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
