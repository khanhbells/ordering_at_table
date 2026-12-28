import {
  type GuestMenuCategory,
  type GuestMenuItem,
  validateSafeHttpUrl,
} from "@ordering-at-table/shared";
import { useState } from "react";
import { formatVnd } from "../../lib/currency.js";

function GuestMenuItemThumbnail({ imageUrl, name }: { imageUrl: string | null; name: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (!imageUrl || !validateSafeHttpUrl(imageUrl) || failedUrl === imageUrl) {
    return null;
  }
  return (
    <img
      src={imageUrl}
      alt={name}
      loading="lazy"
      onError={() => setFailedUrl(imageUrl)}
      className="h-16 w-16 shrink-0 rounded-xl border border-stone-200 object-cover"
    />
  );
}

interface GuestMenuSectionProps {
  categories: GuestMenuCategory[];
  visibleCategories: GuestMenuCategory[];
  selectedCategoryId: string;
  onSelectCategory: (categoryId: string) => void;
  onSelectItem: (item: GuestMenuItem) => void;
}

export function GuestMenuSection({
  categories,
  visibleCategories,
  selectedCategoryId,
  onSelectCategory,
  onSelectItem,
}: GuestMenuSectionProps) {
  return (
    <>
      <nav
        aria-label="Danh mục thực đơn"
        className="sticky top-0 z-10 border-b border-stone-200 bg-stone-50/95 px-4 py-3 backdrop-blur-xs"
      >
        <div className="mx-auto flex max-w-2xl gap-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => onSelectCategory("ALL")}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              selectedCategoryId === "ALL"
                ? "bg-stone-900 text-white"
                : "border border-stone-200 bg-white text-stone-700 hover:bg-stone-100"
            }`}
          >
            Tất cả
          </button>
          {categories.map((category) => (
            <button
              key={category.id}
              type="button"
              onClick={() => onSelectCategory(category.id)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                selectedCategoryId === category.id
                  ? "bg-stone-900 text-white"
                  : "border border-stone-200 bg-white text-stone-700 hover:bg-stone-100"
              }`}
            >
              {category.name}
            </button>
          ))}
        </div>
      </nav>

      <main className="mx-auto max-w-2xl space-y-6 px-4 pt-4">
        {visibleCategories.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
            Thực đơn hiện chưa có món nào đang phục vụ.
          </div>
        ) : (
          visibleCategories.map((category) => (
            <section key={category.id} aria-labelledby={`cat-${category.id}`}>
              <div className="mb-3 flex items-baseline justify-between">
                <h2 id={`cat-${category.id}`} className="text-base font-bold text-stone-900">
                  {category.name}
                </h2>
                <span className="text-xs text-stone-500">{category.items.length} món</span>
              </div>

              <div className="space-y-3">
                {category.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectItem(item)}
                    className={`flex w-full items-start justify-between gap-3 rounded-2xl border p-4 text-left transition ${
                      item.isAvailable
                        ? "border-stone-200 bg-white hover:border-amber-300"
                        : "border-stone-200 bg-stone-100/70 opacity-75"
                    }`}
                  >
                    <GuestMenuItemThumbnail imageUrl={item.imageUrl} name={item.name} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-stone-900">{item.name}</h3>
                        {!item.isAvailable && (
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                            Hết món
                          </span>
                        )}
                        {item.modifierGroups.length > 0 && (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                            {item.modifierGroups.length} nhóm tùy chọn
                          </span>
                        )}
                      </div>

                      {item.description && (
                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-stone-500">
                          {item.description}
                        </p>
                      )}

                      <p className="mt-2 text-sm font-bold text-amber-700">
                        {formatVnd(item.basePrice)}
                      </p>
                    </div>

                    <span
                      className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                        item.isAvailable
                          ? "border border-amber-200 bg-amber-50 text-amber-800"
                          : "border border-stone-200 bg-stone-50 text-stone-500"
                      }`}
                    >
                      {item.isAvailable ? "+ Chọn" : "Hết món"}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ))
        )}
      </main>
    </>
  );
}
