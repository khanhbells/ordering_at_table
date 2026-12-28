import {
  ADMIN_IMAGE_URL_MAX_LENGTH,
  ADMIN_ITEM_DESCRIPTION_MAX_LENGTH,
  type AdminCategoryInfo,
  type AdminMenuItemInfo,
  validateSafeHttpUrl,
} from "@ordering-at-table/shared";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  AdminApiClientError,
  createAdminMenuItem,
  updateAdminMenuItem,
} from "../../lib/adminApi.js";
import { findMenuItemById, parseIntInput } from "../../lib/adminView.js";
import { ModalDialog } from "../ModalDialog.js";

export type ItemModalTarget = { mode: "create" } | { mode: "edit"; itemId: string } | null;

interface ValidatedMenuItemPayload {
  categoryId: string;
  name: string;
  description: string | null;
  basePrice: number;
  imageUrl: string | null;
  isAvailable: boolean;
  isActive: boolean;
  sortOrder: number;
}

function validateMenuItemForm(input: {
  categoryId: string;
  name: string;
  description: string;
  basePrice: string;
  sortOrder: string;
  imageUrl: string;
  isAvailable: boolean;
  isActive: boolean;
}): { ok: true; payload: ValidatedMenuItemPayload } | { ok: false; error: string } {
  if (!input.categoryId) {
    return { ok: false, error: "Vui lòng chọn danh mục cho món ăn." };
  }
  const trimmedName = input.name.trim();
  if (trimmedName.length === 0 || trimmedName.length > 200) {
    return { ok: false, error: "Tên món phải từ 1 đến 200 ký tự." };
  }
  const trimmedDesc = input.description.trim();
  if (trimmedDesc.length > ADMIN_ITEM_DESCRIPTION_MAX_LENGTH) {
    return { ok: false, error: `Mô tả tối đa ${ADMIN_ITEM_DESCRIPTION_MAX_LENGTH} ký tự.` };
  }
  const priceParsed = parseIntInput(input.basePrice, { fieldLabel: "Giá bán (VND)", min: 0 });
  if (!priceParsed.valid) {
    return { ok: false, error: priceParsed.message };
  }
  const sortParsed = parseIntInput(input.sortOrder, { fieldLabel: "Thứ tự hiển thị", min: 0 });
  if (!sortParsed.valid) {
    return { ok: false, error: sortParsed.message };
  }
  const trimmedImage = input.imageUrl.trim();
  if (trimmedImage.length > 0 && !validateSafeHttpUrl(trimmedImage, ADMIN_IMAGE_URL_MAX_LENGTH)) {
    return {
      ok: false,
      error: "URL ảnh phải bắt đầu bằng http:// hoặc https:// và tối đa 2048 ký tự.",
    };
  }

  return {
    ok: true,
    payload: {
      categoryId: input.categoryId,
      name: trimmedName,
      description: trimmedDesc.length > 0 ? trimmedDesc : null,
      basePrice: priceParsed.value,
      imageUrl: trimmedImage.length > 0 ? trimmedImage : null,
      isAvailable: input.isAvailable,
      isActive: input.isActive,
      sortOrder: sortParsed.value,
    },
  };
}

interface AdminMenuItemModalProps {
  target: ItemModalTarget;
  token: string;
  categories: AdminCategoryInfo[];
  items: AdminMenuItemInfo[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onSuccess: (message: string) => void;
  onAuthError: () => void;
  onForbiddenError: () => void;
}

export function AdminMenuItemModal({
  target,
  token,
  categories,
  items,
  onClose,
  onRefresh,
  onSuccess,
  onAuthError,
  onForbiddenError,
}: AdminMenuItemModalProps) {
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

  const editingItem = useMemo(
    () => (target?.mode === "edit" ? findMenuItemById(items, target.itemId) : null),
    [items, target],
  );

  const initializedKeyRef = useRef<string>("");
  const targetKey = target ? (target.mode === "edit" ? `edit:${target.itemId}` : "create") : "";

  useEffect(() => {
    if (!targetKey) {
      initializedKeyRef.current = "";
      return;
    }
    if (initializedKeyRef.current === targetKey) {
      return;
    }
    initializedKeyRef.current = targetKey;
    setItemError(null);
    setItemPreviewFailedUrl(null);
    if (editingItem) {
      setItemCategoryId(editingItem.categoryId);
      setItemName(editingItem.name);
      setItemDescription(editingItem.description ?? "");
      setItemBasePrice(String(editingItem.basePrice));
      setItemImageUrl(editingItem.imageUrl ?? "");
      setItemIsAvailable(editingItem.isAvailable);
      setItemIsActive(editingItem.isActive);
      setItemSortOrder(String(editingItem.sortOrder));
      return;
    }
    const defaultCategory = categories.find((c) => c.isActive) ?? categories[0] ?? null;
    setItemCategoryId(defaultCategory?.id ?? "");
    setItemName("");
    setItemDescription("");
    setItemBasePrice("35000");
    setItemImageUrl("");
    setItemIsAvailable(true);
    setItemIsActive(true);
    setItemSortOrder(String(items.length + 1));
  }, [categories, editingItem, items.length, targetKey]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setItemError(null);

    const validated = validateMenuItemForm({
      categoryId: itemCategoryId,
      name: itemName,
      description: itemDescription,
      basePrice: itemBasePrice,
      sortOrder: itemSortOrder,
      imageUrl: itemImageUrl,
      isAvailable: itemIsAvailable,
      isActive: itemIsActive,
    });
    if (!validated.ok) {
      setItemError(validated.error);
      return;
    }

    setItemSubmitting(true);
    try {
      if (target?.mode === "edit") {
        await updateAdminMenuItem(token, target.itemId, validated.payload);
        await onRefresh();
        onClose();
        onSuccess(`Đã cập nhật món "${validated.payload.name}".`);
      } else {
        await createAdminMenuItem(token, validated.payload);
        await onRefresh();
        onClose();
        onSuccess(`Đã thêm món "${validated.payload.name}".`);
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
        setItemError(error.message);
      } else {
        setItemError("Không thể kết nối máy chủ. Vui lòng thử lại.");
      }
    } finally {
      setItemSubmitting(false);
    }
  }

  const trimmedPreviewUrl = itemImageUrl.trim();
  const canRenderModalPreview =
    trimmedPreviewUrl.length > 0 &&
    validateSafeHttpUrl(trimmedPreviewUrl, ADMIN_IMAGE_URL_MAX_LENGTH) &&
    itemPreviewFailedUrl !== trimmedPreviewUrl;

  return (
    <ModalDialog open={target !== null} onClose={onClose} ariaLabelledBy="admin-item-modal-title">
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-3.5">
        <h3 id="admin-item-modal-title" className="text-base font-bold text-stone-900">
          {target?.mode === "edit"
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
            {categories.map((cat) => (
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
            onClick={onClose}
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
  );
}
