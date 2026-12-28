import type {
  GeofenceFallbackMode,
  ModifierSelectionType,
  TableSessionStatus,
} from "../constants.js";
import type { AdminApiErrorCode } from "./schemas.js";

export interface AdminApiErrorResponse {
  error: {
    code: AdminApiErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
}

export interface AdminCategoryInfo {
  id: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdminMenuItemInfo {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  basePrice: number;
  imageUrl: string | null;
  isAvailable: boolean;
  isActive: boolean;
  sortOrder: number;
  modifierGroupIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface AdminModifierOptionInfo {
  id: string;
  groupId: string;
  name: string;
  priceDelta: number;
  isAvailable: boolean;
  sortOrder: number;
}

export interface AdminModifierGroupInfo {
  id: string;
  name: string;
  selectionType: ModifierSelectionType;
  isRequired: boolean;
  minSelect: number;
  maxSelect: number;
  sortOrder: number;
  attachedItemCount: number;
  options: AdminModifierOptionInfo[];
  createdAt: string;
}

export interface AdminMenuResponse {
  categories: AdminCategoryInfo[];
  items: AdminMenuItemInfo[];
  modifierGroups: AdminModifierGroupInfo[];
}

export interface AdminCategoryResponse {
  category: AdminCategoryInfo;
}

export interface AdminMenuItemResponse {
  item: AdminMenuItemInfo;
}

export interface AdminMenuItemModifierGroupsResponse {
  itemId: string;
  groupIds: string[];
}

export interface AdminModifierGroupResponse {
  group: AdminModifierGroupInfo;
}

export interface AdminModifierOptionResponse {
  option: AdminModifierOptionInfo;
}

export interface AdminDeleteResponse {
  deleted: true;
  id: string;
}

export interface AdminAreaInfo {
  id: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
}

export interface AdminTableActiveSessionInfo {
  id: string;
  sessionCode: string;
  status: Extract<TableSessionStatus, "OPEN" | "BILL_REQUESTED">;
  openedAt: string;
}

export interface AdminTableInfo {
  id: string;
  areaId: string | null;
  areaName: string | null;
  code: string;
  name: string;
  capacity: number;
  qrToken: string;
  isActive: boolean;
  activeSession: AdminTableActiveSessionInfo | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminTablesResponse {
  storeName: string;
  areas: AdminAreaInfo[];
  tables: AdminTableInfo[];
}

export interface AdminAreaResponse {
  area: AdminAreaInfo;
}

export interface AdminTableResponse {
  table: AdminTableInfo;
}

export interface AdminStoreSettingsInfo {
  id: string;
  name: string;
  slug: string;
  address: string | null;
  phone: string | null;
  autoConfirmOrder: boolean;
  latitude: number | null;
  longitude: number | null;
  geofenceEnabled: boolean;
  geofenceRadiusM: number;
  geofenceFallbackMode: GeofenceFallbackMode;
  taxRateBps: number;
  vietqrBankCode: string | null;
  vietqrAccountNo: string | null;
  vietqrAccountName: string | null;
  updatedAt: string;
}

export interface AdminStoreSettingsResponse {
  store: AdminStoreSettingsInfo;
}
