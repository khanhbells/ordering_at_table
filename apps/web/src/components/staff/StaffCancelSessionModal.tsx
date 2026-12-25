import { CANCEL_REASON_MAX_LENGTH, type StaffTableStatusCard } from "@ordering-at-table/shared";
import { useEffect, useMemo, useState } from "react";
import { StaffApiClientError, cancelStaffSession } from "../../lib/staffApi.js";
import {
  QUICK_SESSION_CANCEL_CHIPS,
  appendQuickCancelReason,
  findStaffTableBySessionId,
} from "../../lib/staffView.js";
import { ModalDialog } from "../ModalDialog.js";

interface StaffCancelSessionModalProps {
  sessionId: string | null;
  tables: readonly StaffTableStatusCard[];
  token: string | null;
  onClose: () => void;
  onUnauthorized: () => void;
  onSuccess: (notice: string) => Promise<void>;
  onRefreshBoard: () => void;
}

export function StaffCancelSessionModal({
  sessionId,
  tables,
  token,
  onClose,
  onUnauthorized,
  onSuccess,
  onRefreshBoard,
}: StaffCancelSessionModalProps) {
  const [reason, setReason] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const sourceTable = useMemo(
    () => findStaffTableBySessionId(tables, sessionId),
    [tables, sessionId],
  );

  useEffect(() => {
    if (sessionId) {
      setReason("");
      setErrorMessage(null);
    }
  }, [sessionId]);

  const handleClose = () => {
    if (submitting) {
      return;
    }
    onClose();
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) {
      onUnauthorized();
      return;
    }
    if (!sessionId || !sourceTable) {
      setErrorMessage("Phiên bàn vừa đóng hoặc không còn hoạt động.");
      return;
    }
    const trimmedReason = reason.trim();
    if (trimmedReason.length === 0) {
      setErrorMessage("Vui lòng nhập lý do hủy phiên bàn.");
      return;
    }
    if (trimmedReason.length > CANCEL_REASON_MAX_LENGTH) {
      setErrorMessage(`Lý do tối đa ${CANCEL_REASON_MAX_LENGTH} ký tự.`);
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    try {
      const result = await cancelStaffSession(token, sessionId, {
        cancelReason: trimmedReason,
      });
      onClose();
      await onSuccess(
        `Đã hủy phiên ${result.session.sessionCode} (${sourceTable.name}) và giải phóng bàn.`,
      );
    } catch (error) {
      if (error instanceof StaffApiClientError) {
        if (error.status === 401) {
          onClose();
          onUnauthorized();
          return;
        }
        setErrorMessage(error.message);
        onRefreshBoard();
      } else {
        setErrorMessage("Không thể hủy phiên bàn. Vui lòng thử lại.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalDialog
      open={sessionId !== null}
      onClose={handleClose}
      ariaLabelledBy="staff-cancel-session-modal-title"
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <h2 id="staff-cancel-session-modal-title" className="text-lg font-bold text-stone-900">
            {sourceTable
              ? `Hủy phiên ${sourceTable.name} (${sourceTable.activeSession?.sessionCode ?? ""})`
              : "Hủy phiên bàn"}
          </h2>
          <button
            type="button"
            disabled={submitting}
            onClick={handleClose}
            className="rounded-lg px-2 py-1 text-xs font-semibold text-stone-500 hover:bg-stone-100"
          >
            Đóng
          </button>
        </div>

        {!sourceTable ? (
          <div className="space-y-3">
            <div
              role="alert"
              className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
            >
              Phiên bàn vừa đóng hoặc không còn hoạt động.
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="rounded-xl bg-stone-900 px-4 py-2 text-xs font-semibold text-white"
            >
              Đóng
            </button>
          </div>
        ) : (
          <form className="flex flex-col gap-3" onSubmit={(event) => void handleSubmit(event)}>
            <p className="text-xs text-stone-600">
              Chỉ hủy được phiên chưa có món nào đã phục vụ (SERVED). Toàn bộ đơn/món chưa hủy và
              yêu cầu phục vụ đang mở sẽ được đóng sạch sẽ.
            </p>

            {errorMessage ? (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
              >
                {errorMessage}
              </div>
            ) : null}

            <div className="flex flex-wrap gap-1.5">
              {QUICK_SESSION_CANCEL_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setReason((prev) => appendQuickCancelReason(prev, chip))}
                  className="rounded-full border border-stone-200 bg-stone-50 px-3 py-1 text-xs font-medium text-stone-700 hover:border-rose-300 hover:bg-rose-50"
                >
                  + {chip}
                </button>
              ))}
            </div>

            <label className="flex flex-col gap-1 text-xs font-medium text-stone-700">
              Lý do hủy phiên bắt buộc
              <textarea
                rows={3}
                maxLength={CANCEL_REASON_MAX_LENGTH}
                value={reason}
                onChange={(event) => {
                  setErrorMessage(null);
                  setReason(event.target.value);
                }}
                placeholder="Nhập lý do hủy phiên bàn..."
                className="rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 outline-none focus:border-rose-600"
              />
              <span className="text-right text-xs text-stone-400">
                {reason.length}/{CANCEL_REASON_MAX_LENGTH}
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={handleClose}
                className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
              >
                Bỏ qua
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {submitting ? "Đang hủy..." : "Xác nhận hủy phiên"}
              </button>
            </div>
          </form>
        )}
      </div>
    </ModalDialog>
  );
}
