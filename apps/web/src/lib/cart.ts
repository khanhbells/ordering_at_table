import {
  GUEST_DEVICE_ID_MAX_LENGTH,
  GUEST_NAME_MAX_LENGTH,
  type GuestMenuItem,
  MAX_CART_ITEM_QUANTITY,
  ORDER_ITEM_NOTE_MAX_LENGTH,
  ORDER_NOTE_MAX_LENGTH,
  validateModifierGroupSelections,
} from "@ordering-at-table/shared";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface CartModifierSummary {
  groupName: string;
  optionName: string;
  priceDelta: number;
}

export interface CartItem {
  cartKey: string;
  menuItemId: string;
  menuItemName: string;
  unitPrice: number;
  modifierOptionIds: string[];
  modifiersSummary: CartModifierSummary[];
  modifiersPriceTotal: number;
  quantity: number;
  note: string | null;
}

export interface AddToCartResult {
  ok: true;
  items: CartItem[];
}

export interface AddToCartError {
  ok: false;
  message: string;
}

const GUEST_DEVICE_ID_KEY = "oat_guest_device_id";
const GUEST_NAME_KEY = "oat_guest_name";
const CART_KEY_PREFIX = "oat_cart_";

function getBrowserStorage(): StorageLike | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function getCartStorageKey(sessionId: string): string {
  return `${CART_KEY_PREFIX}${sessionId}`;
}

export function normalizeBoundedNote(
  value: string | null | undefined,
  maxLength: number,
): { valid: true; note: string | null } | { valid: false; message: string } {
  const raw = value ?? "";
  if (raw.length > maxLength) {
    return {
      valid: false,
      message: `Ghi chú không được vượt quá ${maxLength} ký tự.`,
    };
  }
  const trimmed = raw.trim();
  return {
    valid: true,
    note: trimmed.length > 0 ? trimmed : null,
  };
}

export function clampTextLength(value: string, maxLength: number): string {
  return value.length > maxLength ? value.slice(0, maxLength) : value;
}

export function clampOrderNote(value: string): string {
  return clampTextLength(value, ORDER_NOTE_MAX_LENGTH);
}

export function clampOrderItemNote(value: string): string {
  return clampTextLength(value, ORDER_ITEM_NOTE_MAX_LENGTH);
}

export function clampGuestName(value: string): string {
  return clampTextLength(value, GUEST_NAME_MAX_LENGTH);
}

export function buildCartItemKey(
  menuItemId: string,
  modifierOptionIds: readonly string[],
  normalizedNote: string | null,
): string {
  const sortedOptionIds = [...modifierOptionIds].sort();
  return JSON.stringify([menuItemId, sortedOptionIds, normalizedNote ?? ""]);
}

export function addItemToCart(
  currentCart: readonly CartItem[],
  input: {
    item: GuestMenuItem;
    modifierOptionIds: readonly string[];
    quantity: number;
    note?: string | null;
  },
): AddToCartResult | AddToCartError {
  if (!input.item.isAvailable) {
    return {
      ok: false,
      message: "Món này hiện đã hết hàng.",
    };
  }

  const normalizedQuantity = Math.floor(input.quantity);
  if (!Number.isFinite(normalizedQuantity) || normalizedQuantity < 1) {
    return {
      ok: false,
      message: "Số lượng phải lớn hơn hoặc bằng 1.",
    };
  }

  const noteResult = normalizeBoundedNote(input.note, ORDER_ITEM_NOTE_MAX_LENGTH);
  if (!noteResult.valid) {
    return {
      ok: false,
      message: noteResult.message,
    };
  }

  const selectionResult = validateModifierGroupSelections(
    input.item.modifierGroups,
    input.modifierOptionIds,
  );
  if (!selectionResult.valid) {
    return {
      ok: false,
      message: selectionResult.message,
    };
  }

  for (const { option } of selectionResult.selectedOptions) {
    if (!option.isAvailable) {
      return {
        ok: false,
        message: `Tùy chọn "${option.name}" hiện đã hết.`,
      };
    }
  }

  const sortedOptionIds = selectionResult.selectedOptions.map(({ option }) => option.id).sort();
  const cartKey = buildCartItemKey(input.item.id, sortedOptionIds, noteResult.note);

  const modifiersSummary: CartModifierSummary[] = selectionResult.selectedOptions.map(
    ({ group, option }) => ({
      groupName: group.name,
      optionName: option.name,
      priceDelta: option.priceDelta,
    }),
  );
  const modifiersPriceTotal = selectionResult.selectedOptions.reduce(
    (sum, { option }) => sum + option.priceDelta,
    0,
  );

  const existingIndex = currentCart.findIndex((line) => line.cartKey === cartKey);
  if (existingIndex >= 0) {
    const nextCart = currentCart.map((line, index) => {
      if (index !== existingIndex) {
        return line;
      }
      const nextQuantity = Math.min(MAX_CART_ITEM_QUANTITY, line.quantity + normalizedQuantity);
      return {
        ...line,
        menuItemName: input.item.name,
        unitPrice: input.item.basePrice,
        modifiersSummary,
        modifiersPriceTotal,
        quantity: nextQuantity,
      };
    });
    return { ok: true, items: nextCart };
  }

  const newLine: CartItem = {
    cartKey,
    menuItemId: input.item.id,
    menuItemName: input.item.name,
    unitPrice: input.item.basePrice,
    modifierOptionIds: sortedOptionIds,
    modifiersSummary,
    modifiersPriceTotal,
    quantity: Math.min(MAX_CART_ITEM_QUANTITY, normalizedQuantity),
    note: noteResult.note,
  };

  return {
    ok: true,
    items: [...currentCart, newLine],
  };
}

export function updateCartItemQuantity(
  currentCart: readonly CartItem[],
  cartKey: string,
  nextQuantity: number,
): CartItem[] {
  const normalized = Math.floor(nextQuantity);
  if (!Number.isFinite(normalized) || normalized <= 0) {
    return currentCart.filter((line) => line.cartKey !== cartKey);
  }
  const clamped = Math.min(MAX_CART_ITEM_QUANTITY, normalized);
  return currentCart.map((line) =>
    line.cartKey === cartKey ? { ...line, quantity: clamped } : line,
  );
}

export function removeCartItem(currentCart: readonly CartItem[], cartKey: string): CartItem[] {
  return currentCart.filter((line) => line.cartKey !== cartKey);
}

export function calculateCartTotals(cart: readonly CartItem[]): {
  totalQuantity: number;
  subtotalAmount: number;
} {
  let totalQuantity = 0;
  let subtotalAmount = 0;
  for (const line of cart) {
    totalQuantity += line.quantity;
    subtotalAmount += (line.unitPrice + line.modifiersPriceTotal) * line.quantity;
  }
  return { totalQuantity, subtotalAmount };
}

export function loadCartForSession(sessionId: string, storage?: StorageLike): CartItem[] {
  const target = storage ?? getBrowserStorage();
  if (!target || !sessionId) {
    return [];
  }
  try {
    const raw = target.getItem(getCartStorageKey(sessionId));
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(isValidCartItem);
  } catch {
    return [];
  }
}

function isValidCartItem(value: unknown): value is CartItem {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Partial<CartItem>;
  return (
    typeof candidate.cartKey === "string" &&
    typeof candidate.menuItemId === "string" &&
    typeof candidate.menuItemName === "string" &&
    typeof candidate.unitPrice === "number" &&
    Number.isInteger(candidate.unitPrice) &&
    candidate.unitPrice >= 0 &&
    Array.isArray(candidate.modifierOptionIds) &&
    Array.isArray(candidate.modifiersSummary) &&
    typeof candidate.modifiersPriceTotal === "number" &&
    Number.isInteger(candidate.modifiersPriceTotal) &&
    candidate.modifiersPriceTotal >= 0 &&
    typeof candidate.quantity === "number" &&
    Number.isInteger(candidate.quantity) &&
    candidate.quantity >= 1 &&
    candidate.quantity <= MAX_CART_ITEM_QUANTITY &&
    (candidate.note === null || typeof candidate.note === "string")
  );
}

export function saveCartForSession(
  sessionId: string,
  items: readonly CartItem[],
  storage?: StorageLike,
): void {
  const target = storage ?? getBrowserStorage();
  if (!target || !sessionId) {
    return;
  }
  try {
    if (items.length === 0) {
      target.removeItem(getCartStorageKey(sessionId));
    } else {
      target.setItem(getCartStorageKey(sessionId), JSON.stringify(items));
    }
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function clearCartForSession(sessionId: string, storage?: StorageLike): void {
  const target = storage ?? getBrowserStorage();
  if (!target || !sessionId) {
    return;
  }
  try {
    target.removeItem(getCartStorageKey(sessionId));
  } catch {
    // Ignore storage errors
  }
}

export function getOrCreateGuestDeviceId(storage?: StorageLike): string {
  const target = storage ?? getBrowserStorage();
  const existing = target?.getItem(GUEST_DEVICE_ID_KEY)?.trim();
  if (existing && existing.length <= GUEST_DEVICE_ID_MAX_LENGTH) {
    return existing;
  }
  const generated =
    typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `guest-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
  const bounded = generated.slice(0, GUEST_DEVICE_ID_MAX_LENGTH);
  try {
    target?.setItem(GUEST_DEVICE_ID_KEY, bounded);
  } catch {
    // Ignore storage errors
  }
  return bounded;
}

export function loadStoredGuestName(storage?: StorageLike): string {
  const target = storage ?? getBrowserStorage();
  try {
    return clampGuestName(target?.getItem(GUEST_NAME_KEY) ?? "");
  } catch {
    return "";
  }
}

export function saveStoredGuestName(name: string, storage?: StorageLike): void {
  const target = storage ?? getBrowserStorage();
  if (!target) {
    return;
  }
  try {
    const trimmed = clampGuestName(name).trim();
    if (trimmed) {
      target.setItem(GUEST_NAME_KEY, trimmed);
    } else {
      target.removeItem(GUEST_NAME_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}
