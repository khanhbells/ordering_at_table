import type {
  GuestMenuCategory,
  GuestMenuItem,
  GuestModifierGroup,
  GuestModifierOption,
  ModifierSelectionType,
} from "@ordering-at-table/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import {
  categories,
  menuItemModifierGroups,
  menuItems,
  modifierGroups,
  modifierOptions,
} from "../../db/schema.js";
import type { GuestRepository, OrderableMenuItemRecord } from "./guest.repository.types.js";

async function fetchModifierGroupsByItemIds(
  db: Database,
  itemIds: string[],
): Promise<Map<string, GuestModifierGroup[]>> {
  const groupMapByItemId = new Map<string, GuestModifierGroup[]>();
  if (itemIds.length === 0) {
    return groupMapByItemId;
  }

  const attachmentRows = await db
    .select({
      menuItemId: menuItemModifierGroups.menuItemId,
      attachSortOrder: menuItemModifierGroups.sortOrder,
      group: modifierGroups,
    })
    .from(menuItemModifierGroups)
    .innerJoin(modifierGroups, eq(menuItemModifierGroups.modifierGroupId, modifierGroups.id))
    .where(inArray(menuItemModifierGroups.menuItemId, itemIds))
    .orderBy(asc(menuItemModifierGroups.sortOrder), asc(modifierGroups.sortOrder));

  const groupIds = Array.from(new Set(attachmentRows.map((row) => row.group.id)));
  const optionsByGroupId = new Map<string, GuestModifierOption[]>();

  if (groupIds.length > 0) {
    const optionRows = await db
      .select()
      .from(modifierOptions)
      .where(inArray(modifierOptions.groupId, groupIds))
      .orderBy(asc(modifierOptions.sortOrder), asc(modifierOptions.name));

    for (const option of optionRows) {
      const list = optionsByGroupId.get(option.groupId) ?? [];
      list.push({
        id: option.id,
        name: option.name,
        priceDelta: option.priceDelta,
        isAvailable: option.isAvailable,
        sortOrder: option.sortOrder,
      });
      optionsByGroupId.set(option.groupId, list);
    }
  }

  for (const attachment of attachmentRows) {
    const groups = groupMapByItemId.get(attachment.menuItemId) ?? [];
    groups.push({
      id: attachment.group.id,
      name: attachment.group.name,
      selectionType: attachment.group.selectionType as ModifierSelectionType,
      isRequired: attachment.group.isRequired,
      minSelect: attachment.group.minSelect,
      maxSelect: attachment.group.maxSelect,
      sortOrder: attachment.attachSortOrder,
      options: optionsByGroupId.get(attachment.group.id) ?? [],
    });
    groupMapByItemId.set(attachment.menuItemId, groups);
  }

  return groupMapByItemId;
}

export function createGuestMenuRepository(
  db: Database,
): Pick<GuestRepository, "getMenuByStoreId" | "findOrderableMenuItemsByIds"> {
  return {
    async getMenuByStoreId(storeId: string): Promise<GuestMenuCategory[]> {
      const [categoryRows, itemRows] = await Promise.all([
        db
          .select()
          .from(categories)
          .where(and(eq(categories.storeId, storeId), eq(categories.isActive, true)))
          .orderBy(asc(categories.sortOrder), asc(categories.name)),
        db
          .select()
          .from(menuItems)
          .where(and(eq(menuItems.storeId, storeId), eq(menuItems.isActive, true)))
          .orderBy(asc(menuItems.sortOrder), asc(menuItems.name)),
      ]);

      if (categoryRows.length === 0) {
        return [];
      }

      const activeCategoryIds = new Set(categoryRows.map((category) => category.id));
      const activeItems = itemRows.filter((item) => activeCategoryIds.has(item.categoryId));
      const groupMapByItemId = await fetchModifierGroupsByItemIds(
        db,
        activeItems.map((item) => item.id),
      );

      const itemsByCategoryId = new Map<string, GuestMenuItem[]>();
      for (const item of activeItems) {
        const list = itemsByCategoryId.get(item.categoryId) ?? [];
        list.push({
          id: item.id,
          categoryId: item.categoryId,
          name: item.name,
          description: item.description,
          basePrice: item.basePrice,
          imageUrl: item.imageUrl,
          isAvailable: item.isAvailable,
          sortOrder: item.sortOrder,
          modifierGroups: groupMapByItemId.get(item.id) ?? [],
        });
        itemsByCategoryId.set(item.categoryId, list);
      }

      return categoryRows.map((category) => ({
        id: category.id,
        name: category.name,
        sortOrder: category.sortOrder,
        items: itemsByCategoryId.get(category.id) ?? [],
      }));
    },

    async findOrderableMenuItemsByIds(
      storeId: string,
      menuItemIds: string[],
    ): Promise<OrderableMenuItemRecord[]> {
      if (menuItemIds.length === 0) {
        return [];
      }

      const rows = await db
        .select({
          item: menuItems,
          categoryIsActive: categories.isActive,
        })
        .from(menuItems)
        .innerJoin(categories, eq(menuItems.categoryId, categories.id))
        .where(and(eq(menuItems.storeId, storeId), inArray(menuItems.id, menuItemIds)));

      const itemIds = rows.map((row) => row.item.id);
      const groupMapByItemId = await fetchModifierGroupsByItemIds(db, itemIds);

      return rows.map((row) => ({
        id: row.item.id,
        name: row.item.name,
        basePrice: row.item.basePrice,
        isAvailable: row.item.isAvailable,
        isActive: row.item.isActive,
        categoryIsActive: row.categoryIsActive,
        modifierGroups: groupMapByItemId.get(row.item.id) ?? [],
      }));
    },
  };
}
