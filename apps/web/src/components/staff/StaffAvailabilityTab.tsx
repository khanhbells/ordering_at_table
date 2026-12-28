import type { StaffMenuAvailabilityResponse } from "@ordering-at-table/shared";
import { formatVnd } from "../../lib/currency.js";

interface StaffAvailabilityTabProps {
  menuAvailability: StaffMenuAvailabilityResponse | null;
  busyKey: string | null;
  onToggleMenuItem: (itemId: string, nextAvailable: boolean) => void;
  onToggleModifierOption: (optionId: string, nextAvailable: boolean) => void;
}

export function StaffAvailabilityTab({
  menuAvailability,
  busyKey,
  onToggleMenuItem,
  onToggleModifierOption,
}: StaffAvailabilityTabProps) {
  if (!menuAvailability) {
    return (
      <section className="flex flex-col gap-4">
        <p className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
          Đang tải danh sách món và tùy chọn...
        </p>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4">
      {menuAvailability.categories.map((category) => (
        <div
          key={category.id}
          className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
        >
          <h2 className="text-sm font-bold text-stone-900">{category.name}</h2>
          {category.items.length === 0 ? (
            <p className="mt-2 text-xs text-stone-400">Không có món đang bán.</p>
          ) : (
            <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {category.items.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 px-3.5 py-2.5"
                >
                  <div>
                    <p className="text-sm font-semibold text-stone-900">{item.name}</p>
                    <p className="text-xs text-stone-500">{formatVnd(item.basePrice)}</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={item.isAvailable}
                    disabled={busyKey === `menuItem:${item.id}`}
                    onClick={() => onToggleMenuItem(item.id, !item.isAvailable)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                      item.isAvailable
                        ? "bg-emerald-100 text-emerald-900 hover:bg-emerald-200"
                        : "bg-rose-100 text-rose-800 hover:bg-rose-200"
                    }`}
                  >
                    {item.isAvailable ? "Còn món" : "Hết món"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}

      <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
        <h2 className="text-sm font-bold text-stone-900">Tùy chọn / Topping</h2>
        <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
          {menuAvailability.modifierGroups.map((group) => (
            <div key={group.id} className="rounded-xl border border-stone-200 p-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-stone-500">
                {group.name}
              </h3>
              <div className="mt-2 flex flex-col gap-2">
                {group.options.map((opt) => (
                  <div key={opt.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="text-stone-800">
                      {opt.name}
                      {opt.priceDelta > 0 ? ` (+${formatVnd(opt.priceDelta)})` : ""}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={opt.isAvailable}
                      disabled={busyKey === `modOpt:${opt.id}`}
                      onClick={() => onToggleModifierOption(opt.id, !opt.isAvailable)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition disabled:opacity-50 ${
                        opt.isAvailable
                          ? "bg-emerald-100 text-emerald-900 hover:bg-emerald-200"
                          : "bg-rose-100 text-rose-800 hover:bg-rose-200"
                      }`}
                    >
                      {opt.isAvailable ? "Còn" : "Hết"}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
