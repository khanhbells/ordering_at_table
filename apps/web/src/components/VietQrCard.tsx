import { type VietQrConfig, buildVietQrImageUrl } from "@ordering-at-table/shared";
import { useState } from "react";
import { formatVnd } from "../lib/currency.js";

interface VietQrCardProps {
  vietqr: VietQrConfig | null;
  amount: number;
  addInfo: string;
  title?: string;
}

export function VietQrCard({
  vietqr,
  amount,
  addInfo,
  title = "Chuyển khoản VietQR",
}: VietQrCardProps) {
  const qrUrl = buildVietQrImageUrl(vietqr, { amount, addInfo });
  const [failedQrUrl, setFailedQrUrl] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<"account" | "info" | null>(null);
  const imageFailed = qrUrl !== null && failedQrUrl === qrUrl;

  const handleCopy = async (field: "account" | "info", value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1500);
    } catch {
      // Clipboard may be unavailable in insecure contexts; details stay visible to read
    }
  };

  if (!vietqr) {
    return (
      <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs text-stone-600">
        Quán chưa cấu hình tài khoản VietQR. Vui lòng thanh toán trực tiếp tại quầy hoặc với nhân
        viên.
      </div>
    );
  }

  if (amount <= 0) {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
        Tổng thanh toán bằng 0đ, không cần chuyển khoản.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold uppercase tracking-wider text-sky-900">{title}</p>
        <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
          {vietqr.bankCode}
        </span>
      </div>

      <div className="mt-3 flex flex-col items-center gap-3 sm:flex-row sm:items-start">
        {qrUrl && !imageFailed ? (
          <img
            src={qrUrl}
            alt={`Mã VietQR thanh toán ${formatVnd(amount)}`}
            onError={() => setFailedQrUrl(qrUrl)}
            className="h-44 w-44 shrink-0 rounded-xl border border-sky-200 bg-white object-contain p-1.5"
          />
        ) : (
          <div className="flex h-36 w-44 shrink-0 flex-col items-center justify-center rounded-xl border border-dashed border-sky-300 bg-white px-3 text-center text-[11px] text-stone-600">
            <span className="font-semibold text-stone-800">Không tải được ảnh QR</span>
            <span className="mt-1">Vui lòng chuyển khoản theo thông tin bên cạnh.</span>
          </div>
        )}

        <dl className="min-w-0 flex-1 space-y-1.5 text-xs text-stone-700">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-stone-500">Ngân hàng:</dt>
            <dd className="font-semibold text-stone-900">{vietqr.bankCode}</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-stone-500">Số tài khoản:</dt>
            <dd className="flex items-center gap-1.5 font-mono font-semibold text-stone-900">
              <span>{vietqr.accountNo}</span>
              <button
                type="button"
                onClick={() => void handleCopy("account", vietqr.accountNo)}
                className="rounded-md border border-sky-200 bg-white px-1.5 py-0.5 font-sans text-[10px] font-semibold text-sky-800 hover:bg-sky-100"
              >
                {copiedField === "account" ? "Đã chép" : "Chép"}
              </button>
            </dd>
          </div>
          {vietqr.accountName ? (
            <div className="flex items-center justify-between gap-2">
              <dt className="text-stone-500">Chủ tài khoản:</dt>
              <dd className="truncate font-semibold text-stone-900">{vietqr.accountName}</dd>
            </div>
          ) : null}
          <div className="flex items-center justify-between gap-2">
            <dt className="text-stone-500">Số tiền:</dt>
            <dd className="text-sm font-bold text-sky-900">{formatVnd(amount)}</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-stone-500">Nội dung CK:</dt>
            <dd className="flex items-center gap-1.5 font-mono font-semibold text-stone-900">
              <span className="truncate">{addInfo}</span>
              <button
                type="button"
                onClick={() => void handleCopy("info", addInfo)}
                className="rounded-md border border-sky-200 bg-white px-1.5 py-0.5 font-sans text-[10px] font-semibold text-sky-800 hover:bg-sky-100"
              >
                {copiedField === "info" ? "Đã chép" : "Chép"}
              </button>
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
