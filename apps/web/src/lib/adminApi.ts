import type {
  AdminApiErrorCode,
  AdminApiErrorResponse,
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

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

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

async function requestAdminJson<T>(
  path: string,
  options: {
    token: string;
    method?: string;
    body?: unknown;
  },
): Promise<T> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${options.token}`,
  };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  if (!response.ok) {
    let payload: AdminApiErrorResponse | null = null;
    try {
      payload = (await response.json()) as AdminApiErrorResponse;
    } catch {
      payload = null;
    }
    throw new AdminApiClientError(
      response.status,
      payload?.error?.code ?? "INTERNAL_ERROR",
      payload?.error?.message ?? `Yêu cầu quản trị thất bại (HTTP ${response.status})`,
      payload?.error?.details,
    );
  }

  return (await response.json()) as T;
}

export function fetchAdminMenu(token: string): Promise<AdminMenuResponse> {
  return requestAdminJson<AdminMenuResponse>("/api/admin/menu", { token });
}

export function createAdminCategory(
  token: string,
  body: CreateCategoryBody,
): Promise<AdminCategoryResponse> {
  return requestAdminJson<AdminCategoryResponse>("/api/admin/categories", {
    token,
    method: "POST",
    body,
  });
}

export function updateAdminCategory(
  token: string,
  categoryId: string,
  body: UpdateCategoryBody,
): Promise<AdminCategoryResponse> {
  return requestAdminJson<AdminCategoryResponse>(
    `/api/admin/categories/${encodeURIComponent(categoryId)}`,
    {
      token,
      method: "PATCH",
      body,
    },
  );
}

export function createAdminMenuItem(
  token: string,
  body: CreateMenuItemBody,
): Promise<AdminMenuItemResponse> {
  return requestAdminJson<AdminMenuItemResponse>("/api/admin/menu-items", {
    token,
    method: "POST",
    body,
  });
}

export function updateAdminMenuItem(
  token: string,
  itemId: string,
  body: UpdateMenuItemBody,
): Promise<AdminMenuItemResponse> {
  return requestAdminJson<AdminMenuItemResponse>(
    `/api/admin/menu-items/${encodeURIComponent(itemId)}`,
    {
      token,
      method: "PATCH",
      body,
    },
  );
}

export function replaceAdminMenuItemModifierGroups(
  token: string,
  itemId: string,
  body: ReplaceMenuItemModifierGroupsBody,
): Promise<AdminMenuItemModifierGroupsResponse> {
  return requestAdminJson<AdminMenuItemModifierGroupsResponse>(
    `/api/admin/menu-items/${encodeURIComponent(itemId)}/modifier-groups`,
    {
      token,
      method: "PUT",
      body,
    },
  );
}

export function createAdminModifierGroup(
  token: string,
  body: CreateModifierGroupBody,
): Promise<AdminModifierGroupResponse> {
  return requestAdminJson<AdminModifierGroupResponse>("/api/admin/modifier-groups", {
    token,
    method: "POST",
    body,
  });
}

export function updateAdminModifierGroup(
  token: string,
  groupId: string,
  body: UpdateModifierGroupBody,
): Promise<AdminModifierGroupResponse> {
  return requestAdminJson<AdminModifierGroupResponse>(
    `/api/admin/modifier-groups/${encodeURIComponent(groupId)}`,
    {
      token,
      method: "PATCH",
      body,
    },
  );
}

export function deleteAdminModifierGroup(
  token: string,
  groupId: string,
): Promise<AdminDeleteResponse> {
  return requestAdminJson<AdminDeleteResponse>(
    `/api/admin/modifier-groups/${encodeURIComponent(groupId)}`,
    {
      token,
      method: "DELETE",
    },
  );
}

export function createAdminModifierOption(
  token: string,
  body: CreateModifierOptionBody,
): Promise<AdminModifierOptionResponse> {
  return requestAdminJson<AdminModifierOptionResponse>("/api/admin/modifier-options", {
    token,
    method: "POST",
    body,
  });
}

export function updateAdminModifierOption(
  token: string,
  optionId: string,
  body: UpdateModifierOptionBody,
): Promise<AdminModifierOptionResponse> {
  return requestAdminJson<AdminModifierOptionResponse>(
    `/api/admin/modifier-options/${encodeURIComponent(optionId)}`,
    {
      token,
      method: "PATCH",
      body,
    },
  );
}

export function deleteAdminModifierOption(
  token: string,
  optionId: string,
): Promise<AdminDeleteResponse> {
  return requestAdminJson<AdminDeleteResponse>(
    `/api/admin/modifier-options/${encodeURIComponent(optionId)}`,
    {
      token,
      method: "DELETE",
    },
  );
}

export function fetchAdminTables(token: string): Promise<AdminTablesResponse> {
  return requestAdminJson<AdminTablesResponse>("/api/admin/tables", { token });
}

export function createAdminArea(token: string, body: CreateAreaBody): Promise<AdminAreaResponse> {
  return requestAdminJson<AdminAreaResponse>("/api/admin/areas", {
    token,
    method: "POST",
    body,
  });
}

export function updateAdminArea(
  token: string,
  areaId: string,
  body: UpdateAreaBody,
): Promise<AdminAreaResponse> {
  return requestAdminJson<AdminAreaResponse>(`/api/admin/areas/${encodeURIComponent(areaId)}`, {
    token,
    method: "PATCH",
    body,
  });
}

export function createAdminTable(
  token: string,
  body: CreateTableBody,
): Promise<AdminTableResponse> {
  return requestAdminJson<AdminTableResponse>("/api/admin/tables", {
    token,
    method: "POST",
    body,
  });
}

export function updateAdminTable(
  token: string,
  tableId: string,
  body: UpdateTableBody,
): Promise<AdminTableResponse> {
  return requestAdminJson<AdminTableResponse>(`/api/admin/tables/${encodeURIComponent(tableId)}`, {
    token,
    method: "PATCH",
    body,
  });
}

export function rotateAdminTableQr(token: string, tableId: string): Promise<AdminTableResponse> {
  return requestAdminJson<AdminTableResponse>(
    `/api/admin/tables/${encodeURIComponent(tableId)}/rotate-qr`,
    {
      token,
      method: "POST",
    },
  );
}

export function fetchAdminStoreSettings(token: string): Promise<AdminStoreSettingsResponse> {
  return requestAdminJson<AdminStoreSettingsResponse>("/api/admin/store-settings", { token });
}

export function updateAdminStoreSettings(
  token: string,
  body: UpdateStoreSettingsBody,
): Promise<AdminStoreSettingsResponse> {
  return requestAdminJson<AdminStoreSettingsResponse>("/api/admin/store-settings", {
    token,
    method: "PATCH",
    body,
  });
}
