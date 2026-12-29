import type { Database } from "../../db/client.js";
import { createAdminDeleteRepository } from "./admin.delete.repository.js";
import { createAdminMenuRepository } from "./admin.menu.repository.js";
import { createAdminModifierRepository } from "./admin.modifier.repository.js";
import type { AdminRepository } from "./admin.repository.types.js";
import { createAdminStoreRepository } from "./admin.store.repository.js";
import { createAdminTableRepository } from "./admin.table.repository.js";

export type {
  AdminRepository,
  CreateAreaRepoResult,
  CreateCategoryRepoResult,
  CreateMenuItemRepoResult,
  CreateTableRepoResult,
  DeleteAreaRepoResult,
  DeleteCategoryRepoResult,
  DeleteMenuItemRepoResult,
  DeleteTableRepoResult,
  ReplaceModifierGroupsRepoResult,
  RotateTableQrRepoResult,
  UpdateAreaRepoResult,
  UpdateCategoryRepoResult,
  UpdateMenuItemRepoResult,
  UpdateModifierGroupRepoResult,
  UpdateStoreSettingsRepoResult,
  UpdateTableRepoResult,
} from "./admin.repository.types.js";

export function createPgAdminRepository(db: Database): AdminRepository {
  return {
    ...createAdminMenuRepository(db),
    ...createAdminModifierRepository(db),
    ...createAdminTableRepository(db),
    ...createAdminStoreRepository(db),
    ...createAdminDeleteRepository(db),
  };
}
