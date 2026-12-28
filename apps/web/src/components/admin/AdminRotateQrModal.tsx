import type { AdminTableInfo } from "@ordering-at-table/shared";
import { useEffect, useMemo, useState } from "react";
import { AdminApiClientError, rotateAdminTableQr } from "../../lib/adminApi.js";
import { findTableById } from "../../lib/adminView.js";
import { ModalDialog } from "../ModalDialog.js";

interface AdminRotateQrModalProps {
  tableId: string | null;
  token: string;
  tables: AdminTableInfo[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onSuccess: (message: string) => void;
  onAuthError: () => void;
  onForbiddenError: () => void;
}

export function AdminRotateQrModal({
  tableId,
  token,
  tables,
  onClose,
  onRefresh,
  onSuccess,
  onAuthError,
  onForbiddenError,
}: AdminRotateQrModalProps) {
  const [rotateError, setRotateError] = useState<string | null>(null);
  const [rotateSubmitting, setRotateSubmitting] = useState(false);

  const rotatingTable = useMemo(() => findTableById(tables, tableId), [tableId, tables]);

  useEffect(() => {
    if (tableId) {
      setRotateError(null);
    }
  }, [tableId]);

  async function handleConfirmRotateQr() {
    if (!tableId) {
      return;
    }
    setRotateError(null);
    setRotateSubmitting(true);
    try {
      const result = await rotateAdminTableQr(token, tableId);
      await onRefresh();
      onClose();
      onSuccess(`Đã đổi mã QR mới cho ${result.table.name} (${result.table.code}).`);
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
        setRotateError(error.message);
      } else {
        setRotateError("Không thể kết nối máy chủ. Vui lòng thử lại.");
      }
    } finally {
      setRotateSubmitting(false);
    }
  }

  return (
    <ModalDialog open={tableId !== null} onClose={onClose} ariaLabelledBy="admin-rotate-qr-title">
      <div className="space-y-4">
        <h3 id="admin-rotate-qr-title" className="text-base font-bold text-stone-900">
          Xác nhận đổi mã QR bàn
          {rotatingTable ? ` ${rotatingTable.name} (${rotatingTable.code})` : ""}
        </h3>

        {rotateError ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
          >
            {rotateError}
          </div>
        ) : null}

        <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
          <p>
            Mã QR đã in trước đây sẽ ngừng cho phép mở phiên mới; khách đang có phiên mở tại bàn vẫn
            tiếp tục dùng bình thường.
          </p>
          {rotatingTable ? (
            <p className="text-stone-700">
              Mã hiện tại: <code className="font-mono">{rotatingTable.qrToken}</code>
            </p>
          ) : null}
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
            type="button"
            disabled={rotateSubmitting}
            onClick={() => void handleConfirmRotateQr()}
            className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
          >
            {rotateSubmitting ? "Đang đổi mã..." : "Đổi mã QR mới"}
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
