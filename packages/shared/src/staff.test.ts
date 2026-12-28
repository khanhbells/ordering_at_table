import { describe, expect, it } from "vitest";
import { MAX_DISCOUNT_AMOUNT_VND, PG_INT4_MAX } from "./constants.js";
import {
  CANCEL_REASON_MAX_LENGTH,
  checkoutSessionBodySchema,
  deriveOrderStatusFromItems,
  getAllowedOrderActions,
  getAllowedOrderItemTargets,
  staffBoardQuerySchema,
  staffLoginBodySchema,
  updateAvailabilityBodySchema,
  updateOrderItemStatusBodySchema,
  updateOrderStatusBodySchema,
} from "./staff.js";

describe("deriveOrderStatusFromItems", () => {
  it("returns CANCELLED when all items are CANCELLED (non-REJECTED order)", () => {
    expect(deriveOrderStatusFromItems("CONFIRMED", ["CANCELLED", "CANCELLED"])).toBe("CANCELLED");
    expect(deriveOrderStatusFromItems("PENDING", ["CANCELLED"])).toBe("CANCELLED");
  });

  it("keeps REJECTED order as REJECTED", () => {
    expect(deriveOrderStatusFromItems("REJECTED", ["CANCELLED"])).toBe("REJECTED");
  });

  it("keeps PENDING order as PENDING while at least one item is active", () => {
    expect(deriveOrderStatusFromItems("PENDING", ["PENDING", "CANCELLED"])).toBe("PENDING");
  });

  it("returns SERVED when all active items are SERVED", () => {
    expect(deriveOrderStatusFromItems("READY", ["SERVED", "CANCELLED"])).toBe("SERVED");
    expect(deriveOrderStatusFromItems("PREPARING", ["SERVED", "SERVED"])).toBe("SERVED");
  });

  it("returns READY when all active items are READY or SERVED with at least one READY", () => {
    expect(deriveOrderStatusFromItems("PREPARING", ["READY", "SERVED", "CANCELLED"])).toBe("READY");
    expect(deriveOrderStatusFromItems("CONFIRMED", ["READY"])).toBe("READY");
  });

  it("returns PREPARING when at least one active item is PREPARING/READY/SERVED alongside PENDING", () => {
    expect(deriveOrderStatusFromItems("CONFIRMED", ["PREPARING", "PENDING"])).toBe("PREPARING");
    expect(deriveOrderStatusFromItems("CONFIRMED", ["READY", "PENDING"])).toBe("PREPARING");
    expect(deriveOrderStatusFromItems("PREPARING", ["SERVED", "PENDING"])).toBe("PREPARING");
  });

  it("returns CONFIRMED when all active items are PENDING on a confirmed order", () => {
    expect(deriveOrderStatusFromItems("CONFIRMED", ["PENDING", "CANCELLED"])).toBe("CONFIRMED");
  });
});

describe("getAllowedOrderActions", () => {
  it("allows CONFIRM and REJECT only on PENDING", () => {
    expect(getAllowedOrderActions("PENDING", ["PENDING"])).toEqual(["CONFIRM", "REJECT"]);
  });

  it("forbids CANCEL once any item is SERVED", () => {
    expect(getAllowedOrderActions("PREPARING", ["SERVED", "PREPARING"])).toEqual([
      "MARK_READY",
      "MARK_SERVED",
    ]);
    expect(getAllowedOrderActions("READY", ["SERVED", "READY"])).toEqual(["MARK_SERVED"]);
  });

  it("allows CANCEL before any item is SERVED", () => {
    expect(getAllowedOrderActions("CONFIRMED", ["PENDING"])).toEqual([
      "START_PREPARING",
      "MARK_READY",
      "CANCEL",
    ]);
    expect(getAllowedOrderActions("READY", ["READY", "CANCELLED"])).toEqual([
      "MARK_SERVED",
      "CANCEL",
    ]);
  });

  it("returns empty array for terminal states", () => {
    expect(getAllowedOrderActions("SERVED", ["SERVED"])).toEqual([]);
    expect(getAllowedOrderActions("REJECTED", ["CANCELLED"])).toEqual([]);
    expect(getAllowedOrderActions("CANCELLED", ["CANCELLED"])).toEqual([]);
  });
});

describe("getAllowedOrderItemTargets", () => {
  it("blocks advancing item while parent order is PENDING", () => {
    expect(getAllowedOrderItemTargets("PENDING", "PENDING")).toEqual(["CANCELLED"]);
  });

  it("follows PENDING -> PREPARING -> READY -> SERVED plus CANCELLED", () => {
    expect(getAllowedOrderItemTargets("CONFIRMED", "PENDING")).toEqual(["PREPARING", "CANCELLED"]);
    expect(getAllowedOrderItemTargets("PREPARING", "PREPARING")).toEqual(["READY", "CANCELLED"]);
    expect(getAllowedOrderItemTargets("READY", "READY")).toEqual(["SERVED", "CANCELLED"]);
    expect(getAllowedOrderItemTargets("READY", "SERVED")).toEqual([]);
    expect(getAllowedOrderItemTargets("CONFIRMED", "CANCELLED")).toEqual([]);
  });
});

describe("staff Zod schemas", () => {
  it("normalizes email and validates password in staffLoginBodySchema", () => {
    const parsed = staffLoginBodySchema.parse({
      email: "  Admin@BepNha.Local ",
      password: "secret",
    });
    expect(parsed.email).toBe("admin@bepnha.local");
    expect(() => staffLoginBodySchema.parse({ email: "bad", password: "1" })).toThrow();
  });

  it("validates includeHistory query strictly", () => {
    expect(staffBoardQuerySchema.parse({}).includeHistory).toBe(false);
    expect(staffBoardQuerySchema.parse({ includeHistory: "true" }).includeHistory).toBe(true);
    expect(() => staffBoardQuerySchema.parse({ includeHistory: "yes" })).toThrow();
  });

  it("requires non-empty cancelReason <= 200 chars for REJECT/CANCEL and item CANCELLED", () => {
    expect(() => updateOrderStatusBodySchema.parse({ action: "REJECT" })).toThrow();
    expect(() =>
      updateOrderStatusBodySchema.parse({ action: "CANCEL", cancelReason: "   " }),
    ).toThrow();
    expect(() =>
      updateOrderStatusBodySchema.parse({
        action: "REJECT",
        cancelReason: "a".repeat(CANCEL_REASON_MAX_LENGTH + 1),
      }),
    ).toThrow();

    const validReject = updateOrderStatusBodySchema.parse({
      action: "REJECT",
      cancelReason: "  Hết nguyên liệu  ",
    });
    expect(validReject.cancelReason).toBe("Hết nguyên liệu");

    expect(() => updateOrderItemStatusBodySchema.parse({ status: "CANCELLED" })).toThrow();
    expect(
      updateOrderItemStatusBodySchema.parse({
        status: "CANCELLED",
        cancelReason: "Khách báo hủy",
      }).cancelReason,
    ).toBe("Khách báo hủy");
  });

  it("validates updateAvailabilityBodySchema", () => {
    expect(updateAvailabilityBodySchema.parse({ isAvailable: false })).toEqual({
      isAvailable: false,
    });
  });

  it("enforces MAX_DISCOUNT_AMOUNT_VND on checkoutSessionBodySchema (AC-10)", () => {
    expect(
      checkoutSessionBodySchema.parse({
        method: "CASH",
        discountAmount: MAX_DISCOUNT_AMOUNT_VND,
      }).discountAmount,
    ).toBe(MAX_DISCOUNT_AMOUNT_VND);
    expect(
      checkoutSessionBodySchema.safeParse({
        method: "CASH",
        discountAmount: MAX_DISCOUNT_AMOUNT_VND + 1,
      }).success,
    ).toBe(false);
    expect(
      checkoutSessionBodySchema.safeParse({
        method: "CASH",
        discountAmount: PG_INT4_MAX + 1,
      }).success,
    ).toBe(false);
  });
});
