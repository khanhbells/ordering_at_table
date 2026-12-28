import { describe, expect, it } from "vitest";
import { buildPreparedOrderItems, normalizeOptionalText } from "./guest.orderBuilder.js";
import type { OrderableMenuItemRecord } from "./guest.repository.types.js";

const BASE_ITEM: OrderableMenuItemRecord = {
  id: "item-1",
  name: "Phở bò tái",
  basePrice: 55_000,
  isAvailable: true,
  isActive: true,
  categoryIsActive: true,
  modifierGroups: [
    {
      id: "grp-size",
      name: "Kích cỡ",
      selectionType: "SINGLE",
      isRequired: true,
      minSelect: 1,
      maxSelect: 1,
      sortOrder: 1,
      options: [
        { id: "opt-std", name: "Thường", priceDelta: 0, isAvailable: true, sortOrder: 1 },
        { id: "opt-lrg", name: "Đặc biệt", priceDelta: 15_000, isAvailable: true, sortOrder: 2 },
      ],
    },
    {
      id: "grp-extra",
      name: "Thêm",
      selectionType: "MULTIPLE",
      isRequired: false,
      minSelect: 0,
      maxSelect: 2,
      sortOrder: 2,
      options: [
        { id: "opt-egg", name: "Trứng chần", priceDelta: 10_000, isAvailable: true, sortOrder: 1 },
        { id: "opt-quẩy", name: "Quẩy", priceDelta: 5_000, isAvailable: false, sortOrder: 2 },
      ],
    },
  ],
};

describe("guest.orderBuilder", () => {
  it("normalizes optional text by trimming whitespace", () => {
    expect(normalizeOptionalText("  Ít hành  ")).toBe("Ít hành");
    expect(normalizeOptionalText("   ")).toBeNull();
    expect(normalizeOptionalText(undefined)).toBeNull();
  });

  it("builds immutable integer snapshots with modifier price deltas", () => {
    const result = buildPreparedOrderItems(
      [
        {
          menuItemId: "item-1",
          quantity: 2,
          modifierOptionIds: ["opt-lrg", "opt-egg"],
          note: "  Không hành  ",
        },
      ],
      [BASE_ITEM],
    );

    expect(result).toEqual({
      ok: true,
      items: [
        {
          menuItemId: "item-1",
          itemNameSnapshot: "Phở bò tái",
          unitPriceSnapshot: 55_000,
          modifiersPriceTotal: 25_000,
          modifiersSnapshot: [
            { group: "Kích cỡ", option: "Đặc biệt", price_delta: 15_000 },
            { group: "Thêm", option: "Trứng chần", price_delta: 10_000 },
          ],
          quantity: 2,
          lineTotal: 160_000,
          note: "Không hành",
        },
      ],
    });
  });

  it("returns INVALID_MODIFIER_SELECTION immediately when modifier constraints fail", () => {
    const result = buildPreparedOrderItems(
      [{ menuItemId: "item-1", quantity: 1, modifierOptionIds: [] }],
      [BASE_ITEM],
    );

    expect(result.ok).toBe(false);
    if (!result.ok && result.code === "INVALID_MODIFIER_SELECTION") {
      expect(result.details).toMatchObject({
        menuItemId: "item-1",
        itemName: "Phở bò tái",
        groupId: "grp-size",
      });
    } else {
      throw new Error("Expected INVALID_MODIFIER_SELECTION");
    }
  });

  it("collects deduplicated unavailable items and modifier options", () => {
    const outOfStockItem: OrderableMenuItemRecord = {
      ...BASE_ITEM,
      id: "item-oos",
      name: "Bún chả",
      isAvailable: false,
      modifierGroups: [],
    };
    const inactiveCatItem: OrderableMenuItemRecord = {
      ...BASE_ITEM,
      id: "item-inactive",
      name: "Trà đá",
      categoryIsActive: false,
      modifierGroups: [],
    };

    const result = buildPreparedOrderItems(
      [
        { menuItemId: "missing-id", quantity: 1, modifierOptionIds: [] },
        { menuItemId: "missing-id", quantity: 2, modifierOptionIds: [] },
        { menuItemId: "item-oos", quantity: 1, modifierOptionIds: [] },
        { menuItemId: "item-inactive", quantity: 1, modifierOptionIds: [] },
        { menuItemId: "item-1", quantity: 1, modifierOptionIds: ["opt-std", "opt-quẩy"] },
      ],
      [BASE_ITEM, outOfStockItem, inactiveCatItem],
    );

    expect(result).toEqual({
      ok: false,
      code: "ITEM_UNAVAILABLE",
      unavailableItems: [
        { type: "MENU_ITEM", menuItemId: "missing-id", itemName: null, reason: "NOT_FOUND" },
        { type: "MENU_ITEM", menuItemId: "item-oos", itemName: "Bún chả", reason: "OUT_OF_STOCK" },
        {
          type: "MENU_ITEM",
          menuItemId: "item-inactive",
          itemName: "Trà đá",
          reason: "INACTIVE",
        },
        {
          type: "MODIFIER_OPTION",
          menuItemId: "item-1",
          itemName: "Phở bò tái",
          modifierOptionId: "opt-quẩy",
          optionName: "Quẩy",
          reason: "OUT_OF_STOCK",
        },
      ],
    });
  });
});
