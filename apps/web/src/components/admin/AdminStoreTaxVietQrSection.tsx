import { buildVietQrImageUrl, buildVietQrInfo } from "@ordering-at-table/shared";
import { useMemo, useState } from "react";
import { taxPercentToBps } from "../../lib/adminView.js";
import type { StoreSettingsFormState } from "./adminStoreSettingsForm.js";

const TAX_PRESETS = [
  { label: "0%", value: "0" },
  { label: "8%", value: "8" },
  { label: "10%", value: "10" },
] as const;

interface AdminStoreTaxVietQrSectionProps {
  form: StoreSettingsFormState;
  onPatch: <K extends keyof StoreSettingsFormState>(
    key: K,
    value: StoreSettingsFormState[K],
  ) => void;
}

export function AdminStoreTaxVietQrSection({ form, onPatch }: AdminStoreTaxVietQrSectionProps) {
  const [failedPreviewUrl, setFailedPreviewUrl] = useState<string | null>(null);

  const taxPreview = useMemo(() => taxPercentToBps(form.taxPercent), [form.taxPercent]);

  const vietqrPreviewUrl = useMemo(() => {
    const info = buildVietQrInfo({
      bankCode: form.vietqrBankCode.trim().toUpperCase(),
      accountNo: form.vietqrAccountNo.trim(),
      accountName: form.vietqrAccountName.trim(),
    });
    return buildVietQrImageUrl(info, { amount: 10000, addInfo: "TEST" });
  }, [form.vietqrBankCode, form.vietqrAccountNo, form.vietqrAccountName]);

  return (
    <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
      <h2 className="text-base font-bold text-stone-900">Thuế VAT & Chuyển khoản VietQR</h2>

      <div className="space-y-2">
        <label htmlFor="store-tax-percent" className="text-xs font-semibold text-stone-700">
          Thuế suất (%)
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            id="store-tax-percent"
            type="text"
            inputMode="decimal"
            value={form.taxPercent}
            onChange={(event) => onPatch("taxPercent", event.target.value)}
            className="w-32 rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
          />
          {TAX_PRESETS.map((preset) => (
            <button
              key={preset.value}
              type="button"
              onClick={() => onPatch("taxPercent", preset.value)}
              className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:border-amber-300 hover:bg-amber-50"
            >
              {preset.label}
            </button>
          ))}
          <span className="text-xs text-stone-500">
            {taxPreview.valid
              ? `Quy đổi lưu DB: ${taxPreview.bps} basis points (bps)`
              : taxPreview.message}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-3">
        <div className="space-y-1">
          <label htmlFor="store-vietqr-bank" className="text-xs font-semibold text-stone-700">
            Mã ngân hàng / BIN (vietqr_bank_code)
          </label>
          <input
            id="store-vietqr-bank"
            type="text"
            maxLength={20}
            placeholder="MB, VCB, 970422"
            value={form.vietqrBankCode}
            onChange={(event) => {
              onPatch("vietqrBankCode", event.target.value);
              setFailedPreviewUrl(null);
            }}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm uppercase outline-none focus:border-amber-600"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="store-vietqr-account" className="text-xs font-semibold text-stone-700">
            Số tài khoản VietQR
          </label>
          <input
            id="store-vietqr-account"
            type="text"
            maxLength={50}
            placeholder="0123456789"
            value={form.vietqrAccountNo}
            onChange={(event) => {
              onPatch("vietqrAccountNo", event.target.value);
              setFailedPreviewUrl(null);
            }}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="store-vietqr-name" className="text-xs font-semibold text-stone-700">
            Tên chủ tài khoản
          </label>
          <input
            id="store-vietqr-name"
            type="text"
            maxLength={150}
            placeholder="NGUYEN VAN A"
            value={form.vietqrAccountName}
            onChange={(event) => {
              onPatch("vietqrAccountName", event.target.value);
              setFailedPreviewUrl(null);
            }}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
          />
        </div>
      </div>

      {vietqrPreviewUrl ? (
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-stone-200 bg-stone-50 p-3">
          {failedPreviewUrl !== vietqrPreviewUrl ? (
            <img
              src={vietqrPreviewUrl}
              alt="Xem trước VietQR mẫu"
              onError={() => setFailedPreviewUrl(vietqrPreviewUrl)}
              className="h-32 w-32 rounded-lg border border-stone-200 bg-white object-contain"
            />
          ) : (
            <div className="flex h-32 w-32 items-center justify-center rounded-lg border border-stone-200 bg-white p-2 text-center text-xs text-stone-500">
              Không tải được ảnh VietQR mẫu (kiểm tra mã ngân hàng hoặc kết nối mạng)
            </div>
          )}
          <div className="text-xs text-stone-600">
            <p className="font-semibold text-stone-800">Xem trước VietQR mẫu (10.000đ · TEST)</p>
            <p className="mt-1">
              Ngân hàng: <strong>{form.vietqrBankCode.trim().toUpperCase()}</strong> · STK:{" "}
              <strong>{form.vietqrAccountNo.trim()}</strong>
            </p>
            {form.vietqrAccountName.trim() ? <p>Chủ TK: {form.vietqrAccountName.trim()}</p> : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
