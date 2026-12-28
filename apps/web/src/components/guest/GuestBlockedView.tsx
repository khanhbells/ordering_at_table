import type { GuestBlockedState } from "../../hooks/useGuestTableSession.js";

interface GuestBlockedViewProps {
  blocked: GuestBlockedState;
  pinInput: string;
  onPinInputChange: (value: string) => void;
  onSubmitPin: (pin: string) => void;
  onRetry: () => void;
}

export function GuestBlockedView({
  blocked,
  pinInput,
  onPinInputChange,
  onSubmitPin,
  onRetry,
}: GuestBlockedViewProps) {
  const distance =
    typeof blocked.details?.distanceMeters === "number" ? blocked.details.distanceMeters : null;
  const allowedRadius =
    typeof blocked.details?.allowedRadiusM === "number" ? blocked.details.allowedRadiusM : null;
  const isRateLimited = blocked.code === "TOO_MANY_REQUESTS";

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-4 px-6 py-10">
      <div
        className={`rounded-2xl border bg-white p-6 shadow-xs ${
          isRateLimited ? "border-amber-200" : "border-rose-200"
        }`}
      >
        <span
          className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${
            isRateLimited ? "bg-amber-100 text-amber-800" : "bg-rose-100 text-rose-700"
          }`}
        >
          {isRateLimited ? "Tạm giới hạn thao tác" : blocked.code}
        </span>
        <h1 className="mt-3 text-xl font-bold text-stone-900">
          {isRateLimited ? "Bạn thao tác hơi nhanh" : "Không thể mở phiên bàn"}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-stone-600">{blocked.message}</p>

        {distance !== null && allowedRadius !== null && (
          <p className="mt-2 text-xs text-stone-500">
            Khoảng cách hiện tại: ~{distance}m (bán kính cho phép: {allowedRadius}m).
          </p>
        )}

        {blocked.code === "GEOFENCE_PIN_REQUIRED" ? (
          <form
            className="mt-4 flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              onSubmitPin(pinInput.trim());
            }}
          >
            <input
              type="text"
              inputMode="numeric"
              maxLength={10}
              value={pinInput}
              onChange={(event) => onPinInputChange(event.target.value)}
              placeholder="Nhập mã PIN bàn"
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm outline-none focus:border-amber-600"
            />
            <button
              type="submit"
              className="rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-700"
            >
              Xác nhận mã PIN
            </button>
          </form>
        ) : (
          <div className="mt-5 flex flex-wrap gap-2">
            {blocked.code !== "TABLE_NOT_FOUND" && (
              <button
                type="button"
                onClick={onRetry}
                className="rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-700"
              >
                Thử lại
              </button>
            )}
            <a
              href="/"
              className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-100"
            >
              Về trang chủ
            </a>
          </div>
        )}
      </div>
    </main>
  );
}
