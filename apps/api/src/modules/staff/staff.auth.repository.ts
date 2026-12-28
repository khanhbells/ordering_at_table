import type { UserRole } from "@ordering-at-table/shared";
import { eq } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { users } from "../../db/schema.js";
import type { StaffRepository } from "./staff.repository.types.js";

export function createStaffAuthRepository(
  db: Database,
): Pick<StaffRepository, "findUserByEmail" | "findUserById"> {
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
        isActive: row.isActive,
      };
    },
  };
}
