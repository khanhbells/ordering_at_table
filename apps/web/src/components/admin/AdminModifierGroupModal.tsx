import {
  ADMIN_MODIFIER_MAX_SELECT,
  type AdminModifierGroupInfo,
  type ModifierSelectionType,
  isValidModifierGroupRules,
} from "@ordering-at-table/shared";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  AdminApiClientError,
  createAdminModifierGroup,
  updateAdminModifierGroup,
} from "../../lib/adminApi.js";
import { findModifierGroupById, parseIntInput } from "../../lib/adminView.js";
import { ModalDialog } from "../ModalDialog.js";

export type GroupModalTarget = { mode: "create" } | { mode: "edit"; groupId: string } | null;

function validateModifierGroupForm(input: {
  name: string;
  selectionType: ModifierSelectionType;
  isRequired: boolean;
  minSelect: string;
  maxSelect: string;
  sortOrder: string;
}) {
  const trimmedName = input.name.trim();
  if (trimmedName.length === 0 || trimmedName.length > 100) {
    return { ok: false as const, error: "Tên nhóm tùy chọn phải từ 1 đến 100 ký tự." };
  }
  const minParsed = parseIntInput(input.minSelect, { fieldLabel: "Chọn tối thiểu", min: 0 });
  if (!minParsed.valid) {
    return { ok: false as const, error: minParsed.message };
  }
  const maxParsed = parseIntInput(input.maxSelect, {
    fieldLabel: "Chọn tối đa",
    min: 1,
    max: ADMIN_MODIFIER_MAX_SELECT,
  });
  if (!maxParsed.valid) {
    return { ok: false as const, error: maxParsed.message };
  }
  const sortParsed = parseIntInput(input.sortOrder, { fieldLabel: "Thứ tự hiển thị", min: 0 });
  if (!sortParsed.valid) {
    return { ok: false as const, error: sortParsed.message };
  }
  if (
    !isValidModifierGroupRules({
      selectionType: input.selectionType,
      isRequired: input.isRequired,
      minSelect: minParsed.value,
      maxSelect: maxParsed.value,
    })
  ) {
    return {
      ok: false as const,
      error:
        "Quy tắc chọn không hợp lệ: SINGLE yêu cầu maxSelect = 1 & minSelect <= 1; Bắt buộc yêu cầu minSelect >= 1; maxSelect >= minSelect.",
    };
  }
  return {
    ok: true as const,
    payload: {
      name: trimmedName,
      selectionType: input.selectionType,
      isRequired: input.isRequired,
      minSelect: minParsed.value,
      maxSelect: maxParsed.value,
      sortOrder: sortParsed.value,
    },
  };
}

interface AdminModifierGroupModalProps {
  target: GroupModalTarget;
  token: string;
  modifierGroups: AdminModifierGroupInfo[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onSuccess: (message: string) => void;
  onAuthError: () => void;
  onForbiddenError: () => void;
}

export function AdminModifierGroupModal({
  target,
  token,
  modifierGroups,
  onClose,
  onRefresh,
  onSuccess,
  onAuthError,
  onForbiddenError,
}: AdminModifierGroupModalProps) {
  const [groupName, setGroupName] = useState("");
  const [selectionType, setSelectionType] = useState<ModifierSelectionType>("SINGLE");
  const [isRequired, setIsRequired] = useState(false);
  const [minSelect, setMinSelect] = useState("0");
  const [maxSelect, setMaxSelect] = useState("1");
  const [groupSortOrder, setGroupSortOrder] = useState("0");
  const [groupError, setGroupError] = useState<string | null>(null);
  const [groupSubmitting, setGroupSubmitting] = useState(false);

  const editingGroup = useMemo(
    () => (target?.mode === "edit" ? findModifierGroupById(modifierGroups, target.groupId) : null),
    [modifierGroups, target],
  );

  const initializedKeyRef = useRef<string>("");
  const targetKey = target ? (target.mode === "edit" ? `edit:${target.groupId}` : "create") : "";

  useEffect(() => {
    if (!targetKey) {
      initializedKeyRef.current = "";
      return;
    }
    if (initializedKeyRef.current === targetKey) {
      return;
    }
    initializedKeyRef.current = targetKey;
    setGroupError(null);
    if (editingGroup) {
      setGroupName(editingGroup.name);
      setSelectionType(editingGroup.selectionType);
      setIsRequired(editingGroup.isRequired);
      setMinSelect(String(editingGroup.minSelect));
      setMaxSelect(String(editingGroup.maxSelect));
      setGroupSortOrder(String(editingGroup.sortOrder));
      return;
    }
    setGroupName("");
    setSelectionType("SINGLE");
    setIsRequired(false);
    setMinSelect("0");
    setMaxSelect("1");
    setGroupSortOrder(String(modifierGroups.length + 1));
  }, [editingGroup, modifierGroups.length, targetKey]);

  function handleChangeSelectionType(nextType: ModifierSelectionType) {
    setSelectionType(nextType);
    if (nextType === "SINGLE") {
      setMaxSelect("1");
      setMinSelect(isRequired ? "1" : "0");
    } else if (Number(maxSelect) < 2) {
      setMaxSelect("3");
    }
  }

  function handleToggleRequired(nextRequired: boolean) {
    setIsRequired(nextRequired);
    if (nextRequired && Number(minSelect) < 1) {
      setMinSelect("1");
    }
    if (!nextRequired && selectionType === "SINGLE") {
      setMinSelect("0");
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setGroupError(null);

    const validated = validateModifierGroupForm({
      name: groupName,
      selectionType,
      isRequired,
      minSelect,
      maxSelect,
      sortOrder: groupSortOrder,
    });
    if (!validated.ok) {
      setGroupError(validated.error);
      return;
    }

    setGroupSubmitting(true);
    try {
      if (target?.mode === "edit") {
        await updateAdminModifierGroup(token, target.groupId, validated.payload);
        await onRefresh();
        onClose();
        onSuccess(`Đã cập nhật nhóm tùy chọn "${validated.payload.name}".`);
      } else {
        await createAdminModifierGroup(token, validated.payload);
        await onRefresh();
        onClose();
        onSuccess(`Đã tạo nhóm tùy chọn "${validated.payload.name}".`);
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
        setGroupError(error.message);
      } else {
        setGroupError("Không thể kết nối máy chủ. Vui lòng thử lại.");
      }
    } finally {
      setGroupSubmitting(false);
    }
  }

  return (
    <ModalDialog
      open={target !== null}
      onClose={onClose}
      ariaLabelledBy="admin-modifier-group-modal-title"
    >
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-3.5">
        <h3 id="admin-modifier-group-modal-title" className="text-base font-bold text-stone-900">
          {target?.mode === "edit"
            ? `Sửa nhóm tùy chọn${editingGroup ? `: ${editingGroup.name}` : ""}`
            : "Thêm nhóm tùy chọn mới"}
        </h3>

        {groupError ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
          >
            {groupError}
          </div>
        ) : null}

        <div className="space-y-1">
          <label htmlFor="admin-group-name" className="text-xs font-semibold text-stone-700">
            Tên nhóm *
          </label>
          <input
            id="admin-group-name"
            type="text"
            required
            maxLength={100}
            value={groupName}
            onChange={(event) => setGroupName(event.target.value)}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label htmlFor="admin-group-type" className="text-xs font-semibold text-stone-700">
              Kiểu chọn
            </label>
            <select
              id="admin-group-type"
              value={selectionType}
              onChange={(event) =>
                handleChangeSelectionType(event.target.value as ModifierSelectionType)
              }
              className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600"
            >
              <option value="SINGLE">SINGLE (Chọn 1)</option>
              <option value="MULTIPLE">MULTIPLE (Chọn nhiều)</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="admin-group-sort" className="text-xs font-semibold text-stone-700">
              Thứ tự hiển thị
            </label>
            <input
              id="admin-group-sort"
              type="number"
              min={0}
              step={1}
              value={groupSortOrder}
              onChange={(event) => setGroupSortOrder(event.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm text-stone-700">
          <input
            type="checkbox"
            checked={isRequired}
            onChange={(event) => handleToggleRequired(event.target.checked)}
            className="h-4 w-4 accent-amber-600"
          />
          <span>Bắt buộc chọn (isRequired)</span>
        </label>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label htmlFor="admin-group-min" className="text-xs font-semibold text-stone-700">
              Chọn tối thiểu (minSelect)
            </label>
            <input
              id="admin-group-min"
              type="number"
              min={0}
              max={ADMIN_MODIFIER_MAX_SELECT}
              step={1}
              value={minSelect}
              onChange={(event) => setMinSelect(event.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="admin-group-max" className="text-xs font-semibold text-stone-700">
              Chọn tối đa (maxSelect)
            </label>
            <input
              id="admin-group-max"
              type="number"
              min={1}
              max={ADMIN_MODIFIER_MAX_SELECT}
              step={1}
              value={maxSelect}
              onChange={(event) => setMaxSelect(event.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
            />
          </div>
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
            disabled={groupSubmitting}
            className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
          >
            {groupSubmitting ? "Đang lưu..." : "Lưu nhóm"}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
