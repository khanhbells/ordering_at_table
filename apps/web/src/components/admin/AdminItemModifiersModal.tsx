import type { AdminMenuItemInfo, AdminModifierGroupInfo } from "@ordering-at-table/shared";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { AdminApiClientError, replaceAdminMenuItemModifierGroups } from "../../lib/adminApi.js";
import { findMenuItemById } from "../../lib/adminView.js";
import { ModalDialog } from "../ModalDialog.js";

interface AdminItemModifiersModalProps {
  itemId: string | null;
  token: string;
  items: AdminMenuItemInfo[];
  modifierGroups: AdminModifierGroupInfo[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onSuccess: (message: string) => void;
  onAuthError: () => void;
  onForbiddenError: () => void;
}

export function AdminItemModifiersModal({
  itemId,
  token,
  items,
  modifierGroups,
  onClose,
  onRefresh,
  onSuccess,
  onAuthError,
  onForbiddenError,
}: AdminItemModifiersModalProps) {
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [attachSubmitting, setAttachSubmitting] = useState(false);

  const attachTargetItem = useMemo(() => findMenuItemById(items, itemId), [itemId, items]);
  const initializedIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!itemId) {
      initializedIdRef.current = null;
      return;
    }
    if (initializedIdRef.current === itemId) {
      return;
    }
    initializedIdRef.current = itemId;
    setAttachError(null);
    setSelectedGroupIds(attachTargetItem ? [...attachTargetItem.modifierGroupIds] : []);
  }, [attachTargetItem, itemId]);

  function toggleGroupSelection(groupId: string) {
    setSelectedGroupIds((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId],
    );
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!itemId) {
      return;
    }
    setAttachError(null);
    setAttachSubmitting(true);
    try {
      await replaceAdminMenuItemModifierGroups(token, itemId, {
        groupIds: selectedGroupIds,
      });
      await onRefresh();
      onClose();
      onSuccess("Đã cập nhật danh sách nhóm tùy chọn cho món.");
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
        setAttachError(error.message);
      } else {
        setAttachError("Không thể kết nối máy chủ. Vui lòng thử lại.");
      }
    } finally {
      setAttachSubmitting(false);
    }
  }

  return (
    <ModalDialog
      open={itemId !== null}
      onClose={onClose}
      ariaLabelledBy="admin-attach-modifiers-title"
    >
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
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

        {modifierGroups.length === 0 ? (
          <p className="rounded-xl bg-stone-50 p-3 text-xs text-stone-600">
            Chưa có nhóm tùy chọn nào. Hãy tạo ở tab Modifier trước.
          </p>
        ) : (
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {modifierGroups.map((group) => {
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
            onClick={onClose}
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
  );
}
