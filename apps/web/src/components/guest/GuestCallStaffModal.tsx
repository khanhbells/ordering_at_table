import {
  CALL_STAFF_NOTE_MAX_LENGTH,
  type GuestGeoPoint,
  type GuestGeofenceResult,
  type GuestServiceRequestInfo,
  type GuestTableSessionInfo,
} from "@ordering-at-table/shared";
import { useEffect, useState } from "react";
import { ApiClientError, requestCallStaff } from "../../lib/api.js";
import { getBrowserCoordinates } from "../../lib/geolocation.js";
import { appendQuickStaffNote, formatGuestApiErrorMessage } from "../../lib/guestView.js";
import { ModalDialog } from "../ModalDialog.js";

const QUICK_STAFF_NOTES = [
  "Xin thêm khăn giấy",
  "Xin thêm bát / đũa",
  "Cần hỗ trợ gọi món",
  "Xin thêm đá / nước lọc",
] as const;

function buildCallStaffPayload(note: string, pinInput: string, coords: GuestGeoPoint | null) {
  return {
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

interface GuestCallStaffModalProps {
  open: boolean;
  tableName: string;
  session: GuestTableSessionInfo | null;
  pinInput: string;
  onClose: () => void;
  onClearFeedback: () => void;
  onSessionClosed: (message: string) => void;
  onSubmitted: (result: {
    request: GuestServiceRequestInfo;
    geofence: GuestGeofenceResult;
    alreadyOpen: boolean;
  }) => void;
}

export function GuestCallStaffModal({
  open,
  tableName,
  session,
  pinInput,
  onClose,
  onClearFeedback,
  onSessionClosed,
  onSubmitted,
}: GuestCallStaffModalProps) {
  const [callNote, setCallNote] = useState("");
  const [callError, setCallError] = useState<string | null>(null);
  const [callingStaff, setCallingStaff] = useState(false);

  useEffect(() => {
    if (open) {
      setCallError(null);
    }
  }, [open]);

  const handleClose = () => {
    if (!callingStaff) {
      setCallError(null);
      onClose();
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!session) {
      setCallError(null);
      onClose();
      onSessionClosed("Phiên bàn hiện không còn hoạt động. Vui lòng mở lại phiên bàn.");
      return;
    }

    if (callNote.length > CALL_STAFF_NOTE_MAX_LENGTH) {
      setCallError(`Ghi chú không được vượt quá ${CALL_STAFF_NOTE_MAX_LENGTH} ký tự.`);
      return;
    }

    setCallingStaff(true);
    setCallError(null);
    onClearFeedback();

    try {
      const coords = await getBrowserCoordinates(3500);
      const response = await requestCallStaff(
        session.id,
        buildCallStaffPayload(callNote, pinInput, coords),
      );
      setCallNote("");
      setCallError(null);
      onClose();
      onSubmitted(response);
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.code === "SESSION_CLOSED" || error.code === "SESSION_NOT_FOUND") {
          setCallError(null);
          onClose();
          onSessionClosed(error.message);
        } else {
          setCallError(formatGuestApiErrorMessage(error));
        }
      } else {
        setCallError("Không thể gửi yêu cầu gọi nhân viên. Vui lòng thử lại.");
      }
    } finally {
      setCallingStaff(false);
    }
  };

  return (
    <ModalDialog open={open} onClose={handleClose} ariaLabelledBy="call-staff-title">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="call-staff-title" className="text-lg font-bold text-stone-900">
            Gọi nhân viên phục vụ
          </h2>
          <p className="mt-0.5 text-xs text-stone-500">
            {tableName} · Nhập ghi chú nếu bạn cần chuẩn bị sẵn đồ
          </p>
        </div>
        <button
          type="button"
          disabled={callingStaff}
          onClick={handleClose}
          aria-label="Đóng hộp thoại gọi nhân viên"
          className="rounded-lg border border-stone-200 px-2.5 py-1 text-sm text-stone-600 hover:bg-stone-100 disabled:opacity-50"
        >
          ✕
        </button>
      </div>

      <form className="mt-4 space-y-4" onSubmit={(event) => void handleSubmit(event)}>
        <div className="flex flex-wrap gap-2">
          {QUICK_STAFF_NOTES.map((suggestion) => {
            const wouldExceed =
              appendQuickStaffNote(callNote, suggestion) === callNote && callNote.trim().length > 0;
            return (
              <button
                key={suggestion}
                type="button"
                disabled={wouldExceed}
                onClick={() => {
                  setCallError(null);
                  setCallNote((prev) => appendQuickStaffNote(prev, suggestion));
                }}
                className="rounded-full border border-stone-200 bg-stone-50 px-3 py-1 text-xs text-stone-700 hover:border-amber-300 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-45"
              >
                + {suggestion}
              </button>
            );
          })}
        </div>

        <div>
          <label
            htmlFor="call-staff-note"
            className="mb-1.5 block text-xs font-medium text-stone-700"
          >
            Ghi chú tùy chọn
          </label>
          <textarea
            id="call-staff-note"
            rows={3}
            maxLength={CALL_STAFF_NOTE_MAX_LENGTH}
            value={callNote}
            onChange={(event) => {
              setCallError(null);
              setCallNote(event.target.value);
            }}
            placeholder="Ví dụ: Xin thêm 2 đôi đũa và khăn giấy..."
            className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-amber-600"
          />
          <p className="mt-1 text-right text-[11px] text-stone-400">
            {callNote.length}/{CALL_STAFF_NOTE_MAX_LENGTH}
          </p>
        </div>

        {callError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-900"
          >
            {callError}
          </div>
        )}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={callingStaff}
            onClick={handleClose}
            className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={callingStaff || callNote.length > CALL_STAFF_NOTE_MAX_LENGTH}
            className="rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
          >
            {callingStaff ? "Đang gửi..." : "Xác nhận gọi nhân viên"}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
