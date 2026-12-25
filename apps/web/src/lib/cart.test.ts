import {
  type GuestMenuItem,
  ORDER_ITEM_NOTE_MAX_LENGTH,
  ORDER_NOTE_MAX_LENGTH,
} from "@ordering-at-table/shared";
import { describe, expect, it } from "vitest";
import {
  type StorageLike,
  addItemToCart,
  calculateCartTotals,
  clampOrderItemNote,
  clampOrderNote,
  clearCartForSession,
  getOrCreateGuestDeviceId,
  loadCartForSession,
  removeCartItem,
  saveCartForSession,
  updateCartItemQuantity,
} from "./cart.js";

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

const samplePho: GuestMenuItem = {
  id: "50000000-0000-4000-8000-000000000001",
  categoryId: "40000000-0000-4000-8000-000000000001",
  name: "Phở Bò Đặc Biệt",
  description: null,
  basePrice: 65000,
  imageUrl: null,
  isAvailable: true,
  sortOrder: 1,
  modifierGroups: [
    {
      id: "60000000-0000-4000-8000-000000000004",
      name: "Kích cỡ tô",
      selectionType: "SINGLE",
      isRequired: true,
      minSelect: 1,
      maxSelect: 1,
      sortOrder: 1,
      options: [
        {
          id: "70000000-0000-4000-8000-000000000009",
          name: "Tô thường",
          priceDelta: 0,
          isAvailable: true,
          sortOrder: 1,
        },
        {
          id: "70000000-0000-4000-8000-000000000010",
          name: "Tô đặc biệt",
          priceDelta: 15000,
          isAvailable: true,
          sortOrder: 2,
        },
      ],
    },
    {
      id: "60000000-0000-4000-8000-000000000003",
      name: "Topping",
      selectionType: "MULTIPLE",
      isRequired: false,
      minSelect: 0,
      maxSelect: 2,
      sortOrder: 2,
      options: [
        {
          id: "70000000-0000-4000-8000-000000000006",
          name: "Quẩy",
          priceDelta: 6000,
          isAvailable: true,
          sortOrder: 1,
        },
        {
          id: "70000000-0000-4000-8000-000000000007",
          name: "Trứng chần",
          priceDelta: 8000,
          isAvailable: true,
          sortOrder: 2,
        },
        {
          id: "70000000-0000-4000-8000-000000000008",
          name: "Tiết chần",
          priceDelta: 10000,
          isAvailable: false,
          sortOrder: 3,
        },
      ],
    },
  ],
};

describe("cart helpers (SPEC-002 AC-9)", () => {
  it("merges identical items (same item, sorted modifiers, trimmed note) and splits different ones", () => {
    const first = addItemToCart([], {
      item: samplePho,
      modifierOptionIds: [
        "70000000-0000-4000-8000-000000000007",
        "70000000-0000-4000-8000-000000000010",
      ],
      quantity: 1,
      note: "  Không hành  ",
    });
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }

    // Same modifiers in different input order & same trimmed note -> merges
    const second = addItemToCart(first.items, {
      item: samplePho,
      modifierOptionIds: [
        "70000000-0000-4000-8000-000000000010",
        "70000000-0000-4000-8000-000000000007",
      ],
      quantity: 2,
      note: "Không hành",
    });
    expect(second.ok).toBe(true);
    if (!second.ok) {
      return;
    }
    expect(second.items).toHaveLength(1);
    expect(second.items[0]?.quantity).toBe(3);

    // Different note -> splits into second line
    const third = addItemToCart(second.items, {
      item: samplePho,
      modifierOptionIds: [
        "70000000-0000-4000-8000-000000000010",
        "70000000-0000-4000-8000-000000000007",
      ],
      quantity: 1,
      note: "Nhiều hành",
    });
    expect(third.ok).toBe(true);
    if (!third.ok) {
      return;
    }
    expect(third.items).toHaveLength(2);

    // (65000 + 15000 + 8000) * 4 = 352000
    const totals = calculateCartTotals(third.items);
    expect(totals.totalQuantity).toBe(4);
    expect(totals.subtotalAmount).toBe(352000);
  });

  it("validates modifier constraints, sold-out options, and item availability", () => {
    const missingRequired = addItemToCart([], {
      item: samplePho,
      modifierOptionIds: [],
      quantity: 1,
    });
    expect(missingRequired.ok).toBe(false);

    const soldOutOption = addItemToCart([], {
      item: samplePho,
      modifierOptionIds: [
        "70000000-0000-4000-8000-000000000009",
        "70000000-0000-4000-8000-000000000008",
      ],
      quantity: 1,
    });
    expect(soldOutOption.ok).toBe(false);

    const soldOutItem = addItemToCart([], {
      item: { ...samplePho, isAvailable: false },
      modifierOptionIds: ["70000000-0000-4000-8000-000000000009"],
      quantity: 1,
    });
    expect(soldOutItem.ok).toBe(false);
  });

  it("scopes localStorage persistence by sessionId and updates/removes quantities cleanly", () => {
    const storage = createMemoryStorage();
    const added = addItemToCart([], {
      item: samplePho,
      modifierOptionIds: ["70000000-0000-4000-8000-000000000009"],
      quantity: 2,
    });
    expect(added.ok).toBe(true);
    if (!added.ok) {
      return;
    }

    saveCartForSession("session-1", added.items, storage);
    expect(loadCartForSession("session-1", storage)).toHaveLength(1);
    expect(loadCartForSession("session-2", storage)).toEqual([]);

    const lineKey = added.items[0]?.cartKey ?? "";
    const updated = updateCartItemQuantity(added.items, lineKey, 5);
    expect(updated[0]?.quantity).toBe(5);

    const zeroed = updateCartItemQuantity(updated, lineKey, 0);
    expect(zeroed).toHaveLength(0);

    const removed = removeCartItem(updated, lineKey);
    expect(removed).toHaveLength(0);

    clearCartForSession("session-1", storage);
    expect(loadCartForSession("session-1", storage)).toEqual([]);
  });

  it("enforces item/order note limits and generates persistent guestDeviceId", () => {
    const tooLongItemNote = addItemToCart([], {
      item: samplePho,
      modifierOptionIds: ["70000000-0000-4000-8000-000000000009"],
      quantity: 1,
      note: "a".repeat(ORDER_ITEM_NOTE_MAX_LENGTH + 1),
    });
    expect(tooLongItemNote.ok).toBe(false);

    expect(clampOrderItemNote("x".repeat(ORDER_ITEM_NOTE_MAX_LENGTH + 50))).toHaveLength(
      ORDER_ITEM_NOTE_MAX_LENGTH,
    );
    expect(clampOrderNote("y".repeat(ORDER_NOTE_MAX_LENGTH + 50))).toHaveLength(
      ORDER_NOTE_MAX_LENGTH,
    );

    const storage = createMemoryStorage();
    const id1 = getOrCreateGuestDeviceId(storage);
    const id2 = getOrCreateGuestDeviceId(storage);
    expect(id1.length).toBeGreaterThan(0);
    expect(id1).toBe(id2);
  });
});
