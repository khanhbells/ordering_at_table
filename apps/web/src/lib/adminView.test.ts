import type { AdminModifierGroupInfo, AdminTableInfo } from "@ordering-at-table/shared";
import { describe, expect, it } from "vitest";
import {
  buildTableGuestQrUrl,
  filterPrintableTables,
  findTableById,
  normalizeQrBaseUrl,
  parseIntInput,
  parseOptionalCoordinate,
  taxBpsToPercentString,
  taxPercentToBps,
  willOptionDeletionViolateMinSelect,
} from "./adminView.js";

describe("adminView QR URL helpers", () => {
  it("normalizes valid http/https baseUrl and rejects unsafe schemes", () => {
    expect(normalizeQrBaseUrl("https://order.bepnha.vn///")).toEqual({
      valid: true,
      url: "https://order.bepnha.vn",
    });
    expect(normalizeQrBaseUrl("javascript:alert(1)").valid).toBe(false);
    expect(normalizeQrBaseUrl("not-a-url").valid).toBe(false);
  });

  it("builds encoded guest table QR URLs", () => {
    expect(buildTableGuestQrUrl("https://order.bepnha.vn/", "abc_123-XYZ")).toBe(
      "https://order.bepnha.vn/t/abc_123-XYZ",
    );
  });
});

describe("adminView tax and numeric helpers", () => {
  it("converts tax percent to integer basis points without floating drift", () => {
    expect(taxPercentToBps("0")).toEqual({ valid: true, bps: 0 });
    expect(taxPercentToBps("8")).toEqual({ valid: true, bps: 800 });
    expect(taxPercentToBps("8.5")).toEqual({ valid: true, bps: 850 });
    expect(taxPercentToBps("10")).toEqual({ valid: true, bps: 1000 });
    expect(taxPercentToBps("101").valid).toBe(false);
    expect(taxPercentToBps("-1").valid).toBe(false);

    expect(taxBpsToPercentString(800)).toBe("8");
    expect(taxBpsToPercentString(850)).toBe("8.5");
    expect(taxBpsToPercentString(0)).toBe("0");
  });

  it("parses integer and coordinate inputs", () => {
    expect(parseIntInput("55000", { fieldLabel: "Giá", min: 0 })).toEqual({
      valid: true,
      value: 55000,
    });
    expect(parseIntInput("55.5", { fieldLabel: "Giá", min: 0 }).valid).toBe(false);
    expect(parseIntInput("101", { fieldLabel: "Số chỗ", min: 1, max: 100 }).valid).toBe(false);

    expect(parseOptionalCoordinate("", "latitude")).toEqual({ valid: true, value: null });
    expect(parseOptionalCoordinate("10.7769", "latitude")).toEqual({
      valid: true,
      value: 10.7769,
    });
    expect(parseOptionalCoordinate("95", "latitude").valid).toBe(false);
    expect(parseOptionalCoordinate("185", "longitude").valid).toBe(false);
  });
});

describe("adminView printable tables, G2 lookup, and modifier warning", () => {
  const sampleTables: AdminTableInfo[] = [
    {
      id: "t1",
      areaId: "a1",
      areaName: "Tầng 1",
      code: "B01",
      name: "Bàn 01",
      capacity: 4,
      qrToken: "tok1",
      isActive: true,
      activeSession: null,
      createdAt: "2026-12-28T00:00:00.000Z",
      updatedAt: "2026-12-28T00:00:00.000Z",
    },
    {
      id: "t2",
      areaId: null,
      areaName: null,
      code: "B02",
      name: "Bàn 02",
      capacity: 4,
      qrToken: "tok2",
      isActive: true,
      activeSession: null,
      createdAt: "2026-12-28T00:00:00.000Z",
      updatedAt: "2026-12-28T00:00:00.000Z",
    },
    {
      id: "t3",
      areaId: "a1",
      areaName: "Tầng 1",
      code: "B03",
      name: "Bàn ẩn",
      capacity: 4,
      qrToken: "tok3",
      isActive: false,
      activeSession: null,
      createdAt: "2026-12-28T00:00:00.000Z",
      updatedAt: "2026-12-28T00:00:00.000Z",
    },
  ];

  it("filters only active tables by area for QR printing and finds fresh table by ID", () => {
    expect(filterPrintableTables(sampleTables, "ALL").map((t) => t.id)).toEqual(["t1", "t2"]);
    expect(filterPrintableTables(sampleTables, "a1").map((t) => t.id)).toEqual(["t1"]);
    expect(filterPrintableTables(sampleTables, "NONE").map((t) => t.id)).toEqual(["t2"]);
    expect(findTableById(sampleTables, "t2")?.code).toBe("B02");
    expect(findTableById(sampleTables, null)).toBeNull();
  });

  it("warns when deleting an option drops remaining count below minSelect", () => {
    const group: AdminModifierGroupInfo = {
      id: "g1",
      name: "Size",
      selectionType: "SINGLE",
      isRequired: true,
      minSelect: 1,
      maxSelect: 1,
      sortOrder: 1,
      attachedItemCount: 2,
      createdAt: "2026-12-28T00:00:00.000Z",
      options: [
        { id: "o1", groupId: "g1", name: "M", priceDelta: 0, isAvailable: true, sortOrder: 1 },
      ],
    };
    expect(willOptionDeletionViolateMinSelect(group)).toBe(true);
    expect(
      willOptionDeletionViolateMinSelect({
        ...group,
        options: [
          ...group.options,
          { id: "o2", groupId: "g1", name: "L", priceDelta: 5000, isAvailable: true, sortOrder: 2 },
        ],
      }),
    ).toBe(false);
  });
});
