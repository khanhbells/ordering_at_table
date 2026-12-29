import type {
  AdminAreaInfo,
  AdminCategoryInfo,
  AdminMenuItemInfo,
  AdminMenuResponse,
  AdminModifierGroupInfo,
  AdminModifierOptionInfo,
  AdminStoreSettingsInfo,
  AdminTableInfo,
  AdminTablesResponse,
  CreateAreaBody,
  CreateCategoryBody,
  CreateMenuItemBody,
  CreateModifierGroupBody,
  CreateModifierOptionBody,
  CreateTableBody,
  UpdateAreaBody,
  UpdateCategoryBody,
  UpdateMenuItemBody,
  UpdateModifierGroupBody,
  UpdateModifierOptionBody,
  UpdateStoreSettingsBody,
  UpdateTableBody,
} from "@ordering-at-table/shared";

export type CreateCategoryRepoResult =
  | { ok: true; category: AdminCategoryInfo }
  | { ok: false; reason: "DUPLICATE_NAME" };

export type UpdateCategoryRepoResult =
  | { ok: true; category: AdminCategoryInfo }
  | { ok: false; reason: "NOT_FOUND" }
  | { ok: false; reason: "DUPLICATE_NAME" }
  | { ok: false; reason: "CATEGORY_HAS_ACTIVE_ITEMS"; activeItemsCount: number };

export type DeleteCategoryRepoResult =
  | { ok: true }
  | { ok: false; reason: "NOT_FOUND" }
  | {
      ok: false;
      reason: "CATEGORY_HAS_ITEMS";
      totalItemsCount: number;
      activeItemsCount: number;
      inactiveItemsCount: number;
    };

export type CreateMenuItemRepoResult =
  | { ok: true; item: AdminMenuItemInfo }
  | { ok: false; reason: "CATEGORY_NOT_FOUND" | "CATEGORY_INACTIVE" };

export type UpdateMenuItemRepoResult =
  | { ok: true; item: AdminMenuItemInfo }
  | { ok: false; reason: "NOT_FOUND" | "CATEGORY_NOT_FOUND" | "CATEGORY_INACTIVE" };

export type DeleteMenuItemRepoResult =
  | { ok: true }
  | { ok: false; reason: "NOT_FOUND" }
  | { ok: false; reason: "MENU_ITEM_IN_ACTIVE_ORDER"; activeOrdersCount: number };

export type ReplaceModifierGroupsRepoResult =
  | { ok: true; itemId: string; groupIds: string[] }
  | { ok: false; reason: "ITEM_NOT_FOUND" | "GROUP_NOT_FOUND" };

export type UpdateModifierGroupRepoResult =
  | { ok: true; group: AdminModifierGroupInfo }
  | { ok: false; reason: "NOT_FOUND" | "INVALID_MODIFIER_RULES" };

export type CreateAreaRepoResult =
  | { ok: true; area: AdminAreaInfo }
  | { ok: false; reason: "DUPLICATE_NAME" };

export type UpdateAreaRepoResult =
  | { ok: true; area: AdminAreaInfo }
  | { ok: false; reason: "NOT_FOUND" }
  | { ok: false; reason: "DUPLICATE_NAME" }
  | { ok: false; reason: "AREA_HAS_ACTIVE_SESSION"; activeTablesCount: number };

export type DeleteAreaRepoResult =
  | { ok: true }
  | { ok: false; reason: "NOT_FOUND" }
  | { ok: false; reason: "AREA_HAS_ACTIVE_SESSION"; activeTablesCount: number };

export type CreateTableRepoResult =
  | { ok: true; table: AdminTableInfo }
  | {
      ok: false;
      reason: "AREA_NOT_FOUND" | "AREA_INACTIVE" | "DUPLICATE_CODE" | "QR_TOKEN_CONFLICT";
    };

export type UpdateTableRepoResult =
  | { ok: true; table: AdminTableInfo }
  | { ok: false; reason: "NOT_FOUND" }
  | { ok: false; reason: "AREA_NOT_FOUND" }
  | { ok: false; reason: "AREA_INACTIVE" }
  | { ok: false; reason: "DUPLICATE_CODE" }
  | { ok: false; reason: "TABLE_HAS_ACTIVE_SESSION"; sessionCode: string };

export type DeleteTableRepoResult =
  | { ok: true }
  | { ok: false; reason: "NOT_FOUND" }
  | { ok: false; reason: "TABLE_HAS_ACTIVE_SESSION"; sessionCode: string }
  | { ok: false; reason: "TABLE_HAS_SESSION_HISTORY"; sessionCount: number };

export type RotateTableQrRepoResult =
  | { ok: true; table: AdminTableInfo }
  | { ok: false; reason: "NOT_FOUND" | "QR_TOKEN_CONFLICT" };

export type UpdateStoreSettingsRepoResult =
  | { ok: true; store: AdminStoreSettingsInfo }
  | { ok: false; reason: "NOT_FOUND" }
  | { ok: false; reason: "VALIDATION_ERROR"; message: string };

export interface AdminRepository {
  getMenuSnapshot(storeId: string): Promise<AdminMenuResponse>;
  createCategory(storeId: string, input: CreateCategoryBody): Promise<CreateCategoryRepoResult>;
  updateCategoryInTransaction(
    storeId: string,
    categoryId: string,
    input: UpdateCategoryBody,
  ): Promise<UpdateCategoryRepoResult>;
  deleteCategoryInTransaction(
    storeId: string,
    categoryId: string,
  ): Promise<DeleteCategoryRepoResult>;
  createMenuItemInTransaction(
    storeId: string,
    input: CreateMenuItemBody,
  ): Promise<CreateMenuItemRepoResult>;
  updateMenuItemInTransaction(
    storeId: string,
    itemId: string,
    input: UpdateMenuItemBody,
  ): Promise<UpdateMenuItemRepoResult>;
  deleteMenuItemInTransaction(storeId: string, itemId: string): Promise<DeleteMenuItemRepoResult>;
  replaceMenuItemModifierGroupsInTransaction(
    storeId: string,
    itemId: string,
    groupIds: string[],
  ): Promise<ReplaceModifierGroupsRepoResult>;
  createModifierGroup(
    storeId: string,
    input: CreateModifierGroupBody,
  ): Promise<AdminModifierGroupInfo>;
  updateModifierGroupInTransaction(
    storeId: string,
    groupId: string,
    input: UpdateModifierGroupBody,
  ): Promise<UpdateModifierGroupRepoResult>;
  deleteModifierGroup(storeId: string, groupId: string): Promise<boolean>;
  createModifierOption(
    storeId: string,
    input: CreateModifierOptionBody,
  ): Promise<AdminModifierOptionInfo | null>;
  updateModifierOption(
    storeId: string,
    optionId: string,
    input: UpdateModifierOptionBody,
  ): Promise<AdminModifierOptionInfo | null>;
  deleteModifierOption(storeId: string, optionId: string): Promise<boolean>;
  getTablesSnapshot(storeId: string): Promise<AdminTablesResponse>;
  createArea(storeId: string, input: CreateAreaBody): Promise<CreateAreaRepoResult>;
  updateAreaInTransaction(
    storeId: string,
    areaId: string,
    input: UpdateAreaBody,
  ): Promise<UpdateAreaRepoResult>;
  deleteAreaInTransaction(storeId: string, areaId: string): Promise<DeleteAreaRepoResult>;
  createTableInTransaction(
    storeId: string,
    input: CreateTableBody & { qrToken: string },
  ): Promise<CreateTableRepoResult>;
  updateTableInTransaction(
    storeId: string,
    tableId: string,
    input: UpdateTableBody,
  ): Promise<UpdateTableRepoResult>;
  deleteTableInTransaction(storeId: string, tableId: string): Promise<DeleteTableRepoResult>;
  rotateTableQrToken(
    storeId: string,
    tableId: string,
    newQrToken: string,
  ): Promise<RotateTableQrRepoResult>;
  getStoreSettings(storeId: string): Promise<AdminStoreSettingsInfo | null>;
  updateStoreSettingsInTransaction(
    storeId: string,
    input: UpdateStoreSettingsBody,
  ): Promise<UpdateStoreSettingsRepoResult>;
}
