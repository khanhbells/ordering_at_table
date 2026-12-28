import {
  PAYMENT_REFERENCE_MAX_LENGTH,
  type PaymentMethod,
  type StaffSessionBillResponse,
  calculateBillBreakdown,
} from "@ordering-at-table/shared";
import { useEffect, useMemo, useState } from "react";
import { formatVnd } from "../../lib/currency.js";
import { formatRequestTime } from "../../lib/guestView.js";
import {
  StaffApiClientError,
  checkoutStaffSession,
  fetchStaffSessionBill,
} from "../../lib/staffApi.js";
import { parseDiscountInput } from "../../lib/staffView.js";
import { ModalDialog } from "../ModalDialog.js";
import { VietQrCard } from "../VietQrCard.js";
import {
  BillBreakdownCard,
  BillOrdersPreview,
  BillStatusWarning,
} from "./StaffBillSummaryParts.js";

export interface CheckoutModalRequest {
  sessionId: string;
  preferredMethod: PaymentMethod;
}

interface StaffCheckoutBillModalProps {
  request: CheckoutModalRequest | null;
  token: string | null;
  onClose: () => void;
  onUnauthorized: () => void;
  onSuccess: (notice: string) => Promise<void>;
  onRefreshBoard: () => void;
}

function validateCheckoutSubmission(params: {
  billData: StaffSessionBillResponse | null;
  sessionId: string | null;
  discountParse: ReturnType<typeof parseDiscountInput>;
  confirmUnservedCheckout: boolean;
}): string | null {
  if (!params.billData || !params.sessionId) {
    return "Không có dữ liệu hóa đơn để thanh toán.";
  }
  if (params.billData.hasPendingOrders) {
    return "Còn đơn hàng đang chờ duyệt. Vui lòng duyệt hoặc từ chối hết trước khi thu tiền.";
  }
  if (!params.discountParse.valid) {
    return params.discountParse.message;
  }
  if (params.billData.unservedActiveItemsCount > 0 && !params.confirmUnservedCheckout) {
    return `Vui lòng tích xác nhận vẫn thu tiền khi còn ${params.billData.unservedActiveItemsCount} món chưa phục vụ.`;
  }
  return null;
}

function shouldDefaultToBankTransfer(data: StaffSessionBillResponse): boolean {
  if (!data.vietqr) {
    return false;
  }
  return data.openServiceRequests.some(
    (req) => req.type === "REQUEST_BILL" && Boolean(req.note?.includes("Chuyển khoản")),
  );
}

function isBillSessionClosed(billData: StaffSessionBillResponse | null): boolean {
  if (!billData) {
    return true;
  }
  return billData.session.status === "CLOSED" || billData.session.status === "CANCELLED";
}

interface CheckoutFormBodyProps {
  billData: StaffSessionBillResponse;
  discountInput: string;
  checkoutMethod: PaymentMethod;
  referenceCodeInput: string;
  confirmUnservedCheckout: boolean;
  billError: string | null;
  submitting: boolean;
  submitDisabled: boolean;
  breakdown: ReturnType<typeof calculateBillBreakdown>;
  onChangeDiscount: (val: string) => void;
  onSelectMethod: (method: PaymentMethod) => void;
  onChangeReference: (val: string) => void;
  onToggleConfirmUnserved: (next: boolean) => void;
  onClose: () => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
}

function CheckoutFormBody({
  billData,
  discountInput,
  checkoutMethod,
  referenceCodeInput,
  confirmUnservedCheckout,
  billError,
  submitting,
  submitDisabled,
  breakdown,
  onChangeDiscount,
  onSelectMethod,
  onChangeReference,
  onToggleConfirmUnserved,
  onClose,
  onSubmit,
}: CheckoutFormBodyProps) {
  return (
    <form className="flex flex-col gap-3" onSubmit={onSubmit}>
      <BillOrdersPreview orders={billData.orders} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs font-medium text-stone-700">
          Giảm giá (VND)
          <input
            type="text"
            inputMode="numeric"
            value={discountInput}
            onChange={(event) => onChangeDiscount(event.target.value)}
            placeholder="0"
            className="rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 outline-none focus:border-sky-600"
          />
        </label>
        <BillBreakdownCard breakdown={breakdown} />
      </div>

      <div>
        <p className="mb-1.5 text-xs font-semibold text-stone-700">Phương thức thanh toán</p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onSelectMethod("CASH")}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              checkoutMethod === "CASH"
                ? "border-emerald-600 bg-emerald-50 text-emerald-900"
                : "border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
            }`}
          >
            Tiền mặt (CASH)
          </button>
          <button
            type="button"
            onClick={() => onSelectMethod("BANK_TRANSFER")}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              checkoutMethod === "BANK_TRANSFER"
                ? "border-sky-600 bg-sky-50 text-sky-900"
                : "border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
            }`}
          >
            Chuyển khoản VietQR
          </button>
        </div>
      </div>

      {checkoutMethod === "BANK_TRANSFER" ? (
        <div className="space-y-2.5">
          <VietQrCard
            vietqr={billData.vietqr}
            amount={breakdown.totalAmount}
            addInfo={billData.session.sessionCode}
            title="VietQR thu tiền tại quầy"
          />
          <label className="flex flex-col gap-1 text-xs font-medium text-stone-700">
            Mã giao dịch / Tham chiếu (tùy chọn)
            <input
              type="text"
              maxLength={PAYMENT_REFERENCE_MAX_LENGTH}
              value={referenceCodeInput}
              onChange={(event) => onChangeReference(event.target.value)}
              placeholder="Ví dụ: FT26359..."
              className="rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 outline-none focus:border-sky-600"
            />
          </label>
        </div>
      ) : null}

      <BillStatusWarning
        hasPendingOrders={billData.hasPendingOrders}
        unservedCount={billData.unservedActiveItemsCount}
        confirmed={confirmUnservedCheckout}
        onToggleConfirm={onToggleConfirmUnserved}
      />

      {billError ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
        >
          {billError}
        </div>
      ) : null}

      <div className="flex justify-end gap-2 pt-1">
        <button
          type="button"
          disabled={submitting}
          onClick={onClose}
          className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
        >
          Hủy
        </button>
        <button
          type="submit"
          disabled={submitDisabled}
          className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting ? "Đang xử lý..." : "Xác nhận đã thu tiền & Đóng bàn"}
        </button>
      </div>
    </form>
  );
}

export function StaffCheckoutBillModal({
  request,
  token,
  onClose,
  onUnauthorized,
  onSuccess,
  onRefreshBoard,
}: StaffCheckoutBillModalProps) {
  const [billData, setBillData] = useState<StaffSessionBillResponse | null>(null);
  const [billLoading, setBillLoading] = useState(false);
  const [billError, setBillError] = useState<string | null>(null);
  const [checkoutMethod, setCheckoutMethod] = useState<PaymentMethod>("CASH");
  const [discountInput, setDiscountInput] = useState("");
  const [referenceCodeInput, setReferenceCodeInput] = useState("");
  const [confirmUnservedCheckout, setConfirmUnservedCheckout] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const sessionId = request?.sessionId ?? null;
  const preferredMethod = request?.preferredMethod ?? "CASH";

  useEffect(() => {
    if (!sessionId) {
      setBillData(null);
      setBillError(null);
      setBillLoading(false);
      return;
    }
    if (!token) {
      onClose();
      onUnauthorized();
      return;
    }

    let cancelled = false;
    setBillData(null);
    setBillError(null);
    setBillLoading(true);
    setCheckoutMethod(preferredMethod);
    setDiscountInput("");
    setReferenceCodeInput("");
    setConfirmUnservedCheckout(false);

    fetchStaffSessionBill(token, sessionId)
      .then((data) => {
        if (cancelled) {
          return;
        }
        setBillData(data);
        if (shouldDefaultToBankTransfer(data)) {
          setCheckoutMethod("BANK_TRANSFER");
        }
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        if (error instanceof StaffApiClientError && error.status === 401) {
          onClose();
          onUnauthorized();
          return;
        }
        setBillError(
          error instanceof StaffApiClientError
            ? error.message
            : "Không thể tải chi tiết hóa đơn. Vui lòng thử lại.",
        );
      })
      .finally(() => {
        if (!cancelled) {
          setBillLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [onClose, onUnauthorized, preferredMethod, sessionId, token]);

  const discountParse = useMemo(
    () => parseDiscountInput(discountInput, billData?.subtotalAmount ?? 0),
    [discountInput, billData?.subtotalAmount],
  );

  const liveCheckoutBreakdown = useMemo(
    () =>
      calculateBillBreakdown({
        subtotalAmount: billData?.subtotalAmount ?? 0,
        discountAmount: discountParse.valid ? discountParse.amount : 0,
        taxRateBps: billData?.taxRateBps ?? 0,
      }),
    [billData?.subtotalAmount, billData?.taxRateBps, discountParse],
  );

  const handleClose = () => {
    if (!submitting) {
      onClose();
    }
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) {
      onUnauthorized();
      return;
    }
    const validationError = validateCheckoutSubmission({
      billData,
      sessionId,
      discountParse,
      confirmUnservedCheckout,
    });
    if (validationError || !sessionId || !discountParse.valid) {
      setBillError(validationError);
      return;
    }

    setSubmitting(true);
    setBillError(null);
    try {
      const result = await checkoutStaffSession(token, sessionId, {
        method: checkoutMethod,
        discountAmount: discountParse.amount,
        referenceCode: referenceCodeInput.trim() || null,
      });
      onClose();
      const methodLabel = result.payment.method === "BANK_TRANSFER" ? "VietQR" : "Tiền mặt";
      await onSuccess(
        `Đã thu ${formatVnd(result.payment.totalAmount)} (${methodLabel}) và đóng phiên ${result.session.sessionCode}.`,
      );
    } catch (error) {
      if (error instanceof StaffApiClientError && error.status === 401) {
        onClose();
        onUnauthorized();
        return;
      }
      if (error instanceof StaffApiClientError) {
        setBillError(error.message);
        onRefreshBoard();
      } else {
        setBillError("Không thể ghi nhận thanh toán. Vui lòng thử lại.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const submitDisabled =
    submitting ||
    !discountParse.valid ||
    Boolean(billData?.hasPendingOrders) ||
    isBillSessionClosed(billData);

  return (
    <ModalDialog
      open={request !== null}
      onClose={handleClose}
      ariaLabelledBy="staff-checkout-modal-title"
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 id="staff-checkout-modal-title" className="text-lg font-bold text-stone-900">
              {billData
                ? `Hóa đơn ${billData.table.name} (${billData.session.sessionCode})`
                : "Chi tiết hóa đơn & Thanh toán"}
            </h2>
            {billData ? (
              <p className="text-xs text-stone-500">
                {billData.table.areaName ? `${billData.table.areaName} · ` : ""}
                Mở lúc {formatRequestTime(billData.session.openedAt)}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={handleClose}
            className="rounded-lg px-2 py-1 text-xs font-semibold text-stone-500 hover:bg-stone-100"
          >
            Đóng
          </button>
        </div>

        {billLoading ? (
          <p className="py-8 text-center text-sm text-stone-500">Đang tải hóa đơn...</p>
        ) : !billData ? (
          <div className="space-y-3">
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800"
            >
              {billError ?? "Không thể tải hóa đơn."}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleClose}
                className="rounded-xl bg-stone-900 px-4 py-2 text-xs font-semibold text-white"
              >
                Đóng
              </button>
            </div>
          </div>
        ) : (
          <CheckoutFormBody
            billData={billData}
            discountInput={discountInput}
            checkoutMethod={checkoutMethod}
            referenceCodeInput={referenceCodeInput}
            confirmUnservedCheckout={confirmUnservedCheckout}
            billError={billError}
            submitting={submitting}
            submitDisabled={submitDisabled}
            breakdown={liveCheckoutBreakdown}
            onChangeDiscount={(val) => {
              setBillError(null);
              setDiscountInput(val);
            }}
            onSelectMethod={(method) => {
              setBillError(null);
              setCheckoutMethod(method);
            }}
            onChangeReference={setReferenceCodeInput}
            onToggleConfirmUnserved={(next) => {
              setBillError(null);
              setConfirmUnservedCheckout(next);
            }}
            onClose={handleClose}
            onSubmit={(event) => void handleSubmit(event)}
          />
        )}
      </div>
    </ModalDialog>
  );
}
