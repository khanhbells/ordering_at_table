export const PAYMENT_REFERENCE_MAX_LENGTH = 100;

export interface VietQrConfig {
  bankCode: string;
  accountNo: string;
  accountName: string | null;
}

export interface BillBreakdownInput {
  subtotalAmount: number;
  discountAmount?: number;
  taxRateBps: number;
}

export interface BillBreakdown {
  subtotalAmount: number;
  discountAmount: number;
  taxableAmount: number;
  taxRateBps: number;
  taxAmount: number;
  totalAmount: number;
}

/**
 * Computes integer VND billing totals with post-discount tax rounding.
 */
export function calculateBillBreakdown(input: BillBreakdownInput): BillBreakdown {
  const subtotalAmount = Math.max(0, Math.round(input.subtotalAmount));
  const rawDiscount = Math.max(0, Math.round(input.discountAmount ?? 0));
  const discountAmount = Math.min(subtotalAmount, rawDiscount);
  const taxableAmount = Math.max(0, subtotalAmount - discountAmount);
  const taxRateBps = Math.max(0, Math.min(10_000, Math.round(input.taxRateBps)));
  const taxAmount = Math.round((taxableAmount * taxRateBps) / 10_000);
  const totalAmount = taxableAmount + taxAmount;

  return {
    subtotalAmount,
    discountAmount,
    taxableAmount,
    taxRateBps,
    taxAmount,
    totalAmount,
  };
}

/**
 * Normalizes store VietQR fields; returns null if bankCode or accountNo is missing.
 */
export function buildVietQrInfo(input: {
  bankCode?: string | null;
  accountNo?: string | null;
  accountName?: string | null;
}): VietQrConfig | null {
  const bankCode = input.bankCode?.trim() ?? "";
  const accountNo = input.accountNo?.trim() ?? "";
  if (bankCode.length === 0 || accountNo.length === 0) {
    return null;
  }
  const accountName = input.accountName?.trim() ?? "";
  return {
    bankCode,
    accountNo,
    accountName: accountName.length > 0 ? accountName : null,
  };
}

/**
 * Builds a VietQR QuickLink image URL for static/dynamic amount bank transfer.
 */
export function buildVietQrImageUrl(
  config: VietQrConfig | null,
  params: { amount: number; addInfo: string },
): string | null {
  if (!config) {
    return null;
  }

  const bankCode = encodeURIComponent(config.bankCode);
  const accountNo = encodeURIComponent(config.accountNo);
  const query = new URLSearchParams();
  query.set("amount", String(Math.max(0, Math.round(params.amount))));
  const normalizedInfo = params.addInfo.trim();
  if (normalizedInfo.length > 0) {
    query.set("addInfo", normalizedInfo);
  }
  if (config.accountName) {
    query.set("accountName", config.accountName);
  }

  return `https://img.vietqr.io/image/${bankCode}-${accountNo}-compact2.png?${query.toString()}`;
}
