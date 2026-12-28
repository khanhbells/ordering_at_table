import {
  type AdminModifierGroupInfo,
  type AdminModifierOptionInfo,
  type ModifierSelectionType,
  type UpdateModifierOptionBody,
  isValidModifierGroupRules,
} from "@ordering-at-table/shared";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { modifierGroups, modifierOptions } from "../../db/schema.js";
import type { AdminRepository } from "./admin.repository.types.js";

export function toAdminModifierOptionInfo(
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

export function toAdminModifierGroupInfo(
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

function buildModifierOptionUpdatePatch(input: UpdateModifierOptionBody) {
  const patch: Partial<typeof modifierOptions.$inferInsert> = {};
  if (input.name !== undefined) {
    patch.name = input.name;
  }
  if (input.priceDelta !== undefined) {
    patch.priceDelta = input.priceDelta;
  }
  if (input.isAvailable !== undefined) {
    patch.isAvailable = input.isAvailable;
  }
  if (input.sortOrder !== undefined) {
    patch.sortOrder = input.sortOrder;
  }
  return patch;
}

export function createAdminModifierRepository(
  db: Database,
): Pick<
  AdminRepository,
  | "createModifierGroup"
  | "updateModifierGroupInTransaction"
  | "deleteModifierGroup"
  | "createModifierOption"
  | "updateModifierOption"
  | "deleteModifierOption"
> {
  return {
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
          .select({ id: modifierOptions.id })
          .from(modifierOptions)
          .innerJoin(modifierGroups, eq(modifierGroups.id, modifierOptions.groupId))
          .where(and(eq(modifierOptions.id, optionId), eq(modifierGroups.storeId, storeId)))
          .limit(1);

        if (!existing) {
          return null;
        }

        const [updated] = await tx
          .update(modifierOptions)
          .set(buildModifierOptionUpdatePatch(input))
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
  };
}
