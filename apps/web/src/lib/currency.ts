const vndFormatter = new Intl.NumberFormat("vi-VN");

/**
 * Formats an integer VND amount for display (e.g. 35000 -> "35.000 ₫").
 */
export function formatVnd(amountVnd: number): string {
  if (!Number.isInteger(amountVnd)) {
    throw new RangeError(`VND amount must be an integer, received ${amountVnd}`);
  }
  return `${vndFormatter.format(amountVnd)} ₫`;
}
