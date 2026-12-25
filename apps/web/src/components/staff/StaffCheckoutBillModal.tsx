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
import { getStaffOrderBadge, parseDiscountInput } from "../../lib/staffView.js";
import { ModalDialog } from "../ModalDialog.js";
import { VietQrCard } from "../VietQrCard.js";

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

    const load = async () => {
      try {
        const data = await fetchStaffSessionBill(token, sessionId);
        if (cancelled) {
          return;
        }
        setBillData(data);
        const hasBankRequest = data.openServiceRequests.some(
          (req) => req.type === "REQUEST_BILL" && req.note?.includes("Chuyển khoản"),
        );
        if (hasBankRequest && data.vietqr) {
          setCheckoutMethod("BANK_TRANSFER");
        }
      } catch (error) {
        if (cancelled) {
          return;
        }
        if (error instanceof StaffApiClientError) {
          if (error.status === 401) {
            onClose();
            onUnauthorized();
            return;
          }
          setBillError(error.message);
        } else {
          setBillError("Không thể tải chi tiết hóa đơn. Vui lòng thử lại.");
        }
      } finally {
        if (!cancelled) {
          setBillLoading(false);
        }
      }
    };

    void load();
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
    if (!billData || !sessionId) {
      setBillError("Không có dữ liệu hóa đơn để thanh toán.");
      return;
    }
    if (billData.hasPendingOrders) {
      setBillError(
        "Còn đơn hàng đang chờ duyệt. Vui lòng duyệt hoặc từ chối hết trước khi thu tiền.",
      );
      return;
    }
    if (!discountParse.valid) {
      setBillError(discountParse.message);
      return;
    }
    if (billData.unservedActiveItemsCount > 0 && !confirmUnservedCheckout) {
      setBillError(
        `Vui lòng tích xác nhận vẫn thu tiền khi còn ${billData.unservedActiveItemsCount} món chưa phục vụ.`,
      );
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
      await onSuccess(
        `Đã thu ${formatVnd(result.payment.totalAmount)} (${result.payment.method === "BANK_TRANSFER" ? "VietQR" : "Tiền mặt"}) và đóng phiên ${result.session.sessionCode}.`,
      );
    } catch (error) {
      if (error instanceof StaffApiClientError) {
        if (error.status === 401) {
          onClose();
          onUnauthorized();
          return;
        }
        setBillError(error.message);
        onRefreshBoard();
      } else {
        setBillError("Không thể ghi nhận thanh toán. Vui lòng thử lại.");
      }
    } finally {
      setSubmitting(false);
    }
  };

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
          <form className="flex flex-col gap-3" onSubmit={(event) => void handleSubmit(event)}>
            {billData.orders.length === 0 ? (
              <p className="rounded-xl bg-stone-50 p-3 text-xs text-stone-500">
                Phiên bàn chưa có món nào. Có thể thu 0đ để đóng bàn hoặc dùng Hủy phiên.
              </p>
            ) : (
              <div className="max-h-52 overflow-y-auto rounded-xl border border-stone-200 bg-stone-50/70 p-3">
                <ul className="space-y-2 text-xs">
                  {billData.orders.map((order) => {
                    const roundExcluded =
                      order.status === "REJECTED" || order.status === "CANCELLED";
                    return (
                      <li
                        key={order.id}
                        className="space-y-1 border-b border-stone-200 pb-2 last:border-b-0 last:pb-0"
                      >
                        <div className="flex items-center justify-between font-semibold text-stone-700">
                          <span>
                            Đợt #{order.orderNumber} ({getStaffOrderBadge(order.status).label})
                          </span>
                        </div>
                        {order.items.map((item) => {
                          const excluded = roundExcluded || item.status === "CANCELLED";
                          return (
                            <div
                              key={item.id}
                              className={`flex items-start justify-between gap-2 ${
                                excluded ? "text-stone-400 line-through" : "text-stone-800"
                              }`}
                            >
                              <span>
                                {item.quantity} × {item.itemNameSnapshot}
                                {item.modifiersSnapshot.length > 0
                                  ? ` (${item.modifiersSnapshot.map((m) => m.option).join(", ")})`
                                  : ""}
                              </span>
                              <span className="shrink-0 font-semibold">
                                {formatVnd(item.lineTotal)}
                              </span>
                            </div>
                          );
                        })}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs font-medium text-stone-700">
                Giảm giá (VND)
                <input
                  type="text"
                  inputMode="numeric"
                  value={discountInput}
                  onChange={(event) => {
                    setBillError(null);
                    setDiscountInput(event.target.value);
                  }}
                  placeholder="0"
                  className="rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 outline-none focus:border-sky-600"
                />
              </label>
              <div className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs">
                <div className="flex justify-between text-stone-600">
                  <span>Tạm tính:</span>
                  <span className="font-semibold text-stone-900">
                    {formatVnd(liveCheckoutBreakdown.subtotalAmount)}
                  </span>
                </div>
                <div className="mt-1 flex justify-between text-stone-600">
                  <span>Giảm giá:</span>
                  <span className="font-semibold text-rose-700">
                    -{formatVnd(liveCheckoutBreakdown.discountAmount)}
                  </span>
                </div>
                <div className="mt-1 flex justify-between text-stone-600">
                  <span>Thuế ({(liveCheckoutBreakdown.taxRateBps / 100).toFixed(0)}%):</span>
                  <span className="font-semibold text-stone-900">
                    {formatVnd(liveCheckoutBreakdown.taxAmount)}
                  </span>
                </div>
                <div className="mt-1.5 flex justify-between border-t border-stone-200 pt-1.5 text-sm font-bold text-stone-900">
                  <span>Tổng phải thu:</span>
                  <span className="text-sky-800">
                    {formatVnd(liveCheckoutBreakdown.totalAmount)}
                  </span>
                </div>
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-xs font-semibold text-stone-700">Phương thức thanh toán</p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setBillError(null);
                    setCheckoutMethod("CASH");
                  }}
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
                  onClick={() => {
                    setBillError(null);
                    setCheckoutMethod("BANK_TRANSFER");
                  }}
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
                  amount={liveCheckoutBreakdown.totalAmount}
                  addInfo={billData.session.sessionCode}
                  title="VietQR thu tiền tại quầy"
                />
                <label className="flex flex-col gap-1 text-xs font-medium text-stone-700">
                  Mã giao dịch / Tham chiếu (tùy chọn)
                  <input
                    type="text"
                    maxLength={PAYMENT_REFERENCE_MAX_LENGTH}
                    value={referenceCodeInput}
                    onChange={(event) => setReferenceCodeInput(event.target.value)}
                    placeholder="Ví dụ: FT26359..."
                    className="rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 outline-none focus:border-sky-600"
                  />
                </label>
              </div>
            ) : null}

            {billData.hasPendingOrders ? (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
              >
                Bàn vẫn còn đơn hàng đang chờ duyệt. Vui lòng duyệt hoặc từ chối hết đơn chờ trước
                khi thu tiền và đóng bàn.
              </div>
            ) : billData.unservedActiveItemsCount > 0 ? (
              <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                <input
                  type="checkbox"
                  checked={confirmUnservedCheckout}
                  onChange={(event) => {
                    setBillError(null);
                    setConfirmUnservedCheckout(event.target.checked);
                  }}
                  className="mt-0.5 h-4 w-4 accent-amber-600"
                />
                <span>
                  Bàn vẫn còn <strong>{billData.unservedActiveItemsCount}</strong> món chưa đánh dấu
                  đã phục vụ. Tôi xác nhận vẫn thu tiền và đóng bàn.
                </span>
              </label>
            ) : null}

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
                onClick={handleClose}
                className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={
                  submitting ||
                  billData.hasPendingOrders ||
                  !discountParse.valid ||
                  billData.session.status === "CLOSED" ||
                  billData.session.status === "CANCELLED"
                }
                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? "Đang xử lý..." : "Xác nhận đã thu tiền & Đóng bàn"}
              </button>
            </div>
          </form>
        )}
      </div>
    </ModalDialog>
  );
}
