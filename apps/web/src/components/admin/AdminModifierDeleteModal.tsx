import type { AdminModifierGroupInfo } from "@ordering-at-table/shared";
import { useEffect, useMemo, useState } from "react";
import {
  AdminApiClientError,
  deleteAdminModifierGroup,
  deleteAdminModifierOption,
} from "../../lib/adminApi.js";
import {
  findModifierGroupById,
  findModifierOptionById,
  willOptionDeletionViolateMinSelect,
} from "../../lib/adminView.js";
import { ModalDialog } from "../ModalDialog.js";

export type ModifierDeleteTarget =
  | { kind: "group"; groupId: string }
  | { kind: "option"; optionId: string }
  | null;

interface AdminModifierDeleteModalProps {
  target: ModifierDeleteTarget;
  token: string;
  modifierGroups: AdminModifierGroupInfo[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onSuccess: (message: string) => void;
  onAuthError: () => void;
  onForbiddenError: () => void;
}

export function AdminModifierDeleteModal({
  target,
  token,
  modifierGroups,
  onClose,
  onRefresh,
  onSuccess,
  onAuthError,
  onForbiddenError,
}: AdminModifierDeleteModalProps) {
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);

  const deleteGroupTarget = useMemo(
    () => (target?.kind === "group" ? findModifierGroupById(modifierGroups, target.groupId) : null),
    [modifierGroups, target],
  );

  const deleteOptionContext = useMemo(
    () =>
      target?.kind === "option" ? findModifierOptionById(modifierGroups, target.optionId) : null,
    [modifierGroups, target],
  );

  useEffect(() => {
    if (target) {
      setDeleteError(null);
    }
  }, [target]);

  async function handleConfirmDelete() {
    if (!target) {
      return;
    }
    setDeleteError(null);
    setDeleteSubmitting(true);
    try {
      if (target.kind === "group") {
        await deleteAdminModifierGroup(token, target.groupId);
        await onRefresh();
        onClose();
        onSuccess("Đã xóa nhóm tùy chọn (hóa đơn cũ không bị ảnh hưởng).");
      } else {
        await deleteAdminModifierOption(token, target.optionId);
        await onRefresh();
        onClose();
        onSuccess("Đã xóa tùy chọn (hóa đơn cũ không bị ảnh hưởng).");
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
        setDeleteError(error.message);
      } else {
        setDeleteError("Không thể kết nối máy chủ. Vui lòng thử lại.");
      }
    } finally {
      setDeleteSubmitting(false);
    }
  }

  return (
    <ModalDialog
      open={target !== null}
      onClose={onClose}
      ariaLabelledBy="admin-modifier-delete-title"
    >
      <div className="space-y-4">
        <h3 id="admin-modifier-delete-title" className="text-base font-bold text-stone-900">
          {target?.kind === "group" ? "Xác nhận xóa nhóm tùy chọn" : "Xác nhận xóa tùy chọn"}
        </h3>

        {deleteError ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
          >
            {deleteError}
          </div>
        ) : null}

        {target?.kind === "group" && deleteGroupTarget ? (
          <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
            <p>
              Bạn sắp xóa vĩnh viễn nhóm <strong>{deleteGroupTarget.name}</strong> cùng{" "}
              <strong>{deleteGroupTarget.options.length}</strong> tùy chọn bên trong.
            </p>
            <p>
              Nhóm này hiện đang được gắn cho <strong>{deleteGroupTarget.attachedItemCount}</strong>{" "}
              món ăn (liên kết sẽ tự gỡ).
            </p>
            <p className="font-semibold text-emerald-900">
              Hóa đơn cũ không bị ảnh hưởng vì đã lưu snapshot.
            </p>
          </div>
        ) : null}

        {target?.kind === "option" && deleteOptionContext ? (
          <div className="space-y-2 text-xs text-stone-700">
            <p>
              Bạn sắp xóa vĩnh viễn tùy chọn <strong>{deleteOptionContext.option.name}</strong>{" "}
              trong nhóm <strong>{deleteOptionContext.group.name}</strong>. Hóa đơn cũ không bị ảnh
              hưởng.
            </p>
            {willOptionDeletionViolateMinSelect(deleteOptionContext.group) ? (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 font-medium text-amber-950">
                Cảnh báo: Sau khi xóa, nhóm "{deleteOptionContext.group.name}" chỉ còn{" "}
                {deleteOptionContext.group.options.length - 1} tùy chọn, ít hơn mức chọn tối thiểu (
                {deleteOptionContext.group.minSelect}). Khách có thể không đặt được các món đang gắn
                nhóm này cho tới khi bạn thêm tùy chọn mới hoặc giảm minSelect.
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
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
  );
}
