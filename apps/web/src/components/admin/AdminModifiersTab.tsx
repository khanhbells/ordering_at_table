import type { AdminMenuResponse } from "@ordering-at-table/shared";
import { useState } from "react";
import { formatVnd } from "../../lib/currency.js";
import { AdminModifierDeleteModal, type ModifierDeleteTarget } from "./AdminModifierDeleteModal.js";
import { AdminModifierGroupModal, type GroupModalTarget } from "./AdminModifierGroupModal.js";
import { AdminModifierOptionModal, type OptionModalTarget } from "./AdminModifierOptionModal.js";

interface AdminModifiersTabProps {
  token: string;
  menuData: AdminMenuResponse;
  onRefresh: () => Promise<void>;
  onSuccess: (message: string) => void;
  onAuthError: () => void;
  onForbiddenError: () => void;
}

export function AdminModifiersTab({
  token,
  menuData,
  onRefresh,
  onSuccess,
  onAuthError,
  onForbiddenError,
}: AdminModifiersTabProps) {
  const [groupModal, setGroupModal] = useState<GroupModalTarget>(null);
  const [optionModal, setOptionModal] = useState<OptionModalTarget>(null);
  const [deleteTarget, setDeleteTarget] = useState<ModifierDeleteTarget>(null);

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
          onClick={() => setGroupModal({ mode: "create" })}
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
                    onClick={() => setOptionModal({ mode: "create", groupId: group.id })}
                    className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    + Thêm tùy chọn
                  </button>
                  <button
                    type="button"
                    onClick={() => setGroupModal({ mode: "edit", groupId: group.id })}
                    className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                  >
                    Sửa nhóm
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget({ kind: "group", groupId: group.id })}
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
                          onClick={() => setOptionModal({ mode: "edit", optionId: option.id })}
                          className="rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                        >
                          Sửa
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ kind: "option", optionId: option.id })}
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

      <AdminModifierGroupModal
        target={groupModal}
        token={token}
        modifierGroups={menuData.modifierGroups}
        onClose={() => setGroupModal(null)}
        onRefresh={onRefresh}
        onSuccess={onSuccess}
        onAuthError={onAuthError}
        onForbiddenError={onForbiddenError}
      />

      <AdminModifierOptionModal
        target={optionModal}
        token={token}
        modifierGroups={menuData.modifierGroups}
        onClose={() => setOptionModal(null)}
        onRefresh={onRefresh}
        onSuccess={onSuccess}
        onAuthError={onAuthError}
        onForbiddenError={onForbiddenError}
      />

      <AdminModifierDeleteModal
        target={deleteTarget}
        token={token}
        modifierGroups={menuData.modifierGroups}
        onClose={() => setDeleteTarget(null)}
        onRefresh={onRefresh}
        onSuccess={onSuccess}
        onAuthError={onAuthError}
        onForbiddenError={onForbiddenError}
      />
    </div>
  );
}
