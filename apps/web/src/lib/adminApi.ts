/**
 * Admin API Browser Client (`HttpOnly` Cookie Session).
 *
 * Responsibility:
 * - Exposes typed wrappers for all `/api/admin/*` management endpoints using `credentials: "include"`
 *   so requests authenticate via the browser's `HttpOnly` `oat_staff_session` cookie.
 *
 * Flow:
 * - `AdminPage` & `components/admin/*` -> `adminApi.ts` -> `requestJsonCore(..., { credentials: "include" })`.
 *
 * Key Invariants / Edge Cases:
 * - Never accepts or passes raw JWT strings; relies strictly on server-issued `HttpOnly` cookies.
 */

import type {
  AdminApiErrorCode,
  AdminAreaResponse,
  AdminCategoryResponse,
  AdminDeleteResponse,
  AdminMenuItemModifierGroupsResponse,
  AdminMenuItemResponse,
  AdminMenuResponse,
  AdminModifierGroupResponse,
  AdminModifierOptionResponse,
  AdminStoreSettingsResponse,
  AdminTableResponse,
  AdminTablesResponse,
  CreateAreaBody,
  CreateCategoryBody,
  CreateMenuItemBody,
  CreateModifierGroupBody,
  CreateModifierOptionBody,
  CreateTableBody,
  ReplaceMenuItemModifierGroupsBody,
  UpdateAreaBody,
  UpdateCategoryBody,
  UpdateMenuItemBody,
  UpdateModifierGroupBody,
  UpdateModifierOptionBody,
  UpdateStoreSettingsBody,
  UpdateTableBody,
} from "@ordering-at-table/shared";
import { requestJsonCore } from "./httpClient.js";

export class AdminApiClientError extends Error {
  readonly status: number;
  readonly code: AdminApiErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: AdminApiErrorCode,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "AdminApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function requestAdminJson<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
  } = {},
): Promise<T> {
  return requestJsonCore<T, AdminApiErrorCode>(path, {
    ...options,
    credentials: "include",
    defaultErrorCode: "INTERNAL_ERROR",
    fallbackMessage: (status) => `Yêu cầu quản trị thất bại (HTTP ${status})`,
    createError: ({ status, code, message, details }) =>
      new AdminApiClientError(status, code, message, details),
  });
}

export function fetchAdminMenu(): Promise<AdminMenuResponse> {
  return requestAdminJson<AdminMenuResponse>("/api/admin/menu");
}

export function createAdminCategory(body: CreateCategoryBody): Promise<AdminCategoryResponse> {
  return requestAdminJson<AdminCategoryResponse>("/api/admin/categories", {
    method: "POST",
    body,
  });
}

export function updateAdminCategory(
  categoryId: string,
  body: UpdateCategoryBody,
): Promise<AdminCategoryResponse> {
  return requestAdminJson<AdminCategoryResponse>(
    `/api/admin/categories/${encodeURIComponent(categoryId)}`,
    {
      method: "PATCH",
      body,
    },
  );
}

/**
 * Permanently deletes an empty category (`DELETE /api/admin/categories/:categoryId`).
 */
export function deleteAdminCategory(categoryId: string): Promise<AdminDeleteResponse> {
  return requestAdminJson<AdminDeleteResponse>(
    `/api/admin/categories/${encodeURIComponent(categoryId)}`,
    {
      method: "DELETE",
    },
  );
}

export function createAdminMenuItem(body: CreateMenuItemBody): Promise<AdminMenuItemResponse> {
  return requestAdminJson<AdminMenuItemResponse>("/api/admin/menu-items", {
    method: "POST",
    body,
  });
}

export function updateAdminMenuItem(
  itemId: string,
  body: UpdateMenuItemBody,
): Promise<AdminMenuItemResponse> {
  return requestAdminJson<AdminMenuItemResponse>(
    `/api/admin/menu-items/${encodeURIComponent(itemId)}`,
    {
      method: "PATCH",
      body,
    },
  );
}

/**
 * Permanently deletes a menu item (`DELETE /api/admin/menu-items/:itemId`).
 */
export function deleteAdminMenuItem(itemId: string): Promise<AdminDeleteResponse> {
  return requestAdminJson<AdminDeleteResponse>(
    `/api/admin/menu-items/${encodeURIComponent(itemId)}`,
    {
      method: "DELETE",
    },
  );
}

export function replaceAdminMenuItemModifierGroups(
  itemId: string,
  body: ReplaceMenuItemModifierGroupsBody,
): Promise<AdminMenuItemModifierGroupsResponse> {
  return requestAdminJson<AdminMenuItemModifierGroupsResponse>(
    `/api/admin/menu-items/${encodeURIComponent(itemId)}/modifier-groups`,
    {
      method: "PUT",
      body,
    },
  );
}

export function createAdminModifierGroup(
  body: CreateModifierGroupBody,
): Promise<AdminModifierGroupResponse> {
  return requestAdminJson<AdminModifierGroupResponse>("/api/admin/modifier-groups", {
    method: "POST",
    body,
  });
}

export function updateAdminModifierGroup(
  groupId: string,
  body: UpdateModifierGroupBody,
): Promise<AdminModifierGroupResponse> {
  return requestAdminJson<AdminModifierGroupResponse>(
    `/api/admin/modifier-groups/${encodeURIComponent(groupId)}`,
    {
      method: "PATCH",
      body,
    },
  );
}

export function deleteAdminModifierGroup(groupId: string): Promise<AdminDeleteResponse> {
  return requestAdminJson<AdminDeleteResponse>(
    `/api/admin/modifier-groups/${encodeURIComponent(groupId)}`,
    {
      method: "DELETE",
    },
  );
}

export function createAdminModifierOption(
  body: CreateModifierOptionBody,
): Promise<AdminModifierOptionResponse> {
  return requestAdminJson<AdminModifierOptionResponse>("/api/admin/modifier-options", {
    method: "POST",
    body,
  });
}

export function updateAdminModifierOption(
  optionId: string,
  body: UpdateModifierOptionBody,
): Promise<AdminModifierOptionResponse> {
  return requestAdminJson<AdminModifierOptionResponse>(
    `/api/admin/modifier-options/${encodeURIComponent(optionId)}`,
    {
      method: "PATCH",
      body,
    },
  );
}

export function deleteAdminModifierOption(optionId: string): Promise<AdminDeleteResponse> {
  return requestAdminJson<AdminDeleteResponse>(
    `/api/admin/modifier-options/${encodeURIComponent(optionId)}`,
    {
      method: "DELETE",
    },
  );
}

export function fetchAdminTables(): Promise<AdminTablesResponse> {
  return requestAdminJson<AdminTablesResponse>("/api/admin/tables");
}

export function createAdminArea(body: CreateAreaBody): Promise<AdminAreaResponse> {
  return requestAdminJson<AdminAreaResponse>("/api/admin/areas", {
    method: "POST",
    body,
  });
}

export function updateAdminArea(areaId: string, body: UpdateAreaBody): Promise<AdminAreaResponse> {
  return requestAdminJson<AdminAreaResponse>(`/api/admin/areas/${encodeURIComponent(areaId)}`, {
    method: "PATCH",
    body,
  });
}

/**
 * Permanently deletes an area without active sessions (`DELETE /api/admin/areas/:areaId`).
 */
export function deleteAdminArea(areaId: string): Promise<AdminDeleteResponse> {
  return requestAdminJson<AdminDeleteResponse>(`/api/admin/areas/${encodeURIComponent(areaId)}`, {
    method: "DELETE",
  });
}

export function createAdminTable(body: CreateTableBody): Promise<AdminTableResponse> {
  return requestAdminJson<AdminTableResponse>("/api/admin/tables", {
    method: "POST",
    body,
  });
}

export function updateAdminTable(
  tableId: string,
  body: UpdateTableBody,
): Promise<AdminTableResponse> {
  return requestAdminJson<AdminTableResponse>(`/api/admin/tables/${encodeURIComponent(tableId)}`, {
    method: "PATCH",
    body,
  });
}

/**
 * Permanently deletes an unused table (`DELETE /api/admin/tables/:tableId`).
 */
export function deleteAdminTable(tableId: string): Promise<AdminDeleteResponse> {
  return requestAdminJson<AdminDeleteResponse>(`/api/admin/tables/${encodeURIComponent(tableId)}`, {
    method: "DELETE",
  });
}

export function rotateAdminTableQr(tableId: string): Promise<AdminTableResponse> {
  return requestAdminJson<AdminTableResponse>(
    `/api/admin/tables/${encodeURIComponent(tableId)}/rotate-qr`,
    {
      method: "POST",
    },
  );
}

export function fetchAdminStoreSettings(): Promise<AdminStoreSettingsResponse> {
  return requestAdminJson<AdminStoreSettingsResponse>("/api/admin/store-settings");
}

export function updateAdminStoreSettings(
  body: UpdateStoreSettingsBody,
): Promise<AdminStoreSettingsResponse> {
  return requestAdminJson<AdminStoreSettingsResponse>("/api/admin/store-settings", {
    method: "PATCH",
    body,
  });
}
