import type { StaffTableStatusCard } from "@ordering-at-table/shared";
import { useEffect, useMemo, useState } from "react";
import { StaffApiClientError, transferStaffSessionTable } from "../../lib/staffApi.js";
import { findStaffTableBySessionId, getTransferTargetTables } from "../../lib/staffView.js";
import { ModalDialog } from "../ModalDialog.js";

interface StaffTransferTableModalProps {
  sessionId: string | null;
  tables: readonly StaffTableStatusCard[];
  token: string | null;
  onClose: () => void;
  onUnauthorized: () => void;
  onSuccess: (notice: string) => Promise<void>;
  onRefreshBoard: () => void;
}

export function StaffTransferTableModal({
  sessionId,
  tables,
  token,
  onClose,
  onUnauthorized,
  onSuccess,
  onRefreshBoard,
}: StaffTransferTableModalProps) {
  const [selectedTargetTableId, setSelectedTargetTableId] = useState("");
  const [transferError, setTransferError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Look up freshest source table & available target tables from polled board state (G2)
  const sourceTable = useMemo(
    () => findStaffTableBySessionId(tables, sessionId),
    [tables, sessionId],
  );

  const targetTables = useMemo(
    () => (sourceTable ? getTransferTargetTables(tables, sourceTable.id) : []),
    [tables, sourceTable],
  );

  // Derive effective target table ID so it stays valid even if another table becomes occupied during poll
  const effectiveTargetTableId = useMemo(() => {
    if (
      selectedTargetTableId &&
      targetTables.some((candidate) => candidate.id === selectedTargetTableId)
    ) {
      return selectedTargetTableId;
    }
    return targetTables[0]?.id ?? "";
  }, [selectedTargetTableId, targetTables]);

  useEffect(() => {
    if (sessionId) {
      setSelectedTargetTableId("");
      setTransferError(null);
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
      setTransferError("Phiên bàn vừa đóng hoặc không còn hoạt động.");
      return;
    }
    if (!effectiveTargetTableId) {
      setTransferError("Vui lòng chọn bàn đích còn trống.");
      return;
    }

    setSubmitting(true);
    setTransferError(null);
    try {
      const result = await transferStaffSessionTable(token, sessionId, {
        targetTableId: effectiveTargetTableId,
      });
      onClose();
      await onSuccess(
        `Đã chuyển phiên ${result.session.sessionCode} từ ${sourceTable.name} sang ${result.toTable.name}.`,
      );
    } catch (error) {
      if (error instanceof StaffApiClientError) {
        if (error.status === 401) {
          onClose();
          onUnauthorized();
          return;
        }
        setTransferError(error.message);
        onRefreshBoard();
      } else {
        setTransferError("Không thể chuyển bàn. Vui lòng thử lại.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalDialog
      open={sessionId !== null}
      onClose={handleClose}
      ariaLabelledBy="staff-transfer-modal-title"
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <h2 id="staff-transfer-modal-title" className="text-lg font-bold text-stone-900">
            {sourceTable
              ? `Chuyển bàn từ ${sourceTable.name} (${sourceTable.activeSession?.sessionCode ?? ""})`
              : "Chuyển bàn"}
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
            {transferError ? (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
              >
                {transferError}
              </div>
            ) : null}

            {targetTables.length === 0 ? (
              <p className="rounded-xl bg-stone-50 p-3 text-xs text-stone-600">
                Hiện không còn bàn trống nào khả dụng để chuyển.
              </p>
            ) : (
              <label className="flex flex-col gap-1 text-xs font-medium text-stone-700">
                Chọn bàn trống đích
                <select
                  value={effectiveTargetTableId}
                  onChange={(event) => {
                    setTransferError(null);
                    setSelectedTargetTableId(event.target.value);
                  }}
                  className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-sky-600"
                >
                  {targetTables.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.name} ({candidate.code})
                      {candidate.areaName ? ` · ${candidate.areaName}` : ""} · {candidate.capacity}{" "}
                      chỗ
                    </option>
                  ))}
                </select>
              </label>
            )}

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
                disabled={submitting || targetTables.length === 0 || !effectiveTargetTableId}
                className="rounded-xl bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
              >
                {submitting ? "Đang chuyển..." : "Xác nhận chuyển bàn"}
              </button>
            </div>
          </form>
        )}
      </div>
    </ModalDialog>
  );
}
