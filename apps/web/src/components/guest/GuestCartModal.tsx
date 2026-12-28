import {
  GUEST_NAME_MAX_LENGTH,
  type GuestGeoPoint,
  type GuestGeofenceResult,
  type GuestOrderInfo,
  type GuestTableSessionInfo,
  MAX_CART_ITEM_QUANTITY,
  ORDER_NOTE_MAX_LENGTH,
  type UnavailableOrderItemDetail,
} from "@ordering-at-table/shared";
import { useEffect, useState } from "react";
import { ApiClientError, submitGuestOrder } from "../../lib/api.js";
import {
  type CartItem,
  clampGuestName,
  clampOrderNote,
  loadStoredGuestName,
  removeCartItem,
  saveStoredGuestName,
  updateCartItemQuantity,
} from "../../lib/cart.js";
import { formatVnd } from "../../lib/currency.js";
import { getBrowserCoordinates } from "../../lib/geolocation.js";
import { formatGuestApiErrorMessage } from "../../lib/guestView.js";
import { ModalDialog } from "../ModalDialog.js";

interface CartSubmitErrorState {
  message: string;
  unavailableItems: UnavailableOrderItemDetail[];
}

function parseUnavailableItems(
  details: Record<string, unknown> | undefined,
): UnavailableOrderItemDetail[] {
  const raw = details?.unavailableItems;
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((entry): entry is UnavailableOrderItemDetail => {
    return typeof entry === "object" && entry !== null && "menuItemId" in entry;
  });
}

function buildGuestOrderPayload(params: {
  cart: CartItem[];
  guestDeviceId: string;
  guestName: string;
  orderNote: string;
  pinInput: string;
  coords: GuestGeoPoint | null;
}) {
  return {
    items: params.cart.map((line) => ({
      menuItemId: line.menuItemId,
      modifierOptionIds: line.modifierOptionIds,
      quantity: line.quantity,
      ...(line.note ? { note: line.note } : {}),
    })),
    guestDeviceId: params.guestDeviceId,
    ...(params.guestName.trim() ? { guestName: params.guestName.trim() } : {}),
    ...(params.orderNote.trim() ? { note: params.orderNote.trim() } : {}),
    ...(params.coords
      ? {
          latitude: params.coords.latitude,
          longitude: params.coords.longitude,
          accuracyMeters: params.coords.accuracyMeters ?? null,
        }
      : {}),
    ...(params.pinInput.trim() ? { sessionPin: params.pinInput.trim() } : {}),
  };
}

interface GuestCartModalProps {
  open: boolean;
  tableName: string;
  session: GuestTableSessionInfo | null;
  cart: CartItem[];
  subtotalAmount: number;
  guestDeviceId: string;
  pinInput: string;
  onUpdateCart: (updater: (prev: CartItem[]) => CartItem[]) => void;
  onClose: () => void;
  onClearFeedback: () => void;
  onSessionClosed: (message: string) => void;
  onOrderSubmitted: (result: {
    session: GuestTableSessionInfo;
    order: GuestOrderInfo;
    geofence: GuestGeofenceResult;
  }) => void;
}

export function GuestCartModal({
  open,
  tableName,
  session,
  cart,
  subtotalAmount,
  guestDeviceId,
  pinInput,
  onUpdateCart,
  onClose,
  onClearFeedback,
  onSessionClosed,
  onOrderSubmitted,
}: GuestCartModalProps) {
  const [guestName, setGuestName] = useState<string>(() => loadStoredGuestName());
  const [orderNote, setOrderNote] = useState<string>("");
  const [cartError, setCartError] = useState<CartSubmitErrorState | null>(null);
  const [submittingOrder, setSubmittingOrder] = useState(false);

  useEffect(() => {
    if (open) {
      setCartError(null);
    }
  }, [open]);

  const handleClose = () => {
    if (!submittingOrder) {
      setCartError(null);
      onClose();
    }
  };

  const handleSubmitOrder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!session) {
      setCartError(null);
      onClose();
      onSessionClosed("Phiên bàn hiện không còn hoạt động. Vui lòng mở lại phiên bàn.");
      return;
    }

    if (cart.length === 0) {
      setCartError({
        message: "Giỏ hàng đang trống. Vui lòng chọn ít nhất một món.",
        unavailableItems: [],
      });
      return;
    }

    if (orderNote.length > ORDER_NOTE_MAX_LENGTH) {
      setCartError({
        message: `Ghi chú lượt gọi không được vượt quá ${ORDER_NOTE_MAX_LENGTH} ký tự.`,
        unavailableItems: [],
      });
      return;
    }

    setSubmittingOrder(true);
    setCartError(null);
    onClearFeedback();

    try {
      saveStoredGuestName(guestName);
      const coords = await getBrowserCoordinates(3500);
      const payload = buildGuestOrderPayload({
        cart,
        guestDeviceId,
        guestName,
        orderNote,
        pinInput,
        coords,
      });
      const response = await submitGuestOrder(session.id, payload);
      setOrderNote("");
      setCartError(null);
      onClose();
      onOrderSubmitted(response);
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.code === "SESSION_CLOSED" || error.code === "SESSION_NOT_FOUND") {
          setCartError(null);
          onClose();
          onSessionClosed(error.message);
        } else {
          setCartError({
            message: formatGuestApiErrorMessage(error),
            unavailableItems: parseUnavailableItems(error.details),
          });
        }
      } else {
        setCartError({
          message: "Không thể gửi lượt gọi món. Vui lòng kiểm tra mạng và thử lại.",
          unavailableItems: [],
        });
      }
    } finally {
      setSubmittingOrder(false);
    }
  };

  return (
    <ModalDialog open={open} onClose={handleClose} ariaLabelledBy="cart-modal-title">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="cart-modal-title" className="text-lg font-bold text-stone-900">
            Giỏ hàng của bạn
          </h2>
          <p className="mt-0.5 text-xs text-stone-500">
            {tableName} · Kiểm tra món trước khi gửi lượt gọi
          </p>
        </div>
        <button
          type="button"
          disabled={submittingOrder}
          onClick={handleClose}
          aria-label="Đóng giỏ hàng"
          className="rounded-lg border border-stone-200 px-2.5 py-1 text-sm text-stone-600 hover:bg-stone-100 disabled:opacity-50"
        >
          ✕
        </button>
      </div>

      {cart.length === 0 ? (
        <div className="mt-5 rounded-xl bg-stone-50 p-6 text-center">
          <p className="text-sm font-medium text-stone-700">Giỏ hàng đang trống.</p>
          <p className="mt-1 text-xs text-stone-500">
            Hãy chọn món trên thực đơn để thêm vào giỏ hàng.
          </p>
          <button
            type="button"
            onClick={handleClose}
            className="mt-4 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
          >
            Quay lại thực đơn
          </button>
        </div>
      ) : (
        <form className="mt-4 space-y-4" onSubmit={(event) => void handleSubmitOrder(event)}>
          <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-stone-50/40 px-3.5">
            {cart.map((line) => {
              const lineTotal = (line.unitPrice + line.modifiersPriceTotal) * line.quantity;
              return (
                <li key={line.cartKey} className="py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-stone-900">{line.menuItemName}</p>
                      {line.modifiersSummary.length > 0 && (
                        <p className="mt-0.5 text-xs text-stone-500">
                          {line.modifiersSummary
                            .map((m) =>
                              m.priceDelta > 0
                                ? `${m.optionName} (+${formatVnd(m.priceDelta)})`
                                : m.optionName,
                            )
                            .join(", ")}
                        </p>
                      )}
                      {line.note && (
                        <p className="mt-0.5 text-xs italic text-stone-500">Ghi chú: {line.note}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={submittingOrder}
                      onClick={() => {
                        setCartError(null);
                        onUpdateCart((prev) => removeCartItem(prev, line.cartKey));
                      }}
                      className="shrink-0 text-xs font-medium text-rose-600 hover:text-rose-700 disabled:opacity-50"
                    >
                      Xóa
                    </button>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label={`Giảm số lượng ${line.menuItemName}`}
                        disabled={submittingOrder}
                        onClick={() => {
                          setCartError(null);
                          onUpdateCart((prev) =>
                            updateCartItemQuantity(prev, line.cartKey, line.quantity - 1),
                          );
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-stone-300 bg-white text-sm font-bold text-stone-700 hover:bg-stone-100 disabled:opacity-50"
                      >
                        −
                      </button>
                      <span className="min-w-6 text-center text-xs font-bold text-stone-900">
                        {line.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label={`Tăng số lượng ${line.menuItemName}`}
                        disabled={submittingOrder || line.quantity >= MAX_CART_ITEM_QUANTITY}
                        onClick={() => {
                          setCartError(null);
                          onUpdateCart((prev) =>
                            updateCartItemQuantity(prev, line.cartKey, line.quantity + 1),
                          );
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-stone-300 bg-white text-sm font-bold text-stone-700 hover:bg-stone-100 disabled:opacity-50"
                      >
                        +
                      </button>
                    </div>
                    <span className="text-sm font-bold text-amber-700">{formatVnd(lineTotal)}</span>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="guest-name-input"
                className="mb-1 block text-xs font-medium text-stone-700"
              >
                Tên của bạn (tùy chọn)
              </label>
              <input
                id="guest-name-input"
                type="text"
                maxLength={GUEST_NAME_MAX_LENGTH}
                value={guestName}
                onChange={(event) => setGuestName(clampGuestName(event.target.value))}
                placeholder="Ví dụ: Minh"
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
              />
            </div>

            <div>
              <label
                htmlFor="order-note-input"
                className="mb-1 block text-xs font-medium text-stone-700"
              >
                Ghi chú lượt gọi (tùy chọn)
              </label>
              <input
                id="order-note-input"
                type="text"
                maxLength={ORDER_NOTE_MAX_LENGTH}
                value={orderNote}
                onChange={(event) => {
                  setCartError(null);
                  setOrderNote(clampOrderNote(event.target.value));
                }}
                placeholder="Ví dụ: Mang đồ uống ra trước"
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
              />
              <p className="mt-1 text-right text-[11px] text-stone-400">
                {orderNote.length}/{ORDER_NOTE_MAX_LENGTH}
              </p>
            </div>
          </div>

          {cartError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900"
            >
              <p className="font-semibold">{cartError.message}</p>
              {cartError.unavailableItems.length > 0 && (
                <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
                  {cartError.unavailableItems.map((entry) => (
                    <li key={`${entry.type}:${entry.menuItemId}:${entry.modifierOptionId ?? ""}`}>
                      {entry.type === "MODIFIER_OPTION"
                        ? `${entry.itemName ?? "Món"} — Tùy chọn "${entry.optionName ?? ""}" đã hết`
                        : `${entry.itemName ?? "Món đã chọn"} hiện không còn phục vụ`}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="flex items-center justify-between border-t border-stone-200 pt-3">
            <div>
              <p className="text-xs text-stone-500">Tạm tính lượt này</p>
              <p className="text-base font-bold text-amber-700">{formatVnd(subtotalAmount)}</p>
            </div>
            <button
              type="submit"
              disabled={submittingOrder || !session || orderNote.length > ORDER_NOTE_MAX_LENGTH}
              className="rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submittingOrder ? "Đang gửi đơn..." : "Gửi lượt gọi món"}
            </button>
          </div>
        </form>
      )}
    </ModalDialog>
  );
}
