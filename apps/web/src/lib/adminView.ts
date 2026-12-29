import {
  type AdminAreaInfo,
  type AdminCategoryInfo,
  type AdminMenuItemInfo,
  type AdminModifierGroupInfo,
  type AdminModifierOptionInfo,
  type AdminTableInfo,
  validateSafeHttpUrl,
} from "@ordering-at-table/shared";

export type QrBaseUrlValidationResult =
  | { valid: true; url: string }
  | { valid: false; message: string };

/**
 * Validates and normalizes the QR base URL (must be http:// or https://, trailing slashes removed).
 */
export function normalizeQrBaseUrl(rawUrl: string): QrBaseUrlValidationResult {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (!validateSafeHttpUrl(trimmed)) {
    return {
      valid: false,
      message: "URL gốc phải bắt đầu bằng http:// hoặc https:// (ví dụ: https://order.bepnha.vn).",
    };
  }
  return { valid: true, url: trimmed };
}

/**
 * Builds the full guest QR scan URL for a table token.
 */
export function buildTableGuestQrUrl(baseUrl: string, qrToken: string): string {
  const cleanBase = baseUrl.trim().replace(/\/+$/, "");
  return `${cleanBase}/t/${encodeURIComponent(qrToken)}`;
}

export type TaxPercentParseResult =
  | { valid: true; bps: number }
  | { valid: false; message: string };

/**
 * Converts a percentage input (e.g. "8", "8.5", "10") into integer basis points (0..10000).
 */
export function taxPercentToBps(rawPercent: string): TaxPercentParseResult {
  const trimmed = rawPercent.trim().replace(",", ".");
  if (trimmed.length === 0) {
    return { valid: true, bps: 0 };
  }
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) {
    return {
      valid: false,
      message: "Thuế suất phải là số từ 0 đến 100 (tối đa 2 chữ số thập phân).",
    };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0 || num > 100) {
    return { valid: false, message: "Thuế suất phải nằm trong khoảng 0% đến 100%." };
  }
  return { valid: true, bps: Math.round(num * 100) };
}

/**
 * Formats basis points (e.g. 800) into a clean percentage string (e.g. "8" or "8.5").
 */
export function taxBpsToPercentString(bps: number): string {
  const percent = bps / 100;
  return Number.isInteger(percent) ? String(percent) : percent.toFixed(2).replace(/\.?0+$/, "");
}

export type IntParseResult = { valid: true; value: number } | { valid: false; message: string };

export function parseIntInput(
  rawValue: string,
  options: { fieldLabel: string; min: number; max?: number },
): IntParseResult {
  const trimmed = rawValue.trim();
  if (!/^\d+$/.test(trimmed)) {
    return {
      valid: false,
      message: `${options.fieldLabel} phải là số nguyên không âm.`,
    };
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < options.min) {
    return {
      valid: false,
      message: `${options.fieldLabel} phải từ ${options.min} trở lên.`,
    };
  }
  if (options.max !== undefined && parsed > options.max) {
    return {
      valid: false,
      message: `${options.fieldLabel} không được vượt quá ${options.max}.`,
    };
  }
  return { valid: true, value: parsed };
}

export type OptionalCoordinateParseResult =
  | { valid: true; value: number | null }
  | { valid: false; message: string };

export function parseOptionalCoordinate(
  rawValue: string,
  kind: "latitude" | "longitude",
): OptionalCoordinateParseResult {
  const trimmed = rawValue.trim().replace(",", ".");
  if (trimmed.length === 0) {
    return { valid: true, value: null };
  }
  const parsed = Number(trimmed);
  const [min, max, label] =
    kind === "latitude" ? [-90, 90, "Vĩ độ (latitude)"] : [-180, 180, "Kinh độ (longitude)"];
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    return {
      valid: false,
      message: `${label} phải là số nằm trong khoảng ${min} đến ${max}.`,
    };
  }
  return { valid: true, value: parsed };
}

// --- Entity lookup helpers by ID (G2: avoid stale modal snapshots) ---

export function findCategoryById(
  categories: readonly AdminCategoryInfo[],
  categoryId: string | null,
): AdminCategoryInfo | null {
  if (!categoryId) {
    return null;
  }
  return categories.find((entry) => entry.id === categoryId) ?? null;
}

export function findMenuItemById(
  items: readonly AdminMenuItemInfo[],
  itemId: string | null,
): AdminMenuItemInfo | null {
  if (!itemId) {
    return null;
  }
  return items.find((entry) => entry.id === itemId) ?? null;
}

export function findModifierGroupById(
  groups: readonly AdminModifierGroupInfo[],
  groupId: string | null,
): AdminModifierGroupInfo | null {
  if (!groupId) {
    return null;
  }
  return groups.find((entry) => entry.id === groupId) ?? null;
}

export function findModifierOptionById(
  groups: readonly AdminModifierGroupInfo[],
  optionId: string | null,
): { group: AdminModifierGroupInfo; option: AdminModifierOptionInfo } | null {
  if (!optionId) {
    return null;
  }
  for (const group of groups) {
    const option = group.options.find((entry) => entry.id === optionId);
    if (option) {
      return { group, option };
    }
  }
  return null;
}

export function findAreaById(
  areas: readonly AdminAreaInfo[],
  areaId: string | null,
): AdminAreaInfo | null {
  if (!areaId) {
    return null;
  }
  return areas.find((entry) => entry.id === areaId) ?? null;
}

export function findTableById(
  tables: readonly AdminTableInfo[],
  tableId: string | null,
): AdminTableInfo | null {
  if (!tableId) {
    return null;
  }
  return tables.find((entry) => entry.id === tableId) ?? null;
}

/**
 * Filters active tables for QR printing by area filter ("ALL" | "NONE" | areaId).
 */
export function filterPrintableTables(
  tables: readonly AdminTableInfo[],
  areaFilter: string,
): AdminTableInfo[] {
  return tables.filter((table) => {
    if (!table.isActive) {
      return false;
    }
    if (areaFilter === "ALL") {
      return true;
    }
    if (areaFilter === "NONE") {
      return table.areaId === null;
    }
    return table.areaId === areaFilter;
  });
}

/**
 * Returns true if deleting one option from the group leaves fewer options than group.minSelect.
 */
export function willOptionDeletionViolateMinSelect(group: AdminModifierGroupInfo): boolean {
  return group.minSelect > 0 && group.options.length - 1 < group.minSelect;
}

export interface CategoryItemCounts {
  total: number;
  active: number;
  inactive: number;
}

/**
 * Counts total, active, and hidden menu items belonging to a category so the delete modal
 * can explain whether any item (including hidden items) still blocks hard deletion.
 */
export function countItemsInCategory(
  items: readonly AdminMenuItemInfo[],
  categoryId: string,
): CategoryItemCounts {
  let active = 0;
  let inactive = 0;
  for (const item of items) {
    if (item.categoryId !== categoryId) {
      continue;
    }
    if (item.isActive) {
      active += 1;
    } else {
      inactive += 1;
    }
  }
  return { total: active + inactive, active, inactive };
}

export interface AreaTableCounts {
  total: number;
  activeSessionCount: number;
}

/**
 * Counts total tables assigned to an area and how many of them currently have an active
 * guest session (`OPEN` or `BILL_REQUESTED`) to drive delete confirmation warnings.
 */
export function countTablesInArea(
  tables: readonly AdminTableInfo[],
  areaId: string,
): AreaTableCounts {
  let total = 0;
  let activeSessionCount = 0;
  for (const table of tables) {
    if (table.areaId !== areaId) {
      continue;
    }
    total += 1;
    if (table.activeSession !== null) {
      activeSessionCount += 1;
    }
  }
  return { total, activeSessionCount };
}
