import type {
  AdminStoreSettingsInfo,
  GeofenceFallbackMode,
  UpdateStoreSettingsBody,
} from "@ordering-at-table/shared";
import { eq, sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { stores } from "../../db/schema.js";
import type { AdminRepository } from "./admin.repository.types.js";

export type LockedStoreSettingsRow = {
  id: string;
  latitude: string | null;
  longitude: string | null;
  geofence_enabled: boolean;
  vietqr_bank_code: string | null;
  vietqr_account_no: string | null;
};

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

function resolveCoordinate(inputValue: number | null | undefined, current: string | null) {
  if (inputValue !== undefined) {
    return inputValue;
  }
  return current !== null ? Number(current) : null;
}

export function validateMergedStoreSettings(
  locked: LockedStoreSettingsRow,
  input: UpdateStoreSettingsBody,
): string | null {
  const nextLatitude = resolveCoordinate(input.latitude, locked.latitude);
  const nextLongitude = resolveCoordinate(input.longitude, locked.longitude);
  const nextGeofenceEnabled =
    input.geofenceEnabled !== undefined ? input.geofenceEnabled : locked.geofence_enabled;
  const nextBankCode =
    input.vietqrBankCode !== undefined ? input.vietqrBankCode : locked.vietqr_bank_code;
  const nextAccountNo =
    input.vietqrAccountNo !== undefined ? input.vietqrAccountNo : locked.vietqr_account_no;

  if ((nextLatitude === null) !== (nextLongitude === null)) {
    return "Vĩ độ và kinh độ phải cùng có giá trị hoặc cùng để trống.";
  }
  if (nextGeofenceEnabled && (nextLatitude === null || nextLongitude === null)) {
    return "Không thể bật Geofencing khi quán chưa có tọa độ (latitude/longitude).";
  }
  if ((nextBankCode === null) !== (nextAccountNo === null)) {
    return "Mã ngân hàng và số tài khoản VietQR phải cùng có giá trị hoặc cùng để trống.";
  }
  return null;
}

export function buildStoreSettingsUpdatePatch(
  input: UpdateStoreSettingsBody,
): Partial<typeof stores.$inferInsert> {
  const patch: Partial<typeof stores.$inferInsert> = {
    updatedAt: new Date(),
  };

  const directFieldKeys = [
    "name",
    "address",
    "phone",
    "autoConfirmOrder",
    "geofenceEnabled",
    "geofenceRadiusM",
    "geofenceFallbackMode",
    "taxRateBps",
    "vietqrBankCode",
    "vietqrAccountNo",
    "vietqrAccountName",
  ] as const;

  for (const key of directFieldKeys) {
    const value = input[key];
    if (value !== undefined) {
      Object.assign(patch, { [key]: value });
    }
  }

  if (input.latitude !== undefined) {
    patch.latitude = input.latitude !== null ? input.latitude.toFixed(6) : null;
  }
  if (input.longitude !== undefined) {
    patch.longitude = input.longitude !== null ? input.longitude.toFixed(6) : null;
  }

  return patch;
}

export function createAdminStoreRepository(
  db: Database,
): Pick<AdminRepository, "getStoreSettings" | "updateStoreSettingsInTransaction"> {
  return {
    async getStoreSettings(storeId) {
      const [row] = await db.select().from(stores).where(eq(stores.id, storeId)).limit(1);
      return row ? toAdminStoreSettingsInfo(row) : null;
    },

    async updateStoreSettingsInTransaction(storeId, input) {
      return db.transaction(async (tx) => {
        const lockedResult = await tx.execute<LockedStoreSettingsRow>(sql`
          SELECT id, latitude, longitude, geofence_enabled, vietqr_bank_code, vietqr_account_no
          FROM stores
          WHERE id = ${storeId}
          FOR UPDATE
        `);
        const locked = lockedResult.rows[0];
        if (!locked) {
          return { ok: false, reason: "NOT_FOUND" };
        }

        const validationError = validateMergedStoreSettings(locked, input);
        if (validationError) {
          return { ok: false, reason: "VALIDATION_ERROR", message: validationError };
        }

        const [updated] = await tx
          .update(stores)
          .set(buildStoreSettingsUpdatePatch(input))
          .where(eq(stores.id, storeId))
          .returning();

        return updated
          ? { ok: true, store: toAdminStoreSettingsInfo(updated) }
          : { ok: false, reason: "NOT_FOUND" };
      });
    },
  };
}
