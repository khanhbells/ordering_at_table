import type {
  AdminCategoryInfo,
  AdminMenuItemInfo,
  AdminModifierOptionInfo,
  UpdateCategoryBody,
  UpdateMenuItemBody,
} from "@ordering-at-table/shared";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import {
  categories,
  menuItemModifierGroups,
  menuItems,
  modifierGroups,
  modifierOptions,
} from "../../db/schema.js";
import { isPgUniqueViolation } from "../../lib/pgError.js";
import {
  toAdminModifierGroupInfo,
  toAdminModifierOptionInfo,
} from "./admin.modifier.repository.js";
import type { AdminRepository } from "./admin.repository.types.js";

type PgTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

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

function buildCategoryUpdatePatch(input: UpdateCategoryBody) {
  const patch: Partial<typeof categories.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (input.name !== undefined) {
    patch.name = input.name;
  }
  if (input.sortOrder !== undefined) {
    patch.sortOrder = input.sortOrder;
  }
  if (input.isActive !== undefined) {
    patch.isActive = input.isActive;
  }
  return patch;
}

function buildMenuItemUpdatePatch(input: UpdateMenuItemBody) {
  const patch: Partial<typeof menuItems.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (input.categoryId !== undefined) {
    patch.categoryId = input.categoryId;
  }
  if (input.name !== undefined) {
    patch.name = input.name;
  }
  if (input.description !== undefined) {
    patch.description = input.description;
  }
  if (input.basePrice !== undefined) {
    patch.basePrice = input.basePrice;
  }
  if (input.imageUrl !== undefined) {
    patch.imageUrl = input.imageUrl;
  }
  if (input.isAvailable !== undefined) {
    patch.isAvailable = input.isAvailable;
  }
  if (input.isActive !== undefined) {
    patch.isActive = input.isActive;
  }
  if (input.sortOrder !== undefined) {
    patch.sortOrder = input.sortOrder;
  }
  return patch;
}

async function validateTargetCategory(
  tx: PgTransaction,
  storeId: string,
  categoryId: string,
  requireActive: boolean,
): Promise<{ ok: true } | { ok: false; reason: "CATEGORY_NOT_FOUND" | "CATEGORY_INACTIVE" }> {
  const lockedCategoryResult = await tx.execute<{ id: string; is_active: boolean }>(sql`
    SELECT id, is_active
    FROM categories
    WHERE id = ${categoryId} AND store_id = ${storeId}
    FOR UPDATE
  `);
  const lockedCategory = lockedCategoryResult.rows[0];
  if (!lockedCategory) {
    return { ok: false, reason: "CATEGORY_NOT_FOUND" };
  }
  if (requireActive && !lockedCategory.is_active) {
    return { ok: false, reason: "CATEGORY_INACTIVE" };
  }
  return { ok: true };
}

async function countActiveItemsInCategory(
  tx: PgTransaction,
  storeId: string,
  categoryId: string,
): Promise<number> {
  const countResult = await tx.execute<{ count: string }>(sql`
    SELECT COUNT(*)::text AS count
    FROM menu_items
    WHERE store_id = ${storeId} AND category_id = ${categoryId} AND is_active = true
  `);
  return Number(countResult.rows[0]?.count ?? "0");
}

async function executeUpdateCategoryTx(
  tx: PgTransaction,
  storeId: string,
  categoryId: string,
  input: UpdateCategoryBody,
) {
  const lockedResult = await tx.execute<{ id: string; is_active: boolean }>(sql`
    SELECT id, is_active
    FROM categories
    WHERE id = ${categoryId} AND store_id = ${storeId}
    FOR UPDATE
  `);
  if (!lockedResult.rows[0]) {
    return { ok: false as const, reason: "NOT_FOUND" as const };
  }

  if (input.isActive === false) {
    const activeItemsCount = await countActiveItemsInCategory(tx, storeId, categoryId);
    if (activeItemsCount > 0) {
      return {
        ok: false as const,
        reason: "CATEGORY_HAS_ACTIVE_ITEMS" as const,
        activeItemsCount,
      };
    }
  }

  try {
    const [updated] = await tx
      .update(categories)
      .set(buildCategoryUpdatePatch(input))
      .where(and(eq(categories.id, categoryId), eq(categories.storeId, storeId)))
      .returning();

    return updated
      ? { ok: true as const, category: toAdminCategoryInfo(updated) }
      : { ok: false as const, reason: "NOT_FOUND" as const };
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      return { ok: false as const, reason: "DUPLICATE_NAME" as const };
    }
    throw error;
  }
}

export function createAdminMenuRepository(
  db: Database,
): Pick<
  AdminRepository,
  | "getMenuSnapshot"
  | "createCategory"
  | "updateCategoryInTransaction"
  | "createMenuItemInTransaction"
  | "updateMenuItemInTransaction"
  | "replaceMenuItemModifierGroupsInTransaction"
> {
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
        if (isPgUniqueViolation(error)) {
          return { ok: false, reason: "DUPLICATE_NAME" };
        }
        throw error;
      }
    },

    async updateCategoryInTransaction(storeId, categoryId, input) {
      return db.transaction((tx) => executeUpdateCategoryTx(tx, storeId, categoryId, input));
    },

    async createMenuItemInTransaction(storeId, input) {
      return db.transaction(async (tx) => {
        const categoryCheck = await validateTargetCategory(
          tx,
          storeId,
          input.categoryId,
          input.isActive,
        );
        if (!categoryCheck.ok) {
          return categoryCheck;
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

        if (input.categoryId !== undefined || input.isActive === true) {
          const nextCategoryId = input.categoryId ?? lockedItem.category_id;
          const nextIsActive = input.isActive ?? lockedItem.is_active;
          const categoryCheck = await validateTargetCategory(
            tx,
            storeId,
            nextCategoryId,
            nextIsActive,
          );
          if (!categoryCheck.ok) {
            return categoryCheck;
          }
        }

        const [updated] = await tx
          .update(menuItems)
          .set(buildMenuItemUpdatePatch(input))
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
  };
}
