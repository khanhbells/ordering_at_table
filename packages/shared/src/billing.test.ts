import { describe, expect, it } from "vitest";
import { buildVietQrImageUrl, buildVietQrInfo, calculateBillBreakdown } from "./billing.js";

describe("calculateBillBreakdown", () => {
  it("computes tax after discount and rounds to nearest integer VND", () => {
    expect(
      calculateBillBreakdown({
        subtotalAmount: 100_000,
        discountAmount: 20_000,
        taxRateBps: 800,
      }),
    ).toEqual({
      subtotalAmount: 100_000,
      discountAmount: 20_000,
      taxableAmount: 80_000,
      taxRateBps: 800,
      taxAmount: 6_400,
      totalAmount: 86_400,
    });

    // 10_001 * 800 / 10_000 = 800.08 -> 800; 10_007 * 800 / 10_000 = 800.56 -> 801
    expect(
      calculateBillBreakdown({
        subtotalAmount: 10_007,
        discountAmount: 0,
        taxRateBps: 800,
      }).taxAmount,
    ).toBe(801);
  });

  it("handles 100% discount and 0% tax cleanly without negative totals", () => {
    expect(
      calculateBillBreakdown({
        subtotalAmount: 50_000,
        discountAmount: 50_000,
        taxRateBps: 800,
      }),
    ).toEqual({
      subtotalAmount: 50_000,
      discountAmount: 50_000,
      taxableAmount: 0,
      taxRateBps: 800,
      taxAmount: 0,
      totalAmount: 0,
    });
  });
});

describe("VietQR helpers", () => {
  it("returns null when bankCode or accountNo is missing", () => {
    expect(buildVietQrInfo({ bankCode: "MB", accountNo: null, accountName: "Test" })).toBeNull();
    expect(buildVietQrInfo({ bankCode: " ", accountNo: "0123", accountName: "Test" })).toBeNull();
    expect(buildVietQrImageUrl(null, { amount: 50_000, addInfo: "20261225-T01-ABCD" })).toBeNull();
  });

  it("builds a properly encoded VietQR QuickLink URL", () => {
    const config = buildVietQrInfo({
      bankCode: "MB",
      accountNo: "0901234567",
      accountName: "BEP NHA PHO TRA",
    });
    expect(config).toEqual({
      bankCode: "MB",
      accountNo: "0901234567",
      accountName: "BEP NHA PHO TRA",
    });

    const url = buildVietQrImageUrl(config, {
      amount: 125_000,
      addInfo: "20261225-T01-ABCD",
    });
    expect(url).toBe(
      "https://img.vietqr.io/image/MB-0901234567-compact2.png?amount=125000&addInfo=20261225-T01-ABCD&accountName=BEP+NHA+PHO+TRA",
    );
  });
});
