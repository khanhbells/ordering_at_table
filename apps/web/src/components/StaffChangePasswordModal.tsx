/**
 * Shared Staff/Admin Password Change & Logout-All-Devices Modal.
 *
 * Responsibility:
 * - Provides a single reusable account security dialog mounted on both `/staff` and `/admin`.
 * - Allows authenticated staff/admin users to rotate their password (`POST /api/staff/auth/change-password`),
 *   refreshing the current browser's `HttpOnly` cookie while revoking all other devices immediately.
 * - Provides a guarded 1-step confirmation flow for revoking all active devices
 *   (`POST /api/staff/auth/logout` with `{ allDevices: true }`).
 *
 * Flow:
 * - Open modal -> reset local inputs/alerts -> submit password form OR confirm "Đăng xuất mọi thiết bị"
 *   -> call `staffApi.ts` -> distinguish `401 INVALID_CREDENTIALS` (stay open + inline alert)
 *   vs `401 AUTH_REQUIRED` (close + redirect to `/staff/login`) vs `429` (show `retryAfterSeconds`).
 *
 * Key Invariants / Edge Cases:
 * - Uses `ModalDialog.tsx` and displays all errors in an inline `role="alert"` box (`G1`) so
 *   backdrop overlays never hide validation, wrong-password, rate-limit, or network errors.
 * - Passwords are NEVER trimmed (matching backend `staffChangePasswordBodySchema`).
 * - "Đăng xuất mọi thiết bị" redirects to `/staff/login` ONLY on `200` or `401 AUTH_REQUIRED`;
 *   network or `5xx` errors keep the modal open so the user knows revocation has NOT completed.
 */

import { STAFF_PASSWORD_MAX_LENGTH, STAFF_PASSWORD_MIN_LENGTH } from "@ordering-at-table/shared";
import { useEffect, useState } from "react";
import { StaffApiClientError, changeStaffPassword, staffLogout } from "../lib/staffApi.js";
import { ModalDialog } from "./ModalDialog.js";

export interface StaffChangePasswordModalProps {
  open: boolean;
  onClose: () => void;
  onPasswordChanged: (notice: string) => void;
  onAuthExpired: () => void;
}

/**
 * Pure client-side validation for the change-password form (preserves raw whitespace).
 * Returns a Vietnamese error message or `null` when valid.
 */
function validateChangePasswordForm(
  currentPassword: string,
  newPassword: string,
  confirmPassword: string,
): string | null {
  if (currentPassword.length === 0) {
    return "Vui lòng nhập mật khẩu hiện tại.";
  }
  if (
    newPassword.length < STAFF_PASSWORD_MIN_LENGTH ||
    newPassword.length > STAFF_PASSWORD_MAX_LENGTH
  ) {
    return `Mật khẩu mới phải từ ${STAFF_PASSWORD_MIN_LENGTH} đến ${STAFF_PASSWORD_MAX_LENGTH} ký tự.`;
  }
  if (newPassword === currentPassword) {
    return "Mật khẩu mới phải khác mật khẩu hiện tại.";
  }
  if (confirmPassword !== newPassword) {
    return "Xác nhận mật khẩu mới không khớp.";
  }
  return null;
}

/**
 * Formats an error thrown by `changeStaffPassword` for inline modal display.
 */
function formatPasswordChangeError(error: unknown): string {
  if (!(error instanceof StaffApiClientError)) {
    return "Không thể kết nối máy chủ. Vui lòng thử lại.";
  }
  if (error.status === 429 && error.retryAfterSeconds) {
    return `${error.message} Vui lòng thử lại sau ${error.retryAfterSeconds} giây.`;
  }
  return error.message;
}

/**
 * Renders the shared password-change and logout-all-devices modal dialog for `/staff` and `/admin`.
 */
export function StaffChangePasswordModal({
  open,
  onClose,
  onPasswordChanged,
  onAuthExpired,
}: StaffChangePasswordModalProps) {
  // Password form fields (never trimmed so leading/trailing spaces match server scrypt hashes).
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // Async submission and inline confirmation flags.
  const [submittingPassword, setSubmittingPassword] = useState(false);
  const [confirmingLogoutAll, setConfirmingLogoutAll] = useState(false);
  const [loggingOutAll, setLoggingOutAll] = useState(false);

  // Inline modal alert (G1: always rendered inside <dialog>, never behind the backdrop).
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Reset form inputs and confirmation state whenever the dialog opens cleanly.
  useEffect(() => {
    if (open) {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSubmittingPassword(false);
      setConfirmingLogoutAll(false);
      setLoggingOutAll(false);
      setErrorMessage(null);
    }
  }, [open]);

  const busy = submittingPassword || loggingOutAll;

  const handlePasswordSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    // Step 1: Validate password constraints locally (preserving exact whitespace).
    const validationError = validateChangePasswordForm(
      currentPassword,
      newPassword,
      confirmPassword,
    );
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    // Step 2: Submit password rotation; backend atomically bumps `token_version` & rotates cookie.
    setSubmittingPassword(true);
    setErrorMessage(null);
    try {
      await changeStaffPassword({
        currentPassword,
        newPassword,
      });

      // Step 3: Clear sensitive inputs, close modal, and notify parent page banner.
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      onClose();
      onPasswordChanged("Đổi mật khẩu thành công. Các thiết bị khác đã được đăng xuất.");
    } catch (error) {
      // Step 4: Distinguish wrong current password (stay open) from expired/revoked session (redirect).
      if (
        error instanceof StaffApiClientError &&
        error.status === 401 &&
        error.code === "AUTH_REQUIRED"
      ) {
        onClose();
        onAuthExpired();
        return;
      }
      setErrorMessage(formatPasswordChangeError(error));
    } finally {
      setSubmittingPassword(false);
    }
  };

  const handleConfirmLogoutAll = async () => {
    // Step 1: Invoke server-side global revocation (`token_version + 1`) and clear current cookie.
    setLoggingOutAll(true);
    setErrorMessage(null);
    try {
      await staffLogout({ allDevices: true });

      // Step 2: Revocation succeeded -> close modal and return to login screen.
      onClose();
      onAuthExpired();
    } catch (error) {
      // Step 3: Only redirect if session is already expired (`401 AUTH_REQUIRED`); keep modal open on network/5xx.
      if (
        error instanceof StaffApiClientError &&
        error.status === 401 &&
        error.code === "AUTH_REQUIRED"
      ) {
        onClose();
        onAuthExpired();
        return;
      }
      if (error instanceof StaffApiClientError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage("Không thể đăng xuất mọi thiết bị do lỗi kết nối. Vui lòng thử lại.");
      }
    } finally {
      setLoggingOutAll(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={busy ? () => {} : onClose}
      ariaLabelledBy="staff-change-password-title"
    >
      {/* Section 1: Modal Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="staff-change-password-title" className="text-lg font-bold text-stone-900">
            Bảo mật tài khoản
          </h2>
          <p className="mt-0.5 text-xs text-stone-500">
            Đổi mật khẩu sẽ giữ phiên trên thiết bị này và tự động đăng xuất mọi thiết bị khác.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          className="rounded-lg px-2 py-1 text-xs font-semibold text-stone-500 hover:bg-stone-100 disabled:opacity-50"
        >
          Đóng
        </button>
      </div>

      {/* Section 2: Inline Error Alert (G1) */}
      {errorMessage ? (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
        >
          {errorMessage}
        </div>
      ) : null}

      {/* Section 3: Change Password Form */}
      <form
        className="mt-4 flex flex-col gap-3.5"
        onSubmit={(event) => void handlePasswordSubmit(event)}
      >
        <label className="flex flex-col gap-1 text-xs font-semibold text-stone-700">
          Mật khẩu hiện tại
          <input
            type="password"
            autoComplete="current-password"
            required
            disabled={busy}
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            placeholder="Nhập mật khẩu hiện tại"
            className="rounded-xl border border-stone-300 px-3 py-2 text-sm font-normal text-stone-900 outline-none focus:border-amber-600 disabled:bg-stone-50"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs font-semibold text-stone-700">
          Mật khẩu mới (tối thiểu {STAFF_PASSWORD_MIN_LENGTH} ký tự)
          <input
            type="password"
            autoComplete="new-password"
            required
            disabled={busy}
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            placeholder="Nhập mật khẩu mới"
            className="rounded-xl border border-stone-300 px-3 py-2 text-sm font-normal text-stone-900 outline-none focus:border-amber-600 disabled:bg-stone-50"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs font-semibold text-stone-700">
          Xác nhận mật khẩu mới
          <input
            type="password"
            autoComplete="new-password"
            required
            disabled={busy}
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            placeholder="Nhập lại mật khẩu mới"
            className="rounded-xl border border-stone-300 px-3 py-2 text-sm font-normal text-stone-900 outline-none focus:border-amber-600 disabled:bg-stone-50"
          />
        </label>

        <div className="mt-1 flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-xl border border-stone-200 bg-white px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-60"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submittingPassword ? "Đang cập nhật..." : "Cập nhật mật khẩu"}
          </button>
        </div>
      </form>

      {/* Section 4: Logout All Devices (1-Step Confirmation) */}
      <div className="mt-5 border-t border-stone-200 pt-4">
        <h3 className="text-sm font-semibold text-stone-900">Thu hồi phiên trên mọi thiết bị</h3>
        <p className="mt-1 text-xs text-stone-500">
          Dùng khi mất thiết bị hoặc nghi ngờ lộ tài khoản. Toàn bộ tablet/trình duyệt đang đăng
          nhập tài khoản này sẽ bị đăng xuất ngay lập tức.
        </p>

        {!confirmingLogoutAll ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setErrorMessage(null);
              setConfirmingLogoutAll(true);
            }}
            className="mt-3 w-full rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-60"
          >
            Đăng xuất mọi thiết bị
          </button>
        ) : (
          <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50/70 p-3">
            <p className="text-xs font-medium text-rose-900">
              Bạn chắc chắn muốn đăng xuất tài khoản này khỏi tất cả thiết bị (bao gồm thiết bị hiện
              tại)?
            </p>
            <div className="mt-2.5 flex justify-end gap-2">
              <button
                type="button"
                disabled={loggingOutAll}
                onClick={() => setConfirmingLogoutAll(false)}
                className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-60"
              >
                Giữ lại
              </button>
              <button
                type="button"
                disabled={loggingOutAll}
                onClick={() => void handleConfirmLogoutAll()}
                className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loggingOutAll ? "Đang đăng xuất..." : "Xác nhận đăng xuất tất cả"}
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalDialog>
  );
}
