/**
 * Guest Domain Pure Validators & Pricing Helpers.
 *
 * Responsibility:
 * - Provides deterministic, side-effect-free validation of menu item modifier selections and
 *   running session subtotal aggregation shared between API order building and Web UI previews.
 *
 * Flow:
 * - Selected modifier IDs -> deduplication check -> catalog membership check -> per-group cardinality rules -> ordered result.
 * - Session orders -> exclude REJECTED/CANCELLED orders and CANCELLED items -> integer VND sum.
 *
 * Key Invariants / Edge Cases:
 * - Returned `selectedOptions` are ordered deterministically by catalog group and option order so
 *   order snapshots and client cart line keys match consistently.
 * - Duplicate or unknown modifier option IDs are rejected immediately before per-group checks.
 */

import type { OrderItemStatus, OrderStatus } from "../constants.js";
import type {
  GuestModifierGroup,
  GuestModifierOption,
  ModifierSelectionValidationResult,
} from "./types.js";

function collectUniqueOptionIds(
  selectedOptionIds: readonly string[],
): { valid: true; uniqueIds: Set<string> } | { valid: false; optionId: string } {
  const uniqueIds = new Set<string>();
  for (const optionId of selectedOptionIds) {
    if (uniqueIds.has(optionId)) {
      return { valid: false, optionId };
    }
    uniqueIds.add(optionId);
  }
  return { valid: true, uniqueIds };
}

function findUnknownOptionId(
  modifierGroups: readonly GuestModifierGroup[],
  uniqueIds: ReadonlySet<string>,
): string | null {
  const knownOptionIds = new Set<string>();
  for (const group of modifierGroups) {
    for (const option of group.options) {
      knownOptionIds.add(option.id);
    }
  }
  for (const optionId of uniqueIds) {
    if (!knownOptionIds.has(optionId)) {
      return optionId;
    }
  }
  return null;
}

function validateModifierGroupSelection(
  group: GuestModifierGroup,
  uniqueIds: ReadonlySet<string>,
):
  | { valid: true; matched: GuestModifierOption[] }
  | { valid: false; message: string; groupId: string; groupName: string } {
  const matched = group.options.filter((option) => uniqueIds.has(option.id));
  if (group.selectionType === "SINGLE" && matched.length > 1) {
    return {
      valid: false,
      message: `Nhóm "${group.name}" chỉ được chọn tối đa 1 tùy chọn.`,
      groupId: group.id,
      groupName: group.name,
    };
  }

  const effectiveMin = Math.max(group.minSelect, group.isRequired ? 1 : 0);
  if (matched.length < effectiveMin) {
    return {
      valid: false,
      message: `Nhóm "${group.name}" yêu cầu chọn ít nhất ${effectiveMin} tùy chọn.`,
      groupId: group.id,
      groupName: group.name,
    };
  }

  if (matched.length > group.maxSelect) {
    return {
      valid: false,
      message: `Nhóm "${group.name}" chỉ được chọn tối đa ${group.maxSelect} tùy chọn.`,
      groupId: group.id,
      groupName: group.name,
    };
  }

  return { valid: true, matched };
}

/**
 * Validates selected `modifierOptionIds` against a menu item's `modifierGroups` rules
 * (duplicate IDs, unknown IDs, SINGLE constraint, `isRequired`, `minSelect`, `maxSelect`).
 * Returns selected options ordered deterministically by group and option order.
 */
export function validateModifierGroupSelections(
  modifierGroups: GuestModifierGroup[],
  selectedOptionIds: readonly string[],
): ModifierSelectionValidationResult {
  // Step 1: Reject duplicate option IDs so the same paid modifier cannot be double-counted.
  const collected = collectUniqueOptionIds(selectedOptionIds);
  if (!collected.valid) {
    return {
      valid: false,
      message: "Tùy chọn bị trùng lặp trong cùng một món.",
      optionId: collected.optionId,
    };
  }

  // Step 2: Reject option IDs that do not belong to any modifier group attached to this item.
  const unknownOptionId = findUnknownOptionId(modifierGroups, collected.uniqueIds);
  if (unknownOptionId !== null) {
    return {
      valid: false,
      message: "Tùy chọn không thuộc danh sách tùy chọn của món này.",
      optionId: unknownOptionId,
    };
  }

  // Step 3: Enforce per-group selection bounds and collect matches in deterministic catalog order.
  const selectedOptions: Array<{ group: GuestModifierGroup; option: GuestModifierOption }> = [];
  for (const group of modifierGroups) {
    const groupCheck = validateModifierGroupSelection(group, collected.uniqueIds);
    if (!groupCheck.valid) {
      return groupCheck;
    }
    for (const option of groupCheck.matched) {
      selectedOptions.push({ group, option });
    }
  }

  return { valid: true, selectedOptions };
}

/**
 * Computes the running subtotal (integer VND) across all active rounds and non-cancelled items.
 */
export function calculateSessionSubtotalAmount(
  orders: ReadonlyArray<{
    status: OrderStatus;
    items: ReadonlyArray<{ status: OrderItemStatus; lineTotal: number }>;
  }>,
): number {
  let subtotal = 0;
  for (const order of orders) {
    if (order.status === "REJECTED" || order.status === "CANCELLED") {
      continue;
    }
    for (const item of order.items) {
      if (item.status === "CANCELLED") {
        continue;
      }
      subtotal += item.lineTotal;
    }
  }
  return subtotal;
}
