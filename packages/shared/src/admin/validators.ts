import { z } from "zod";
import type { ModifierSelectionType } from "../constants.js";

export const ADMIN_ITEM_DESCRIPTION_MAX_LENGTH = 1000;
export const ADMIN_IMAGE_URL_MAX_LENGTH = 2048;
export const ADMIN_TABLE_CAPACITY_MAX = 100;
export const ADMIN_MODIFIER_MAX_SELECT = 50;

/**
 * Validates that a URL uses http:// or https:// with a non-empty hostname and bounded length.
 * Prevents javascript:, data:, vbscript: and other unsafe schemes.
 */
export function validateSafeHttpUrl(
  rawUrl: string,
  maxLength = ADMIN_IMAGE_URL_MAX_LENGTH,
): boolean {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.hostname.length > 0
    );
  } catch {
    return false;
  }
}

export interface ModifierGroupRuleInput {
  selectionType: ModifierSelectionType;
  isRequired: boolean;
  minSelect: number;
  maxSelect: number;
}

/**
 * Checks consistency of modifier group selection rules.
 */
export function isValidModifierGroupRules(input: ModifierGroupRuleInput): boolean {
  if (!Number.isInteger(input.minSelect) || !Number.isInteger(input.maxSelect)) {
    return false;
  }
  if (input.minSelect < 0) {
    return false;
  }
  if (input.maxSelect < 1 || input.maxSelect > ADMIN_MODIFIER_MAX_SELECT) {
    return false;
  }
  if (input.maxSelect < input.minSelect) {
    return false;
  }
  if (input.isRequired && input.minSelect < 1) {
    return false;
  }
  if (input.selectionType === "SINGLE" && (input.minSelect > 1 || input.maxSelect !== 1)) {
    return false;
  }
  return true;
}

export function hasAnyDefinedField(value: Record<string, unknown>): boolean {
  return Object.values(value).some((entry) => entry !== undefined);
}

interface StoreCoordinatePatch {
  latitude?: number | null;
  longitude?: number | null;
  geofenceEnabled?: boolean;
}

function validateStoreCoordinatePair(data: StoreCoordinatePatch, ctx: z.RefinementCtx): void {
  const latProvided = data.latitude !== undefined;
  const lngProvided = data.longitude !== undefined;
  if (latProvided !== lngProvided) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [latProvided ? "longitude" : "latitude"],
      message: "Phải cung cấp đồng thời cả vĩ độ (latitude) và kinh độ (longitude).",
    });
    return;
  }
  if (!latProvided) {
    return;
  }

  const latIsNull = data.latitude === null;
  const lngIsNull = data.longitude === null;
  if (latIsNull !== lngIsNull) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [latIsNull ? "latitude" : "longitude"],
      message: "Vĩ độ và kinh độ phải cùng có giá trị hoặc cùng để trống.",
    });
  }
  if (data.geofenceEnabled === true && latIsNull && lngIsNull) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["geofenceEnabled"],
      message: "Không thể bật Geofencing khi chưa có tọa độ quán.",
    });
  }
}

interface StoreVietqrPatch {
  vietqrBankCode?: string | null;
  vietqrAccountNo?: string | null;
}

function validateStoreVietqrPair(data: StoreVietqrPatch, ctx: z.RefinementCtx): void {
  if (data.vietqrBankCode === undefined || data.vietqrAccountNo === undefined) {
    return;
  }
  const bankIsNull = data.vietqrBankCode === null;
  const accountIsNull = data.vietqrAccountNo === null;
  if (bankIsNull !== accountIsNull) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [bankIsNull ? "vietqrBankCode" : "vietqrAccountNo"],
      message: "Mã ngân hàng và số tài khoản VietQR phải cùng có giá trị hoặc cùng để trống.",
    });
  }
}

export function validateStoreSettingsPatch(
  data: Record<string, unknown> & StoreCoordinatePatch & StoreVietqrPatch,
  ctx: z.RefinementCtx,
): void {
  if (!hasAnyDefinedField(data)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Cần ít nhất một trường để cập nhật cấu hình quán.",
    });
  }
  validateStoreCoordinatePair(data, ctx);
  validateStoreVietqrPair(data, ctx);
}
