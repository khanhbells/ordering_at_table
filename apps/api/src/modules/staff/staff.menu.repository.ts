import type {
  ModifierSelectionType,
  StaffMenuAvailabilityCategory,
  StaffModifierGroupAvailability,
} from "@ordering-at-table/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { categories, menuItems, modifierGroups, modifierOptions } from "../../db/schema.js";
import type { StaffRepository } from "./staff.repository.types.js";

export function createStaffMenuRepository(
  db: Database,
): Pick<
  StaffRepository,
  "getMenuAvailability" | "toggleMenuItemAvailability" | "toggleModifierOptionAvailability"
> {
  return {
    async getMenuAvailability(storeId) {
      const [categoryRows, itemRows, groupRows] = await Promise.all([
        db
          .select({
            id: categories.id,
            name: categories.name,
            sortOrder: categories.sortOrder,
            isActive: categories.isActive,
          })
          .from(categories)
          .where(and(eq(categories.storeId, storeId), eq(categories.isActive, true)))
          .orderBy(asc(categories.sortOrder), asc(categories.name)),
        db
          .select({
            id: menuItems.id,
            categoryId: menuItems.categoryId,
            name: menuItems.name,
            basePrice: menuItems.basePrice,
            isAvailable: menuItems.isAvailable,
            sortOrder: menuItems.sortOrder,
          })
          .from(menuItems)
          .where(and(eq(menuItems.storeId, storeId), eq(menuItems.isActive, true)))
          .orderBy(asc(menuItems.sortOrder), asc(menuItems.name)),
        db
          .select({
            id: modifierGroups.id,
            name: modifierGroups.name,
            selectionType: modifierGroups.selectionType,
            isRequired: modifierGroups.isRequired,
            minSelect: modifierGroups.minSelect,
            maxSelect: modifierGroups.maxSelect,
            sortOrder: modifierGroups.sortOrder,
          })
          .from(modifierGroups)
          .where(eq(modifierGroups.storeId, storeId))
          .orderBy(asc(modifierGroups.sortOrder), asc(modifierGroups.name)),
      ]);

      const groupIds = groupRows.map((group) => group.id);
      const optionRows =
        groupIds.length === 0
          ? []
          : await db
              .select({
                id: modifierOptions.id,
                groupId: modifierOptions.groupId,
                name: modifierOptions.name,
                priceDelta: modifierOptions.priceDelta,
                isAvailable: modifierOptions.isAvailable,
                sortOrder: modifierOptions.sortOrder,
              })
              .from(modifierOptions)
              .where(inArray(modifierOptions.groupId, groupIds))
              .orderBy(asc(modifierOptions.sortOrder), asc(modifierOptions.name));

      const categoryMap = new Map<string, StaffMenuAvailabilityCategory>();
      for (const category of categoryRows) {
        categoryMap.set(category.id, { ...category, items: [] });
      }
      for (const item of itemRows) {
        categoryMap.get(item.categoryId)?.items.push(item);
      }

      const groupMap = new Map<string, StaffModifierGroupAvailability>();
      for (const group of groupRows) {
        groupMap.set(group.id, {
          ...group,
          selectionType: group.selectionType as ModifierSelectionType,
          options: [],
        });
      }
      for (const option of optionRows) {
        groupMap.get(option.groupId)?.options.push(option);
      }

      return {
        categories: Array.from(categoryMap.values()),
        modifierGroups: Array.from(groupMap.values()),
      };
    },

    async toggleMenuItemAvailability(input) {
      const [updated] = await db
        .update(menuItems)
        .set({
          isAvailable: input.isAvailable,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(menuItems.id, input.itemId),
            eq(menuItems.storeId, input.storeId),
            eq(menuItems.isActive, true),
          ),
        )
        .returning({
          id: menuItems.id,
          isAvailable: menuItems.isAvailable,
        });

      return updated ?? null;
    },

    async toggleModifierOptionAvailability(input) {
      const [updated] = await db
        .update(modifierOptions)
        .set({
          isAvailable: input.isAvailable,
        })
        .from(modifierGroups)
        .where(
          and(
            eq(modifierOptions.id, input.optionId),
            eq(modifierOptions.groupId, modifierGroups.id),
            eq(modifierGroups.storeId, input.storeId),
          ),
        )
        .returning({
          id: modifierOptions.id,
          groupId: modifierOptions.groupId,
          isAvailable: modifierOptions.isAvailable,
        });

      return updated ?? null;
    },
  };
}
