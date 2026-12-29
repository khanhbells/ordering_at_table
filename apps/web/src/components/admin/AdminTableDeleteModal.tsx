/**
 * Admin Area & Table Hard-Delete Confirmation Modal (`SPEC-010`).
 *
 * Responsibility:
 * - Confirms permanent deletion of either a seating area (`areas`) or a table (`tables`)
 *   inside the shared `ModalDialog`, showing active-session blockers, area detachment warnings,
 *   and a 1-click "Ẩn bàn thay thế" fallback when a table has historical sessions.
 *
 * Flow:
 * - `AdminTablesTab` sets `target` (ID only) -> modal derives fresh area/table + counts via `useMemo` (`G2`)
 *   -> user clicks Confirm -> `deleteAdminArea` / `deleteAdminTable`
 *   -> on `409 TABLE_HAS_SESSION_HISTORY` for an active table, exposes "Ẩn bàn thay thế" (`PATCH { isActive: false }`)
 *   -> on success, resets area filter if needed -> `onRefresh()` -> `onClose()` -> `onSuccess()`.
 *
 * Key Invariants / Edge Cases:
 * - Always resolves area/table by ID from latest `areas`/`tables` props (`G2`) so active-session
 *   changes during polling immediately reflect in the modal.
 * - Errors (`409 AREA_HAS_ACTIVE_SESSION`, `409 TABLE_HAS_ACTIVE_SESSION`,
 *   `409 TABLE_HAS_SESSION_HISTORY`, network errors) render inside the modal `role="alert"` (`G1`).
 * - Both `deleteSubmitting` and `hideSubmitting` disable conflicting action buttons to prevent
 *   parallel mutations on the same table.
 */

import type { AdminApiErrorCode, AdminAreaInfo, AdminTableInfo } from "@ordering-at-table/shared";
import { useEffect, useMemo, useState } from "react";
import {
  AdminApiClientError,
  deleteAdminArea,
  deleteAdminTable,
  updateAdminTable,
} from "../../lib/adminApi.js";
import {
  type AreaTableCounts,
  countTablesInArea,
  findAreaById,
  findTableById,
} from "../../lib/adminView.js";
import { ModalDialog } from "../ModalDialog.js";

export type TableDeleteTarget =
  | { kind: "area"; areaId: string }
  | { kind: "table"; tableId: string }
  | null;

interface AdminTableDeleteModalProps {
  target: TableDeleteTarget;
  areas: AdminAreaInfo[];
  tables: AdminTableInfo[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onDeletedArea?: (areaId: string) => void;
  onSuccess: (message: string) => void;
  onAuthError: () => void;
  onForbiddenError: () => void;
}

/**
 * Renders the area deletion preview: blocks when active sessions exist, or warns when
 * idle tables will be detached to "Khu vực chung".
 */
function AreaDeletePreview({
  area,
  counts,
}: {
  area: AdminAreaInfo;
  counts: AreaTableCounts;
}) {
  if (counts.activeSessionCount > 0) {
    return (
      <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
        <p>
          Khu vực <strong>{area.name}</strong> hiện có <strong>{counts.total}</strong> bàn, trong đó{" "}
          <strong>{counts.activeSessionCount}</strong> bàn đang có phiên khách mở.
        </p>
        <p className="font-medium">
          Không thể xóa khu vực khi vẫn còn bàn đang phục vụ hoặc chờ thanh toán. Hãy đóng hoặc
          chuyển các phiên bàn trước.
        </p>
      </div>
    );
  }

  if (counts.total > 0) {
    return (
      <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
        <p>
          Bạn sắp xóa vĩnh viễn khu vực <strong>{area.name}</strong>.
        </p>
        <p className="font-medium">
          {counts.total} bàn thuộc khu vực này sẽ tự động chuyển về{" "}
          <strong>Khu vực chung (chưa gán)</strong>.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-xs text-stone-700">
      <p>
        Bạn sắp xóa vĩnh viễn khu vực <strong>{area.name}</strong> (hiện có 0 bàn).
      </p>
      <p>Thao tác này không thể hoàn tác.</p>
    </div>
  );
}

/**
 * Renders the table deletion preview: blocks when an active session is open, or explains
 * QR revocation and historical-session restriction for idle tables.
 */
function TableDeletePreview({ table }: { table: AdminTableInfo }) {
  if (table.activeSession) {
    return (
      <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
        <p>
          Bàn <strong>{table.name}</strong> ({table.code}) hiện đang có phiên khách mở (
          <strong>{table.activeSession.sessionCode}</strong>).
        </p>
        <p className="font-medium">
          Không thể xóa bàn khi đang phục vụ hoặc chờ thanh toán. Hãy thanh toán hoặc chuyển bàn
          trước.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
      <p>
        Bạn sắp xóa vĩnh viễn bàn <strong>{table.name}</strong> ({table.code}) ·{" "}
        <strong>{table.areaName ?? "Khu vực chung"}</strong>.
      </p>
      <p>
        Chỉ xóa vĩnh viễn được bàn chưa từng có lịch sử phiên/hóa đơn. Mã QR đã in của bàn này sẽ
        ngừng hoạt động ngay lập tức.
      </p>
      <p className="text-stone-700">
        Nếu bàn đã từng phục vụ khách, hệ thống sẽ từ chối xóa — bạn hãy dùng{" "}
        <strong>&ldquo;Ẩn bàn&rdquo;</strong> để bảo toàn lịch sử hóa đơn.
      </p>
    </div>
  );
}

/**
 * Renders the modal-internal error banner (`G1`) and optional 1-click "Ẩn bàn thay thế" button
 * when table deletion fails with `409 TABLE_HAS_SESSION_HISTORY` on an active table.
 */
function TableDeleteAlertBanner({
  errorMessage,
  canOfferSoftHideFallback,
  isBusy,
  hideSubmitting,
  onSoftHide,
}: {
  errorMessage: string;
  canOfferSoftHideFallback: boolean;
  isBusy: boolean;
  hideSubmitting: boolean;
  onSoftHide: () => void;
}) {
  return (
    <div
      role="alert"
      className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-800"
    >
      <p>{errorMessage}</p>
      {canOfferSoftHideFallback ? (
        <div className="pt-1">
          <button
            type="button"
            disabled={isBusy}
            onClick={onSoftHide}
            className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
          >
            {hideSubmitting ? "Đang ẩn bàn..." : "Ẩn bàn thay thế"}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Confirmation modal for permanently deleting an admin area or table.
 * Supports a 1-click "Ẩn bàn thay thế" fallback when deletion is rejected due to session history.
 */
export function AdminTableDeleteModal({
  target,
  areas,
  tables,
  onClose,
  onRefresh,
  onDeletedArea,
  onSuccess,
  onAuthError,
  onForbiddenError,
}: AdminTableDeleteModalProps) {
  // Modal-internal error banner state (G1) + error code to detect TABLE_HAS_SESSION_HISTORY fallback.
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteErrorCode, setDeleteErrorCode] = useState<AdminApiErrorCode | null>(null);
  // Independent busy flags for hard-delete vs quick soft-hide fallback.
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [hideSubmitting, setHideSubmitting] = useState(false);

  // Derived latest area and table counts by ID (G2).
  const targetArea = useMemo(
    () => (target?.kind === "area" ? findAreaById(areas, target.areaId) : null),
    [areas, target],
  );

  const areaTableCounts = useMemo(
    () =>
      target?.kind === "area"
        ? countTablesInArea(tables, target.areaId)
        : { total: 0, activeSessionCount: 0 },
    [tables, target],
  );

  // Derived latest table record by ID (G2).
  const targetTable = useMemo(
    () => (target?.kind === "table" ? findTableById(tables, target.tableId) : null),
    [tables, target],
  );

  // Reset inline error state whenever a new target opens the modal.
  useEffect(() => {
    if (target) {
      setDeleteError(null);
      setDeleteErrorCode(null);
    }
  }, [target]);

  const isAreaBlocked = target?.kind === "area" && areaTableCounts.activeSessionCount > 0;
  const isTableBlocked = target?.kind === "table" && targetTable?.activeSession !== null;
  const hasResolvedTarget =
    (target?.kind === "area" && targetArea !== null) ||
    (target?.kind === "table" && targetTable !== null);
  const isBusy = deleteSubmitting || hideSubmitting;

  // Show 1-click soft-hide button only when table hard-delete returned 409 TABLE_HAS_SESSION_HISTORY
  // and the table is still active.
  const canOfferSoftHideFallback =
    target?.kind === "table" &&
    targetTable !== null &&
    targetTable.isActive &&
    deleteErrorCode === "TABLE_HAS_SESSION_HISTORY";

  /**
   * Routes 401/403 errors to page-level auth handlers and displays all other API or network
   * errors inside the modal's `role="alert"` container (G1).
   * When `preserveHistoryCode` is true (during soft-hide fallback), preserves
   * `TABLE_HAS_SESSION_HISTORY` on network errors so the retry button stays visible.
   */
  function handleModalError(error: unknown, options?: { preserveHistoryCode?: boolean }): void {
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
      setDeleteErrorCode(error.code);
      return;
    }
    setDeleteError("Không thể kết nối máy chủ. Vui lòng thử lại.");
    if (!options?.preserveHistoryCode) {
      setDeleteErrorCode(null);
    }
  }

  /**
   * Refreshes tables data after a server-side DELETE or PATCH has already succeeded, then closes
   * the modal. Isolates `onRefresh()` failures so a post-mutation network error never leaves the
   * modal open inviting a duplicate DELETE (404).
   */
  async function finalizeAfterServerMutation(successMessage: string): Promise<void> {
    let refreshFailed = false;
    try {
      await onRefresh();
    } catch {
      refreshFailed = true;
    }
    onClose();
    onSuccess(
      refreshFailed
        ? `${successMessage} Không thể tự động tải lại danh sách — vui lòng tải lại trang.`
        : successMessage,
    );
  }

  /**
   * Executes the confirmed hard-delete API call for the selected area or table.
   */
  async function handleConfirmDelete() {
    if (!target || isAreaBlocked || isTableBlocked) {
      return;
    }

    // Step 1: Clear previous error and lock action buttons while request is in flight.
    setDeleteError(null);
    setDeleteErrorCode(null);
    setDeleteSubmitting(true);

    try {
      // Step 2: Execute entity-specific DELETE on the server.
      let successMessage: string;
      if (target.kind === "area") {
        const deletedName = targetArea?.name ?? "";
        await deleteAdminArea(target.areaId);
        onDeletedArea?.(target.areaId);
        successMessage = deletedName
          ? `Đã xóa vĩnh viễn khu vực "${deletedName}".`
          : "Đã xóa khu vực.";
      } else {
        const label = targetTable ? `${targetTable.name} (${targetTable.code})` : "";
        await deleteAdminTable(target.tableId);
        successMessage = label ? `Đã xóa vĩnh viễn bàn ${label}.` : "Đã xóa bàn.";
      }

      // Step 3: Refresh UI list in an isolated try/catch and close modal cleanly.
      await finalizeAfterServerMutation(successMessage);
    } catch (error) {
      // Step 4: Surface 409 conflicts (including TABLE_HAS_SESSION_HISTORY) inside modal (G1).
      handleModalError(error);
    } finally {
      setDeleteSubmitting(false);
    }
  }

  /**
   * 1-click fallback triggered from the modal when hard-deleting a table fails with
   * `409 TABLE_HAS_SESSION_HISTORY`: soft-hides the table (`isActive: false`) instead.
   */
  async function handleSoftHideFallback() {
    if (target?.kind !== "table" || !targetTable || !targetTable.isActive) {
      return;
    }

    // Step 1: Lock buttons and clear error text while preserving `deleteErrorCode` so a transient
    // network failure never hides the "Ẩn bàn thay thế" retry button.
    setDeleteError(null);
    setHideSubmitting(true);

    try {
      // Step 2: Soft-hide the table via PATCH so historical sessions/invoices remain intact.
      await updateAdminTable(targetTable.id, { isActive: false });
      setDeleteErrorCode(null);
      // Step 3: Refresh list in an isolated try/catch and close modal cleanly.
      await finalizeAfterServerMutation(
        `Đã ẩn bàn ${targetTable.name} (${targetTable.code}) thay vì xóa để bảo toàn lịch sử.`,
      );
    } catch (error) {
      // Step 4: Keep any auth/conflict/network error visible inside the modal while preserving
      // the TABLE_HAS_SESSION_HISTORY code on network errors so admin can retry soft-hide.
      handleModalError(error, { preserveHistoryCode: true });
    } finally {
      setHideSubmitting(false);
    }
  }

  return (
    <ModalDialog open={target !== null} onClose={onClose} ariaLabelledBy="admin-table-delete-title">
      <div className="space-y-4">
        {/* Section 1: Modal title tailored to area vs table deletion */}
        <h3 id="admin-table-delete-title" className="text-base font-bold text-stone-900">
          {target?.kind === "area" ? "Xác nhận xóa khu vực" : "Xác nhận xóa bàn"}
        </h3>

        {/* Section 2: Inline API/network error banner (G1) with optional 1-click soft-hide fallback */}
        {deleteError ? (
          <TableDeleteAlertBanner
            errorMessage={deleteError}
            canOfferSoftHideFallback={canOfferSoftHideFallback}
            isBusy={isBusy}
            hideSubmitting={hideSubmitting}
            onSoftHide={() => void handleSoftHideFallback()}
          />
        ) : null}

        {/* Section 3: Fresh derived entity preview and safety warnings (G2) */}
        {target !== null && !hasResolvedTarget ? (
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs text-stone-600">
            Bản ghi không còn tồn tại hoặc đã bị xóa.
          </div>
        ) : null}

        {target?.kind === "area" && targetArea ? (
          <AreaDeletePreview area={targetArea} counts={areaTableCounts} />
        ) : null}

        {target?.kind === "table" && targetTable ? (
          <TableDeletePreview table={targetTable} />
        ) : null}

        {/* Section 4: Cancel and Confirm action buttons */}
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-60"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={isBusy || isAreaBlocked || isTableBlocked || !hasResolvedTarget}
            onClick={() => void handleConfirmDelete()}
            className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {deleteSubmitting ? "Đang xóa..." : "Xác nhận xóa"}
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
