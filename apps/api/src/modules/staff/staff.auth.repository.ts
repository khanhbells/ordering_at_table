/**
 * Staff Authentication & Token Revocation PostgreSQL Repository.
 *
 * Responsibility:
 * - Queries staff/admin account records (`findUserByEmail`, `findUserById`) including `token_version`.
 * - Performs atomic `users.token_version` increments for `logout { allDevices: true }` and
 *   compare-and-swap password updates (`WHERE token_version = expectedTokenVersion`) for `change-password`.
 *
 * Flow:
 * - `staff.service.ts` -> `createStaffAuthRepository(db)` -> Drizzle parameterized SQL on `users`.
 *
 * Key Invariants / Edge Cases:
 * - `changeUserPassword` enforces `id = $1 AND is_active = true AND token_version = $3` in a single
 *   atomic `UPDATE ... RETURNING` statement so concurrent password changes or `logout all` calls
 *   cannot race without the losing request failing closed.
 * - `incrementTokenVersion` only updates active users (`is_active = true`) and bumps `updated_at`.
 */

import type { UserRole } from "@ordering-at-table/shared";
import { and, eq, sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { users } from "../../db/schema.js";
import type { StaffRepository } from "./staff.repository.types.js";

/**
 * Creates the Drizzle-backed authentication sub-repository for `StaffRepository`.
 */
export function createStaffAuthRepository(
  db: Database,
): Pick<
  StaffRepository,
  "findUserByEmail" | "findUserById" | "incrementTokenVersion" | "changeUserPassword"
> {
  return {
    async findUserByEmail(normalizedEmail) {
      const [row] = await db
        .select({
          id: users.id,
          storeId: users.storeId,
          email: users.email,
          passwordHash: users.passwordHash,
          fullName: users.fullName,
          role: users.role,
          tokenVersion: users.tokenVersion,
          isActive: users.isActive,
        })
        .from(users)
        .where(eq(users.email, normalizedEmail))
        .limit(1);

      if (!row) {
        return null;
      }

      return {
        id: row.id,
        storeId: row.storeId,
        email: row.email,
        passwordHash: row.passwordHash,
        fullName: row.fullName,
        role: row.role as UserRole,
        tokenVersion: row.tokenVersion,
        isActive: row.isActive,
      };
    },

    async findUserById(userId) {
      const [row] = await db
        .select({
          id: users.id,
          storeId: users.storeId,
          email: users.email,
          fullName: users.fullName,
          role: users.role,
          tokenVersion: users.tokenVersion,
          isActive: users.isActive,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      if (!row) {
        return null;
      }

      return {
        id: row.id,
        storeId: row.storeId,
        email: row.email,
        fullName: row.fullName,
        role: row.role as UserRole,
        tokenVersion: row.tokenVersion,
        isActive: row.isActive,
      };
    },

    async incrementTokenVersion(userId) {
      // Atomically increment token_version for active accounts to revoke all previously issued JWTs.
      const [updated] = await db
        .update(users)
        .set({
          tokenVersion: sql`${users.tokenVersion} + 1`,
          updatedAt: new Date(),
        })
        .where(and(eq(users.id, userId), eq(users.isActive, true)))
        .returning({
          tokenVersion: users.tokenVersion,
        });

      if (!updated) {
        return { ok: false, reason: "NOT_FOUND_OR_INACTIVE" };
      }

      return { ok: true, tokenVersion: updated.tokenVersion };
    },

    async changeUserPassword(input) {
      // Atomic compare-and-swap: succeeds only if the account is active and token_version has not changed.
      const [updated] = await db
        .update(users)
        .set({
          passwordHash: input.passwordHash,
          tokenVersion: sql`${users.tokenVersion} + 1`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(users.id, input.userId),
            eq(users.isActive, true),
            eq(users.tokenVersion, input.expectedTokenVersion),
          ),
        )
        .returning({
          id: users.id,
          storeId: users.storeId,
          email: users.email,
          fullName: users.fullName,
          role: users.role,
          tokenVersion: users.tokenVersion,
          isActive: users.isActive,
        });

      if (!updated) {
        return { ok: false, reason: "TOKEN_VERSION_CONFLICT_OR_INACTIVE" };
      }

      return {
        ok: true,
        user: {
          id: updated.id,
          storeId: updated.storeId,
          email: updated.email,
          fullName: updated.fullName,
          role: updated.role as UserRole,
          tokenVersion: updated.tokenVersion,
          isActive: updated.isActive,
        },
      };
    },
  };
}
