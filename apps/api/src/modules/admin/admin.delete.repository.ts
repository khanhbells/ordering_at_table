/**
 * Admin Conditional Hard-Delete Repository (`SPEC-010`).
 *
 * Responsibility:
 * - Implements the 4 transactional hard-delete operations for categories, menu items,
 *   areas, and tables in a dedicated sub-repository so `admin.menu.repository.ts` and
 *   `admin.table.repository.ts` stay well under the ARCH-06 500-SLOC budget.
 *
 * Flow:
 * - `admin.routes.ts` -> `admin.service.ts` -> `createAdminDeleteRepository(db)`
 *   -> `db.transaction` (`FOR UPDATE` row lock -> domain guard checks -> `DELETE` + PG `23503` guard).
 *
 * Key Invariants / Edge Cases:
 * - Every lookup and `DELETE` strictly filters by `store_id` to prevent cross-tenant BOLA/IDOR.
 * - Global lock ordering across `areas` and `tables` is strictly `areas (ORDER BY id) -> tables`:
 *   `executeDeleteAreaTx` locks `areas FOR UPDATE` and its `DELETE FROM areas` triggers PostgreSQL's
 *   `tables.area_id ON DELETE SET NULL` FK action (which acquires `FOR NO KEY UPDATE` on referencing
 *   `tables` rows). `executeUpdateTableTx` in `admin.table.repository.ts` obeys the exact same
 *   `areas (ORDER BY id) -> tables` lock order so concurrent area deletion and table updates cannot
 *   trigger a PostgreSQL `40P01` deadlock.
 * - When catching PostgreSQL foreign-key violation `23503` inside a transaction, we return
 *   the domain conflict immediately without issuing follow-up queries on the aborted `tx`
 *   (which would otherwise throw PostgreSQL `25P02`).
 * - Relies on existing DB constraints (`0` migrations): `menu_items.category_id RESTRICT`,
 *   `menu_item_modifier_groups.menu_item_id CASCADE`, `order_items.menu_item_id SET NULL`,
 *   `tables.area_id SET NULL`, and `table_sessions.table_id RESTRICT`.
 */

import { and, eq, sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { areas, categories, menuItems, tables } from "../../db/schema.js";
import { isPgForeignKeyViolation } from "../../lib/pgError.js";
import type {
  AdminRepository,
  DeleteAreaRepoResult,
  DeleteCategoryRepoResult,
  DeleteMenuItemRepoResult,
  DeleteTableRepoResult,
} from "./admin.repository.types.js";

type PgTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * Deletes an empty category inside a serialized transaction.
 * Rejects deletion whenever any menu item (active or hidden) still belongs to the category.
 */
async function executeDeleteCategoryTx(
  tx: PgTransaction,
  storeId: string,
  categoryId: string,
): Promise<DeleteCategoryRepoResult> {
  // Step 1: Lock the target category row FOR UPDATE so concurrent item creates/moves
  // (which also lock `categories FOR UPDATE` via `validateTargetCategory`) serialize strictly.
  const lockedResult = await tx.execute<{ id: string }>(sql`
    SELECT id
    FROM categories
    WHERE id = ${categoryId} AND store_id = ${storeId}
    FOR UPDATE
  `);
  if (!lockedResult.rows[0]) {
    return { ok: false, reason: "NOT_FOUND" };
  }

  // Step 2: Count both active and hidden items in this category. Any remaining item blocks
  // hard delete so admins never wipe dozens of dishes accidentally.
  const countsResult = await tx.execute<{
    total_count: string;
    active_count: string;
    inactive_count: string;
  }>(sql`
    SELECT
      COUNT(*)::text AS total_count,
      COUNT(*) FILTER (WHERE is_active = true)::text AS active_count,
      COUNT(*) FILTER (WHERE is_active = false)::text AS inactive_count
    FROM menu_items
    WHERE store_id = ${storeId} AND category_id = ${categoryId}
  `);
  const row = countsResult.rows[0];
  const totalItemsCount = Number(row?.total_count ?? "0");
  const activeItemsCount = Number(row?.active_count ?? "0");
  const inactiveItemsCount = Number(row?.inactive_count ?? "0");

  if (totalItemsCount > 0) {
    return {
      ok: false,
      reason: "CATEGORY_HAS_ITEMS",
      totalItemsCount,
      activeItemsCount,
      inactiveItemsCount,
    };
  }

  // Step 3: Execute DELETE and catch PG 23503 as defense-in-depth against concurrent FK races.
  // Do NOT issue further queries on `tx` inside catch because a SQL error aborts the PG transaction.
  try {
    const [deleted] = await tx
      .delete(categories)
      .where(and(eq(categories.id, categoryId), eq(categories.storeId, storeId)))
      .returning({ id: categories.id });

    return deleted ? { ok: true } : { ok: false, reason: "NOT_FOUND" };
  } catch (error) {
    if (isPgForeignKeyViolation(error)) {
      return {
        ok: false,
        reason: "CATEGORY_HAS_ITEMS",
        totalItemsCount: 1,
        activeItemsCount: 0,
        inactiveItemsCount: 0,
      };
    }
    throw error;
  }
}

/**
 * Deletes a menu item inside a serialized transaction while preserving historical order snapshots.
 * Rejects deletion if the item still appears in a non-cancelled line of an in-flight order.
 */
async function executeDeleteMenuItemTx(
  tx: PgTransaction,
  storeId: string,
  itemId: string,
): Promise<DeleteMenuItemRepoResult> {
  // Step 1: Lock the menu_items row FOR UPDATE. PostgreSQL automatically acquires FOR KEY SHARE
  // on `menu_items(id)` during `INSERT INTO order_items`, serializing concurrent guest orders.
  const lockedResult = await tx.execute<{ id: string }>(sql`
    SELECT id
    FROM menu_items
    WHERE id = ${itemId} AND store_id = ${storeId}
    FOR UPDATE
  `);
  if (!lockedResult.rows[0]) {
    return { ok: false, reason: "NOT_FOUND" };
  }

  // Step 2: Check for active (non-finalized) orders containing a non-cancelled line of this item.
  // Historical orders (`SERVED`, `REJECTED`, `CANCELLED`) and cancelled order lines are allowed
  // because `order_items` stores immutable price/name/modifier snapshots (ADR-0003).
  const activeOrdersResult = await tx.execute<{ count: string }>(sql`
    SELECT COUNT(DISTINCT o.id)::text AS count
    FROM order_items oi
    INNER JOIN orders o ON o.id = oi.order_id
    WHERE o.store_id = ${storeId}
      AND oi.menu_item_id = ${itemId}
      AND oi.status <> 'CANCELLED'
      AND o.status IN ('PENDING', 'CONFIRMED', 'PREPARING', 'READY')
  `);
  const activeOrdersCount = Number(activeOrdersResult.rows[0]?.count ?? "0");
  if (activeOrdersCount > 0) {
    return {
      ok: false,
      reason: "MENU_ITEM_IN_ACTIVE_ORDER",
      activeOrdersCount,
    };
  }

  // Step 3: Delete the menu item. PostgreSQL automatically cascades `menu_item_modifier_groups`
  // and sets `order_items.menu_item_id = NULL` without mutating any historical snapshot columns.
  const [deleted] = await tx
    .delete(menuItems)
    .where(and(eq(menuItems.id, itemId), eq(menuItems.storeId, storeId)))
    .returning({ id: menuItems.id });

  return deleted ? { ok: true } : { ok: false, reason: "NOT_FOUND" };
}

/**
 * Deletes an area inside a serialized transaction, detaching idle tables to "Khu vực chung".
 * Rejects deletion if any table in the area currently has an OPEN or BILL_REQUESTED session.
 */
async function executeDeleteAreaTx(
  tx: PgTransaction,
  storeId: string,
  areaId: string,
): Promise<DeleteAreaRepoResult> {
  // Step 1: Lock the target `areas` row FOR UPDATE first.
  // Subsequent `DELETE FROM areas` triggers PostgreSQL's `tables.area_id ON DELETE SET NULL` FK
  // action, acquiring `FOR NO KEY UPDATE` on referencing `tables` rows (`areas -> tables`).
  // `executeUpdateTableTx` enforces the exact same global lock order `areas (ORDER BY id) -> tables`
  // so concurrent area deletion and table updates cannot deadlock (PostgreSQL `40P01`).
  const lockedResult = await tx.execute<{ id: string }>(sql`
    SELECT id
    FROM areas
    WHERE id = ${areaId} AND store_id = ${storeId}
    FOR UPDATE
  `);
  if (!lockedResult.rows[0]) {
    return { ok: false, reason: "NOT_FOUND" };
  }

  // Step 2: Count distinct tables in this area that have an active guest session.
  const activeTablesResult = await tx.execute<{ count: string }>(sql`
    SELECT COUNT(DISTINCT t.id)::text AS count
    FROM tables t
    INNER JOIN table_sessions ts ON ts.table_id = t.id
    WHERE t.store_id = ${storeId}
      AND t.area_id = ${areaId}
      AND ts.store_id = ${storeId}
      AND ts.status IN ('OPEN', 'BILL_REQUESTED')
  `);
  const activeTablesCount = Number(activeTablesResult.rows[0]?.count ?? "0");
  if (activeTablesCount > 0) {
    return {
      ok: false,
      reason: "AREA_HAS_ACTIVE_SESSION",
      activeTablesCount,
    };
  }

  // Step 3: Delete the area. PostgreSQL automatically executes `ON DELETE SET NULL` on
  // `tables.area_id`, moving all remaining tables in this area to "Khu vực chung".
  const [deleted] = await tx
    .delete(areas)
    .where(and(eq(areas.id, areaId), eq(areas.storeId, storeId)))
    .returning({ id: areas.id });

  return deleted ? { ok: true } : { ok: false, reason: "NOT_FOUND" };
}

/**
 * Deletes a table that has never been used in any `table_sessions` record.
 * Rejects tables with an active session first, then rejects tables with historical sessions
 * so billing history and `INNER JOIN tables` queries stay intact with 0 DB migrations.
 */
async function executeDeleteTableTx(
  tx: PgTransaction,
  storeId: string,
  tableId: string,
): Promise<DeleteTableRepoResult> {
  // Step 1: Lock the target table row FOR UPDATE so concurrent session openings or table
  // transfers serialize strictly against this delete attempt.
  const lockedResult = await tx.execute<{ id: string }>(sql`
    SELECT id
    FROM tables
    WHERE id = ${tableId} AND store_id = ${storeId}
    FOR UPDATE
  `);
  if (!lockedResult.rows[0]) {
    return { ok: false, reason: "NOT_FOUND" };
  }

  // Step 2: Check for an active session (`OPEN` / `BILL_REQUESTED`) first so the error code
  // explicitly tells the admin which live session is occupying the table.
  const activeSessionResult = await tx.execute<{ session_code: string }>(sql`
    SELECT session_code
    FROM table_sessions
    WHERE store_id = ${storeId}
      AND table_id = ${tableId}
      AND status IN ('OPEN', 'BILL_REQUESTED')
    LIMIT 1
  `);
  const activeSession = activeSessionResult.rows[0];
  if (activeSession) {
    return {
      ok: false,
      reason: "TABLE_HAS_ACTIVE_SESSION",
      sessionCode: activeSession.session_code,
    };
  }

  // Step 3: Count all historical sessions (`CLOSED`, `CANCELLED`, etc.) tied to this table.
  // Tables with any history cannot be hard-deleted (admin should soft-hide via `isActive = false`).
  const historyResult = await tx.execute<{ count: string }>(sql`
    SELECT COUNT(*)::text AS count
    FROM table_sessions
    WHERE store_id = ${storeId} AND table_id = ${tableId}
  `);
  const sessionCount = Number(historyResult.rows[0]?.count ?? "0");
  if (sessionCount > 0) {
    return {
      ok: false,
      reason: "TABLE_HAS_SESSION_HISTORY",
      sessionCount,
    };
  }

  // Step 4: Execute DELETE (revoking `qr_token` and freeing `ux_tables_store_code`).
  // Catch PG 23503 (`table_sessions.table_id RESTRICT`) as defense-in-depth without running
  // additional queries on the aborted transaction.
  try {
    const [deleted] = await tx
      .delete(tables)
      .where(and(eq(tables.id, tableId), eq(tables.storeId, storeId)))
      .returning({ id: tables.id });

    return deleted ? { ok: true } : { ok: false, reason: "NOT_FOUND" };
  } catch (error) {
    if (isPgForeignKeyViolation(error)) {
      return {
        ok: false,
        reason: "TABLE_HAS_SESSION_HISTORY",
        sessionCount: 1,
      };
    }
    throw error;
  }
}

/**
 * Creates the PostgreSQL implementation for the 4 conditional hard-delete methods on `AdminRepository`.
 */
export function createAdminDeleteRepository(
  db: Database,
): Pick<
  AdminRepository,
  | "deleteCategoryInTransaction"
  | "deleteMenuItemInTransaction"
  | "deleteAreaInTransaction"
  | "deleteTableInTransaction"
> {
  return {
    async deleteCategoryInTransaction(storeId, categoryId) {
      return db.transaction((tx) => executeDeleteCategoryTx(tx, storeId, categoryId));
    },

    async deleteMenuItemInTransaction(storeId, itemId) {
      return db.transaction((tx) => executeDeleteMenuItemTx(tx, storeId, itemId));
    },

    async deleteAreaInTransaction(storeId, areaId) {
      return db.transaction((tx) => executeDeleteAreaTx(tx, storeId, areaId));
    },

    async deleteTableInTransaction(storeId, tableId) {
      return db.transaction((tx) => executeDeleteTableTx(tx, storeId, tableId));
    },
  };
}
