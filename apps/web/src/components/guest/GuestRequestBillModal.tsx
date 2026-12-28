import {
  CALL_STAFF_NOTE_MAX_LENGTH,
  type GuestGeoPoint,
  type GuestGeofenceResult,
  type GuestServiceRequestInfo,
  type GuestTableSessionInfo,
  type PaymentMethod,
  type VietQrConfig,
} from "@ordering-at-table/shared";
import { useEffect, useRef, useState } from "react";
import { ApiClientError, requestGuestBill } from "../../lib/api.js";
import { formatVnd } from "../../lib/currency.js";
import { getBrowserCoordinates } from "../../lib/geolocation.js";
import { appendQuickStaffNote, formatGuestApiErrorMessage } from "../../lib/guestView.js";
import { ModalDialog } from "../ModalDialog.js";
import { VietQrCard } from "../VietQrCard.js";

const QUICK_BILL_NOTES = [
  "Thanh toán chuyển khoản VietQR",
  "Thanh toán tiền mặt tại bàn",
  "Xuất hóa đơn công ty",
] as const;

function buildBillPayload(
  preferredMethod: PaymentMethod,
  note: string,
  pinInput: string,
  coords: GuestGeoPoint | null,
) {
  return {
    preferredMethod,
    ...(note.trim() ? { note: note.trim() } : {}),
    ...(coords
      ? {
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracyMeters: coords.accuracyMeters ?? null,
        }
      : {}),
    ...(pinInput.trim() ? { sessionPin: pinInput.trim() } : {}),
  };
}

interface GuestRequestBillModalProps {
  open: boolean;
  tableName: string;
  session: GuestTableSessionInfo | null;
  vietqr: VietQrConfig | null;
  totalAmount: number;
  pinInput: string;
  onClose: () => void;
  onClearFeedback: () => void;
  onSessionClosed: (message: string) => void;
  onSubmitted: (result: {
    session: GuestTableSessionInfo;
    request: GuestServiceRequestInfo;
    geofence: GuestGeofenceResult;
    alreadyOpen: boolean;
  }) => void;
}

export function GuestRequestBillModal({
  open,
  tableName,
  session,
  vietqr,
  totalAmount,
  pinInput,
  onClose,
  onClearFeedback,
  onSessionClosed,
  onSubmitted,
}: GuestRequestBillModalProps) {
  const [billMethod, setBillMethod] = useState<PaymentMethod>(vietqr ? "BANK_TRANSFER" : "CASH");
  const [billNote, setBillNote] = useState("");
  const [billError, setBillError] = useState<string | null>(null);
  const [requestingBill, setRequestingBill] = useState(false);

  const hasVietQr = vietqr !== null;
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const opening = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (opening) {
      setBillError(null);
      setBillMethod(hasVietQr ? "BANK_TRANSFER" : "CASH");
    }
  }, [hasVietQr, open]);

  const handleClose = () => {
    if (!requestingBill) {
      setBillError(null);
      onClose();
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!session) {
      setBillError(null);
      onClose();
      onSessionClosed("Phiên bàn hiện không còn hoạt động. Vui lòng mở lại phiên bàn.");
      return;
    }

    if (billNote.length > CALL_STAFF_NOTE_MAX_LENGTH) {
      setBillError(`Ghi chú không được vượt quá ${CALL_STAFF_NOTE_MAX_LENGTH} ký tự.`);
      return;
    }

    setRequestingBill(true);
    setBillError(null);
    onClearFeedback();

    try {
      const coords = await getBrowserCoordinates(3500);
      const response = await requestGuestBill(
        session.id,
        buildBillPayload(billMethod, billNote, pinInput, coords),
      );
      setBillNote("");
      setBillError(null);
      onClose();
      onSubmitted(response);
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.code === "SESSION_CLOSED" || error.code === "SESSION_NOT_FOUND") {
          setBillError(null);
          onClose();
          onSessionClosed(error.message);
        } else {
          setBillError(formatGuestApiErrorMessage(error));
        }
      } else {
        setBillError("Không thể gửi yêu cầu thanh toán. Vui lòng thử lại.");
      }
    } finally {
      setRequestingBill(false);
    }
  };

  return (
    <ModalDialog open={open} onClose={handleClose} ariaLabelledBy="request-bill-title">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="request-bill-title" className="text-lg font-bold text-stone-900">
            Gọi thanh toán
          </h2>
          <p className="mt-0.5 text-xs text-stone-500">
            {tableName} · Tổng dự kiến:{" "}
            <span className="font-bold text-amber-700">{formatVnd(totalAmount)}</span>
          </p>
        </div>
        <button
          type="button"
          disabled={requestingBill}
          onClick={handleClose}
          aria-label="Đóng hộp thoại thanh toán"
          className="rounded-lg border border-stone-200 px-2.5 py-1 text-sm text-stone-600 hover:bg-stone-100 disabled:opacity-50"
        >
          ✕
        </button>
      </div>

      <form className="mt-4 space-y-4" onSubmit={(event) => void handleSubmit(event)}>
        <div>
          <p className="mb-2 text-xs font-semibold text-stone-700">
            Chọn hình thức thanh toán dự kiến
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setBillError(null);
                setBillMethod("BANK_TRANSFER");
              }}
              className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                billMethod === "BANK_TRANSFER"
                  ? "border-sky-600 bg-sky-50 text-sky-900"
                  : "border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
              }`}
            >
              Chuyển khoản VietQR
            </button>
            <button
              type="button"
              onClick={() => {
                setBillError(null);
                setBillMethod("CASH");
              }}
              className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                billMethod === "CASH"
                  ? "border-amber-600 bg-amber-50 text-amber-900"
                  : "border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
              }`}
            >
              Tiền mặt
            </button>
          </div>
        </div>

        {billMethod === "BANK_TRANSFER" && session && (
          <VietQrCard vietqr={vietqr} amount={totalAmount} addInfo={session.sessionCode} />
        )}

        <div className="flex flex-wrap gap-2">
          {QUICK_BILL_NOTES.map((suggestion) => {
            const wouldExceed =
              appendQuickStaffNote(billNote, suggestion) === billNote && billNote.trim().length > 0;
            return (
              <button
                key={suggestion}
                type="button"
                disabled={wouldExceed}
                onClick={() => {
                  setBillError(null);
                  setBillNote((prev) => appendQuickStaffNote(prev, suggestion));
                }}
                className="rounded-full border border-stone-200 bg-stone-50 px-3 py-1 text-xs text-stone-700 hover:border-sky-300 hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-45"
              >
                + {suggestion}
              </button>
            );
          })}
        </div>

        <div>
          <label
            htmlFor="request-bill-note"
            className="mb-1.5 block text-xs font-medium text-stone-700"
          >
            Ghi chú thanh toán (tùy chọn)
          </label>
          <textarea
            id="request-bill-note"
            rows={2}
            maxLength={CALL_STAFF_NOTE_MAX_LENGTH}
            value={billNote}
            onChange={(event) => {
              setBillError(null);
              setBillNote(event.target.value);
            }}
            placeholder="Ví dụ: Mang máy POS / xuất hóa đơn VAT..."
            className="w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm outline-none focus:border-sky-600"
          />
          <p className="mt-1 text-right text-[11px] text-stone-400">
            {billNote.length}/{CALL_STAFF_NOTE_MAX_LENGTH}
          </p>
        </div>

        {billError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-900"
          >
            {billError}
          </div>
        )}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={requestingBill}
            onClick={handleClose}
            className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
          >
            Đóng
          </button>
          <button
            type="submit"
            disabled={requestingBill || billNote.length > CALL_STAFF_NOTE_MAX_LENGTH}
            className="rounded-xl bg-sky-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-60"
          >
            {requestingBill ? "Đang gửi..." : "Gửi yêu cầu thanh toán"}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
