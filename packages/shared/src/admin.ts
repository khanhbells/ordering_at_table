import { z } from "zod";
import {
  type GeofenceFallbackMode,
  MAX_GEOFENCE_RADIUS_M,
  MIN_GEOFENCE_RADIUS_M,
  type ModifierSelectionType,
  type TableSessionStatus,
  geofenceFallbackModeSchema,
  modifierSelectionTypeSchema,
} from "./constants.js";

export const ADMIN_ITEM_DESCRIPTION_MAX_LENGTH = 1000;
export const ADMIN_IMAGE_URL_MAX_LENGTH = 2048;
export const ADMIN_TABLE_CAPACITY_MAX = 100;
export const ADMIN_MODIFIER_MAX_SELECT = 50;

export const ADMIN_API_ERROR_CODES = [
  "VALIDATION_ERROR",
  "AUTH_REQUIRED",
  "FORBIDDEN",
  "NOT_FOUND",
  "DUPLICATE_NAME",
  "DUPLICATE_CODE",
  "CATEGORY_HAS_ACTIVE_ITEMS",
  "CATEGORY_INACTIVE",
  "INVALID_MODIFIER_RULES",
  "AREA_HAS_ACTIVE_SESSION",
  "AREA_INACTIVE",
  "TABLE_HAS_ACTIVE_SESSION",
  "QR_TOKEN_CONFLICT",
  "INTERNAL_ERROR",
] as const;
export type AdminApiErrorCode = (typeof ADMIN_API_ERROR_CODES)[number];

export interface AdminApiErrorResponse {
  error: {
    code: AdminApiErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
}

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

function hasAnyDefinedField(value: Record<string, unknown>): boolean {
  return Object.values(value).some((entry) => entry !== undefined);
}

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
  sortOrder: z.number().int().min(0).default(0),
  isActive: z.boolean().default(true),
});
export type CreateCategoryBody = z.infer<typeof createCategoryBodySchema>;

export const updateCategoryBodySchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    sortOrder: z.number().int().min(0).optional(),
    isActive: z.boolean().optional(),
  })
  .refine(hasAnyDefinedField, { message: "Cần ít nhất một trường để cập nhật." });
export type UpdateCategoryBody = z.infer<typeof updateCategoryBodySchema>;

// --- Menu Items ---

export const createMenuItemBodySchema = z.object({
  categoryId: z.string().uuid(),
  name: z.string().trim().min(1).max(200),
  description: nullableDescriptionSchema.optional().default(null),
  basePrice: z.number().int().min(0),
  imageUrl: nullableImageUrlSchema.optional().default(null),
  isAvailable: z.boolean().default(true),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).default(0),
});
export type CreateMenuItemBody = z.infer<typeof createMenuItemBodySchema>;

export const updateMenuItemBodySchema = z
  .object({
    categoryId: z.string().uuid().optional(),
    name: z.string().trim().min(1).max(200).optional(),
    description: nullableDescriptionSchema.optional(),
    basePrice: z.number().int().min(0).optional(),
    imageUrl: nullableImageUrlSchema.optional(),
    isAvailable: z.boolean().optional(),
    isActive: z.boolean().optional(),
    sortOrder: z.number().int().min(0).optional(),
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
  minSelect: z.number().int().default(0),
  maxSelect: z.number().int().default(1),
  sortOrder: z.number().int().min(0).default(0),
});
export type CreateModifierGroupBody = z.infer<typeof createModifierGroupBodySchema>;

export const updateModifierGroupBodySchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    selectionType: modifierSelectionTypeSchema.optional(),
    isRequired: z.boolean().optional(),
    minSelect: z.number().int().optional(),
    maxSelect: z.number().int().optional(),
    sortOrder: z.number().int().min(0).optional(),
  })
  .refine(hasAnyDefinedField, { message: "Cần ít nhất một trường để cập nhật." });
export type UpdateModifierGroupBody = z.infer<typeof updateModifierGroupBodySchema>;

export const createModifierOptionBodySchema = z.object({
  groupId: z.string().uuid(),
  name: z.string().trim().min(1).max(100),
  priceDelta: z.number().int().min(0).default(0),
  isAvailable: z.boolean().default(true),
  sortOrder: z.number().int().min(0).default(0),
});
export type CreateModifierOptionBody = z.infer<typeof createModifierOptionBodySchema>;

export const updateModifierOptionBodySchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    priceDelta: z.number().int().min(0).optional(),
    isAvailable: z.boolean().optional(),
    sortOrder: z.number().int().min(0).optional(),
  })
  .refine(hasAnyDefinedField, { message: "Cần ít nhất một trường để cập nhật." });
export type UpdateModifierOptionBody = z.infer<typeof updateModifierOptionBodySchema>;

// --- Areas & Tables ---

export const createAreaBodySchema = z.object({
  name: z.string().trim().min(1).max(100),
  sortOrder: z.number().int().min(0).default(0),
  isActive: z.boolean().default(true),
});
export type CreateAreaBody = z.infer<typeof createAreaBodySchema>;

export const updateAreaBodySchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    sortOrder: z.number().int().min(0).optional(),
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
  .superRefine((data, ctx) => {
    if (!hasAnyDefinedField(data)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Cần ít nhất một trường để cập nhật cấu hình quán.",
      });
    }

    const latProvided = data.latitude !== undefined;
    const lngProvided = data.longitude !== undefined;
    if (latProvided !== lngProvided) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [latProvided ? "longitude" : "latitude"],
        message: "Phải cung cấp đồng thời cả vĩ độ (latitude) và kinh độ (longitude).",
      });
    } else if (latProvided && lngProvided) {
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

    const bankProvided = data.vietqrBankCode !== undefined;
    const accountProvided = data.vietqrAccountNo !== undefined;
    if (bankProvided && accountProvided) {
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
  });
export type UpdateStoreSettingsBody = z.infer<typeof updateStoreSettingsBodySchema>;

// --- Response Types ---

export interface AdminCategoryInfo {
  id: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdminMenuItemInfo {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  basePrice: number;
  imageUrl: string | null;
  isAvailable: boolean;
  isActive: boolean;
  sortOrder: number;
  modifierGroupIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface AdminModifierOptionInfo {
  id: string;
  groupId: string;
  name: string;
  priceDelta: number;
  isAvailable: boolean;
  sortOrder: number;
}

export interface AdminModifierGroupInfo {
  id: string;
  name: string;
  selectionType: ModifierSelectionType;
  isRequired: boolean;
  minSelect: number;
  maxSelect: number;
  sortOrder: number;
  attachedItemCount: number;
  options: AdminModifierOptionInfo[];
  createdAt: string;
}

export interface AdminMenuResponse {
  categories: AdminCategoryInfo[];
  items: AdminMenuItemInfo[];
  modifierGroups: AdminModifierGroupInfo[];
}

export interface AdminCategoryResponse {
  category: AdminCategoryInfo;
}

export interface AdminMenuItemResponse {
  item: AdminMenuItemInfo;
}

export interface AdminMenuItemModifierGroupsResponse {
  itemId: string;
  groupIds: string[];
}

export interface AdminModifierGroupResponse {
  group: AdminModifierGroupInfo;
}

export interface AdminModifierOptionResponse {
  option: AdminModifierOptionInfo;
}

export interface AdminDeleteResponse {
  deleted: true;
  id: string;
}

export interface AdminAreaInfo {
  id: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
}

export interface AdminTableActiveSessionInfo {
  id: string;
  sessionCode: string;
  status: Extract<TableSessionStatus, "OPEN" | "BILL_REQUESTED">;
  openedAt: string;
}

export interface AdminTableInfo {
  id: string;
  areaId: string | null;
  areaName: string | null;
  code: string;
  name: string;
  capacity: number;
  qrToken: string;
  isActive: boolean;
  activeSession: AdminTableActiveSessionInfo | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminTablesResponse {
  storeName: string;
  areas: AdminAreaInfo[];
  tables: AdminTableInfo[];
}

export interface AdminAreaResponse {
  area: AdminAreaInfo;
}

export interface AdminTableResponse {
  table: AdminTableInfo;
}

export interface AdminStoreSettingsInfo {
  id: string;
  name: string;
  slug: string;
  address: string | null;
  phone: string | null;
  autoConfirmOrder: boolean;
  latitude: number | null;
  longitude: number | null;
  geofenceEnabled: boolean;
  geofenceRadiusM: number;
  geofenceFallbackMode: GeofenceFallbackMode;
  taxRateBps: number;
  vietqrBankCode: string | null;
  vietqrAccountNo: string | null;
  vietqrAccountName: string | null;
  updatedAt: string;
}

export interface AdminStoreSettingsResponse {
  store: AdminStoreSettingsInfo;
}
