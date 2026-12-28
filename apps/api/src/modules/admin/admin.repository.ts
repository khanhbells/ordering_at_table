import {
  type AdminAreaInfo,
  type AdminCategoryInfo,
  type AdminMenuItemInfo,
  type AdminMenuResponse,
  type AdminModifierGroupInfo,
  type AdminModifierOptionInfo,
  type AdminStoreSettingsInfo,
  type AdminTableActiveSessionInfo,
  type AdminTableInfo,
  type AdminTablesResponse,
  type CreateAreaBody,
  type CreateCategoryBody,
  type CreateMenuItemBody,
  type CreateModifierGroupBody,
  type CreateModifierOptionBody,
  type CreateTableBody,
  type GeofenceFallbackMode,
  type ModifierSelectionType,
  type UpdateAreaBody,
  type UpdateCategoryBody,
  type UpdateMenuItemBody,
  type UpdateModifierGroupBody,
  type UpdateModifierOptionBody,
  type UpdateStoreSettingsBody,
  type UpdateTableBody,
  isValidModifierGroupRules,
} from "@ordering-at-table/shared";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import {
  areas,
  categories,
  menuItemModifierGroups,
  menuItems,
  modifierGroups,
  modifierOptions,
  stores,
  tableSessions,
  tables,
} from "../../db/schema.js";

export type CreateCategoryRepoResult =
  | { ok: true; category: AdminCategoryInfo }
  | { ok: false; reason: "DUPLICATE_NAME" };

export type UpdateCategoryRepoResult =
  | { ok: true; category: AdminCategoryInfo }
  | { ok: false; reason: "NOT_FOUND" }
  | { ok: false; reason: "DUPLICATE_NAME" }
  | { ok: false; reason: "CATEGORY_HAS_ACTIVE_ITEMS"; activeItemsCount: number };

export type CreateMenuItemRepoResult =
  | { ok: true; item: AdminMenuItemInfo }
  | { ok: false; reason: "CATEGORY_NOT_FOUND" | "CATEGORY_INACTIVE" };

export type UpdateMenuItemRepoResult =
  | { ok: true; item: AdminMenuItemInfo }
  | { ok: false; reason: "NOT_FOUND" | "CATEGORY_NOT_FOUND" | "CATEGORY_INACTIVE" };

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
  createMenuItemInTransaction(
    storeId: string,
    input: CreateMenuItemBody,
  ): Promise<CreateMenuItemRepoResult>;
  updateMenuItemInTransaction(
    storeId: string,
    itemId: string,
    input: UpdateMenuItemBody,
  ): Promise<UpdateMenuItemRepoResult>;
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
  createTableInTransaction(
    storeId: string,
    input: CreateTableBody & { qrToken: string },
  ): Promise<CreateTableRepoResult>;
  updateTableInTransaction(
    storeId: string,
    tableId: string,
    input: UpdateTableBody,
  ): Promise<UpdateTableRepoResult>;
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

interface PgErrorLike {
  code?: string;
  constraint?: string;
}

function getPgError(error: unknown): PgErrorLike | null {
  if (typeof error === "object" && error !== null) {
    const err = error as PgErrorLike & { cause?: unknown };
    if (err.code) {
      return err;
    }
    if (typeof err.cause === "object" && err.cause !== null) {
      const cause = err.cause as PgErrorLike;
      if (cause.code) {
        return cause;
      }
    }
  }
  return null;
}

function isQrTokenUniqueConstraint(pgError: PgErrorLike): boolean {
  return Boolean(pgError.constraint?.includes("qr_token"));
}

function toAdminCategoryInfo(row: typeof categories.$inferSelect): AdminCategoryInfo {
  return {
    id: row.id,
    name: row.name,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toAdminMenuItemInfo(
  row: typeof menuItems.$inferSelect,
  modifierGroupIds: string[],
): AdminMenuItemInfo {
  return {
    id: row.id,
    categoryId: row.categoryId,
    name: row.name,
    description: row.description,
    basePrice: row.basePrice,
    imageUrl: row.imageUrl,
    isAvailable: row.isAvailable,
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    modifierGroupIds,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toAdminModifierOptionInfo(
  row: typeof modifierOptions.$inferSelect,
): AdminModifierOptionInfo {
  return {
    id: row.id,
    groupId: row.groupId,
    name: row.name,
    priceDelta: row.priceDelta,
    isAvailable: row.isAvailable,
    sortOrder: row.sortOrder,
  };
}

function toAdminModifierGroupInfo(
  row: typeof modifierGroups.$inferSelect,
  options: AdminModifierOptionInfo[],
  attachedItemCount: number,
): AdminModifierGroupInfo {
  return {
    id: row.id,
    name: row.name,
    selectionType: row.selectionType as ModifierSelectionType,
    isRequired: row.isRequired,
    minSelect: row.minSelect,
    maxSelect: row.maxSelect,
    sortOrder: row.sortOrder,
    attachedItemCount,
    options,
    createdAt: row.createdAt.toISOString(),
  };
}

function toAdminAreaInfo(row: typeof areas.$inferSelect): AdminAreaInfo {
  return {
    id: row.id,
    name: row.name,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
  };
}

function toAdminTableInfo(
  row: typeof tables.$inferSelect,
  areaName: string | null,
  activeSession: AdminTableActiveSessionInfo | null,
): AdminTableInfo {
  return {
    id: row.id,
    areaId: row.areaId,
    areaName,
    code: row.code,
    name: row.name,
    capacity: row.capacity,
    qrToken: row.qrToken,
    isActive: row.isActive,
    activeSession,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toAdminStoreSettingsInfo(row: typeof stores.$inferSelect): AdminStoreSettingsInfo {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    address: row.address,
    phone: row.phone,
    autoConfirmOrder: row.autoConfirmOrder,
    latitude: row.latitude !== null ? Number(row.latitude) : null,
    longitude: row.longitude !== null ? Number(row.longitude) : null,
    geofenceEnabled: row.geofenceEnabled,
    geofenceRadiusM: row.geofenceRadiusM,
    geofenceFallbackMode: row.geofenceFallbackMode as GeofenceFallbackMode,
    taxRateBps: row.taxRateBps,
    vietqrBankCode: row.vietqrBankCode,
    vietqrAccountNo: row.vietqrAccountNo,
    vietqrAccountName: row.vietqrAccountName,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function createPgAdminRepository(db: Database): AdminRepository {
  return {
    async getMenuSnapshot(storeId) {
      const [categoryRows, itemRows, groupRows] = await Promise.all([
        db
          .select()
          .from(categories)
          .where(eq(categories.storeId, storeId))
          .orderBy(asc(categories.sortOrder), asc(categories.createdAt)),
        db
          .select()
          .from(menuItems)
          .where(eq(menuItems.storeId, storeId))
          .orderBy(asc(menuItems.sortOrder), asc(menuItems.createdAt)),
        db
          .select()
          .from(modifierGroups)
          .where(eq(modifierGroups.storeId, storeId))
          .orderBy(asc(modifierGroups.sortOrder), asc(modifierGroups.createdAt)),
      ]);

      const groupIds = groupRows.map((row) => row.id);
      const itemIds = itemRows.map((row) => row.id);

      const [optionRows, linkRows] = await Promise.all([
        groupIds.length > 0
          ? db
              .select()
              .from(modifierOptions)
              .where(inArray(modifierOptions.groupId, groupIds))
              .orderBy(asc(modifierOptions.sortOrder), asc(modifierOptions.name))
          : Promise.resolve([]),
        itemIds.length > 0
          ? db
              .select()
              .from(menuItemModifierGroups)
              .where(inArray(menuItemModifierGroups.menuItemId, itemIds))
              .orderBy(asc(menuItemModifierGroups.sortOrder))
          : Promise.resolve([]),
      ]);

      const optionsByGroupId = new Map<string, AdminModifierOptionInfo[]>();
      for (const optionRow of optionRows) {
        const list = optionsByGroupId.get(optionRow.groupId) ?? [];
        list.push(toAdminModifierOptionInfo(optionRow));
        optionsByGroupId.set(optionRow.groupId, list);
      }

      const groupIdsByItemId = new Map<string, string[]>();
      const attachedCountByGroupId = new Map<string, number>();
      for (const link of linkRows) {
        const itemGroupList = groupIdsByItemId.get(link.menuItemId) ?? [];
        itemGroupList.push(link.modifierGroupId);
        groupIdsByItemId.set(link.menuItemId, itemGroupList);
        attachedCountByGroupId.set(
          link.modifierGroupId,
          (attachedCountByGroupId.get(link.modifierGroupId) ?? 0) + 1,
        );
      }

      return {
        categories: categoryRows.map(toAdminCategoryInfo),
        items: itemRows.map((row) => toAdminMenuItemInfo(row, groupIdsByItemId.get(row.id) ?? [])),
        modifierGroups: groupRows.map((row) =>
          toAdminModifierGroupInfo(
            row,
            optionsByGroupId.get(row.id) ?? [],
            attachedCountByGroupId.get(row.id) ?? 0,
          ),
        ),
      };
    },

    async createCategory(storeId, input) {
      try {
        const [inserted] = await db
          .insert(categories)
          .values({
            storeId,
            name: input.name,
            sortOrder: input.sortOrder,
            isActive: input.isActive,
          })
          .returning();

        if (!inserted) {
          throw new Error("Failed to insert category");
        }
        return { ok: true, category: toAdminCategoryInfo(inserted) };
      } catch (error) {
        const pgErr = getPgError(error);
        if (pgErr?.code === "23505") {
          return { ok: false, reason: "DUPLICATE_NAME" };
        }
        throw error;
      }
    },

    async updateCategoryInTransaction(storeId, categoryId, input) {
      return db.transaction(async (tx) => {
        const lockedResult = await tx.execute<{
          id: string;
          is_active: boolean;
        }>(sql`
          SELECT id, is_active
          FROM categories
          WHERE id = ${categoryId} AND store_id = ${storeId}
          FOR UPDATE
        `);
        const locked = lockedResult.rows[0];
        if (!locked) {
          return { ok: false, reason: "NOT_FOUND" };
        }

        if (input.isActive === false) {
          const countResult = await tx.execute<{ count: string }>(sql`
            SELECT COUNT(*)::text AS count
            FROM menu_items
            WHERE store_id = ${storeId} AND category_id = ${categoryId} AND is_active = true
          `);
          const activeItemsCount = Number(countResult.rows[0]?.count ?? "0");
          if (activeItemsCount > 0) {
            return { ok: false, reason: "CATEGORY_HAS_ACTIVE_ITEMS", activeItemsCount };
          }
        }

        try {
          const [updated] = await tx
            .update(categories)
            .set({
              ...(input.name !== undefined ? { name: input.name } : {}),
              ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
              ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
              updatedAt: new Date(),
            })
            .where(and(eq(categories.id, categoryId), eq(categories.storeId, storeId)))
            .returning();

          if (!updated) {
            return { ok: false, reason: "NOT_FOUND" };
          }
          return { ok: true, category: toAdminCategoryInfo(updated) };
        } catch (error) {
          const pgErr = getPgError(error);
          if (pgErr?.code === "23505") {
            return { ok: false, reason: "DUPLICATE_NAME" };
          }
          throw error;
        }
      });
    },

    async createMenuItemInTransaction(storeId, input) {
      return db.transaction(async (tx) => {
        const lockedCategoryResult = await tx.execute<{
          id: string;
          is_active: boolean;
        }>(sql`
          SELECT id, is_active
          FROM categories
          WHERE id = ${input.categoryId} AND store_id = ${storeId}
          FOR UPDATE
        `);
        const lockedCategory = lockedCategoryResult.rows[0];
        if (!lockedCategory) {
          return { ok: false, reason: "CATEGORY_NOT_FOUND" };
        }
        if (input.isActive && !lockedCategory.is_active) {
          return { ok: false, reason: "CATEGORY_INACTIVE" };
        }

        const [inserted] = await tx
          .insert(menuItems)
          .values({
            storeId,
            categoryId: input.categoryId,
            name: input.name,
            description: input.description,
            basePrice: input.basePrice,
            imageUrl: input.imageUrl,
            isAvailable: input.isAvailable,
            isActive: input.isActive,
            sortOrder: input.sortOrder,
          })
          .returning();

        if (!inserted) {
          throw new Error("Failed to insert menu item");
        }
        return { ok: true, item: toAdminMenuItemInfo(inserted, []) };
      });
    },

    async updateMenuItemInTransaction(storeId, itemId, input) {
      return db.transaction(async (tx) => {
        const lockedItemResult = await tx.execute<{
          id: string;
          category_id: string;
          is_active: boolean;
        }>(sql`
          SELECT id, category_id, is_active
          FROM menu_items
          WHERE id = ${itemId} AND store_id = ${storeId}
          FOR UPDATE
        `);
        const lockedItem = lockedItemResult.rows[0];
        if (!lockedItem) {
          return { ok: false, reason: "NOT_FOUND" };
        }

        const nextCategoryId = input.categoryId ?? lockedItem.category_id;
        const nextIsActive = input.isActive ?? lockedItem.is_active;

        if (input.categoryId !== undefined || input.isActive === true) {
          const lockedCategoryResult = await tx.execute<{
            id: string;
            is_active: boolean;
          }>(sql`
            SELECT id, is_active
            FROM categories
            WHERE id = ${nextCategoryId} AND store_id = ${storeId}
            FOR UPDATE
          `);
          const lockedCategory = lockedCategoryResult.rows[0];
          if (!lockedCategory) {
            return { ok: false, reason: "CATEGORY_NOT_FOUND" };
          }
          if (nextIsActive && !lockedCategory.is_active) {
            return { ok: false, reason: "CATEGORY_INACTIVE" };
          }
        }

        const [updated] = await tx
          .update(menuItems)
          .set({
            ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.basePrice !== undefined ? { basePrice: input.basePrice } : {}),
            ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
            ...(input.isAvailable !== undefined ? { isAvailable: input.isAvailable } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
            ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
            updatedAt: new Date(),
          })
          .where(and(eq(menuItems.id, itemId), eq(menuItems.storeId, storeId)))
          .returning();

        if (!updated) {
          return { ok: false, reason: "NOT_FOUND" };
        }

        const linkRows = await tx
          .select({ modifierGroupId: menuItemModifierGroups.modifierGroupId })
          .from(menuItemModifierGroups)
          .where(eq(menuItemModifierGroups.menuItemId, itemId))
          .orderBy(asc(menuItemModifierGroups.sortOrder));

        return {
          ok: true,
          item: toAdminMenuItemInfo(
            updated,
            linkRows.map((row) => row.modifierGroupId),
          ),
        };
      });
    },

    async replaceMenuItemModifierGroupsInTransaction(storeId, itemId, groupIds) {
      return db.transaction(async (tx) => {
        const lockedItemResult = await tx.execute<{ id: string }>(sql`
          SELECT id
          FROM menu_items
          WHERE id = ${itemId} AND store_id = ${storeId}
          FOR UPDATE
        `);
        if (!lockedItemResult.rows[0]) {
          return { ok: false, reason: "ITEM_NOT_FOUND" };
        }

        const uniqueGroupIds = Array.from(new Set(groupIds));
        if (uniqueGroupIds.length > 0) {
          const foundGroups = await tx
            .select({ id: modifierGroups.id })
            .from(modifierGroups)
            .where(
              and(eq(modifierGroups.storeId, storeId), inArray(modifierGroups.id, uniqueGroupIds)),
            );

          if (foundGroups.length !== uniqueGroupIds.length) {
            return { ok: false, reason: "GROUP_NOT_FOUND" };
          }
        }

        await tx
          .delete(menuItemModifierGroups)
          .where(eq(menuItemModifierGroups.menuItemId, itemId));

        if (uniqueGroupIds.length > 0) {
          await tx.insert(menuItemModifierGroups).values(
            uniqueGroupIds.map((modifierGroupId, index) => ({
              menuItemId: itemId,
              modifierGroupId,
              sortOrder: index + 1,
            })),
          );
        }

        return { ok: true, itemId, groupIds: uniqueGroupIds };
      });
    },

    async createModifierGroup(storeId, input) {
      const [inserted] = await db
        .insert(modifierGroups)
        .values({
          storeId,
          name: input.name,
          selectionType: input.selectionType,
          isRequired: input.isRequired,
          minSelect: input.minSelect,
          maxSelect: input.maxSelect,
          sortOrder: input.sortOrder,
        })
        .returning();

      if (!inserted) {
        throw new Error("Failed to insert modifier group");
      }
      return toAdminModifierGroupInfo(inserted, [], 0);
    },

    async updateModifierGroupInTransaction(storeId, groupId, input) {
      return db.transaction(async (tx) => {
        const lockedResult = await tx.execute<{
          id: string;
          selection_type: string;
          is_required: boolean;
          min_select: number;
          max_select: number;
        }>(sql`
          SELECT id, selection_type, is_required, min_select, max_select
          FROM modifier_groups
          WHERE id = ${groupId} AND store_id = ${storeId}
          FOR UPDATE
        `);
        const locked = lockedResult.rows[0];
        if (!locked) {
          return { ok: false, reason: "NOT_FOUND" };
        }

        const nextRules = {
          selectionType: (input.selectionType ?? locked.selection_type) as ModifierSelectionType,
          isRequired: input.isRequired ?? locked.is_required,
          minSelect: input.minSelect ?? locked.min_select,
          maxSelect: input.maxSelect ?? locked.max_select,
        };

        if (!isValidModifierGroupRules(nextRules)) {
          return { ok: false, reason: "INVALID_MODIFIER_RULES" };
        }

        const [updated] = await tx
          .update(modifierGroups)
          .set({
            ...(input.name !== undefined ? { name: input.name } : {}),
            selectionType: nextRules.selectionType,
            isRequired: nextRules.isRequired,
            minSelect: nextRules.minSelect,
            maxSelect: nextRules.maxSelect,
            ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
          })
          .where(and(eq(modifierGroups.id, groupId), eq(modifierGroups.storeId, storeId)))
          .returning();

        if (!updated) {
          return { ok: false, reason: "NOT_FOUND" };
        }

        const [optionRows, attachedCountResult] = await Promise.all([
          tx
            .select()
            .from(modifierOptions)
            .where(eq(modifierOptions.groupId, groupId))
            .orderBy(asc(modifierOptions.sortOrder), asc(modifierOptions.name)),
          tx.execute<{ count: string }>(sql`
            SELECT COUNT(*)::text AS count
            FROM menu_item_modifier_groups
            WHERE modifier_group_id = ${groupId}
          `),
        ]);

        return {
          ok: true,
          group: toAdminModifierGroupInfo(
            updated,
            optionRows.map(toAdminModifierOptionInfo),
            Number(attachedCountResult.rows[0]?.count ?? "0"),
          ),
        };
      });
    },

    async deleteModifierGroup(storeId, groupId) {
      const deletedRows = await db
        .delete(modifierGroups)
        .where(and(eq(modifierGroups.id, groupId), eq(modifierGroups.storeId, storeId)))
        .returning({ id: modifierGroups.id });
      return deletedRows.length > 0;
    },

    async createModifierOption(storeId, input) {
      return db.transaction(async (tx) => {
        const [groupRow] = await tx
          .select({ id: modifierGroups.id })
          .from(modifierGroups)
          .where(and(eq(modifierGroups.id, input.groupId), eq(modifierGroups.storeId, storeId)))
          .limit(1);

        if (!groupRow) {
          return null;
        }

        const [inserted] = await tx
          .insert(modifierOptions)
          .values({
            groupId: input.groupId,
            name: input.name,
            priceDelta: input.priceDelta,
            isAvailable: input.isAvailable,
            sortOrder: input.sortOrder,
          })
          .returning();

        return inserted ? toAdminModifierOptionInfo(inserted) : null;
      });
    },

    async updateModifierOption(storeId, optionId, input) {
      return db.transaction(async (tx) => {
        const [existing] = await tx
          .select({
            id: modifierOptions.id,
          })
          .from(modifierOptions)
          .innerJoin(modifierGroups, eq(modifierGroups.id, modifierOptions.groupId))
          .where(and(eq(modifierOptions.id, optionId), eq(modifierGroups.storeId, storeId)))
          .limit(1);

        if (!existing) {
          return null;
        }

        const [updated] = await tx
          .update(modifierOptions)
          .set({
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.priceDelta !== undefined ? { priceDelta: input.priceDelta } : {}),
            ...(input.isAvailable !== undefined ? { isAvailable: input.isAvailable } : {}),
            ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
          })
          .where(eq(modifierOptions.id, optionId))
          .returning();

        return updated ? toAdminModifierOptionInfo(updated) : null;
      });
    },

    async deleteModifierOption(storeId, optionId) {
      return db.transaction(async (tx) => {
        const [existing] = await tx
          .select({ id: modifierOptions.id })
          .from(modifierOptions)
          .innerJoin(modifierGroups, eq(modifierGroups.id, modifierOptions.groupId))
          .where(and(eq(modifierOptions.id, optionId), eq(modifierGroups.storeId, storeId)))
          .limit(1);

        if (!existing) {
          return false;
        }

        const deletedRows = await tx
          .delete(modifierOptions)
          .where(eq(modifierOptions.id, optionId))
          .returning({ id: modifierOptions.id });

        return deletedRows.length > 0;
      });
    },

    async getTablesSnapshot(storeId) {
      const [storeRows, areaRows, tableRows, activeSessionRows] = await Promise.all([
        db.select({ name: stores.name }).from(stores).where(eq(stores.id, storeId)).limit(1),
        db
          .select()
          .from(areas)
          .where(eq(areas.storeId, storeId))
          .orderBy(asc(areas.sortOrder), asc(areas.createdAt)),
        db
          .select()
          .from(tables)
          .where(eq(tables.storeId, storeId))
          .orderBy(asc(tables.code), asc(tables.createdAt)),
        db
          .select({
            id: tableSessions.id,
            tableId: tableSessions.tableId,
            sessionCode: tableSessions.sessionCode,
            status: tableSessions.status,
            openedAt: tableSessions.openedAt,
          })
          .from(tableSessions)
          .where(
            and(
              eq(tableSessions.storeId, storeId),
              inArray(tableSessions.status, ["OPEN", "BILL_REQUESTED"]),
            ),
          ),
      ]);

      const areaNameById = new Map<string, string>();
      for (const areaRow of areaRows) {
        areaNameById.set(areaRow.id, areaRow.name);
      }

      const activeSessionByTableId = new Map<string, AdminTableActiveSessionInfo>();
      for (const sessionRow of activeSessionRows) {
        activeSessionByTableId.set(sessionRow.tableId, {
          id: sessionRow.id,
          sessionCode: sessionRow.sessionCode,
          status: sessionRow.status as "OPEN" | "BILL_REQUESTED",
          openedAt: sessionRow.openedAt.toISOString(),
        });
      }

      return {
        storeName: storeRows[0]?.name ?? "",
        areas: areaRows.map(toAdminAreaInfo),
        tables: tableRows.map((row) =>
          toAdminTableInfo(
            row,
            row.areaId ? (areaNameById.get(row.areaId) ?? null) : null,
            activeSessionByTableId.get(row.id) ?? null,
          ),
        ),
      };
    },

    async createArea(storeId, input) {
      try {
        const [inserted] = await db
          .insert(areas)
          .values({
            storeId,
            name: input.name,
            sortOrder: input.sortOrder,
            isActive: input.isActive,
          })
          .returning();

        if (!inserted) {
          throw new Error("Failed to insert area");
        }
        return { ok: true, area: toAdminAreaInfo(inserted) };
      } catch (error) {
        const pgErr = getPgError(error);
        if (pgErr?.code === "23505") {
          return { ok: false, reason: "DUPLICATE_NAME" };
        }
        throw error;
      }
    },

    async updateAreaInTransaction(storeId, areaId, input) {
      return db.transaction(async (tx) => {
        const lockedResult = await tx.execute<{ id: string }>(sql`
          SELECT id
          FROM areas
          WHERE id = ${areaId} AND store_id = ${storeId}
          FOR UPDATE
        `);
        if (!lockedResult.rows[0]) {
          return { ok: false, reason: "NOT_FOUND" };
        }

        if (input.isActive === false) {
          const activeResult = await tx.execute<{ count: string }>(sql`
            SELECT COUNT(DISTINCT t.id)::text AS count
            FROM tables t
            INNER JOIN table_sessions ts ON ts.table_id = t.id
            WHERE t.store_id = ${storeId}
              AND t.area_id = ${areaId}
              AND ts.status IN ('OPEN', 'BILL_REQUESTED')
          `);
          const activeTablesCount = Number(activeResult.rows[0]?.count ?? "0");
          if (activeTablesCount > 0) {
            return { ok: false, reason: "AREA_HAS_ACTIVE_SESSION", activeTablesCount };
          }
        }

        try {
          const [updated] = await tx
            .update(areas)
            .set({
              ...(input.name !== undefined ? { name: input.name } : {}),
              ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
              ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
            })
            .where(and(eq(areas.id, areaId), eq(areas.storeId, storeId)))
            .returning();

          if (!updated) {
            return { ok: false, reason: "NOT_FOUND" };
          }
          return { ok: true, area: toAdminAreaInfo(updated) };
        } catch (error) {
          const pgErr = getPgError(error);
          if (pgErr?.code === "23505") {
            return { ok: false, reason: "DUPLICATE_NAME" };
          }
          throw error;
        }
      });
    },

    async createTableInTransaction(storeId, input) {
      return db.transaction(async (tx) => {
        let areaName: string | null = null;
        if (input.areaId !== null) {
          const lockedAreaResult = await tx.execute<{
            id: string;
            name: string;
            is_active: boolean;
          }>(sql`
            SELECT id, name, is_active
            FROM areas
            WHERE id = ${input.areaId} AND store_id = ${storeId}
            FOR UPDATE
          `);
          const lockedArea = lockedAreaResult.rows[0];
          if (!lockedArea) {
            return { ok: false, reason: "AREA_NOT_FOUND" };
          }
          if (input.isActive && !lockedArea.is_active) {
            return { ok: false, reason: "AREA_INACTIVE" };
          }
          areaName = lockedArea.name;
        }

        try {
          const [inserted] = await tx
            .insert(tables)
            .values({
              storeId,
              areaId: input.areaId,
              code: input.code,
              name: input.name,
              capacity: input.capacity,
              qrToken: input.qrToken,
              isActive: input.isActive,
            })
            .returning();

          if (!inserted) {
            throw new Error("Failed to insert table");
          }
          return { ok: true, table: toAdminTableInfo(inserted, areaName, null) };
        } catch (error) {
          const pgErr = getPgError(error);
          if (pgErr?.code === "23505") {
            if (isQrTokenUniqueConstraint(pgErr)) {
              return { ok: false, reason: "QR_TOKEN_CONFLICT" };
            }
            return { ok: false, reason: "DUPLICATE_CODE" };
          }
          throw error;
        }
      });
    },

    async updateTableInTransaction(storeId, tableId, input) {
      return db.transaction(async (tx) => {
        const lockedTableResult = await tx.execute<{
          id: string;
          area_id: string | null;
          is_active: boolean;
        }>(sql`
          SELECT id, area_id, is_active
          FROM tables
          WHERE id = ${tableId} AND store_id = ${storeId}
          FOR UPDATE
        `);
        const lockedTable = lockedTableResult.rows[0];
        if (!lockedTable) {
          return { ok: false, reason: "NOT_FOUND" };
        }

        const nextAreaId = input.areaId !== undefined ? input.areaId : lockedTable.area_id;
        const nextIsActive = input.isActive !== undefined ? input.isActive : lockedTable.is_active;
        const areaChanged = nextAreaId !== lockedTable.area_id;
        const activating = !lockedTable.is_active && nextIsActive;

        let areaName: string | null = null;
        if (nextAreaId !== null) {
          const lockedAreaResult = await tx.execute<{
            id: string;
            name: string;
            is_active: boolean;
          }>(sql`
            SELECT id, name, is_active
            FROM areas
            WHERE id = ${nextAreaId} AND store_id = ${storeId}
            FOR UPDATE
          `);
          const lockedArea = lockedAreaResult.rows[0];
          if (!lockedArea) {
            return { ok: false, reason: "AREA_NOT_FOUND" };
          }
          if (nextIsActive && (areaChanged || activating) && !lockedArea.is_active) {
            return { ok: false, reason: "AREA_INACTIVE" };
          }
          areaName = lockedArea.name;
        }

        const [activeSessionRow] = await tx
          .select({
            id: tableSessions.id,
            sessionCode: tableSessions.sessionCode,
            status: tableSessions.status,
            openedAt: tableSessions.openedAt,
          })
          .from(tableSessions)
          .where(
            and(
              eq(tableSessions.tableId, tableId),
              inArray(tableSessions.status, ["OPEN", "BILL_REQUESTED"]),
            ),
          )
          .limit(1);

        if (input.isActive === false && activeSessionRow) {
          return {
            ok: false,
            reason: "TABLE_HAS_ACTIVE_SESSION",
            sessionCode: activeSessionRow.sessionCode,
          };
        }

        try {
          const [updated] = await tx
            .update(tables)
            .set({
              ...(input.areaId !== undefined ? { areaId: input.areaId } : {}),
              ...(input.code !== undefined ? { code: input.code } : {}),
              ...(input.name !== undefined ? { name: input.name } : {}),
              ...(input.capacity !== undefined ? { capacity: input.capacity } : {}),
              ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
              updatedAt: new Date(),
            })
            .where(and(eq(tables.id, tableId), eq(tables.storeId, storeId)))
            .returning();

          if (!updated) {
            return { ok: false, reason: "NOT_FOUND" };
          }

          return {
            ok: true,
            table: toAdminTableInfo(
              updated,
              areaName,
              activeSessionRow
                ? {
                    id: activeSessionRow.id,
                    sessionCode: activeSessionRow.sessionCode,
                    status: activeSessionRow.status as "OPEN" | "BILL_REQUESTED",
                    openedAt: activeSessionRow.openedAt.toISOString(),
                  }
                : null,
            ),
          };
        } catch (error) {
          const pgErr = getPgError(error);
          if (pgErr?.code === "23505") {
            return { ok: false, reason: "DUPLICATE_CODE" };
          }
          throw error;
        }
      });
    },

    async rotateTableQrToken(storeId, tableId, newQrToken) {
      return db.transaction(async (tx) => {
        try {
          const [updated] = await tx
            .update(tables)
            .set({
              qrToken: newQrToken,
              updatedAt: new Date(),
            })
            .where(and(eq(tables.id, tableId), eq(tables.storeId, storeId)))
            .returning();

          if (!updated) {
            return { ok: false, reason: "NOT_FOUND" };
          }

          const [areaRow, activeSessionRow] = await Promise.all([
            updated.areaId
              ? tx
                  .select({ name: areas.name })
                  .from(areas)
                  .where(eq(areas.id, updated.areaId))
                  .limit(1)
              : Promise.resolve([]),
            tx
              .select({
                id: tableSessions.id,
                sessionCode: tableSessions.sessionCode,
                status: tableSessions.status,
                openedAt: tableSessions.openedAt,
              })
              .from(tableSessions)
              .where(
                and(
                  eq(tableSessions.tableId, tableId),
                  inArray(tableSessions.status, ["OPEN", "BILL_REQUESTED"]),
                ),
              )
              .limit(1),
          ]);

          const activeSession = activeSessionRow[0];
          return {
            ok: true,
            table: toAdminTableInfo(
              updated,
              areaRow[0]?.name ?? null,
              activeSession
                ? {
                    id: activeSession.id,
                    sessionCode: activeSession.sessionCode,
                    status: activeSession.status as "OPEN" | "BILL_REQUESTED",
                    openedAt: activeSession.openedAt.toISOString(),
                  }
                : null,
            ),
          };
        } catch (error) {
          const pgErr = getPgError(error);
          if (pgErr?.code === "23505" && isQrTokenUniqueConstraint(pgErr)) {
            return { ok: false, reason: "QR_TOKEN_CONFLICT" };
          }
          throw error;
        }
      });
    },

    async getStoreSettings(storeId) {
      const [row] = await db.select().from(stores).where(eq(stores.id, storeId)).limit(1);
      return row ? toAdminStoreSettingsInfo(row) : null;
    },

    async updateStoreSettingsInTransaction(storeId, input) {
      return db.transaction(async (tx) => {
        const lockedResult = await tx.execute<{
          id: string;
          latitude: string | null;
          longitude: string | null;
          geofence_enabled: boolean;
          vietqr_bank_code: string | null;
          vietqr_account_no: string | null;
        }>(sql`
          SELECT id, latitude, longitude, geofence_enabled, vietqr_bank_code, vietqr_account_no
          FROM stores
          WHERE id = ${storeId}
          FOR UPDATE
        `);
        const locked = lockedResult.rows[0];
        if (!locked) {
          return { ok: false, reason: "NOT_FOUND" };
        }

        const nextLatitude =
          input.latitude !== undefined
            ? input.latitude
            : locked.latitude !== null
              ? Number(locked.latitude)
              : null;
        const nextLongitude =
          input.longitude !== undefined
            ? input.longitude
            : locked.longitude !== null
              ? Number(locked.longitude)
              : null;
        const nextGeofenceEnabled =
          input.geofenceEnabled !== undefined ? input.geofenceEnabled : locked.geofence_enabled;
        const nextBankCode =
          input.vietqrBankCode !== undefined ? input.vietqrBankCode : locked.vietqr_bank_code;
        const nextAccountNo =
          input.vietqrAccountNo !== undefined ? input.vietqrAccountNo : locked.vietqr_account_no;

        if ((nextLatitude === null) !== (nextLongitude === null)) {
          return {
            ok: false,
            reason: "VALIDATION_ERROR",
            message: "Vĩ độ và kinh độ phải cùng có giá trị hoặc cùng để trống.",
          };
        }
        if (nextGeofenceEnabled && (nextLatitude === null || nextLongitude === null)) {
          return {
            ok: false,
            reason: "VALIDATION_ERROR",
            message: "Không thể bật Geofencing khi quán chưa có tọa độ (latitude/longitude).",
          };
        }
        if ((nextBankCode === null) !== (nextAccountNo === null)) {
          return {
            ok: false,
            reason: "VALIDATION_ERROR",
            message: "Mã ngân hàng và số tài khoản VietQR phải cùng có giá trị hoặc cùng để trống.",
          };
        }

        const [updated] = await tx
          .update(stores)
          .set({
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.address !== undefined ? { address: input.address } : {}),
            ...(input.phone !== undefined ? { phone: input.phone } : {}),
            ...(input.autoConfirmOrder !== undefined
              ? { autoConfirmOrder: input.autoConfirmOrder }
              : {}),
            ...(input.latitude !== undefined
              ? { latitude: input.latitude !== null ? input.latitude.toFixed(6) : null }
              : {}),
            ...(input.longitude !== undefined
              ? { longitude: input.longitude !== null ? input.longitude.toFixed(6) : null }
              : {}),
            ...(input.geofenceEnabled !== undefined
              ? { geofenceEnabled: input.geofenceEnabled }
              : {}),
            ...(input.geofenceRadiusM !== undefined
              ? { geofenceRadiusM: input.geofenceRadiusM }
              : {}),
            ...(input.geofenceFallbackMode !== undefined
              ? { geofenceFallbackMode: input.geofenceFallbackMode }
              : {}),
            ...(input.taxRateBps !== undefined ? { taxRateBps: input.taxRateBps } : {}),
            ...(input.vietqrBankCode !== undefined ? { vietqrBankCode: input.vietqrBankCode } : {}),
            ...(input.vietqrAccountNo !== undefined
              ? { vietqrAccountNo: input.vietqrAccountNo }
              : {}),
            ...(input.vietqrAccountName !== undefined
              ? { vietqrAccountName: input.vietqrAccountName }
              : {}),
            updatedAt: new Date(),
          })
          .where(eq(stores.id, storeId))
          .returning();

        if (!updated) {
          return { ok: false, reason: "NOT_FOUND" };
        }
        return { ok: true, store: toAdminStoreSettingsInfo(updated) };
      });
    },
  };
}
