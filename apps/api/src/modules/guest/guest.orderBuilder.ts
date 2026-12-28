import {
  type CreateGuestOrderBody,
  type ModifierSnapshotItem,
  type UnavailableOrderItemDetail,
  validateModifierGroupSelections,
} from "@ordering-at-table/shared";
import type {
  CreateOrderItemRecordInput,
  OrderableMenuItemRecord,
} from "./guest.repository.types.js";

export type OrderItemInput = CreateGuestOrderBody["items"][number];

export type BuildPreparedOrderItemsResult =
  | { ok: true; items: CreateOrderItemRecordInput[] }
  | {
      ok: false;
      code: "INVALID_MODIFIER_SELECTION";
      message: string;
      details: Record<string, unknown>;
    }
  | {
      ok: false;
      code: "ITEM_UNAVAILABLE";
      unavailableItems: UnavailableOrderItemDetail[];
    };

type SingleItemPreparation =
  | { kind: "PREPARED"; item: CreateOrderItemRecordInput }
  | { kind: "UNAVAILABLE"; details: UnavailableOrderItemDetail[] }
  | { kind: "INVALID_MODIFIER"; message: string; details: Record<string, unknown> };

export function normalizeOptionalText(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

function appendUniqueUnavailableItem(
  list: UnavailableOrderItemDetail[],
  seenKeys: Set<string>,
  detail: UnavailableOrderItemDetail,
): void {
  const key = `${detail.type}:${detail.menuItemId}:${detail.modifierOptionId ?? ""}`;
  if (seenKeys.has(key)) {
    return;
  }
  seenKeys.add(key);
  list.push(detail);
}

function getMenuItemUnavailableDetail(
  menuItemId: string,
  dbItem: OrderableMenuItemRecord | undefined,
): UnavailableOrderItemDetail | null {
  if (!dbItem) {
    return {
      type: "MENU_ITEM",
      menuItemId,
      itemName: null,
      reason: "NOT_FOUND",
    };
  }
  if (!dbItem.isActive || !dbItem.categoryIsActive) {
    return {
      type: "MENU_ITEM",
      menuItemId: dbItem.id,
      itemName: dbItem.name,
      reason: "INACTIVE",
    };
  }
  if (!dbItem.isAvailable) {
    return {
      type: "MENU_ITEM",
      menuItemId: dbItem.id,
      itemName: dbItem.name,
      reason: "OUT_OF_STOCK",
    };
  }
  return null;
}

function buildOrderItemSnapshot(
  dbItem: OrderableMenuItemRecord,
  itemInput: OrderItemInput,
  selectedOptions: Array<{
    group: { name: string };
    option: { name: string; priceDelta: number };
  }>,
): CreateOrderItemRecordInput {
  const modifiersSnapshot: ModifierSnapshotItem[] = selectedOptions.map(({ group, option }) => ({
    group: group.name,
    option: option.name,
    price_delta: option.priceDelta,
  }));
  const modifiersPriceTotal = selectedOptions.reduce(
    (sum, { option }) => sum + option.priceDelta,
    0,
  );
  const unitPriceSnapshot = dbItem.basePrice;
  const lineTotal = (unitPriceSnapshot + modifiersPriceTotal) * itemInput.quantity;

  return {
    menuItemId: dbItem.id,
    itemNameSnapshot: dbItem.name,
    unitPriceSnapshot,
    modifiersPriceTotal,
    modifiersSnapshot,
    quantity: itemInput.quantity,
    lineTotal,
    note: normalizeOptionalText(itemInput.note),
  };
}

function prepareSingleOrderItem(
  itemInput: OrderItemInput,
  dbItem: OrderableMenuItemRecord | undefined,
): SingleItemPreparation {
  const unavailableDetail = getMenuItemUnavailableDetail(itemInput.menuItemId, dbItem);
  if (unavailableDetail || !dbItem) {
    return { kind: "UNAVAILABLE", details: unavailableDetail ? [unavailableDetail] : [] };
  }

  const selectionResult = validateModifierGroupSelections(
    dbItem.modifierGroups,
    itemInput.modifierOptionIds,
  );
  if (!selectionResult.valid) {
    return {
      kind: "INVALID_MODIFIER",
      message: selectionResult.message,
      details: {
        menuItemId: dbItem.id,
        itemName: dbItem.name,
        ...(selectionResult.groupId ? { groupId: selectionResult.groupId } : {}),
        ...(selectionResult.groupName ? { groupName: selectionResult.groupName } : {}),
        ...(selectionResult.optionId ? { optionId: selectionResult.optionId } : {}),
      },
    };
  }

  const unavailableOptions = selectionResult.selectedOptions.filter(
    ({ option }) => !option.isAvailable,
  );
  if (unavailableOptions.length > 0) {
    return {
      kind: "UNAVAILABLE",
      details: unavailableOptions.map(({ option }) => ({
        type: "MODIFIER_OPTION",
        menuItemId: dbItem.id,
        itemName: dbItem.name,
        modifierOptionId: option.id,
        optionName: option.name,
        reason: "OUT_OF_STOCK",
      })),
    };
  }

  return {
    kind: "PREPARED",
    item: buildOrderItemSnapshot(dbItem, itemInput, selectionResult.selectedOptions),
  };
}

/**
 * Validates requested menu items and modifier selections against store catalog records
 * and builds immutable order item price/modifier snapshots.
 */
export function buildPreparedOrderItems(
  inputItems: OrderItemInput[],
  dbItems: OrderableMenuItemRecord[],
): BuildPreparedOrderItemsResult {
  const dbItemMap = new Map(dbItems.map((item) => [item.id, item]));
  const unavailableItems: UnavailableOrderItemDetail[] = [];
  const seenUnavailableKeys = new Set<string>();
  const preparedItems: CreateOrderItemRecordInput[] = [];

  for (const itemInput of inputItems) {
    const result = prepareSingleOrderItem(itemInput, dbItemMap.get(itemInput.menuItemId));
    if (result.kind === "INVALID_MODIFIER") {
      return {
        ok: false,
        code: "INVALID_MODIFIER_SELECTION",
        message: result.message,
        details: result.details,
      };
    }
    if (result.kind === "UNAVAILABLE") {
      for (const detail of result.details) {
        appendUniqueUnavailableItem(unavailableItems, seenUnavailableKeys, detail);
      }
      continue;
    }
    preparedItems.push(result.item);
  }

  if (unavailableItems.length > 0) {
    return {
      ok: false,
      code: "ITEM_UNAVAILABLE",
      unavailableItems,
    };
  }

  return { ok: true, items: preparedItems };
}
