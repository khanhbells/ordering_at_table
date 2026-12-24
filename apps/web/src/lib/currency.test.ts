import { describe, expect, it } from "vitest";
import { formatVnd } from "./currency.js";

describe("formatVnd", () => {
  it("formats integer VND values with Vietnamese grouping", () => {
    expect(formatVnd(0)).toBe("0 ₫");
    expect(formatVnd(35000)).toBe("35.000 ₫");
    expect(formatVnd(1250000)).toBe("1.250.000 ₫");
  });

  it("rejects non-integer amounts to protect currency invariant", () => {
    expect(() => formatVnd(35000.5)).toThrow(RangeError);
  });
});
