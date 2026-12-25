import {
  CANCEL_REASON_MAX_LENGTH,
  type StaffOrderInfo,
  getAllowedOrderActions,
  getAllowedOrderItemTargets,
} from "@ordering-at-table/shared";
import { useEffect, useMemo, useState } from "react";
import {
  StaffApiClientError,
  updateStaffOrderItemStatus,
  updateStaffOrderStatus,
} from "../../lib/staffApi.js";
import {
  QUICK_CANCEL_REASON_CHIPS,
  type StaffCancelModalTarget,
  appendQuickCancelReason,
  findStaffOrderById,
  findStaffOrderItemById,
  isStaffSessionActionable,
} from "../../lib/staffView.js";
import { ModalDialog } from "../ModalDialog.js";

interface StaffCancelOrderModalProps {
  target: StaffCancelModalTarget | null;
  orders: readonly StaffOrderInfo[];
  token: string | null;
  onClose: () => void;
  onUnauthorized: () => void;
  onSuccess: () => Promise<void>;
  onRefreshBoard: () => void;
}

export function StaffCancelOrderModal({
  target,
  orders,
  token,
  onClose,
  onUnauthorized,
  onSuccess,
  onRefreshBoard,
}: StaffCancelOrderModalProps) {
  const [cancelReason, setCancelReason] = useState("");
  const [modalError, setModalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Reset draft fields whenever a new modal target opens
  useEffect(() => {
    if (target) {
      setCancelReason("");
      setModalError(null);
    }
  }, [target]);

  // Look up latest order/item snapshot from polled orders by ID (G2)
  const modalContext = useMemo(() => {
    if (!target) {
      return null;
    }
    if (target.kind === "order") {
      const order = findStaffOrderById(orders, target.orderId);
      if (!order || !isStaffSessionActionable(order.sessionStatus)) {
        return { kind: "stale" as const };
      }
      const allowed = getAllowedOrderActions(
        order.status,
        order.items.map((item) => item.status),
      );
      if (!allowed.includes(target.mode)) {
        return { kind: "stale" as const };
      }
      return {
        kind: "order" as const,
        mode: target.mode,
        order,
      };
    }
    const match = findStaffOrderItemById(orders, target.itemId);
    if (!match || !isStaffSessionActionable(match.order.sessionStatus)) {
      return { kind: "stale" as const };
    }
    const allowedTargets = getAllowedOrderItemTargets(match.order.status, match.item.status);
    if (!allowedTargets.includes("CANCELLED")) {
      return { kind: "stale" as const };
    }
    return {
      kind: "item" as const,
      order: match.order,
      item: match.item,
    };
  }, [orders, target]);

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
    if (!target || !modalContext || modalContext.kind === "stale") {
      setModalError("Đơn hoặc món đã thay đổi trạng thái. Vui lòng đóng và tải lại.");
      return;
    }

    const trimmedReason = cancelReason.trim();
    if (trimmedReason.length === 0) {
      setModalError("Vui lòng nhập lý do hủy/từ chối.");
      return;
    }
    if (trimmedReason.length > CANCEL_REASON_MAX_LENGTH) {
      setModalError(`Lý do tối đa ${CANCEL_REASON_MAX_LENGTH} ký tự.`);
      return;
    }

    setSubmitting(true);
    setModalError(null);
    try {
      if (modalContext.kind === "order") {
        await updateStaffOrderStatus(token, modalContext.order.id, {
          action: modalContext.mode,
          cancelReason: trimmedReason,
          expectedStatus: modalContext.order.status,
        });
      } else {
        await updateStaffOrderItemStatus(token, modalContext.item.id, {
          status: "CANCELLED",
          cancelReason: trimmedReason,
          expectedStatus: modalContext.item.status,
        });
      }
      onClose();
      await onSuccess();
    } catch (error) {
      if (error instanceof StaffApiClientError) {
        if (error.status === 401) {
          onClose();
          onUnauthorized();
          return;
        }
        // Display error inline inside modal (G1)
        setModalError(error.message);
        onRefreshBoard();
      } else {
        setModalError("Không thể gửi yêu cầu. Vui lòng thử lại.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalDialog
      open={target !== null}
      onClose={handleClose}
      ariaLabelledBy="staff-cancel-modal-title"
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <h2 id="staff-cancel-modal-title" className="text-lg font-bold text-stone-900">
            {modalContext?.kind === "order"
              ? modalContext.mode === "REJECT"
                ? `Từ chối đợt #${modalContext.order.orderNumber} (${modalContext.order.tableName})`
                : `Hủy đợt #${modalContext.order.orderNumber} (${modalContext.order.tableName})`
              : modalContext?.kind === "item"
                ? `Hủy món: ${modalContext.item.itemNameSnapshot}`
                : "Xác nhận hủy"}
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

        {modalContext?.kind === "stale" ? (
          <div className="flex flex-col gap-3">
            <div
              role="alert"
              className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900"
            >
              Trạng thái đơn/món vừa được cập nhật và không thể thao tác hủy nữa.
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white"
            >
              Đóng
            </button>
          </div>
        ) : (
          <form className="flex flex-col gap-3" onSubmit={(event) => void handleSubmit(event)}>
            {modalError ? (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
              >
                {modalError}
              </div>
            ) : null}

            <div className="flex flex-wrap gap-1.5">
              {QUICK_CANCEL_REASON_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setCancelReason((prev) => appendQuickCancelReason(prev, chip))}
                  className="rounded-full border border-stone-200 bg-stone-50 px-3 py-1 text-xs font-medium text-stone-700 hover:border-amber-300 hover:bg-amber-50"
                >
                  + {chip}
                </button>
              ))}
            </div>

            <label className="flex flex-col gap-1 text-sm font-medium text-stone-700">
              Lý do bắt buộc
              <textarea
                rows={3}
                maxLength={CANCEL_REASON_MAX_LENGTH}
                value={cancelReason}
                onChange={(event) => setCancelReason(event.target.value)}
                placeholder="Nhập lý do từ chối hoặc hủy..."
                className="rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 outline-none focus:border-amber-600"
              />
              <span className="text-right text-xs text-stone-400">
                {cancelReason.length}/{CANCEL_REASON_MAX_LENGTH}
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={handleClose}
                className="rounded-xl border border-stone-200 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-100"
              >
                Bỏ qua
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {submitting ? "Đang xử lý..." : "Xác nhận"}
              </button>
            </div>
          </form>
        )}
      </div>
    </ModalDialog>
  );
}
