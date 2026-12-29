import { type AdminMenuItemInfo, validateSafeHttpUrl } from "@ordering-at-table/shared";
import { useState } from "react";
import { formatVnd } from "../../lib/currency.js";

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

interface AdminMenuItemRowProps {
  item: AdminMenuItemInfo;
  categoryName: string;
  onAttachModifiers: (itemId: string) => void;
  onEdit: (itemId: string) => void;
  onToggleActive: (item: AdminMenuItemInfo) => void;
  onDelete: (itemId: string) => void;
}

export function AdminMenuItemRow({
  item,
  categoryName,
  onAttachModifiers,
  onEdit,
  onToggleActive,
  onDelete,
}: AdminMenuItemRowProps) {
  return (
    <article
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 ${
        item.isActive ? "border-stone-200 bg-white" : "border-stone-200 bg-stone-100/70 opacity-75"
      }`}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <MenuThumbnail imageUrl={item.imageUrl} name={item.name} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="text-sm font-bold text-stone-900">{item.name}</h3>
            <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-700">
              {categoryName}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                item.isActive ? "bg-emerald-100 text-emerald-800" : "bg-stone-200 text-stone-600"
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
            <p className="mt-0.5 line-clamp-1 text-xs text-stone-500">{item.description}</p>
          ) : null}
          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs">
            <span className="font-bold text-amber-700">{formatVnd(item.basePrice)}</span>
            <span className="text-stone-500">Thứ tự #{item.sortOrder}</span>
            <span className="text-stone-500">{item.modifierGroupIds.length} nhóm tùy chọn</span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => onAttachModifiers(item.id)}
          className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
        >
          Gán Modifier ({item.modifierGroupIds.length})
        </button>
        <button
          type="button"
          onClick={() => onEdit(item.id)}
          className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
        >
          Sửa
        </button>
        <button
          type="button"
          onClick={() => onToggleActive(item)}
          className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
        >
          {item.isActive ? "Ẩn món" : "Khôi phục"}
        </button>
        <button
          type="button"
          onClick={() => onDelete(item.id)}
          className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
        >
          Xóa
        </button>
      </div>
    </article>
  );
}
