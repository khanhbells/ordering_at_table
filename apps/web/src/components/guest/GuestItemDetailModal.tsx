import {
  type GuestMenuItem,
  type GuestModifierGroup,
  MAX_CART_ITEM_QUANTITY,
  ORDER_ITEM_NOTE_MAX_LENGTH,
} from "@ordering-at-table/shared";
import { useEffect, useMemo, useState } from "react";
import { type CartItem, addItemToCart, clampOrderItemNote } from "../../lib/cart.js";
import { formatVnd } from "../../lib/currency.js";
import { formatPriceDelta, getModifierRuleLabel } from "../../lib/guestView.js";
import { ModalDialog } from "../ModalDialog.js";

function computeDraftItemTotal(
  item: GuestMenuItem | null,
  selectedOptionIds: readonly string[],
  quantity: number,
): number {
  if (!item) {
    return 0;
  }
  const selectedSet = new Set(selectedOptionIds);
  let modifiersTotal = 0;
  for (const group of item.modifierGroups) {
    for (const option of group.options) {
      if (selectedSet.has(option.id)) {
        modifiersTotal += option.priceDelta;
      }
    }
  }
  return (item.basePrice + modifiersTotal) * quantity;
}

interface ModifierGroupFieldsetProps {
  group: GuestModifierGroup;
  itemAvailable: boolean;
  draftOptionIds: string[];
  onToggleSingle: (groupId: string, optionId: string, isRequired: boolean) => void;
  onToggleMultiple: (optionId: string) => void;
}

function ModifierGroupFieldset({
  group,
  itemAvailable,
  draftOptionIds,
  onToggleSingle,
  onToggleMultiple,
}: ModifierGroupFieldsetProps) {
  const groupOptionIds = new Set(group.options.map((o) => o.id));
  const selectedInGroup = draftOptionIds.filter((id) => groupOptionIds.has(id));
  const reachedMultipleMax =
    group.selectionType === "MULTIPLE" && selectedInGroup.length >= group.maxSelect;

  return (
    <fieldset className="rounded-xl border border-stone-200 bg-stone-50/60 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <legend className="text-sm font-semibold text-stone-900">{group.name}</legend>
        <span className="text-xs font-medium text-stone-500">{getModifierRuleLabel(group)}</span>
      </div>

      <ul className="mt-2.5 divide-y divide-stone-200/80">
        {group.options.map((option) => {
          const checked = draftOptionIds.includes(option.id);
          const disabled =
            !itemAvailable || !option.isAvailable || (reachedMultipleMax && !checked);
          const inputId = `mod-opt-${option.id}`;

          return (
            <li key={option.id} className="py-2">
              <label
                htmlFor={inputId}
                className={`flex items-center justify-between gap-3 text-sm ${
                  disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  {group.selectionType === "SINGLE" ? (
                    <input
                      id={inputId}
                      type="radio"
                      name={`mod-group-${group.id}`}
                      checked={checked}
                      disabled={!itemAvailable || !option.isAvailable}
                      onChange={() => onToggleSingle(group.id, option.id, group.isRequired)}
                      onClick={() => {
                        if (checked && !group.isRequired) {
                          onToggleSingle(group.id, option.id, group.isRequired);
                        }
                      }}
                      className="h-4 w-4 accent-amber-600"
                    />
                  ) : (
                    <input
                      id={inputId}
                      type="checkbox"
                      checked={checked}
                      disabled={disabled}
                      onChange={() => onToggleMultiple(option.id)}
                      className="h-4 w-4 rounded-sm accent-amber-600"
                    />
                  )}
                  <span
                    className={
                      option.isAvailable ? "text-stone-800" : "text-stone-400 line-through"
                    }
                  >
                    {option.name}
                  </span>
                  {!option.isAvailable && (
                    <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                      Hết
                    </span>
                  )}
                </div>
                <span className="text-xs font-semibold text-stone-700">
                  {formatPriceDelta(option.priceDelta)}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

interface GuestItemDetailModalProps {
  /** Derived from selectedItemId via useMemo in parent (G2). */
  item: GuestMenuItem | null;
  sessionActive: boolean;
  cart: CartItem[];
  onClose: () => void;
  onAddedToCart: (nextCart: CartItem[], quantity: number, itemName: string) => void;
}

export function GuestItemDetailModal({
  item,
  sessionActive,
  cart,
  onClose,
  onAddedToCart,
}: GuestItemDetailModalProps) {
  const [draftOptionIds, setDraftOptionIds] = useState<string[]>([]);
  const [draftQuantity, setDraftQuantity] = useState<number>(1);
  const [draftItemNote, setDraftItemNote] = useState<string>("");
  const [itemModalError, setItemModalError] = useState<string | null>(null);

  const itemId = item?.id ?? null;

  useEffect(() => {
    if (!itemId) {
      setItemModalError(null);
      return;
    }
    setDraftOptionIds([]);
    setDraftQuantity(1);
    setDraftItemNote("");
    setItemModalError(null);
  }, [itemId]);

  const draftItemTotal = useMemo(
    () => computeDraftItemTotal(item, draftOptionIds, draftQuantity),
    [item, draftOptionIds, draftQuantity],
  );

  const handleToggleSingleOption = (groupId: string, optionId: string, isRequired: boolean) => {
    if (!item) {
      return;
    }
    const group = item.modifierGroups.find((g) => g.id === groupId);
    if (!group) {
      return;
    }
    const groupOptionIds = new Set(group.options.map((o) => o.id));
    setItemModalError(null);
    setDraftOptionIds((prev) => {
      const alreadySelected = prev.includes(optionId);
      const others = prev.filter((id) => !groupOptionIds.has(id));
      if (alreadySelected && !isRequired) {
        return others;
      }
      return [...others, optionId];
    });
  };

  const handleToggleMultipleOption = (optionId: string) => {
    setItemModalError(null);
    setDraftOptionIds((prev) =>
      prev.includes(optionId) ? prev.filter((id) => id !== optionId) : [...prev, optionId],
    );
  };

  const handleAddToCart = (event: React.FormEvent) => {
    event.preventDefault();
    if (!item) {
      return;
    }
    if (!sessionActive) {
      setItemModalError("Phiên bàn hiện đã đóng. Vui lòng mở phiên mới để gọi món.");
      return;
    }

    const result = addItemToCart(cart, {
      item,
      modifierOptionIds: draftOptionIds,
      quantity: draftQuantity,
      note: draftItemNote,
    });

    if (!result.ok) {
      setItemModalError(result.message);
      return;
    }

    setItemModalError(null);
    onAddedToCart(result.items, draftQuantity, item.name);
  };

  return (
    <ModalDialog open={item !== null} onClose={onClose} ariaLabelledBy="item-modal-title">
      {item && (
        <form onSubmit={handleAddToCart}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="item-modal-title" className="text-lg font-bold text-stone-900">
                  {item.name}
                </h2>
                {!item.isAvailable && (
                  <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
                    Hết món
                  </span>
                )}
              </div>
              <p className="mt-1 text-base font-bold text-amber-700">{formatVnd(item.basePrice)}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng chi tiết món"
              className="rounded-lg border border-stone-200 px-2.5 py-1 text-sm text-stone-600 hover:bg-stone-100"
            >
              ✕
            </button>
          </div>

          {item.description && (
            <p className="mt-3 text-sm leading-relaxed text-stone-600">{item.description}</p>
          )}

          <div className="mt-5 space-y-4">
            {item.modifierGroups.map((group) => (
              <ModifierGroupFieldset
                key={group.id}
                group={group}
                itemAvailable={item.isAvailable}
                draftOptionIds={draftOptionIds}
                onToggleSingle={handleToggleSingleOption}
                onToggleMultiple={handleToggleMultipleOption}
              />
            ))}
          </div>

          <div className="mt-4 space-y-3 border-t border-stone-200 pt-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-stone-800">Số lượng</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Giảm số lượng"
                  disabled={!item.isAvailable || draftQuantity <= 1}
                  onClick={() => setDraftQuantity((q) => Math.max(1, q - 1))}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-300 text-base font-bold text-stone-700 hover:bg-stone-100 disabled:opacity-40"
                >
                  −
                </button>
                <span className="min-w-8 text-center text-sm font-bold text-stone-900">
                  {draftQuantity}
                </span>
                <button
                  type="button"
                  aria-label="Tăng số lượng"
                  disabled={!item.isAvailable || draftQuantity >= MAX_CART_ITEM_QUANTITY}
                  onClick={() => setDraftQuantity((q) => Math.min(MAX_CART_ITEM_QUANTITY, q + 1))}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-300 text-base font-bold text-stone-700 hover:bg-stone-100 disabled:opacity-40"
                >
                  +
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="item-note-input"
                className="mb-1 block text-xs font-medium text-stone-700"
              >
                Ghi chú cho món (tùy chọn)
              </label>
              <input
                id="item-note-input"
                type="text"
                maxLength={ORDER_ITEM_NOTE_MAX_LENGTH}
                disabled={!item.isAvailable}
                value={draftItemNote}
                onChange={(event) => {
                  setItemModalError(null);
                  setDraftItemNote(clampOrderItemNote(event.target.value));
                }}
                placeholder="Ví dụ: Không hành, ít đá..."
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm outline-none focus:border-amber-600 disabled:bg-stone-100"
              />
              <p className="mt-1 text-right text-[11px] text-stone-400">
                {draftItemNote.length}/{ORDER_ITEM_NOTE_MAX_LENGTH}
              </p>
            </div>
          </div>

          {itemModalError && (
            <div
              role="alert"
              className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-900"
            >
              {itemModalError}
            </div>
          )}

          <div className="mt-5 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-100"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={!item.isAvailable || !sessionActive}
              className="rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:bg-stone-300"
            >
              {item.isAvailable ? `Thêm vào giỏ · ${formatVnd(draftItemTotal)}` : "Món đã hết hàng"}
            </button>
          </div>
        </form>
      )}
    </ModalDialog>
  );
}
