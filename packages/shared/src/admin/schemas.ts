import { z } from "zod";
import {
  MAX_BASE_PRICE_VND,
  MAX_GEOFENCE_RADIUS_M,
  MAX_PRICE_DELTA_VND,
  MAX_SORT_ORDER,
  MIN_GEOFENCE_RADIUS_M,
  geofenceFallbackModeSchema,
  modifierSelectionTypeSchema,
} from "../constants.js";
import {
  ADMIN_IMAGE_URL_MAX_LENGTH,
  ADMIN_ITEM_DESCRIPTION_MAX_LENGTH,
  ADMIN_MODIFIER_MAX_SELECT,
  ADMIN_TABLE_CAPACITY_MAX,
  hasAnyDefinedField,
  validateSafeHttpUrl,
  validateStoreSettingsPatch,
} from "./validators.js";

export const ADMIN_API_ERROR_CODES = [
  "VALIDATION_ERROR",
  "AUTH_REQUIRED",
  "FORBIDDEN",
  "NOT_FOUND",
  "DUPLICATE_NAME",
  "DUPLICATE_CODE",
  "CATEGORY_HAS_ACTIVE_ITEMS",
  "CATEGORY_HAS_ITEMS",
  "CATEGORY_INACTIVE",
  "MENU_ITEM_IN_ACTIVE_ORDER",
  "INVALID_MODIFIER_RULES",
  "AREA_HAS_ACTIVE_SESSION",
  "AREA_INACTIVE",
  "TABLE_HAS_ACTIVE_SESSION",
  "TABLE_HAS_SESSION_HISTORY",
  "QR_TOKEN_CONFLICT",
  "PAYLOAD_TOO_LARGE",
  "INTERNAL_ERROR",
] as const;
export type AdminApiErrorCode = (typeof ADMIN_API_ERROR_CODES)[number];

const nullableDescriptionSchema = z
  .union([z.string().trim().max(ADMIN_ITEM_DESCRIPTION_MAX_LENGTH), z.null()])
  .transform((value) => (value && value.length > 0 ? value : null));

const nullableImageUrlSchema = z
  .union([z.string(), z.null()])
  .transform((value) => {
    if (value === null) {
      return null;
    }
    const trimmed = value.trim();
    return trimmed.length === 0 ? null : trimmed;
  })
  .refine((value) => value === null || validateSafeHttpUrl(value, ADMIN_IMAGE_URL_MAX_LENGTH), {
    message: "URL ảnh phải bắt đầu bằng http:// hoặc https:// và tối đa 2048 ký tự.",
  });

const nullableShortTextSchema = (maxLength: number) =>
  z
    .union([z.string().trim().max(maxLength), z.null()])
    .transform((value) => (value && value.length > 0 ? value : null));

const tableCodeSchema = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .refine((value) => value.length >= 1 && value.length <= 30 && /^[A-Z0-9_-]+$/.test(value), {
    message: "Mã bàn chỉ gồm chữ in hoa, số, gạch ngang hoặc gạch dưới (1–30 ký tự).",
  });

const nullableVietqrBankCodeSchema = z
  .union([z.string(), z.null()])
  .transform((value) => {
    if (value === null) {
      return null;
    }
    const normalized = value.trim().toUpperCase();
    return normalized.length === 0 ? null : normalized;
  })
  .refine((value) => value === null || /^[A-Z0-9]{2,20}$/.test(value), {
    message: "Mã ngân hàng VietQR chỉ gồm 2–20 ký tự chữ in hoa hoặc số (vd: MB, VCB, 970422).",
  });

const nullableVietqrAccountNoSchema = z
  .union([z.string(), z.null()])
  .transform((value) => {
    if (value === null) {
      return null;
    }
    const normalized = value.trim();
    return normalized.length === 0 ? null : normalized;
  })
  .refine((value) => value === null || /^[0-9A-Za-z]{4,50}$/.test(value), {
    message: "Số tài khoản VietQR chỉ gồm 4–50 ký tự chữ hoặc số.",
  });

// --- Route params ---

export const adminCategoryIdParamsSchema = z.object({
  categoryId: z.string().uuid(),
});

export const adminMenuItemIdParamsSchema = z.object({
  itemId: z.string().uuid(),
});

export const adminModifierGroupIdParamsSchema = z.object({
  groupId: z.string().uuid(),
});

export const adminModifierOptionIdParamsSchema = z.object({
  optionId: z.string().uuid(),
});

export const adminAreaIdParamsSchema = z.object({
  areaId: z.string().uuid(),
});

export const adminTableIdParamsSchema = z.object({
  tableId: z.string().uuid(),
});

// --- Categories ---

export const createCategoryBodySchema = z.object({
  name: z.string().trim().min(1).max(100),
  sortOrder: z.number().int().min(0).max(MAX_SORT_ORDER).default(0),
  isActive: z.boolean().default(true),
});
export type CreateCategoryBody = z.infer<typeof createCategoryBodySchema>;

export const updateCategoryBodySchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    sortOrder: z.number().int().min(0).max(MAX_SORT_ORDER).optional(),
    isActive: z.boolean().optional(),
  })
  .refine(hasAnyDefinedField, { message: "Cần ít nhất một trường để cập nhật." });
export type UpdateCategoryBody = z.infer<typeof updateCategoryBodySchema>;

// --- Menu Items ---

export const createMenuItemBodySchema = z.object({
  categoryId: z.string().uuid(),
  name: z.string().trim().min(1).max(200),
  description: nullableDescriptionSchema.optional().default(null),
  basePrice: z.number().int().min(0).max(MAX_BASE_PRICE_VND),
  imageUrl: nullableImageUrlSchema.optional().default(null),
  isAvailable: z.boolean().default(true),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(MAX_SORT_ORDER).default(0),
});
export type CreateMenuItemBody = z.infer<typeof createMenuItemBodySchema>;

export const updateMenuItemBodySchema = z
  .object({
    categoryId: z.string().uuid().optional(),
    name: z.string().trim().min(1).max(200).optional(),
    description: nullableDescriptionSchema.optional(),
    basePrice: z.number().int().min(0).max(MAX_BASE_PRICE_VND).optional(),
    imageUrl: nullableImageUrlSchema.optional(),
    isAvailable: z.boolean().optional(),
    isActive: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(MAX_SORT_ORDER).optional(),
  })
  .refine(hasAnyDefinedField, { message: "Cần ít nhất một trường để cập nhật." });
export type UpdateMenuItemBody = z.infer<typeof updateMenuItemBodySchema>;

export const replaceMenuItemModifierGroupsBodySchema = z.object({
  groupIds: z.array(z.string().uuid()).max(50),
});
export type ReplaceMenuItemModifierGroupsBody = z.infer<
  typeof replaceMenuItemModifierGroupsBodySchema
>;

// --- Modifier Groups & Options ---

export const createModifierGroupBodySchema = z.object({
  name: z.string().trim().min(1).max(100),
  selectionType: modifierSelectionTypeSchema,
  isRequired: z.boolean().default(false),
  minSelect: z.number().int().min(0).max(ADMIN_MODIFIER_MAX_SELECT).default(0),
  maxSelect: z.number().int().min(0).max(ADMIN_MODIFIER_MAX_SELECT).default(1),
  sortOrder: z.number().int().min(0).max(MAX_SORT_ORDER).default(0),
});
export type CreateModifierGroupBody = z.infer<typeof createModifierGroupBodySchema>;

export const updateModifierGroupBodySchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    selectionType: modifierSelectionTypeSchema.optional(),
    isRequired: z.boolean().optional(),
    minSelect: z.number().int().min(0).max(ADMIN_MODIFIER_MAX_SELECT).optional(),
    maxSelect: z.number().int().min(0).max(ADMIN_MODIFIER_MAX_SELECT).optional(),
    sortOrder: z.number().int().min(0).max(MAX_SORT_ORDER).optional(),
  })
  .refine(hasAnyDefinedField, { message: "Cần ít nhất một trường để cập nhật." });
export type UpdateModifierGroupBody = z.infer<typeof updateModifierGroupBodySchema>;

export const createModifierOptionBodySchema = z.object({
  groupId: z.string().uuid(),
  name: z.string().trim().min(1).max(100),
  priceDelta: z.number().int().min(0).max(MAX_PRICE_DELTA_VND).default(0),
  isAvailable: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(MAX_SORT_ORDER).default(0),
});
export type CreateModifierOptionBody = z.infer<typeof createModifierOptionBodySchema>;

export const updateModifierOptionBodySchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    priceDelta: z.number().int().min(0).max(MAX_PRICE_DELTA_VND).optional(),
    isAvailable: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(MAX_SORT_ORDER).optional(),
  })
  .refine(hasAnyDefinedField, { message: "Cần ít nhất một trường để cập nhật." });
export type UpdateModifierOptionBody = z.infer<typeof updateModifierOptionBodySchema>;

// --- Areas & Tables ---

export const createAreaBodySchema = z.object({
  name: z.string().trim().min(1).max(100),
  sortOrder: z.number().int().min(0).max(MAX_SORT_ORDER).default(0),
  isActive: z.boolean().default(true),
});
export type CreateAreaBody = z.infer<typeof createAreaBodySchema>;

export const updateAreaBodySchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    sortOrder: z.number().int().min(0).max(MAX_SORT_ORDER).optional(),
    isActive: z.boolean().optional(),
  })
  .refine(hasAnyDefinedField, { message: "Cần ít nhất một trường để cập nhật." });
export type UpdateAreaBody = z.infer<typeof updateAreaBodySchema>;

export const createTableBodySchema = z.object({
  areaId: z.string().uuid().nullable().optional().default(null),
  code: tableCodeSchema,
  name: z.string().trim().min(1).max(100),
  capacity: z.number().int().min(1).max(ADMIN_TABLE_CAPACITY_MAX).default(4),
  isActive: z.boolean().default(true),
});
export type CreateTableBody = z.infer<typeof createTableBodySchema>;

export const updateTableBodySchema = z
  .object({
    areaId: z.string().uuid().nullable().optional(),
    code: tableCodeSchema.optional(),
    name: z.string().trim().min(1).max(100).optional(),
    capacity: z.number().int().min(1).max(ADMIN_TABLE_CAPACITY_MAX).optional(),
    isActive: z.boolean().optional(),
  })
  .refine(hasAnyDefinedField, { message: "Cần ít nhất một trường để cập nhật." });
export type UpdateTableBody = z.infer<typeof updateTableBodySchema>;

// --- Store Settings ---

export const updateStoreSettingsBodySchema = z
  .object({
    name: z.string().trim().min(1).max(150).optional(),
    address: nullableShortTextSchema(500).optional(),
    phone: nullableShortTextSchema(30).optional(),
    autoConfirmOrder: z.boolean().optional(),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    geofenceEnabled: z.boolean().optional(),
    geofenceRadiusM: z
      .number()
      .int()
      .min(MIN_GEOFENCE_RADIUS_M)
      .max(MAX_GEOFENCE_RADIUS_M)
      .optional(),
    geofenceFallbackMode: geofenceFallbackModeSchema.optional(),
    taxRateBps: z.number().int().min(0).max(10_000).optional(),
    vietqrBankCode: nullableVietqrBankCodeSchema.optional(),
    vietqrAccountNo: nullableVietqrAccountNoSchema.optional(),
    vietqrAccountName: nullableShortTextSchema(150).optional(),
  })
  .superRefine(validateStoreSettingsPatch);
export type UpdateStoreSettingsBody = z.infer<typeof updateStoreSettingsBodySchema>;
