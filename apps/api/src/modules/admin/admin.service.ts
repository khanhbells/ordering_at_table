import crypto from "node:crypto";
import {
  type AdminApiErrorCode,
  type AdminAreaResponse,
  type AdminCategoryResponse,
  type AdminDeleteResponse,
  type AdminMenuItemModifierGroupsResponse,
  type AdminMenuItemResponse,
  type AdminMenuResponse,
  type AdminModifierGroupResponse,
  type AdminModifierOptionResponse,
  type AdminStoreSettingsResponse,
  type AdminTableResponse,
  type AdminTablesResponse,
  type CreateAreaBody,
  type CreateCategoryBody,
  type CreateMenuItemBody,
  type CreateModifierGroupBody,
  type CreateModifierOptionBody,
  type CreateTableBody,
  type ReplaceMenuItemModifierGroupsBody,
  type UpdateAreaBody,
  type UpdateCategoryBody,
  type UpdateMenuItemBody,
  type UpdateModifierGroupBody,
  type UpdateModifierOptionBody,
  type UpdateStoreSettingsBody,
  type UpdateTableBody,
  isValidModifierGroupRules,
} from "@ordering-at-table/shared";
import type { AdminRepository } from "./admin.repository.js";

const QR_TOKEN_MAX_RETRIES = 3;

export class AdminAppError extends Error {
  readonly statusCode: number;
  readonly code: AdminApiErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: AdminApiErrorCode,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "AdminAppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export interface AdminServiceOptions {
  generateQrToken?: () => string;
}

export function generateTableQrToken(): string {
  return crypto.randomBytes(18).toString("base64url");
}

export function createAdminService(repository: AdminRepository, options: AdminServiceOptions = {}) {
  const nextQrToken = options.generateQrToken ?? generateTableQrToken;

  return {
    getMenu(storeId: string): Promise<AdminMenuResponse> {
      return repository.getMenuSnapshot(storeId);
    },

    async createCategory(
      storeId: string,
      input: CreateCategoryBody,
    ): Promise<AdminCategoryResponse> {
      const result = await repository.createCategory(storeId, input);
      if (!result.ok) {
        throw new AdminAppError(
          409,
          "DUPLICATE_NAME",
          `Danh mục "${input.name}" đã tồn tại trong quán.`,
        );
      }
      return { category: result.category };
    },

    async updateCategory(
      storeId: string,
      categoryId: string,
      input: UpdateCategoryBody,
    ): Promise<AdminCategoryResponse> {
      const result = await repository.updateCategoryInTransaction(storeId, categoryId, input);
      if (!result.ok) {
        if (result.reason === "NOT_FOUND") {
          throw new AdminAppError(404, "NOT_FOUND", "Không tìm thấy danh mục.");
        }
        if (result.reason === "DUPLICATE_NAME") {
          throw new AdminAppError(409, "DUPLICATE_NAME", "Tên danh mục đã tồn tại trong quán.");
        }
        throw new AdminAppError(
          409,
          "CATEGORY_HAS_ACTIVE_ITEMS",
          `Không thể ẩn danh mục vì vẫn còn ${result.activeItemsCount} món đang hoạt động.`,
          { activeItemsCount: result.activeItemsCount },
        );
      }
      return { category: result.category };
    },

    async createMenuItem(
      storeId: string,
      input: CreateMenuItemBody,
    ): Promise<AdminMenuItemResponse> {
      const result = await repository.createMenuItemInTransaction(storeId, input);
      if (!result.ok) {
        if (result.reason === "CATEGORY_NOT_FOUND") {
          throw new AdminAppError(404, "NOT_FOUND", "Không tìm thấy danh mục của món ăn.");
        }
        throw new AdminAppError(
          409,
          "CATEGORY_INACTIVE",
          "Danh mục đang bị ẩn. Hãy khôi phục danh mục trước khi thêm món hoạt động.",
        );
      }
      return { item: result.item };
    },

    async updateMenuItem(
      storeId: string,
      itemId: string,
      input: UpdateMenuItemBody,
    ): Promise<AdminMenuItemResponse> {
      const result = await repository.updateMenuItemInTransaction(storeId, itemId, input);
      if (!result.ok) {
        if (result.reason === "NOT_FOUND") {
          throw new AdminAppError(404, "NOT_FOUND", "Không tìm thấy món ăn.");
        }
        if (result.reason === "CATEGORY_NOT_FOUND") {
          throw new AdminAppError(404, "NOT_FOUND", "Không tìm thấy danh mục mục tiêu.");
        }
        throw new AdminAppError(
          409,
          "CATEGORY_INACTIVE",
          "Không thể gán hoặc khôi phục món vào danh mục đang bị ẩn.",
        );
      }
      return { item: result.item };
    },

    async replaceMenuItemModifierGroups(
      storeId: string,
      itemId: string,
      input: ReplaceMenuItemModifierGroupsBody,
    ): Promise<AdminMenuItemModifierGroupsResponse> {
      const result = await repository.replaceMenuItemModifierGroupsInTransaction(
        storeId,
        itemId,
        input.groupIds,
      );
      if (!result.ok) {
        if (result.reason === "ITEM_NOT_FOUND") {
          throw new AdminAppError(404, "NOT_FOUND", "Không tìm thấy món ăn.");
        }
        throw new AdminAppError(
          404,
          "NOT_FOUND",
          "Một hoặc nhiều nhóm tùy chọn không tồn tại trong quán.",
        );
      }
      return { itemId: result.itemId, groupIds: result.groupIds };
    },

    async createModifierGroup(
      storeId: string,
      input: CreateModifierGroupBody,
    ): Promise<AdminModifierGroupResponse> {
      if (
        !isValidModifierGroupRules({
          selectionType: input.selectionType,
          isRequired: input.isRequired,
          minSelect: input.minSelect,
          maxSelect: input.maxSelect,
        })
      ) {
        throw new AdminAppError(
          400,
          "INVALID_MODIFIER_RULES",
          "Quy tắc chọn nhóm tùy chọn không hợp lệ (kiểm tra selectionType, isRequired, minSelect và maxSelect).",
        );
      }
      const group = await repository.createModifierGroup(storeId, input);
      return { group };
    },

    async updateModifierGroup(
      storeId: string,
      groupId: string,
      input: UpdateModifierGroupBody,
    ): Promise<AdminModifierGroupResponse> {
      const result = await repository.updateModifierGroupInTransaction(storeId, groupId, input);
      if (!result.ok) {
        if (result.reason === "NOT_FOUND") {
          throw new AdminAppError(404, "NOT_FOUND", "Không tìm thấy nhóm tùy chọn.");
        }
        throw new AdminAppError(
          400,
          "INVALID_MODIFIER_RULES",
          "Quy tắc chọn nhóm tùy chọn không hợp lệ (kiểm tra selectionType, isRequired, minSelect và maxSelect).",
        );
      }
      return { group: result.group };
    },

    async deleteModifierGroup(storeId: string, groupId: string): Promise<AdminDeleteResponse> {
      const deleted = await repository.deleteModifierGroup(storeId, groupId);
      if (!deleted) {
        throw new AdminAppError(404, "NOT_FOUND", "Không tìm thấy nhóm tùy chọn.");
      }
      return { deleted: true, id: groupId };
    },

    async createModifierOption(
      storeId: string,
      input: CreateModifierOptionBody,
    ): Promise<AdminModifierOptionResponse> {
      const option = await repository.createModifierOption(storeId, input);
      if (!option) {
        throw new AdminAppError(404, "NOT_FOUND", "Không tìm thấy nhóm tùy chọn.");
      }
      return { option };
    },

    async updateModifierOption(
      storeId: string,
      optionId: string,
      input: UpdateModifierOptionBody,
    ): Promise<AdminModifierOptionResponse> {
      const option = await repository.updateModifierOption(storeId, optionId, input);
      if (!option) {
        throw new AdminAppError(404, "NOT_FOUND", "Không tìm thấy tùy chọn.");
      }
      return { option };
    },

    async deleteModifierOption(storeId: string, optionId: string): Promise<AdminDeleteResponse> {
      const deleted = await repository.deleteModifierOption(storeId, optionId);
      if (!deleted) {
        throw new AdminAppError(404, "NOT_FOUND", "Không tìm thấy tùy chọn.");
      }
      return { deleted: true, id: optionId };
    },

    getTables(storeId: string): Promise<AdminTablesResponse> {
      return repository.getTablesSnapshot(storeId);
    },

    async createArea(storeId: string, input: CreateAreaBody): Promise<AdminAreaResponse> {
      const result = await repository.createArea(storeId, input);
      if (!result.ok) {
        throw new AdminAppError(
          409,
          "DUPLICATE_NAME",
          `Khu vực "${input.name}" đã tồn tại trong quán.`,
        );
      }
      return { area: result.area };
    },

    async updateArea(
      storeId: string,
      areaId: string,
      input: UpdateAreaBody,
    ): Promise<AdminAreaResponse> {
      const result = await repository.updateAreaInTransaction(storeId, areaId, input);
      if (!result.ok) {
        if (result.reason === "NOT_FOUND") {
          throw new AdminAppError(404, "NOT_FOUND", "Không tìm thấy khu vực.");
        }
        if (result.reason === "DUPLICATE_NAME") {
          throw new AdminAppError(409, "DUPLICATE_NAME", "Tên khu vực đã tồn tại trong quán.");
        }
        throw new AdminAppError(
          409,
          "AREA_HAS_ACTIVE_SESSION",
          `Không thể ẩn khu vực vì còn ${result.activeTablesCount} bàn đang có phiên khách mở.`,
          { activeTablesCount: result.activeTablesCount },
        );
      }
      return { area: result.area };
    },

    async createTable(storeId: string, input: CreateTableBody): Promise<AdminTableResponse> {
      for (let attempt = 0; attempt < QR_TOKEN_MAX_RETRIES; attempt += 1) {
        const result = await repository.createTableInTransaction(storeId, {
          ...input,
          qrToken: nextQrToken(),
        });
        if (result.ok) {
          return { table: result.table };
        }
        if (result.reason === "QR_TOKEN_CONFLICT") {
          continue;
        }
        if (result.reason === "AREA_NOT_FOUND") {
          throw new AdminAppError(404, "NOT_FOUND", "Không tìm thấy khu vực đã chọn.");
        }
        if (result.reason === "AREA_INACTIVE") {
          throw new AdminAppError(
            409,
            "AREA_INACTIVE",
            "Khu vực đang bị ẩn. Hãy khôi phục khu vực trước khi gán bàn đang hoạt động.",
          );
        }
        throw new AdminAppError(409, "DUPLICATE_CODE", `Mã bàn "${input.code}" đã tồn tại.`);
      }

      throw new AdminAppError(
        409,
        "QR_TOKEN_CONFLICT",
        "Không thể sinh mã QR duy nhất sau nhiều lần thử. Vui lòng thử lại.",
      );
    },

    async updateTable(
      storeId: string,
      tableId: string,
      input: UpdateTableBody,
    ): Promise<AdminTableResponse> {
      const result = await repository.updateTableInTransaction(storeId, tableId, input);
      if (!result.ok) {
        if (result.reason === "NOT_FOUND") {
          throw new AdminAppError(404, "NOT_FOUND", "Không tìm thấy bàn.");
        }
        if (result.reason === "AREA_NOT_FOUND") {
          throw new AdminAppError(404, "NOT_FOUND", "Không tìm thấy khu vực đã chọn.");
        }
        if (result.reason === "AREA_INACTIVE") {
          throw new AdminAppError(
            409,
            "AREA_INACTIVE",
            "Không thể gán hoặc khôi phục bàn vào khu vực đang bị ẩn.",
          );
        }
        if (result.reason === "DUPLICATE_CODE") {
          throw new AdminAppError(409, "DUPLICATE_CODE", "Mã bàn đã tồn tại trong quán.");
        }
        throw new AdminAppError(
          409,
          "TABLE_HAS_ACTIVE_SESSION",
          `Không thể ẩn bàn vì đang có phiên khách mở (${result.sessionCode}).`,
          { sessionCode: result.sessionCode },
        );
      }
      return { table: result.table };
    },

    async rotateTableQr(storeId: string, tableId: string): Promise<AdminTableResponse> {
      for (let attempt = 0; attempt < QR_TOKEN_MAX_RETRIES; attempt += 1) {
        const result = await repository.rotateTableQrToken(storeId, tableId, nextQrToken());
        if (result.ok) {
          return { table: result.table };
        }
        if (result.reason === "NOT_FOUND") {
          throw new AdminAppError(404, "NOT_FOUND", "Không tìm thấy bàn.");
        }
      }

      throw new AdminAppError(
        409,
        "QR_TOKEN_CONFLICT",
        "Không thể tạo mã QR mới do trùng lặp. Vui lòng thử lại.",
      );
    },

    async getStoreSettings(storeId: string): Promise<AdminStoreSettingsResponse> {
      const store = await repository.getStoreSettings(storeId);
      if (!store) {
        throw new AdminAppError(404, "NOT_FOUND", "Không tìm thấy cấu hình quán.");
      }
      return { store };
    },

    async updateStoreSettings(
      storeId: string,
      input: UpdateStoreSettingsBody,
    ): Promise<AdminStoreSettingsResponse> {
      const result = await repository.updateStoreSettingsInTransaction(storeId, input);
      if (!result.ok) {
        if (result.reason === "NOT_FOUND") {
          throw new AdminAppError(404, "NOT_FOUND", "Không tìm thấy cấu hình quán.");
        }
        throw new AdminAppError(400, "VALIDATION_ERROR", result.message);
      }
      return { store: result.store };
    },
  };
}

export type AdminService = ReturnType<typeof createAdminService>;
