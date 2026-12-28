import type { AdminModifierGroupInfo } from "@ordering-at-table/shared";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  AdminApiClientError,
  createAdminModifierOption,
  updateAdminModifierOption,
} from "../../lib/adminApi.js";
import {
  findModifierGroupById,
  findModifierOptionById,
  parseIntInput,
} from "../../lib/adminView.js";
import { ModalDialog } from "../ModalDialog.js";

export type OptionModalTarget =
  | { mode: "create"; groupId: string }
  | { mode: "edit"; optionId: string }
  | null;

function validateModifierOptionForm(input: {
  name: string;
  priceDelta: string;
  sortOrder: string;
  isAvailable: boolean;
}) {
  const trimmedName = input.name.trim();
  if (trimmedName.length === 0 || trimmedName.length > 100) {
    return { ok: false as const, error: "Tên tùy chọn phải từ 1 đến 100 ký tự." };
  }
  const priceParsed = parseIntInput(input.priceDelta, {
    fieldLabel: "Phụ thu (VND)",
    min: 0,
  });
  if (!priceParsed.valid) {
    return { ok: false as const, error: priceParsed.message };
  }
  const sortParsed = parseIntInput(input.sortOrder, { fieldLabel: "Thứ tự hiển thị", min: 0 });
  if (!sortParsed.valid) {
    return { ok: false as const, error: sortParsed.message };
  }
  return {
    ok: true as const,
    payload: {
      name: trimmedName,
      priceDelta: priceParsed.value,
      isAvailable: input.isAvailable,
      sortOrder: sortParsed.value,
    },
  };
}

interface AdminModifierOptionModalProps {
  target: OptionModalTarget;
  token: string;
  modifierGroups: AdminModifierGroupInfo[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onSuccess: (message: string) => void;
  onAuthError: () => void;
  onForbiddenError: () => void;
}

export function AdminModifierOptionModal({
  target,
  token,
  modifierGroups,
  onClose,
  onRefresh,
  onSuccess,
  onAuthError,
  onForbiddenError,
}: AdminModifierOptionModalProps) {
  const [optionName, setOptionName] = useState("");
  const [optionPriceDelta, setOptionPriceDelta] = useState("0");
  const [optionIsAvailable, setOptionIsAvailable] = useState(true);
  const [optionSortOrder, setOptionSortOrder] = useState("0");
  const [optionError, setOptionError] = useState<string | null>(null);
  const [optionSubmitting, setOptionSubmitting] = useState(false);

  const editingOptionContext = useMemo(
    () =>
      target?.mode === "edit" ? findModifierOptionById(modifierGroups, target.optionId) : null,
    [modifierGroups, target],
  );

  const createOptionGroup = useMemo(
    () =>
      target?.mode === "create" ? findModifierGroupById(modifierGroups, target.groupId) : null,
    [modifierGroups, target],
  );

  const initializedKeyRef = useRef<string>("");
  const targetKey = target
    ? target.mode === "edit"
      ? `edit:${target.optionId}`
      : `create:${target.groupId}`
    : "";

  useEffect(() => {
    if (!targetKey) {
      initializedKeyRef.current = "";
      return;
    }
    if (initializedKeyRef.current === targetKey) {
      return;
    }
    initializedKeyRef.current = targetKey;
    setOptionError(null);
    if (editingOptionContext) {
      setOptionName(editingOptionContext.option.name);
      setOptionPriceDelta(String(editingOptionContext.option.priceDelta));
      setOptionIsAvailable(editingOptionContext.option.isAvailable);
      setOptionSortOrder(String(editingOptionContext.option.sortOrder));
      return;
    }
    setOptionName("");
    setOptionPriceDelta("0");
    setOptionIsAvailable(true);
    setOptionSortOrder(String((createOptionGroup?.options.length ?? 0) + 1));
  }, [createOptionGroup?.options.length, editingOptionContext, targetKey]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!target) {
      return;
    }
    setOptionError(null);

    const validated = validateModifierOptionForm({
      name: optionName,
      priceDelta: optionPriceDelta,
      sortOrder: optionSortOrder,
      isAvailable: optionIsAvailable,
    });
    if (!validated.ok) {
      setOptionError(validated.error);
      return;
    }

    setOptionSubmitting(true);
    try {
      if (target.mode === "edit") {
        await updateAdminModifierOption(token, target.optionId, validated.payload);
        await onRefresh();
        onClose();
        onSuccess(`Đã cập nhật tùy chọn "${validated.payload.name}".`);
      } else {
        await createAdminModifierOption(token, {
          groupId: target.groupId,
          ...validated.payload,
        });
        await onRefresh();
        onClose();
        onSuccess(`Đã thêm tùy chọn "${validated.payload.name}".`);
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
        setOptionError(error.message);
      } else {
        setOptionError("Không thể kết nối máy chủ. Vui lòng thử lại.");
      }
    } finally {
      setOptionSubmitting(false);
    }
  }

  return (
    <ModalDialog
      open={target !== null}
      onClose={onClose}
      ariaLabelledBy="admin-modifier-option-modal-title"
    >
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-3.5">
        <div>
          <h3 id="admin-modifier-option-modal-title" className="text-base font-bold text-stone-900">
            {target?.mode === "edit"
              ? `Sửa tùy chọn${editingOptionContext ? `: ${editingOptionContext.option.name}` : ""}`
              : "Thêm tùy chọn mới"}
          </h3>
          <p className="text-xs text-stone-500">
            Nhóm: {editingOptionContext?.group.name ?? createOptionGroup?.name ?? ""}
          </p>
        </div>

        {optionError ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
          >
            {optionError}
          </div>
        ) : null}

        <div className="space-y-1">
          <label htmlFor="admin-opt-name" className="text-xs font-semibold text-stone-700">
            Tên tùy chọn *
          </label>
          <input
            id="admin-opt-name"
            type="text"
            required
            maxLength={100}
            value={optionName}
            onChange={(event) => setOptionName(event.target.value)}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label htmlFor="admin-opt-price" className="text-xs font-semibold text-stone-700">
              Phụ thu (VND nguyên)
            </label>
            <input
              id="admin-opt-price"
              type="number"
              min={0}
              step={1}
              value={optionPriceDelta}
              onChange={(event) => setOptionPriceDelta(event.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="admin-opt-sort" className="text-xs font-semibold text-stone-700">
              Thứ tự hiển thị
            </label>
            <input
              id="admin-opt-sort"
              type="number"
              min={0}
              step={1}
              value={optionSortOrder}
              onChange={(event) => setOptionSortOrder(event.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm text-stone-700">
          <input
            type="checkbox"
            checked={optionIsAvailable}
            onChange={(event) => setOptionIsAvailable(event.target.checked)}
            className="h-4 w-4 accent-amber-600"
          />
          <span>Đang còn hàng (isAvailable)</span>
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
            disabled={optionSubmitting}
            className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
          >
            {optionSubmitting ? "Đang lưu..." : "Lưu tùy chọn"}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
