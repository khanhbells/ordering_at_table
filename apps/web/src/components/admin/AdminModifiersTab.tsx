import {
  ADMIN_MODIFIER_MAX_SELECT,
  type AdminMenuResponse,
  type AdminModifierGroupInfo,
  type AdminModifierOptionInfo,
  type ModifierSelectionType,
  isValidModifierGroupRules,
} from "@ordering-at-table/shared";
import { type FormEvent, useMemo, useState } from "react";
import {
  AdminApiClientError,
  createAdminModifierGroup,
  createAdminModifierOption,
  deleteAdminModifierGroup,
  deleteAdminModifierOption,
  updateAdminModifierGroup,
  updateAdminModifierOption,
} from "../../lib/adminApi.js";
import {
  findModifierGroupById,
  findModifierOptionById,
  parseIntInput,
  willOptionDeletionViolateMinSelect,
} from "../../lib/adminView.js";
import { formatVnd } from "../../lib/currency.js";
import { ModalDialog } from "../ModalDialog.js";

interface AdminModifiersTabProps {
  token: string;
  menuData: AdminMenuResponse;
  onRefresh: () => Promise<void>;
  onSuccess: (message: string) => void;
  onAuthError: () => void;
  onForbiddenError: () => void;
}

type GroupModalTarget = { mode: "create" } | { mode: "edit"; groupId: string } | null;
type OptionModalTarget =
  | { mode: "create"; groupId: string }
  | { mode: "edit"; optionId: string }
  | null;
type DeleteTarget =
  | { kind: "group"; groupId: string }
  | { kind: "option"; optionId: string }
  | null;

export function AdminModifiersTab({
  token,
  menuData,
  onRefresh,
  onSuccess,
  onAuthError,
  onForbiddenError,
}: AdminModifiersTabProps) {
  // Group modal state (G1 + G2)
  const [groupModal, setGroupModal] = useState<GroupModalTarget>(null);
  const [groupName, setGroupName] = useState("");
  const [selectionType, setSelectionType] = useState<ModifierSelectionType>("SINGLE");
  const [isRequired, setIsRequired] = useState(false);
  const [minSelect, setMinSelect] = useState("0");
  const [maxSelect, setMaxSelect] = useState("1");
  const [groupSortOrder, setGroupSortOrder] = useState("0");
  const [groupError, setGroupError] = useState<string | null>(null);
  const [groupSubmitting, setGroupSubmitting] = useState(false);

  // Option modal state (G1 + G2)
  const [optionModal, setOptionModal] = useState<OptionModalTarget>(null);
  const [optionName, setOptionName] = useState("");
  const [optionPriceDelta, setOptionPriceDelta] = useState("0");
  const [optionIsAvailable, setOptionIsAvailable] = useState(true);
  const [optionSortOrder, setOptionSortOrder] = useState("0");
  const [optionError, setOptionError] = useState<string | null>(null);
  const [optionSubmitting, setOptionSubmitting] = useState(false);

  // Delete confirmation modal state (G1 + G2)
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);

  const editingGroup = useMemo(
    () =>
      groupModal?.mode === "edit"
        ? findModifierGroupById(menuData.modifierGroups, groupModal.groupId)
        : null,
    [groupModal, menuData.modifierGroups],
  );

  const editingOptionContext = useMemo(
    () =>
      optionModal?.mode === "edit"
        ? findModifierOptionById(menuData.modifierGroups, optionModal.optionId)
        : null,
    [optionModal, menuData.modifierGroups],
  );

  const createOptionGroup = useMemo(
    () =>
      optionModal?.mode === "create"
        ? findModifierGroupById(menuData.modifierGroups, optionModal.groupId)
        : null,
    [optionModal, menuData.modifierGroups],
  );

  const deleteGroupTarget = useMemo(
    () =>
      deleteTarget?.kind === "group"
        ? findModifierGroupById(menuData.modifierGroups, deleteTarget.groupId)
        : null,
    [deleteTarget, menuData.modifierGroups],
  );

  const deleteOptionContext = useMemo(
    () =>
      deleteTarget?.kind === "option"
        ? findModifierOptionById(menuData.modifierGroups, deleteTarget.optionId)
        : null,
    [deleteTarget, menuData.modifierGroups],
  );

  function handleApiError(error: unknown, setError: (message: string) => void): void {
    if (error instanceof AdminApiClientError) {
      if (error.status === 401) {
        onAuthError();
        return;
      }
      if (error.status === 403) {
        onForbiddenError();
        return;
      }
      setError(error.message);
      return;
    }
    setError("Không thể kết nối máy chủ. Vui lòng thử lại.");
  }

  function openCreateGroupModal() {
    setGroupName("");
    setSelectionType("SINGLE");
    setIsRequired(false);
    setMinSelect("0");
    setMaxSelect("1");
    setGroupSortOrder(String(menuData.modifierGroups.length + 1));
    setGroupError(null);
    setGroupModal({ mode: "create" });
  }

  function openEditGroupModal(group: AdminModifierGroupInfo) {
    setGroupName(group.name);
    setSelectionType(group.selectionType);
    setIsRequired(group.isRequired);
    setMinSelect(String(group.minSelect));
    setMaxSelect(String(group.maxSelect));
    setGroupSortOrder(String(group.sortOrder));
    setGroupError(null);
    setGroupModal({ mode: "edit", groupId: group.id });
  }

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

  async function handleSubmitGroup(event: FormEvent) {
    event.preventDefault();
    setGroupError(null);

    const trimmedName = groupName.trim();
    if (trimmedName.length === 0 || trimmedName.length > 100) {
      setGroupError("Tên nhóm tùy chọn phải từ 1 đến 100 ký tự.");
      return;
    }
    const minParsed = parseIntInput(minSelect, { fieldLabel: "Chọn tối thiểu", min: 0 });
    if (!minParsed.valid) {
      setGroupError(minParsed.message);
      return;
    }
    const maxParsed = parseIntInput(maxSelect, {
      fieldLabel: "Chọn tối đa",
      min: 1,
      max: ADMIN_MODIFIER_MAX_SELECT,
    });
    if (!maxParsed.valid) {
      setGroupError(maxParsed.message);
      return;
    }
    const sortParsed = parseIntInput(groupSortOrder, { fieldLabel: "Thứ tự hiển thị", min: 0 });
    if (!sortParsed.valid) {
      setGroupError(sortParsed.message);
      return;
    }

    if (
      !isValidModifierGroupRules({
        selectionType,
        isRequired,
        minSelect: minParsed.value,
        maxSelect: maxParsed.value,
      })
    ) {
      setGroupError(
        "Quy tắc chọn không hợp lệ: SINGLE yêu cầu maxSelect = 1 & minSelect <= 1; Bắt buộc yêu cầu minSelect >= 1; maxSelect >= minSelect.",
      );
      return;
    }

    setGroupSubmitting(true);
    try {
      const payload = {
        name: trimmedName,
        selectionType,
        isRequired,
        minSelect: minParsed.value,
        maxSelect: maxParsed.value,
        sortOrder: sortParsed.value,
      };
      if (groupModal?.mode === "edit") {
        await updateAdminModifierGroup(token, groupModal.groupId, payload);
        await onRefresh();
        setGroupModal(null);
        onSuccess(`Đã cập nhật nhóm tùy chọn "${trimmedName}".`);
      } else {
        await createAdminModifierGroup(token, payload);
        await onRefresh();
        setGroupModal(null);
        onSuccess(`Đã tạo nhóm tùy chọn "${trimmedName}".`);
      }
    } catch (error) {
      handleApiError(error, setGroupError);
    } finally {
      setGroupSubmitting(false);
    }
  }

  function openCreateOptionModal(group: AdminModifierGroupInfo) {
    setOptionName("");
    setOptionPriceDelta("0");
    setOptionIsAvailable(true);
    setOptionSortOrder(String(group.options.length + 1));
    setOptionError(null);
    setOptionModal({ mode: "create", groupId: group.id });
  }

  function openEditOptionModal(option: AdminModifierOptionInfo) {
    setOptionName(option.name);
    setOptionPriceDelta(String(option.priceDelta));
    setOptionIsAvailable(option.isAvailable);
    setOptionSortOrder(String(option.sortOrder));
    setOptionError(null);
    setOptionModal({ mode: "edit", optionId: option.id });
  }

  async function handleSubmitOption(event: FormEvent) {
    event.preventDefault();
    if (!optionModal) {
      return;
    }
    setOptionError(null);

    const trimmedName = optionName.trim();
    if (trimmedName.length === 0 || trimmedName.length > 100) {
      setOptionError("Tên tùy chọn phải từ 1 đến 100 ký tự.");
      return;
    }
    const priceParsed = parseIntInput(optionPriceDelta, {
      fieldLabel: "Phụ thu (VND)",
      min: 0,
    });
    if (!priceParsed.valid) {
      setOptionError(priceParsed.message);
      return;
    }
    const sortParsed = parseIntInput(optionSortOrder, { fieldLabel: "Thứ tự hiển thị", min: 0 });
    if (!sortParsed.valid) {
      setOptionError(sortParsed.message);
      return;
    }

    setOptionSubmitting(true);
    try {
      if (optionModal.mode === "edit") {
        await updateAdminModifierOption(token, optionModal.optionId, {
          name: trimmedName,
          priceDelta: priceParsed.value,
          isAvailable: optionIsAvailable,
          sortOrder: sortParsed.value,
        });
        await onRefresh();
        setOptionModal(null);
        onSuccess(`Đã cập nhật tùy chọn "${trimmedName}".`);
      } else {
        await createAdminModifierOption(token, {
          groupId: optionModal.groupId,
          name: trimmedName,
          priceDelta: priceParsed.value,
          isAvailable: optionIsAvailable,
          sortOrder: sortParsed.value,
        });
        await onRefresh();
        setOptionModal(null);
        onSuccess(`Đã thêm tùy chọn "${trimmedName}".`);
      }
    } catch (error) {
      handleApiError(error, setOptionError);
    } finally {
      setOptionSubmitting(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) {
      return;
    }
    setDeleteError(null);
    setDeleteSubmitting(true);
    try {
      if (deleteTarget.kind === "group") {
        await deleteAdminModifierGroup(token, deleteTarget.groupId);
        await onRefresh();
        setDeleteTarget(null);
        onSuccess("Đã xóa nhóm tùy chọn (hóa đơn cũ không bị ảnh hưởng).");
      } else {
        await deleteAdminModifierOption(token, deleteTarget.optionId);
        await onRefresh();
        setDeleteTarget(null);
        onSuccess("Đã xóa tùy chọn (hóa đơn cũ không bị ảnh hưởng).");
      }
    } catch (error) {
      handleApiError(error, setDeleteError);
    } finally {
      setDeleteSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
        <div>
          <h2 className="text-base font-bold text-stone-900">
            Nhóm tùy chọn & Topping ({menuData.modifierGroups.length})
          </h2>
          <p className="text-xs text-stone-500">
            Xóa nhóm hoặc tùy chọn sẽ xóa trực tiếp khỏi thực đơn nhưng không ảnh hưởng hóa đơn lịch
            sử.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateGroupModal}
          className="rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
        >
          + Thêm nhóm tùy chọn
        </button>
      </div>

      {menuData.modifierGroups.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
          Chưa có nhóm tùy chọn nào.
        </div>
      ) : (
        <div className="space-y-4">
          {menuData.modifierGroups.map((group) => (
            <section
              key={group.id}
              className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-100 pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-stone-900">{group.name}</h3>
                    <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-stone-700">
                      {group.selectionType === "SINGLE" ? "Chọn 1" : "Chọn nhiều"}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        group.isRequired
                          ? "bg-amber-100 text-amber-900"
                          : "bg-stone-100 text-stone-600"
                      }`}
                    >
                      {group.isRequired ? "Bắt buộc" : "Tùy chọn"}
                    </span>
                    <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800">
                      Đang gắn {group.attachedItemCount} món
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-stone-500">
                    Chọn tối thiểu {group.minSelect}, tối đa {group.maxSelect} · Thứ tự #
                    {group.sortOrder}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openCreateOptionModal(group)}
                    className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    + Thêm tùy chọn
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditGroupModal(group)}
                    className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                  >
                    Sửa nhóm
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteError(null);
                      setDeleteTarget({ kind: "group", groupId: group.id });
                    }}
                    className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    Xóa nhóm
                  </button>
                </div>
              </div>

              {group.options.length === 0 ? (
                <p className="py-4 text-center text-xs text-stone-400">
                  Nhóm này chưa có tùy chọn nào.
                </p>
              ) : (
                <div className="mt-3 divide-y divide-stone-100">
                  {group.options.map((option) => (
                    <div
                      key={option.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-stone-900">{option.name}</span>
                        <span className="text-xs font-semibold text-amber-700">
                          {option.priceDelta > 0 ? `+${formatVnd(option.priceDelta)}` : "Miễn phí"}
                        </span>
                        {!option.isAvailable ? (
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                            Tạm hết
                          </span>
                        ) : null}
                        <span className="text-xs text-stone-400">#{option.sortOrder}</span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditOptionModal(option)}
                          className="rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                        >
                          Sửa
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteError(null);
                            setDeleteTarget({ kind: "option", optionId: option.id });
                          }}
                          className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          Xóa
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      )}

      {/* Group Create/Edit Modal */}
      <ModalDialog
        open={groupModal !== null}
        onClose={() => setGroupModal(null)}
        ariaLabelledBy="admin-modifier-group-modal-title"
      >
        <form onSubmit={(event) => void handleSubmitGroup(event)} className="space-y-3.5">
          <h3 id="admin-modifier-group-modal-title" className="text-base font-bold text-stone-900">
            {groupModal?.mode === "edit"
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
              onClick={() => setGroupModal(null)}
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

      {/* Option Create/Edit Modal */}
      <ModalDialog
        open={optionModal !== null}
        onClose={() => setOptionModal(null)}
        ariaLabelledBy="admin-modifier-option-modal-title"
      >
        <form onSubmit={(event) => void handleSubmitOption(event)} className="space-y-3.5">
          <div>
            <h3
              id="admin-modifier-option-modal-title"
              className="text-base font-bold text-stone-900"
            >
              {optionModal?.mode === "edit"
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
              onClick={() => setOptionModal(null)}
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

      {/* Hard Delete Confirmation Modal */}
      <ModalDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        ariaLabelledBy="admin-modifier-delete-title"
      >
        <div className="space-y-4">
          <h3 id="admin-modifier-delete-title" className="text-base font-bold text-stone-900">
            {deleteTarget?.kind === "group"
              ? "Xác nhận xóa nhóm tùy chọn"
              : "Xác nhận xóa tùy chọn"}
          </h3>

          {deleteError ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
            >
              {deleteError}
            </div>
          ) : null}

          {deleteTarget?.kind === "group" && deleteGroupTarget ? (
            <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
              <p>
                Bạn sắp xóa vĩnh viễn nhóm <strong>{deleteGroupTarget.name}</strong> cùng{" "}
                <strong>{deleteGroupTarget.options.length}</strong> tùy chọn bên trong.
              </p>
              <p>
                Nhóm này hiện đang được gắn cho{" "}
                <strong>{deleteGroupTarget.attachedItemCount}</strong> món ăn (liên kết sẽ tự gỡ).
              </p>
              <p className="font-semibold text-emerald-900">
                Hóa đơn cũ không bị ảnh hưởng vì đã lưu snapshot.
              </p>
            </div>
          ) : null}

          {deleteTarget?.kind === "option" && deleteOptionContext ? (
            <div className="space-y-2 text-xs text-stone-700">
              <p>
                Bạn sắp xóa vĩnh viễn tùy chọn <strong>{deleteOptionContext.option.name}</strong>{" "}
                trong nhóm <strong>{deleteOptionContext.group.name}</strong>. Hóa đơn cũ không bị
                ảnh hưởng.
              </p>
              {willOptionDeletionViolateMinSelect(deleteOptionContext.group) ? (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 font-medium text-amber-950">
                  Cảnh báo: Sau khi xóa, nhóm "{deleteOptionContext.group.name}" chỉ còn{" "}
                  {deleteOptionContext.group.options.length - 1} tùy chọn, ít hơn mức chọn tối thiểu
                  ({deleteOptionContext.group.minSelect}). Khách có thể không đặt được các món đang
                  gắn nhóm này cho tới khi bạn thêm tùy chọn mới hoặc giảm minSelect.
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={deleteSubmitting}
              onClick={() => void handleConfirmDelete()}
              className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
            >
              {deleteSubmitting ? "Đang xóa..." : "Xác nhận xóa"}
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
