import crypto from "node:crypto";
import {
  type AdminAreaInfo,
  type AdminCategoryInfo,
  type AdminMenuItemInfo,
  type AdminModifierGroupInfo,
  type AdminModifierOptionInfo,
  type AdminStoreSettingsInfo,
  type AdminTableActiveSessionInfo,
  type AdminTableInfo,
  type GeofenceFallbackMode,
  type GuestMenuCategory,
  type ModifierSelectionType,
  type ModifierSnapshotItem,
  buildVietQrInfo,
  calculateBillBreakdown,
  isValidModifierGroupRules,
} from "@ordering-at-table/shared";
import { describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { STAFF_SESSION_COOKIE_NAME } from "../../lib/authCookie.js";
import { signStaffJwt } from "../../lib/cryptoAuth.js";
import { TEST_JWT_SECRET_FALLBACK } from "../../lib/serverEnv.js";
import type { GuestRepository } from "../guest/guest.repository.js";
import type { StaffRepository, StaffUserRecord } from "../staff/staff.repository.js";
import type { AdminRepository } from "./admin.repository.js";

const STORE_A_ID = "10000000-0000-4000-8000-000000000001";
const STORE_B_ID = "10000000-0000-4000-8000-000000000002";

const ADMIN_A_ID = "20000000-0000-4000-8000-000000000001";
const STAFF_A_ID = "20000000-0000-4000-8000-000000000002";
const DISABLED_ADMIN_ID = "20000000-0000-4000-8000-000000000003";

const CAT_A1_ID = "30000000-0000-4000-8000-000000000001";
const CAT_B1_ID = "30000000-0000-4000-8000-000000000002";
const ITEM_A1_ID = "40000000-0000-4000-8000-000000000001";
const ITEM_B1_ID = "40000000-0000-4000-8000-000000000002";
const GROUP_A1_ID = "50000000-0000-4000-8000-000000000001";
const GROUP_B1_ID = "50000000-0000-4000-8000-000000000002";
const OPT_A1_ID = "60000000-0000-4000-8000-000000000001";
const OPT_B1_ID = "60000000-0000-4000-8000-000000000002";
const AREA_A1_ID = "70000000-0000-4000-8000-000000000001";
const AREA_B1_ID = "70000000-0000-4000-8000-000000000002";
const TABLE_A1_ID = "80000000-0000-4000-8000-000000000001";
const TABLE_B1_ID = "80000000-0000-4000-8000-000000000002";
const SESSION_A1_ID = "90000000-0000-4000-8000-000000000001";

interface StoreState {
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

interface CategoryState extends AdminCategoryInfo {
  storeId: string;
}

interface ItemState extends Omit<AdminMenuItemInfo, "modifierGroupIds"> {
  storeId: string;
}

interface GroupState {
  id: string;
  storeId: string;
  name: string;
  selectionType: ModifierSelectionType;
  isRequired: boolean;
  minSelect: number;
  maxSelect: number;
  sortOrder: number;
  createdAt: string;
}

interface OptionState extends AdminModifierOptionInfo {}

interface AreaState extends AdminAreaInfo {
  storeId: string;
}

interface TableState {
  id: string;
  storeId: string;
  areaId: string | null;
  code: string;
  name: string;
  capacity: number;
  qrToken: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface ActiveSessionState extends AdminTableActiveSessionInfo {
  storeId: string;
  tableId: string;
}

interface HistoricalSessionState {
  id: string;
  storeId: string;
  tableId: string;
  sessionCode: string;
  status: "CLOSED" | "CANCELLED";
}

interface OrderItemSnapshotRecord {
  id: string;
  orderId: string;
  storeId: string;
  orderStatus:
    | "PENDING"
    | "CONFIRMED"
    | "PREPARING"
    | "READY"
    | "SERVED"
    | "REJECTED"
    | "CANCELLED";
  itemStatus: "PENDING" | "PREPARING" | "READY" | "SERVED" | "CANCELLED";
  menuItemId: string | null;
  itemNameSnapshot: string;
  unitPriceSnapshot: number;
  modifiersSnapshot: ModifierSnapshotItem[];
  lineTotal: number;
}

function createTestHarness(options?: { qrTokenGenerator?: () => string }) {
  const now = new Date("2026-12-28T03:00:00.000Z").toISOString();

  const storesMap = new Map<string, StoreState>([
    [
      STORE_A_ID,
      {
        id: STORE_A_ID,
        name: "Bếp Nhà Demo",
        slug: "bep-nha-demo",
        address: "123 Nguyễn Huệ, Q1",
        phone: "0901234567",
        autoConfirmOrder: true,
        latitude: 10.7769,
        longitude: 106.7009,
        geofenceEnabled: true,
        geofenceRadiusM: 100,
        geofenceFallbackMode: "REQUIRE_STAFF_CONFIRM",
        taxRateBps: 800,
        vietqrBankCode: "MB",
        vietqrAccountNo: "0123456789",
        vietqrAccountName: "BEP NHA DEMO",
        updatedAt: now,
      },
    ],
    [
      STORE_B_ID,
      {
        id: STORE_B_ID,
        name: "Quán Khác",
        slug: "quan-khac",
        address: null,
        phone: null,
        autoConfirmOrder: false,
        latitude: null,
        longitude: null,
        geofenceEnabled: false,
        geofenceRadiusM: 100,
        geofenceFallbackMode: "BLOCK",
        taxRateBps: 0,
        vietqrBankCode: null,
        vietqrAccountNo: null,
        vietqrAccountName: null,
        updatedAt: now,
      },
    ],
  ]);

  const usersList: StaffUserRecord[] = [
    {
      id: ADMIN_A_ID,
      storeId: STORE_A_ID,
      email: "admin@bepnha.local",
      fullName: "Chủ Quán A",
      role: "ADMIN",
      tokenVersion: 1,
      isActive: true,
      passwordHash: "unused-test-hash",
    },
    {
      id: STAFF_A_ID,
      storeId: STORE_A_ID,
      email: "staff@bepnha.local",
      fullName: "Nhân Viên A",
      role: "STAFF",
      tokenVersion: 1,
      isActive: true,
      passwordHash: "unused-test-hash",
    },
    {
      id: DISABLED_ADMIN_ID,
      storeId: STORE_A_ID,
      email: "disabled@bepnha.local",
      fullName: "Admin Bị Khóa",
      role: "ADMIN",
      tokenVersion: 1,
      isActive: false,
      passwordHash: "unused-test-hash",
    },
  ];

  const categoriesList: CategoryState[] = [
    {
      id: CAT_A1_ID,
      storeId: STORE_A_ID,
      name: "Món chính",
      sortOrder: 1,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: CAT_B1_ID,
      storeId: STORE_B_ID,
      name: "Món Store B",
      sortOrder: 1,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const itemsList: ItemState[] = [
    {
      id: ITEM_A1_ID,
      storeId: STORE_A_ID,
      categoryId: CAT_A1_ID,
      name: "Phở bò đặc biệt",
      description: "Nước dùng hầm xương",
      basePrice: 65000,
      imageUrl: null,
      isAvailable: true,
      isActive: true,
      sortOrder: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: ITEM_B1_ID,
      storeId: STORE_B_ID,
      categoryId: CAT_B1_ID,
      name: "Cơm tấm Store B",
      description: null,
      basePrice: 50000,
      imageUrl: null,
      isAvailable: true,
      isActive: true,
      sortOrder: 1,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const groupsList: GroupState[] = [
    {
      id: GROUP_A1_ID,
      storeId: STORE_A_ID,
      name: "Kích cỡ",
      selectionType: "SINGLE",
      isRequired: true,
      minSelect: 1,
      maxSelect: 1,
      sortOrder: 1,
      createdAt: now,
    },
    {
      id: GROUP_B1_ID,
      storeId: STORE_B_ID,
      name: "Size Store B",
      selectionType: "SINGLE",
      isRequired: false,
      minSelect: 0,
      maxSelect: 1,
      sortOrder: 1,
      createdAt: now,
    },
  ];

  const optionsList: OptionState[] = [
    {
      id: OPT_A1_ID,
      groupId: GROUP_A1_ID,
      name: "Tô lớn",
      priceDelta: 10000,
      isAvailable: true,
      sortOrder: 1,
    },
    {
      id: OPT_B1_ID,
      groupId: GROUP_B1_ID,
      name: "Lớn B",
      priceDelta: 5000,
      isAvailable: true,
      sortOrder: 1,
    },
  ];

  let itemGroupLinks: Array<{ menuItemId: string; modifierGroupId: string; sortOrder: number }> = [
    { menuItemId: ITEM_A1_ID, modifierGroupId: GROUP_A1_ID, sortOrder: 1 },
  ];

  const areasList: AreaState[] = [
    {
      id: AREA_A1_ID,
      storeId: STORE_A_ID,
      name: "Tầng 1",
      sortOrder: 1,
      isActive: true,
      createdAt: now,
    },
    {
      id: AREA_B1_ID,
      storeId: STORE_B_ID,
      name: "Khu Store B",
      sortOrder: 1,
      isActive: true,
      createdAt: now,
    },
  ];

  const tablesList: TableState[] = [
    {
      id: TABLE_A1_ID,
      storeId: STORE_A_ID,
      areaId: AREA_A1_ID,
      code: "B01",
      name: "Bàn 01",
      capacity: 4,
      qrToken: "qr-b01-initial-token",
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: TABLE_B1_ID,
      storeId: STORE_B_ID,
      areaId: AREA_B1_ID,
      code: "B01",
      name: "Bàn Store B",
      capacity: 4,
      qrToken: "qr-store-b-token",
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const activeSessions: ActiveSessionState[] = [
    {
      id: SESSION_A1_ID,
      storeId: STORE_A_ID,
      tableId: TABLE_A1_ID,
      sessionCode: "20261228-B01-ABCD",
      status: "OPEN",
      openedAt: now,
    },
  ];

  const historicalSessions: HistoricalSessionState[] = [];

  const historicalOrderItems: OrderItemSnapshotRecord[] = [
    {
      id: "99000000-0000-4000-8000-000000000001",
      orderId: "98000000-0000-4000-8000-000000000001",
      storeId: STORE_A_ID,
      orderStatus: "SERVED",
      itemStatus: "SERVED",
      menuItemId: ITEM_A1_ID,
      itemNameSnapshot: "Phở bò đặc biệt",
      unitPriceSnapshot: 65000,
      modifiersSnapshot: [{ group: "Kích cỡ", option: "Tô lớn", price_delta: 10000 }],
      lineTotal: 75000,
    },
  ];

  function buildTableInfo(table: TableState): AdminTableInfo {
    const area = table.areaId ? (areasList.find((a) => a.id === table.areaId) ?? null) : null;
    const active = activeSessions.find((s) => s.tableId === table.id) ?? null;
    return {
      id: table.id,
      areaId: table.areaId,
      areaName: area?.name ?? null,
      code: table.code,
      name: table.name,
      capacity: table.capacity,
      qrToken: table.qrToken,
      isActive: table.isActive,
      activeSession: active
        ? {
            id: active.id,
            sessionCode: active.sessionCode,
            status: active.status,
            openedAt: active.openedAt,
          }
        : null,
      createdAt: table.createdAt,
      updatedAt: table.updatedAt,
    };
  }

  function buildGroupInfo(group: GroupState): AdminModifierGroupInfo {
    return {
      id: group.id,
      name: group.name,
      selectionType: group.selectionType,
      isRequired: group.isRequired,
      minSelect: group.minSelect,
      maxSelect: group.maxSelect,
      sortOrder: group.sortOrder,
      attachedItemCount: itemGroupLinks.filter((l) => l.modifierGroupId === group.id).length,
      options: optionsList
        .filter((o) => o.groupId === group.id)
        .sort((a, b) => a.sortOrder - b.sortOrder),
      createdAt: group.createdAt,
    };
  }

  const adminRepository: AdminRepository = {
    async getMenuSnapshot(storeId) {
      const storeCategories = categoriesList
        .filter((c) => c.storeId === storeId)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map(({ storeId: _s, ...rest }) => rest);

      const storeItems = itemsList
        .filter((i) => i.storeId === storeId)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map(({ storeId: _s, ...rest }) => ({
          ...rest,
          modifierGroupIds: itemGroupLinks
            .filter((l) => l.menuItemId === rest.id)
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .map((l) => l.modifierGroupId),
        }));

      const storeGroups = groupsList
        .filter((g) => g.storeId === storeId)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map(buildGroupInfo);

      return {
        categories: storeCategories,
        items: storeItems,
        modifierGroups: storeGroups,
      };
    },

    async createCategory(storeId, input) {
      if (categoriesList.some((c) => c.storeId === storeId && c.name === input.name)) {
        return { ok: false, reason: "DUPLICATE_NAME" };
      }
      const ts = new Date().toISOString();
      const created: CategoryState = {
        id: crypto.randomUUID(),
        storeId,
        name: input.name,
        sortOrder: input.sortOrder,
        isActive: input.isActive,
        createdAt: ts,
        updatedAt: ts,
      };
      categoriesList.push(created);
      const { storeId: _s, ...info } = created;
      return { ok: true, category: info };
    },

    async updateCategoryInTransaction(storeId, categoryId, input) {
      const target = categoriesList.find((c) => c.id === categoryId && c.storeId === storeId);
      if (!target) {
        return { ok: false, reason: "NOT_FOUND" };
      }
      if (input.isActive === false) {
        const activeItemsCount = itemsList.filter(
          (i) => i.storeId === storeId && i.categoryId === categoryId && i.isActive,
        ).length;
        if (activeItemsCount > 0) {
          return { ok: false, reason: "CATEGORY_HAS_ACTIVE_ITEMS", activeItemsCount };
        }
      }
      if (
        input.name !== undefined &&
        categoriesList.some(
          (c) => c.storeId === storeId && c.id !== categoryId && c.name === input.name,
        )
      ) {
        return { ok: false, reason: "DUPLICATE_NAME" };
      }
      if (input.name !== undefined) target.name = input.name;
      if (input.sortOrder !== undefined) target.sortOrder = input.sortOrder;
      if (input.isActive !== undefined) target.isActive = input.isActive;
      target.updatedAt = new Date().toISOString();
      const { storeId: _s, ...info } = target;
      return { ok: true, category: info };
    },

    async deleteCategoryInTransaction(storeId, categoryId) {
      const idx = categoriesList.findIndex((c) => c.id === categoryId && c.storeId === storeId);
      if (idx === -1) {
        return { ok: false, reason: "NOT_FOUND" };
      }
      const catItems = itemsList.filter(
        (i) => i.storeId === storeId && i.categoryId === categoryId,
      );
      if (catItems.length > 0) {
        const activeItemsCount = catItems.filter((i) => i.isActive).length;
        const inactiveItemsCount = catItems.length - activeItemsCount;
        return {
          ok: false,
          reason: "CATEGORY_HAS_ITEMS",
          totalItemsCount: catItems.length,
          activeItemsCount,
          inactiveItemsCount,
        };
      }
      categoriesList.splice(idx, 1);
      return { ok: true };
    },

    async createMenuItemInTransaction(storeId, input) {
      const category = categoriesList.find(
        (c) => c.id === input.categoryId && c.storeId === storeId,
      );
      if (!category) {
        return { ok: false, reason: "CATEGORY_NOT_FOUND" };
      }
      if (input.isActive && !category.isActive) {
        return { ok: false, reason: "CATEGORY_INACTIVE" };
      }
      const ts = new Date().toISOString();
      const created: ItemState = {
        id: crypto.randomUUID(),
        storeId,
        categoryId: input.categoryId,
        name: input.name,
        description: input.description,
        basePrice: input.basePrice,
        imageUrl: input.imageUrl,
        isAvailable: input.isAvailable,
        isActive: input.isActive,
        sortOrder: input.sortOrder,
        createdAt: ts,
        updatedAt: ts,
      };
      itemsList.push(created);
      const { storeId: _s, ...info } = created;
      return { ok: true, item: { ...info, modifierGroupIds: [] } };
    },

    async updateMenuItemInTransaction(storeId, itemId, input) {
      const target = itemsList.find((i) => i.id === itemId && i.storeId === storeId);
      if (!target) {
        return { ok: false, reason: "NOT_FOUND" };
      }
      const nextCategoryId = input.categoryId ?? target.categoryId;
      const nextIsActive = input.isActive ?? target.isActive;
      if (input.categoryId !== undefined || input.isActive === true) {
        const category = categoriesList.find(
          (c) => c.id === nextCategoryId && c.storeId === storeId,
        );
        if (!category) {
          return { ok: false, reason: "CATEGORY_NOT_FOUND" };
        }
        if (nextIsActive && !category.isActive) {
          return { ok: false, reason: "CATEGORY_INACTIVE" };
        }
      }
      if (input.categoryId !== undefined) target.categoryId = input.categoryId;
      if (input.name !== undefined) target.name = input.name;
      if (input.description !== undefined) target.description = input.description;
      if (input.basePrice !== undefined) target.basePrice = input.basePrice;
      if (input.imageUrl !== undefined) target.imageUrl = input.imageUrl;
      if (input.isAvailable !== undefined) target.isAvailable = input.isAvailable;
      if (input.isActive !== undefined) target.isActive = input.isActive;
      if (input.sortOrder !== undefined) target.sortOrder = input.sortOrder;
      target.updatedAt = new Date().toISOString();
      const { storeId: _s, ...info } = target;
      return {
        ok: true,
        item: {
          ...info,
          modifierGroupIds: itemGroupLinks
            .filter((l) => l.menuItemId === itemId)
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .map((l) => l.modifierGroupId),
        },
      };
    },

    async deleteMenuItemInTransaction(storeId, itemId) {
      const idx = itemsList.findIndex((i) => i.id === itemId && i.storeId === storeId);
      if (idx === -1) {
        return { ok: false, reason: "NOT_FOUND" };
      }
      const activeOrderStatuses = new Set(["PENDING", "CONFIRMED", "PREPARING", "READY"]);
      const activeOrderIds = new Set(
        historicalOrderItems
          .filter(
            (oi) =>
              oi.storeId === storeId &&
              oi.menuItemId === itemId &&
              oi.itemStatus !== "CANCELLED" &&
              activeOrderStatuses.has(oi.orderStatus),
          )
          .map((oi) => oi.orderId),
      );
      if (activeOrderIds.size > 0) {
        return {
          ok: false,
          reason: "MENU_ITEM_IN_ACTIVE_ORDER",
          activeOrdersCount: activeOrderIds.size,
        };
      }
      itemsList.splice(idx, 1);
      // Simulate ON DELETE CASCADE on menu_item_modifier_groups
      itemGroupLinks = itemGroupLinks.filter((l) => l.menuItemId !== itemId);
      // Simulate ON DELETE SET NULL on order_items.menu_item_id while keeping snapshots immutable
      for (const orderItem of historicalOrderItems) {
        if (orderItem.menuItemId === itemId) {
          orderItem.menuItemId = null;
        }
      }
      return { ok: true };
    },

    async replaceMenuItemModifierGroupsInTransaction(storeId, itemId, groupIds) {
      const target = itemsList.find((i) => i.id === itemId && i.storeId === storeId);
      if (!target) {
        return { ok: false, reason: "ITEM_NOT_FOUND" };
      }
      const unique = Array.from(new Set(groupIds));
      for (const groupId of unique) {
        if (!groupsList.some((g) => g.id === groupId && g.storeId === storeId)) {
          return { ok: false, reason: "GROUP_NOT_FOUND" };
        }
      }
      itemGroupLinks = itemGroupLinks.filter((l) => l.menuItemId !== itemId);
      unique.forEach((groupId, idx) => {
        itemGroupLinks.push({ menuItemId: itemId, modifierGroupId: groupId, sortOrder: idx + 1 });
      });
      return { ok: true, itemId, groupIds: unique };
    },

    async createModifierGroup(storeId, input) {
      const created: GroupState = {
        id: crypto.randomUUID(),
        storeId,
        name: input.name,
        selectionType: input.selectionType,
        isRequired: input.isRequired,
        minSelect: input.minSelect,
        maxSelect: input.maxSelect,
        sortOrder: input.sortOrder,
        createdAt: new Date().toISOString(),
      };
      groupsList.push(created);
      return buildGroupInfo(created);
    },

    async updateModifierGroupInTransaction(storeId, groupId, input) {
      const target = groupsList.find((g) => g.id === groupId && g.storeId === storeId);
      if (!target) {
        return { ok: false, reason: "NOT_FOUND" };
      }
      const nextRules = {
        selectionType: input.selectionType ?? target.selectionType,
        isRequired: input.isRequired ?? target.isRequired,
        minSelect: input.minSelect ?? target.minSelect,
        maxSelect: input.maxSelect ?? target.maxSelect,
      };
      if (!isValidModifierGroupRules(nextRules)) {
        return { ok: false, reason: "INVALID_MODIFIER_RULES" };
      }
      if (input.name !== undefined) target.name = input.name;
      target.selectionType = nextRules.selectionType;
      target.isRequired = nextRules.isRequired;
      target.minSelect = nextRules.minSelect;
      target.maxSelect = nextRules.maxSelect;
      if (input.sortOrder !== undefined) target.sortOrder = input.sortOrder;
      return { ok: true, group: buildGroupInfo(target) };
    },

    async deleteModifierGroup(storeId, groupId) {
      const idx = groupsList.findIndex((g) => g.id === groupId && g.storeId === storeId);
      if (idx === -1) {
        return false;
      }
      groupsList.splice(idx, 1);
      for (let i = optionsList.length - 1; i >= 0; i -= 1) {
        if (optionsList[i]?.groupId === groupId) {
          optionsList.splice(i, 1);
        }
      }
      itemGroupLinks = itemGroupLinks.filter((l) => l.modifierGroupId !== groupId);
      return true;
    },

    async createModifierOption(storeId, input) {
      if (!groupsList.some((g) => g.id === input.groupId && g.storeId === storeId)) {
        return null;
      }
      const created: OptionState = {
        id: crypto.randomUUID(),
        groupId: input.groupId,
        name: input.name,
        priceDelta: input.priceDelta,
        isAvailable: input.isAvailable,
        sortOrder: input.sortOrder,
      };
      optionsList.push(created);
      return created;
    },

    async updateModifierOption(storeId, optionId, input) {
      const target = optionsList.find((o) => o.id === optionId);
      if (!target) {
        return null;
      }
      if (!groupsList.some((g) => g.id === target.groupId && g.storeId === storeId)) {
        return null;
      }
      if (input.name !== undefined) target.name = input.name;
      if (input.priceDelta !== undefined) target.priceDelta = input.priceDelta;
      if (input.isAvailable !== undefined) target.isAvailable = input.isAvailable;
      if (input.sortOrder !== undefined) target.sortOrder = input.sortOrder;
      return { ...target };
    },

    async deleteModifierOption(storeId, optionId) {
      const idx = optionsList.findIndex((o) => o.id === optionId);
      if (idx === -1) {
        return false;
      }
      const target = optionsList[idx];
      if (!target || !groupsList.some((g) => g.id === target.groupId && g.storeId === storeId)) {
        return false;
      }
      optionsList.splice(idx, 1);
      return true;
    },

    async getTablesSnapshot(storeId) {
      const store = storesMap.get(storeId);
      return {
        storeName: store?.name ?? "",
        areas: areasList
          .filter((a) => a.storeId === storeId)
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map(({ storeId: _s, ...rest }) => rest),
        tables: tablesList
          .filter((t) => t.storeId === storeId)
          .sort((a, b) => a.code.localeCompare(b.code))
          .map(buildTableInfo),
      };
    },

    async createArea(storeId, input) {
      if (areasList.some((a) => a.storeId === storeId && a.name === input.name)) {
        return { ok: false, reason: "DUPLICATE_NAME" };
      }
      const created: AreaState = {
        id: crypto.randomUUID(),
        storeId,
        name: input.name,
        sortOrder: input.sortOrder,
        isActive: input.isActive,
        createdAt: new Date().toISOString(),
      };
      areasList.push(created);
      const { storeId: _s, ...info } = created;
      return { ok: true, area: info };
    },

    async updateAreaInTransaction(storeId, areaId, input) {
      const target = areasList.find((a) => a.id === areaId && a.storeId === storeId);
      if (!target) {
        return { ok: false, reason: "NOT_FOUND" };
      }
      if (input.isActive === false) {
        const areaTableIds = new Set(
          tablesList.filter((t) => t.storeId === storeId && t.areaId === areaId).map((t) => t.id),
        );
        const activeTablesCount = activeSessions.filter((s) => areaTableIds.has(s.tableId)).length;
        if (activeTablesCount > 0) {
          return { ok: false, reason: "AREA_HAS_ACTIVE_SESSION", activeTablesCount };
        }
      }
      if (
        input.name !== undefined &&
        areasList.some((a) => a.storeId === storeId && a.id !== areaId && a.name === input.name)
      ) {
        return { ok: false, reason: "DUPLICATE_NAME" };
      }
      if (input.name !== undefined) target.name = input.name;
      if (input.sortOrder !== undefined) target.sortOrder = input.sortOrder;
      if (input.isActive !== undefined) target.isActive = input.isActive;
      const { storeId: _s, ...info } = target;
      return { ok: true, area: info };
    },

    async deleteAreaInTransaction(storeId, areaId) {
      const idx = areasList.findIndex((a) => a.id === areaId && a.storeId === storeId);
      if (idx === -1) {
        return { ok: false, reason: "NOT_FOUND" };
      }
      const areaTableIds = new Set(
        tablesList.filter((t) => t.storeId === storeId && t.areaId === areaId).map((t) => t.id),
      );
      const activeTableIds = new Set(
        activeSessions
          .filter((s) => s.storeId === storeId && areaTableIds.has(s.tableId))
          .map((s) => s.tableId),
      );
      if (activeTableIds.size > 0) {
        return {
          ok: false,
          reason: "AREA_HAS_ACTIVE_SESSION",
          activeTablesCount: activeTableIds.size,
        };
      }
      areasList.splice(idx, 1);
      // Simulate ON DELETE SET NULL on tables.area_id
      for (const table of tablesList) {
        if (table.storeId === storeId && table.areaId === areaId) {
          table.areaId = null;
        }
      }
      return { ok: true };
    },

    async createTableInTransaction(storeId, input) {
      if (input.areaId !== null) {
        const area = areasList.find((a) => a.id === input.areaId && a.storeId === storeId);
        if (!area) {
          return { ok: false, reason: "AREA_NOT_FOUND" };
        }
        if (input.isActive && !area.isActive) {
          return { ok: false, reason: "AREA_INACTIVE" };
        }
      }
      if (tablesList.some((t) => t.qrToken === input.qrToken)) {
        return { ok: false, reason: "QR_TOKEN_CONFLICT" };
      }
      if (tablesList.some((t) => t.storeId === storeId && t.code === input.code)) {
        return { ok: false, reason: "DUPLICATE_CODE" };
      }
      const ts = new Date().toISOString();
      const created: TableState = {
        id: crypto.randomUUID(),
        storeId,
        areaId: input.areaId,
        code: input.code,
        name: input.name,
        capacity: input.capacity,
        qrToken: input.qrToken,
        isActive: input.isActive,
        createdAt: ts,
        updatedAt: ts,
      };
      tablesList.push(created);
      return { ok: true, table: buildTableInfo(created) };
    },

    async updateTableInTransaction(storeId, tableId, input) {
      const target = tablesList.find((t) => t.id === tableId && t.storeId === storeId);
      if (!target) {
        return { ok: false, reason: "NOT_FOUND" };
      }
      const nextAreaId = input.areaId !== undefined ? input.areaId : target.areaId;
      const nextIsActive = input.isActive !== undefined ? input.isActive : target.isActive;
      const areaChanged = nextAreaId !== target.areaId;
      const activating = !target.isActive && nextIsActive;
      if (nextAreaId !== null) {
        const area = areasList.find((a) => a.id === nextAreaId && a.storeId === storeId);
        if (!area) {
          return { ok: false, reason: "AREA_NOT_FOUND" };
        }
        if (nextIsActive && (areaChanged || activating) && !area.isActive) {
          return { ok: false, reason: "AREA_INACTIVE" };
        }
      }
      const active = activeSessions.find((s) => s.tableId === tableId);
      if (input.isActive === false && active) {
        return { ok: false, reason: "TABLE_HAS_ACTIVE_SESSION", sessionCode: active.sessionCode };
      }
      if (
        input.code !== undefined &&
        tablesList.some((t) => t.storeId === storeId && t.id !== tableId && t.code === input.code)
      ) {
        return { ok: false, reason: "DUPLICATE_CODE" };
      }
      if (input.areaId !== undefined) target.areaId = input.areaId;
      if (input.code !== undefined) target.code = input.code;
      if (input.name !== undefined) target.name = input.name;
      if (input.capacity !== undefined) target.capacity = input.capacity;
      if (input.isActive !== undefined) target.isActive = input.isActive;
      target.updatedAt = new Date().toISOString();
      return { ok: true, table: buildTableInfo(target) };
    },

    async deleteTableInTransaction(storeId, tableId) {
      const idx = tablesList.findIndex((t) => t.id === tableId && t.storeId === storeId);
      if (idx === -1) {
        return { ok: false, reason: "NOT_FOUND" };
      }
      const active = activeSessions.find((s) => s.storeId === storeId && s.tableId === tableId);
      if (active) {
        return {
          ok: false,
          reason: "TABLE_HAS_ACTIVE_SESSION",
          sessionCode: active.sessionCode,
        };
      }
      const sessionCount = historicalSessions.filter(
        (s) => s.storeId === storeId && s.tableId === tableId,
      ).length;
      if (sessionCount > 0) {
        return {
          ok: false,
          reason: "TABLE_HAS_SESSION_HISTORY",
          sessionCount,
        };
      }
      tablesList.splice(idx, 1);
      return { ok: true };
    },

    async rotateTableQrToken(storeId, tableId, newQrToken) {
      const target = tablesList.find((t) => t.id === tableId && t.storeId === storeId);
      if (!target) {
        return { ok: false, reason: "NOT_FOUND" };
      }
      if (tablesList.some((t) => t.qrToken === newQrToken)) {
        return { ok: false, reason: "QR_TOKEN_CONFLICT" };
      }
      target.qrToken = newQrToken;
      target.updatedAt = new Date(Date.now() + 1000).toISOString();
      return { ok: true, table: buildTableInfo(target) };
    },

    async getStoreSettings(storeId) {
      const store = storesMap.get(storeId);
      return store ? ({ ...store } satisfies AdminStoreSettingsInfo) : null;
    },

    async updateStoreSettingsInTransaction(storeId, input) {
      const store = storesMap.get(storeId);
      if (!store) {
        return { ok: false, reason: "NOT_FOUND" };
      }
      const nextLat = input.latitude !== undefined ? input.latitude : store.latitude;
      const nextLng = input.longitude !== undefined ? input.longitude : store.longitude;
      const nextGeoEnabled =
        input.geofenceEnabled !== undefined ? input.geofenceEnabled : store.geofenceEnabled;
      const nextBank =
        input.vietqrBankCode !== undefined ? input.vietqrBankCode : store.vietqrBankCode;
      const nextAcc =
        input.vietqrAccountNo !== undefined ? input.vietqrAccountNo : store.vietqrAccountNo;

      if ((nextLat === null) !== (nextLng === null)) {
        return {
          ok: false,
          reason: "VALIDATION_ERROR",
          message: "Vĩ độ và kinh độ phải cùng có giá trị hoặc cùng để trống.",
        };
      }
      if (nextGeoEnabled && (nextLat === null || nextLng === null)) {
        return {
          ok: false,
          reason: "VALIDATION_ERROR",
          message: "Không thể bật Geofencing khi quán chưa có tọa độ.",
        };
      }
      if ((nextBank === null) !== (nextAcc === null)) {
        return {
          ok: false,
          reason: "VALIDATION_ERROR",
          message: "Mã ngân hàng và số tài khoản VietQR phải cùng có giá trị hoặc cùng để trống.",
        };
      }

      if (input.name !== undefined) store.name = input.name;
      if (input.address !== undefined) store.address = input.address;
      if (input.phone !== undefined) store.phone = input.phone;
      if (input.autoConfirmOrder !== undefined) store.autoConfirmOrder = input.autoConfirmOrder;
      if (input.latitude !== undefined) store.latitude = input.latitude;
      if (input.longitude !== undefined) store.longitude = input.longitude;
      if (input.geofenceEnabled !== undefined) store.geofenceEnabled = input.geofenceEnabled;
      if (input.geofenceRadiusM !== undefined) store.geofenceRadiusM = input.geofenceRadiusM;
      if (input.geofenceFallbackMode !== undefined) {
        store.geofenceFallbackMode = input.geofenceFallbackMode;
      }
      if (input.taxRateBps !== undefined) store.taxRateBps = input.taxRateBps;
      if (input.vietqrBankCode !== undefined) store.vietqrBankCode = input.vietqrBankCode;
      if (input.vietqrAccountNo !== undefined) store.vietqrAccountNo = input.vietqrAccountNo;
      if (input.vietqrAccountName !== undefined) store.vietqrAccountName = input.vietqrAccountName;
      store.updatedAt = new Date().toISOString();

      return { ok: true, store: { ...store } };
    },
  };

  const staffRepository: StaffRepository = {
    async findUserByEmail(email) {
      return usersList.find((u) => u.email === email) ?? null;
    },
    async findUserById(id) {
      const user = usersList.find((u) => u.id === id);
      if (!user) return null;
      const { passwordHash: _p, ...info } = user;
      return { ...info };
    },
    async incrementTokenVersion(id) {
      const user = usersList.find((u) => u.id === id && u.isActive);
      if (!user) return { ok: false, reason: "NOT_FOUND_OR_INACTIVE" };
      user.tokenVersion += 1;
      return { ok: true, tokenVersion: user.tokenVersion };
    },
    async changeUserPassword(input) {
      const user = usersList.find(
        (u) => u.id === input.userId && u.isActive && u.tokenVersion === input.expectedTokenVersion,
      );
      if (!user) return { ok: false, reason: "TOKEN_VERSION_CONFLICT_OR_INACTIVE" };
      user.passwordHash = input.passwordHash;
      user.tokenVersion += 1;
      const { passwordHash: _p, ...info } = user;
      return { ok: true, user: { ...info } };
    },
    async getBoardSnapshot() {
      return { orders: [], historyOrders: [], serviceRequests: [], tables: [] };
    },
    async transitionOrderStatusInTransaction() {
      throw new Error("unused");
    },
    async transitionOrderItemStatusInTransaction() {
      throw new Error("unused");
    },
    async resolveServiceRequest() {
      throw new Error("unused");
    },
    async getMenuAvailability() {
      return { categories: [], modifierGroups: [] };
    },
    async toggleMenuItemAvailability() {
      return null;
    },
    async toggleModifierOptionAvailability() {
      return null;
    },
    async getSessionBillRecord() {
      return null;
    },
    async checkoutSessionInTransaction() {
      throw new Error("unused");
    },
    async transferSessionTableInTransaction() {
      throw new Error("unused");
    },
    async cancelSessionInTransaction() {
      throw new Error("unused");
    },
  };

  const guestRepository: GuestRepository = {
    async findTableContextByQrToken(qrToken) {
      const table = tablesList.find((t) => t.qrToken === qrToken);
      if (!table) return null;
      const store = storesMap.get(table.storeId);
      if (!store) return null;
      const area = table.areaId ? (areasList.find((a) => a.id === table.areaId) ?? null) : null;
      return {
        store: {
          id: store.id,
          name: store.name,
          slug: store.slug,
          address: store.address,
          geofenceEnabled: store.geofenceEnabled,
          geofenceRadiusM: store.geofenceRadiusM,
          taxRateBps: store.taxRateBps,
          vietqr: buildVietQrInfo({
            bankCode: store.vietqrBankCode,
            accountNo: store.vietqrAccountNo,
            accountName: store.vietqrAccountName,
          }),
          autoConfirmOrder: store.autoConfirmOrder,
          latitude: store.latitude,
          longitude: store.longitude,
          geofenceFallbackMode: store.geofenceFallbackMode,
        },
        area: area ? { id: area.id, name: area.name } : null,
        table: {
          id: table.id,
          code: table.code,
          name: table.name,
          capacity: table.capacity,
          qrToken: table.qrToken,
          isActive: table.isActive,
        },
      };
    },
    async findActiveSessionByTableId(tableId) {
      const active = activeSessions.find((s) => s.tableId === tableId);
      if (!active) return null;
      return {
        id: active.id,
        storeId: active.storeId,
        tableId: active.tableId,
        sessionCode: active.sessionCode,
        sessionPin: null,
        status: active.status,
        guestCount: null,
        openedAt: active.openedAt,
      };
    },
    async openOrReuseActiveSession() {
      throw new Error("unused");
    },
    async findActiveCallStaffRequest() {
      return null;
    },
    async findActiveBillRequest() {
      return null;
    },
    async getMenuByStoreId(storeId) {
      const activeCats = categoriesList
        .filter((c) => c.storeId === storeId && c.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder);

      return activeCats.map<GuestMenuCategory>((cat) => ({
        id: cat.id,
        name: cat.name,
        sortOrder: cat.sortOrder,
        items: itemsList
          .filter((i) => i.storeId === storeId && i.categoryId === cat.id && i.isActive)
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((item) => ({
            id: item.id,
            categoryId: item.categoryId,
            name: item.name,
            description: item.description,
            basePrice: item.basePrice,
            imageUrl: item.imageUrl,
            isAvailable: item.isAvailable,
            sortOrder: item.sortOrder,
            modifierGroups: [],
          })),
      }));
    },
    async findSessionContextById(sessionId) {
      const active = activeSessions.find((s) => s.id === sessionId);
      if (!active) return null;
      const store = storesMap.get(active.storeId);
      const table = tablesList.find((t) => t.id === active.tableId);
      if (!store || !table) return null;
      return {
        store: {
          id: store.id,
          name: store.name,
          slug: store.slug,
          address: store.address,
          geofenceEnabled: store.geofenceEnabled,
          geofenceRadiusM: store.geofenceRadiusM,
          taxRateBps: store.taxRateBps,
          vietqr: buildVietQrInfo({
            bankCode: store.vietqrBankCode,
            accountNo: store.vietqrAccountNo,
            accountName: store.vietqrAccountName,
          }),
          autoConfirmOrder: store.autoConfirmOrder,
          latitude: store.latitude,
          longitude: store.longitude,
          geofenceFallbackMode: store.geofenceFallbackMode,
        },
        table: {
          id: table.id,
          code: table.code,
          name: table.name,
          capacity: table.capacity,
          qrToken: table.qrToken,
          isActive: table.isActive,
        },
        session: {
          id: active.id,
          storeId: active.storeId,
          tableId: active.tableId,
          sessionCode: active.sessionCode,
          sessionPin: null,
          status: active.status,
          guestCount: null,
          openedAt: active.openedAt,
        },
      };
    },
    async createOrGetOpenCallStaffRequest() {
      throw new Error("unused");
    },
    async requestBillInTransaction() {
      throw new Error("unused");
    },
    async findOrderableMenuItemsByIds(storeId, itemIds) {
      return itemsList
        .filter((i) => i.storeId === storeId && itemIds.includes(i.id))
        .map((i) => {
          const cat = categoriesList.find((c) => c.id === i.categoryId);
          return {
            id: i.id,
            name: i.name,
            basePrice: i.basePrice,
            isActive: i.isActive,
            isAvailable: i.isAvailable,
            categoryIsActive: cat?.isActive ?? false,
            modifierGroups: [],
          };
        });
    },
    async createOrderInTransaction() {
      throw new Error("unused");
    },
    async listOrdersBySessionId() {
      return [];
    },
  };

  const app = buildApp({
    guestRepository,
    staffRepository,
    adminRepository,
    adminQrTokenGenerator: options?.qrTokenGenerator,
    jwtSecret: TEST_JWT_SECRET_FALLBACK,
  });

  const adminToken = signStaffJwt(
    { sub: ADMIN_A_ID, storeId: STORE_A_ID, role: "ADMIN", ver: 1 },
    TEST_JWT_SECRET_FALLBACK,
  ).token;
  const staffToken = signStaffJwt(
    { sub: STAFF_A_ID, storeId: STORE_A_ID, role: "STAFF", ver: 1 },
    TEST_JWT_SECRET_FALLBACK,
  ).token;
  const disabledAdminToken = signStaffJwt(
    { sub: DISABLED_ADMIN_ID, storeId: STORE_A_ID, role: "ADMIN", ver: 1 },
    TEST_JWT_SECRET_FALLBACK,
  ).token;

  return {
    app,
    adminToken,
    staffToken,
    disabledAdminToken,
    usersList,
    activeSessions,
    historicalSessions,
    historicalOrderItems,
    optionsList,
    getItemGroupLinks: () => itemGroupLinks,
  };
}

describe("Admin API (SPEC-005)", () => {
  it("AC-1: enforces 401 auth, 403 ADMIN RBAC, and 404 store isolation", async () => {
    const { app, adminToken, staffToken, disabledAdminToken } = createTestHarness();

    const noAuth = await app.inject({ method: "GET", url: "/api/admin/menu" });
    expect(noAuth.statusCode).toBe(401);
    expect(noAuth.json().error.code).toBe("AUTH_REQUIRED");

    const disabledRes = await app.inject({
      method: "GET",
      url: "/api/admin/menu",
      headers: { authorization: `Bearer ${disabledAdminToken}` },
    });
    expect(disabledRes.statusCode).toBe(401);
    expect(disabledRes.json().error.code).toBe("AUTH_REQUIRED");

    const staffRes = await app.inject({
      method: "GET",
      url: "/api/admin/store-settings",
      headers: { authorization: `Bearer ${staffToken}` },
    });
    expect(staffRes.statusCode).toBe(403);
    expect(staffRes.json().error.code).toBe("FORBIDDEN");

    const crossStoreCategory = await app.inject({
      method: "PATCH",
      url: `/api/admin/categories/${CAT_B1_ID}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: "Hack" },
    });
    expect(crossStoreCategory.statusCode).toBe(404);
    expect(crossStoreCategory.json().error.code).toBe("NOT_FOUND");

    const crossStoreTable = await app.inject({
      method: "POST",
      url: `/api/admin/tables/${TABLE_B1_ID}/rotate-qr`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(crossStoreTable.statusCode).toBe(404);
    expect(crossStoreTable.json().error.code).toBe("NOT_FOUND");

    await app.close();
  });

  it("AC-2: manages categories, blocks duplicates and hiding with active items, and supports restore", async () => {
    const { app, adminToken } = createTestHarness();

    const dup = await app.inject({
      method: "POST",
      url: "/api/admin/categories",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: "Món chính", sortOrder: 2 },
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe("DUPLICATE_NAME");

    const blockedHide = await app.inject({
      method: "PATCH",
      url: `/api/admin/categories/${CAT_A1_ID}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { isActive: false },
    });
    expect(blockedHide.statusCode).toBe(409);
    expect(blockedHide.json().error.code).toBe("CATEGORY_HAS_ACTIVE_ITEMS");
    expect(blockedHide.json().error.details.activeItemsCount).toBe(1);

    const created = await app.inject({
      method: "POST",
      url: "/api/admin/categories",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: "Đồ uống", sortOrder: 3 },
    });
    expect(created.statusCode).toBe(201);
    const drinkCatId = created.json().category.id as string;

    const hidden = await app.inject({
      method: "PATCH",
      url: `/api/admin/categories/${drinkCatId}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { isActive: false },
    });
    expect(hidden.statusCode).toBe(200);
    expect(hidden.json().category.isActive).toBe(false);

    const menuWithHidden = await app.inject({
      method: "GET",
      url: "/api/admin/menu",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(menuWithHidden.json().categories.some((c: { id: string }) => c.id === drinkCatId)).toBe(
      true,
    );

    const restored = await app.inject({
      method: "PATCH",
      url: `/api/admin/categories/${drinkCatId}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { isActive: true },
    });
    expect(restored.statusCode).toBe(200);
    expect(restored.json().category.isActive).toBe(true);

    await app.close();
  });

  it("AC-3: validates menu items, blocks inactive categories, replaces modifier links atomically, and preserves order_items snapshots", async () => {
    const { app, adminToken, historicalOrderItems } = createTestHarness();

    const xssImage = await app.inject({
      method: "POST",
      url: "/api/admin/menu-items",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        categoryId: CAT_A1_ID,
        name: "Món XSS",
        basePrice: 30000,
        imageUrl: "javascript:alert(1)",
      },
    });
    expect(xssImage.statusCode).toBe(400);
    expect(xssImage.json().error.code).toBe("VALIDATION_ERROR");

    const hiddenCatRes = await app.inject({
      method: "POST",
      url: "/api/admin/categories",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: "Danh mục ẩn", isActive: false },
    });
    const hiddenCatId = hiddenCatRes.json().category.id as string;

    const itemInHiddenCat = await app.inject({
      method: "POST",
      url: "/api/admin/menu-items",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        categoryId: hiddenCatId,
        name: "Trà đá",
        basePrice: 5000,
        isActive: true,
      },
    });
    expect(itemInHiddenCat.statusCode).toBe(409);
    expect(itemInHiddenCat.json().error.code).toBe("CATEGORY_INACTIVE");

    const updatedItem = await app.inject({
      method: "PATCH",
      url: `/api/admin/menu-items/${ITEM_A1_ID}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name: "Phở bò tái nạm mới",
        basePrice: 75000,
        imageUrl: "https://cdn.example.com/pho-new.jpg",
      },
    });
    expect(updatedItem.statusCode).toBe(200);
    expect(updatedItem.json().item.imageUrl).toBe("https://cdn.example.com/pho-new.jpg");

    // Snapshot remains immutable (ADR-0003)
    expect(historicalOrderItems[0]?.itemNameSnapshot).toBe("Phở bò đặc biệt");
    expect(historicalOrderItems[0]?.unitPriceSnapshot).toBe(65000);

    // Guest menu reflects updated price and imageUrl immediately
    const guestMenu = await app.inject({
      method: "GET",
      url: "/api/public/tables/qr-b01-initial-token/menu",
    });
    expect(guestMenu.statusCode).toBe(200);
    const guestItem = guestMenu.json().categories[0].items[0];
    expect(guestItem.basePrice).toBe(75000);
    expect(guestItem.imageUrl).toBe("https://cdn.example.com/pho-new.jpg");

    // Atomic modifier groups replace + deduplicate + cross-store rejection
    const crossStoreAttach = await app.inject({
      method: "PUT",
      url: `/api/admin/menu-items/${ITEM_A1_ID}/modifier-groups`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { groupIds: [GROUP_A1_ID, GROUP_B1_ID] },
    });
    expect(crossStoreAttach.statusCode).toBe(404);

    const dedupAttach = await app.inject({
      method: "PUT",
      url: `/api/admin/menu-items/${ITEM_A1_ID}/modifier-groups`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { groupIds: [GROUP_A1_ID, GROUP_A1_ID] },
    });
    expect(dedupAttach.statusCode).toBe(200);
    expect(dedupAttach.json().groupIds).toEqual([GROUP_A1_ID]);

    await app.close();
  });

  it("AC-4: enforces modifier rules, returns attachedItemCount, and supports hard delete cascade", async () => {
    const { app, adminToken, historicalOrderItems, optionsList } = createTestHarness();

    const invalidRule = await app.inject({
      method: "POST",
      url: "/api/admin/modifier-groups",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name: "Invalid Single",
        selectionType: "SINGLE",
        isRequired: false,
        minSelect: 0,
        maxSelect: 2,
      },
    });
    expect(invalidRule.statusCode).toBe(400);
    expect(invalidRule.json().error.code).toBe("INVALID_MODIFIER_RULES");

    const invalidPatch = await app.inject({
      method: "PATCH",
      url: `/api/admin/modifier-groups/${GROUP_A1_ID}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { minSelect: 0 },
    });
    expect(invalidPatch.statusCode).toBe(400);
    expect(invalidPatch.json().error.code).toBe("INVALID_MODIFIER_RULES");

    const menuBefore = await app.inject({
      method: "GET",
      url: "/api/admin/menu",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(menuBefore.json().modifierGroups[0].attachedItemCount).toBe(1);

    const optRes = await app.inject({
      method: "POST",
      url: "/api/admin/modifier-options",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { groupId: GROUP_A1_ID, name: "Tô đặc biệt", priceDelta: 15000 },
    });
    expect(optRes.statusCode).toBe(201);
    const createdOptId = optRes.json().option.id as string;

    const delOpt = await app.inject({
      method: "DELETE",
      url: `/api/admin/modifier-options/${createdOptId}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(delOpt.statusCode).toBe(200);

    const delCrossOpt = await app.inject({
      method: "DELETE",
      url: `/api/admin/modifier-options/${OPT_B1_ID}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(delCrossOpt.statusCode).toBe(404);

    const delGroup = await app.inject({
      method: "DELETE",
      url: `/api/admin/modifier-groups/${GROUP_A1_ID}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(delGroup.statusCode).toBe(200);
    expect(optionsList.some((o) => o.groupId === GROUP_A1_ID)).toBe(false);
    // Order snapshot untouched
    expect(historicalOrderItems[0]?.modifiersSnapshot).toEqual([
      { group: "Kích cỡ", option: "Tô lớn", price_delta: 10000 },
    ]);

    await app.close();
  });

  it("AC-5 & AC-6: manages areas and tables, blocks hiding with active sessions, and derives activeSession", async () => {
    const { app, adminToken } = createTestHarness();

    const dupArea = await app.inject({
      method: "POST",
      url: "/api/admin/areas",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: "Tầng 1" },
    });
    expect(dupArea.statusCode).toBe(409);
    expect(dupArea.json().error.code).toBe("DUPLICATE_NAME");

    const hideAreaBlocked = await app.inject({
      method: "PATCH",
      url: `/api/admin/areas/${AREA_A1_ID}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { isActive: false },
    });
    expect(hideAreaBlocked.statusCode).toBe(409);
    expect(hideAreaBlocked.json().error.code).toBe("AREA_HAS_ACTIVE_SESSION");
    expect(hideAreaBlocked.json().error.details.activeTablesCount).toBe(1);

    const hideTableBlocked = await app.inject({
      method: "PATCH",
      url: `/api/admin/tables/${TABLE_A1_ID}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { isActive: false },
    });
    expect(hideTableBlocked.statusCode).toBe(409);
    expect(hideTableBlocked.json().error.code).toBe("TABLE_HAS_ACTIVE_SESSION");
    expect(hideTableBlocked.json().error.details.sessionCode).toBe("20261228-B01-ABCD");

    const createdTable = await app.inject({
      method: "POST",
      url: "/api/admin/tables",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { areaId: AREA_A1_ID, code: "b02", name: "Bàn 02", capacity: 6 },
    });
    expect(createdTable.statusCode).toBe(201);
    expect(createdTable.json().table.code).toBe("B02");
    expect(createdTable.json().table.qrToken).toMatch(/^[A-Za-z0-9_-]{24}$/);

    const dupTableCode = await app.inject({
      method: "POST",
      url: "/api/admin/tables",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { areaId: AREA_A1_ID, code: "B02", name: "Bàn Trùng", capacity: 4 },
    });
    expect(dupTableCode.statusCode).toBe(409);
    expect(dupTableCode.json().error.code).toBe("DUPLICATE_CODE");

    const hiddenAreaRes = await app.inject({
      method: "POST",
      url: "/api/admin/areas",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: "Khu đóng", isActive: false },
    });
    const hiddenAreaId = hiddenAreaRes.json().area.id as string;

    const tableInHiddenArea = await app.inject({
      method: "POST",
      url: "/api/admin/tables",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { areaId: hiddenAreaId, code: "B99", name: "Bàn 99", capacity: 4, isActive: true },
    });
    expect(tableInHiddenArea.statusCode).toBe(409);
    expect(tableInHiddenArea.json().error.code).toBe("AREA_INACTIVE");

    const listRes = await app.inject({
      method: "GET",
      url: "/api/admin/tables",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(listRes.statusCode).toBe(200);
    const tableA1 = listRes.json().tables.find((t: { id: string }) => t.id === TABLE_A1_ID);
    expect(tableA1.activeSession.sessionCode).toBe("20261228-B01-ABCD");

    // Area hidden while containing an active idle table: editing table name/capacity stays allowed,
    // while moving to another hidden area or restoring an inactive table in a hidden area is blocked.
    const emptyAreaRes = await app.inject({
      method: "POST",
      url: "/api/admin/areas",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: "Khu tầng 2", isActive: true },
    });
    const emptyAreaId = emptyAreaRes.json().area.id as string;

    const tableInEmptyAreaRes = await app.inject({
      method: "POST",
      url: "/api/admin/tables",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        areaId: emptyAreaId,
        code: "T201",
        name: "Bàn T2-01",
        capacity: 4,
        isActive: true,
      },
    });
    const tableT2Id = tableInEmptyAreaRes.json().table.id as string;

    const hideEmptyArea = await app.inject({
      method: "PATCH",
      url: `/api/admin/areas/${emptyAreaId}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { isActive: false },
    });
    expect(hideEmptyArea.statusCode).toBe(200);

    const editTableInHiddenArea = await app.inject({
      method: "PATCH",
      url: `/api/admin/tables/${tableT2Id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { areaId: emptyAreaId, name: "Bàn T2-01 VIP", capacity: 8, isActive: true },
    });
    expect(editTableInHiddenArea.statusCode).toBe(200);
    expect(editTableInHiddenArea.json().table.name).toBe("Bàn T2-01 VIP");
    expect(editTableInHiddenArea.json().table.capacity).toBe(8);

    const moveToOtherHiddenArea = await app.inject({
      method: "PATCH",
      url: `/api/admin/tables/${tableT2Id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { areaId: hiddenAreaId },
    });
    expect(moveToOtherHiddenArea.statusCode).toBe(409);
    expect(moveToOtherHiddenArea.json().error.code).toBe("AREA_INACTIVE");

    const deactivateTableT2 = await app.inject({
      method: "PATCH",
      url: `/api/admin/tables/${tableT2Id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { isActive: false },
    });
    expect(deactivateTableT2.statusCode).toBe(200);

    const restoreTableInHiddenArea = await app.inject({
      method: "PATCH",
      url: `/api/admin/tables/${tableT2Id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { isActive: true },
    });
    expect(restoreTableInHiddenArea.statusCode).toBe(409);
    expect(restoreTableInHiddenArea.json().error.code).toBe("AREA_INACTIVE");

    await app.close();
  });

  it("AC-7: rotates QR token with retry on conflict while preserving open session and invalidating old token", async () => {
    const tokens = ["qr-b01-initial-token", "qr-b01-rotated-token-01"];
    let idx = 0;
    const { app, adminToken } = createTestHarness({
      qrTokenGenerator: () => tokens[Math.min(idx++, tokens.length - 1)] ?? "fallback-token",
    });

    const rotated = await app.inject({
      method: "POST",
      url: `/api/admin/tables/${TABLE_A1_ID}/rotate-qr`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(rotated.statusCode).toBe(200);
    expect(rotated.json().table.qrToken).toBe("qr-b01-rotated-token-01");
    expect(rotated.json().table.activeSession.sessionCode).toBe("20261228-B01-ABCD");

    const oldTokenMenu = await app.inject({
      method: "GET",
      url: "/api/public/tables/qr-b01-initial-token/menu",
    });
    expect(oldTokenMenu.statusCode).toBe(404);
    expect(oldTokenMenu.json().error.code).toBe("TABLE_NOT_FOUND");

    const newTokenMenu = await app.inject({
      method: "GET",
      url: "/api/public/tables/qr-b01-rotated-token-01/menu",
    });
    expect(newTokenMenu.statusCode).toBe(200);
    expect(newTokenMenu.json().session.sessionCode).toBe("20261228-B01-ABCD");

    await app.close();
  });

  it("AC-7: returns 409 QR_TOKEN_CONFLICT after exhausting 3 collision retries", async () => {
    const { app, adminToken } = createTestHarness({
      qrTokenGenerator: () => "qr-b01-initial-token",
    });

    const res = await app.inject({
      method: "POST",
      url: `/api/admin/tables/${TABLE_A1_ID}/rotate-qr`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("QR_TOKEN_CONFLICT");

    await app.close();
  });

  it("AC-8: reads and updates store settings with strict validation, ignores slug, and reflects in guest/billing", async () => {
    const { app, adminToken } = createTestHarness();

    const getRes = await app.inject({
      method: "GET",
      url: "/api/admin/store-settings",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json().store.slug).toBe("bep-nha-demo");

    // Partial VietQR clear without clearing both fails
    const badVietQr = await app.inject({
      method: "PATCH",
      url: "/api/admin/store-settings",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { vietqrBankCode: null },
    });
    expect(badVietQr.statusCode).toBe(400);
    expect(badVietQr.json().error.code).toBe("VALIDATION_ERROR");

    // Clearing coordinates while geofenceEnabled stays true fails
    const badGeo = await app.inject({
      method: "PATCH",
      url: "/api/admin/store-settings",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { latitude: null, longitude: null },
    });
    expect(badGeo.statusCode).toBe(400);
    expect(badGeo.json().error.code).toBe("VALIDATION_ERROR");

    // Valid update strips slug and updates tax/vietqr/geofence
    const patchRes = await app.inject({
      method: "PATCH",
      url: "/api/admin/store-settings",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name: "Bếp Nhà Sài Gòn",
        slug: "cannot-change-slug",
        autoConfirmOrder: false,
        geofenceRadiusM: 250,
        geofenceFallbackMode: "PIN_BYPASS",
        taxRateBps: 1000,
        vietqrBankCode: "vcb",
        vietqrAccountNo: "9876543210",
        vietqrAccountName: "BEP NHA SG",
      },
    });
    expect(patchRes.statusCode).toBe(200);
    const updatedStore = patchRes.json().store;
    expect(updatedStore.slug).toBe("bep-nha-demo");
    expect(updatedStore.taxRateBps).toBe(1000);
    expect(updatedStore.vietqrBankCode).toBe("VCB");
    expect(updatedStore.geofenceRadiusM).toBe(250);

    const guestMenu = await app.inject({
      method: "GET",
      url: "/api/public/tables/qr-b01-initial-token/menu",
    });
    expect(guestMenu.statusCode).toBe(200);
    expect(guestMenu.json().store.taxRateBps).toBe(1000);
    expect(guestMenu.json().store.vietqr).toEqual({
      bankCode: "VCB",
      accountNo: "9876543210",
      accountName: "BEP NHA SG",
    });
    const bill = calculateBillBreakdown({
      subtotalAmount: 100000,
      taxRateBps: guestMenu.json().store.taxRateBps,
    });
    expect(bill.taxAmount).toBe(10000);
    expect(bill.totalAmount).toBe(110000);

    await app.close();
  });

  it("SPEC-009 AC-3 & AC-4: authenticates /api/admin/* via HttpOnly cookie, enforces CSRF Origin check, and honors token_version revocation", async () => {
    const { app, adminToken, usersList } = createTestHarness();
    const adminCookie = `${STAFF_SESSION_COOKIE_NAME}=${adminToken}`;

    try {
      // GET /api/admin/menu works via Cookie without Origin
      const menuRes = await app.inject({
        method: "GET",
        url: "/api/admin/menu",
        headers: { cookie: adminCookie },
      });
      expect(menuRes.statusCode).toBe(200);

      // Cookie mutation without Origin or with evil Origin -> 403 FORBIDDEN (CSRF_ORIGIN_MISMATCH)
      const missingOriginMut = await app.inject({
        method: "POST",
        url: "/api/admin/categories",
        headers: { cookie: adminCookie },
        payload: { name: "CSRF Cat", sortOrder: 10 },
      });
      expect(missingOriginMut.statusCode).toBe(403);
      expect(missingOriginMut.json().error).toMatchObject({
        code: "FORBIDDEN",
        details: { reason: "CSRF_ORIGIN_MISMATCH" },
      });

      const evilOriginMut = await app.inject({
        method: "POST",
        url: "/api/admin/categories",
        headers: { cookie: adminCookie, origin: "https://evil.attacker.example" },
        payload: { name: "CSRF Cat", sortOrder: 10 },
      });
      expect(evilOriginMut.statusCode).toBe(403);

      // Cookie mutation with allowlisted dev Origin -> 201 Created
      const validOriginMut = await app.inject({
        method: "POST",
        url: "/api/admin/categories",
        headers: { cookie: adminCookie, origin: "http://localhost:5173" },
        payload: { name: "Tráng miệng Cookie", sortOrder: 10 },
      });
      expect(validOriginMut.statusCode).toBe(201);

      // Revoking token_version blocks admin Cookie immediately
      const adminUser = usersList.find((u) => u.id === ADMIN_A_ID);
      if (adminUser) adminUser.tokenVersion += 1;

      const revokedAdmin = await app.inject({
        method: "GET",
        url: "/api/admin/menu",
        headers: { cookie: adminCookie },
      });
      expect(revokedAdmin.statusCode).toBe(401);
      expect(revokedAdmin.json().error.code).toBe("AUTH_REQUIRED");
    } finally {
      await app.close();
    }
  });
});

describe("Admin Hard Delete API (SPEC-010)", () => {
  it("AC-1: enforces 401 auth/revocation, 403 STAFF RBAC, 403 cookie CSRF, 400 UUID validation, and 404 cross-store isolation across all 4 DELETE endpoints", async () => {
    const { app, adminToken, staffToken, disabledAdminToken, usersList } = createTestHarness();
    const adminCookie = `${STAFF_SESSION_COOKIE_NAME}=${adminToken}`;
    const unknownId = "00000000-0000-4000-8000-000000000999";

    const deleteEndpoints = [
      `/api/admin/categories/${CAT_A1_ID}`,
      `/api/admin/menu-items/${ITEM_A1_ID}`,
      `/api/admin/areas/${AREA_A1_ID}`,
      `/api/admin/tables/${TABLE_A1_ID}`,
    ];
    const invalidUuidEndpoints = [
      "/api/admin/categories/not-a-uuid",
      "/api/admin/menu-items/not-a-uuid",
      "/api/admin/areas/not-a-uuid",
      "/api/admin/tables/not-a-uuid",
    ];
    const crossStoreEndpoints = [
      `/api/admin/categories/${CAT_B1_ID}`,
      `/api/admin/menu-items/${ITEM_B1_ID}`,
      `/api/admin/areas/${AREA_B1_ID}`,
      `/api/admin/tables/${TABLE_B1_ID}`,
    ];
    const missingEndpoints = [
      `/api/admin/categories/${unknownId}`,
      `/api/admin/menu-items/${unknownId}`,
      `/api/admin/areas/${unknownId}`,
      `/api/admin/tables/${unknownId}`,
    ];

    try {
      for (const url of deleteEndpoints) {
        const unauth = await app.inject({ method: "DELETE", url });
        expect(unauth.statusCode).toBe(401);
        expect(unauth.json().error.code).toBe("AUTH_REQUIRED");

        const disabled = await app.inject({
          method: "DELETE",
          url,
          headers: { authorization: `Bearer ${disabledAdminToken}` },
        });
        expect(disabled.statusCode).toBe(401);
        expect(disabled.json().error.code).toBe("AUTH_REQUIRED");

        const staff = await app.inject({
          method: "DELETE",
          url,
          headers: { authorization: `Bearer ${staffToken}` },
        });
        expect(staff.statusCode).toBe(403);
        expect(staff.json().error.code).toBe("FORBIDDEN");

        const csrfMissingOrigin = await app.inject({
          method: "DELETE",
          url,
          headers: { cookie: adminCookie },
        });
        expect(csrfMissingOrigin.statusCode).toBe(403);
        expect(csrfMissingOrigin.json().error).toMatchObject({
          code: "FORBIDDEN",
          details: { reason: "CSRF_ORIGIN_MISMATCH" },
        });

        const csrfEvilOrigin = await app.inject({
          method: "DELETE",
          url,
          headers: { cookie: adminCookie, origin: "https://evil.attacker.example" },
        });
        expect(csrfEvilOrigin.statusCode).toBe(403);
      }

      for (const url of invalidUuidEndpoints) {
        const res = await app.inject({
          method: "DELETE",
          url,
          headers: { authorization: `Bearer ${adminToken}` },
        });
        expect(res.statusCode).toBe(400);
        expect(res.json().error.code).toBe("VALIDATION_ERROR");
      }

      for (const url of [...crossStoreEndpoints, ...missingEndpoints]) {
        const res = await app.inject({
          method: "DELETE",
          url,
          headers: { authorization: `Bearer ${adminToken}` },
        });
        expect(res.statusCode).toBe(404);
        expect(res.json().error.code).toBe("NOT_FOUND");
      }

      // Revoking token_version blocks all 4 DELETE endpoints immediately
      const adminUser = usersList.find((u) => u.id === ADMIN_A_ID);
      if (adminUser) adminUser.tokenVersion += 1;

      for (const url of deleteEndpoints) {
        const revoked = await app.inject({
          method: "DELETE",
          url,
          headers: { cookie: adminCookie, origin: "http://localhost:5173" },
        });
        expect(revoked.statusCode).toBe(401);
        expect(revoked.json().error.code).toBe("AUTH_REQUIRED");
      }
    } finally {
      await app.close();
    }
  });

  it("AC-2: deletes empty category (releasing name), and blocks deletion when active or inactive items remain", async () => {
    const { app, adminToken } = createTestHarness();
    const adminCookie = `${STAFF_SESSION_COOKIE_NAME}=${adminToken}`;

    try {
      // Blocked when category has active items
      const blockedActive = await app.inject({
        method: "DELETE",
        url: `/api/admin/categories/${CAT_A1_ID}`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(blockedActive.statusCode).toBe(409);
      expect(blockedActive.json().error.code).toBe("CATEGORY_HAS_ITEMS");
      expect(blockedActive.json().error.details).toEqual({
        totalItemsCount: 1,
        activeItemsCount: 1,
        inactiveItemsCount: 0,
      });

      // Hide the only item -> still blocked because hidden item belongs to the category
      await app.inject({
        method: "PATCH",
        url: `/api/admin/menu-items/${ITEM_A1_ID}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { isActive: false },
      });

      const blockedInactiveOnly = await app.inject({
        method: "DELETE",
        url: `/api/admin/categories/${CAT_A1_ID}`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(blockedInactiveOnly.statusCode).toBe(409);
      expect(blockedInactiveOnly.json().error.code).toBe("CATEGORY_HAS_ITEMS");
      expect(blockedInactiveOnly.json().error.details).toEqual({
        totalItemsCount: 1,
        activeItemsCount: 0,
        inactiveItemsCount: 1,
      });

      // Create an empty category and delete via cookie + allowlisted Origin
      const created = await app.inject({
        method: "POST",
        url: "/api/admin/categories",
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { name: "Tráng miệng tạm", sortOrder: 5 },
      });
      expect(created.statusCode).toBe(201);
      const emptyCatId = created.json().category.id as string;

      const deleted = await app.inject({
        method: "DELETE",
        url: `/api/admin/categories/${emptyCatId}`,
        headers: { cookie: adminCookie, origin: "http://localhost:5173" },
      });
      expect(deleted.statusCode).toBe(200);
      expect(deleted.json()).toEqual({ deleted: true, id: emptyCatId });

      // Double-delete returns clean 404 NOT_FOUND
      const secondDelete = await app.inject({
        method: "DELETE",
        url: `/api/admin/categories/${emptyCatId}`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(secondDelete.statusCode).toBe(404);

      // Name can be reused after hard delete
      const recreated = await app.inject({
        method: "POST",
        url: "/api/admin/categories",
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { name: "Tráng miệng tạm", sortOrder: 5 },
      });
      expect(recreated.statusCode).toBe(201);
    } finally {
      await app.close();
    }
  });

  it("AC-3: blocks deleting menu item in active order, deletes safely when only historical/cancelled, preserves snapshots, and rejects deleted item on guest order", async () => {
    const { app, adminToken, historicalOrderItems, getItemGroupLinks } = createTestHarness();

    try {
      // Attach an in-flight PENDING order line referencing ITEM_A1_ID
      const activeOrderLineId = "99000000-0000-4000-8000-000000000002";
      historicalOrderItems.push({
        id: activeOrderLineId,
        orderId: "98000000-0000-4000-8000-000000000002",
        storeId: STORE_A_ID,
        orderStatus: "PREPARING",
        itemStatus: "PREPARING",
        menuItemId: ITEM_A1_ID,
        itemNameSnapshot: "Phở bò đặc biệt",
        unitPriceSnapshot: 65000,
        modifiersSnapshot: [],
        lineTotal: 65000,
      });

      const blocked = await app.inject({
        method: "DELETE",
        url: `/api/admin/menu-items/${ITEM_A1_ID}`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(blocked.statusCode).toBe(409);
      expect(blocked.json().error.code).toBe("MENU_ITEM_IN_ACTIVE_ORDER");
      expect(blocked.json().error.details).toEqual({ activeOrdersCount: 1 });

      // Cancel that single order line inside the active order -> deletion is now allowed
      const activeLine = historicalOrderItems.find((oi) => oi.id === activeOrderLineId);
      if (activeLine) {
        activeLine.itemStatus = "CANCELLED";
      }

      const deleted = await app.inject({
        method: "DELETE",
        url: `/api/admin/menu-items/${ITEM_A1_ID}`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(deleted.statusCode).toBe(200);
      expect(deleted.json()).toEqual({ deleted: true, id: ITEM_A1_ID });

      // Modifier link cascaded cleanly
      expect(getItemGroupLinks().some((l) => l.menuItemId === ITEM_A1_ID)).toBe(false);

      // Historical order_items: menu_item_id -> null, snapshot columns 100% immutable
      const servedSnapshot = historicalOrderItems[0];
      expect(servedSnapshot?.menuItemId).toBeNull();
      expect(servedSnapshot?.itemNameSnapshot).toBe("Phở bò đặc biệt");
      expect(servedSnapshot?.unitPriceSnapshot).toBe(65000);
      expect(servedSnapshot?.modifiersSnapshot).toEqual([
        { group: "Kích cỡ", option: "Tô lớn", price_delta: 10000 },
      ]);
      expect(servedSnapshot?.lineTotal).toBe(75000);

      // Guest menu no longer returns deleted item
      const guestMenu = await app.inject({
        method: "GET",
        url: "/api/public/tables/qr-b01-initial-token/menu",
      });
      expect(guestMenu.statusCode).toBe(200);
      expect(guestMenu.json().categories[0].items).toEqual([]);

      // Guest attempting to order deleted item from stale client cart gets 409 ITEM_UNAVAILABLE
      const guestOrder = await app.inject({
        method: "POST",
        url: `/api/public/sessions/${SESSION_A1_ID}/orders`,
        payload: {
          latitude: 10.7769,
          longitude: 106.7009,
          items: [{ menuItemId: ITEM_A1_ID, quantity: 1, modifierOptionIds: [] }],
        },
      });
      expect(guestOrder.statusCode).toBe(409);
      expect(guestOrder.json().error.code).toBe("ITEM_UNAVAILABLE");
    } finally {
      await app.close();
    }
  });

  it("AC-4: blocks deleting area with active session, and deletes idle area detaching active/hidden tables to null", async () => {
    const { app, adminToken } = createTestHarness();

    try {
      // AREA_A1_ID has TABLE_A1_ID with an OPEN session -> 409 AREA_HAS_ACTIVE_SESSION
      const blocked = await app.inject({
        method: "DELETE",
        url: `/api/admin/areas/${AREA_A1_ID}`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(blocked.statusCode).toBe(409);
      expect(blocked.json().error.code).toBe("AREA_HAS_ACTIVE_SESSION");
      expect(blocked.json().error.details).toEqual({ activeTablesCount: 1 });

      // Create an area with 1 active idle table and 1 hidden idle table
      const areaRes = await app.inject({
        method: "POST",
        url: "/api/admin/areas",
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { name: "Sân vườn tạm", sortOrder: 3 },
      });
      const gardenAreaId = areaRes.json().area.id as string;

      const tActive = await app.inject({
        method: "POST",
        url: "/api/admin/tables",
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { areaId: gardenAreaId, code: "SV01", name: "Bàn SV01", isActive: true },
      });
      const tHidden = await app.inject({
        method: "POST",
        url: "/api/admin/tables",
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { areaId: gardenAreaId, code: "SV02", name: "Bàn SV02", isActive: false },
      });
      const sv01Id = tActive.json().table.id as string;
      const sv02Id = tHidden.json().table.id as string;

      const deleted = await app.inject({
        method: "DELETE",
        url: `/api/admin/areas/${gardenAreaId}`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(deleted.statusCode).toBe(200);
      expect(deleted.json()).toEqual({ deleted: true, id: gardenAreaId });

      // Both tables are now detached to "Khu vực chung" (areaId = null, areaName = null)
      const tablesSnap = await app.inject({
        method: "GET",
        url: "/api/admin/tables",
        headers: { authorization: `Bearer ${adminToken}` },
      });
      const allTables = tablesSnap.json().tables as Array<{
        id: string;
        areaId: string | null;
        areaName: string | null;
      }>;
      expect(allTables.find((t) => t.id === sv01Id)).toMatchObject({
        areaId: null,
        areaName: null,
      });
      expect(allTables.find((t) => t.id === sv02Id)).toMatchObject({
        areaId: null,
        areaName: null,
      });

      // Area name can be reused after hard delete
      const recreated = await app.inject({
        method: "POST",
        url: "/api/admin/areas",
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { name: "Sân vườn tạm", sortOrder: 3 },
      });
      expect(recreated.statusCode).toBe(201);
    } finally {
      await app.close();
    }
  });

  it("AC-5: deletes unused table (revoking QR & freeing code), blocks active session and historical sessions while preserving soft-hide", async () => {
    const { app, adminToken, historicalSessions } = createTestHarness();

    try {
      // Table with OPEN session -> 409 TABLE_HAS_ACTIVE_SESSION
      const blockedActive = await app.inject({
        method: "DELETE",
        url: `/api/admin/tables/${TABLE_A1_ID}`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(blockedActive.statusCode).toBe(409);
      expect(blockedActive.json().error.code).toBe("TABLE_HAS_ACTIVE_SESSION");
      expect(blockedActive.json().error.details).toEqual({
        sessionCode: "20261228-B01-ABCD",
      });

      // Create table with historical CLOSED & CANCELLED sessions -> 409 TABLE_HAS_SESSION_HISTORY
      const histTableRes = await app.inject({
        method: "POST",
        url: "/api/admin/tables",
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { areaId: AREA_A1_ID, code: "HIST01", name: "Bàn Lịch Sử", capacity: 4 },
      });
      const histTableId = histTableRes.json().table.id as string;

      historicalSessions.push(
        {
          id: "91000000-0000-4000-8000-000000000001",
          storeId: STORE_A_ID,
          tableId: histTableId,
          sessionCode: "20261227-HIST01-AAAA",
          status: "CLOSED",
        },
        {
          id: "91000000-0000-4000-8000-000000000002",
          storeId: STORE_A_ID,
          tableId: histTableId,
          sessionCode: "20261227-HIST01-BBBB",
          status: "CANCELLED",
        },
      );

      const blockedHistory = await app.inject({
        method: "DELETE",
        url: `/api/admin/tables/${histTableId}`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(blockedHistory.statusCode).toBe(409);
      expect(blockedHistory.json().error.code).toBe("TABLE_HAS_SESSION_HISTORY");
      expect(blockedHistory.json().error.details).toEqual({ sessionCount: 2 });

      // Soft-hide (PATCH { isActive: false }) still works normally on table with history
      const softHidden = await app.inject({
        method: "PATCH",
        url: `/api/admin/tables/${histTableId}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { isActive: false },
      });
      expect(softHidden.statusCode).toBe(200);
      expect(softHidden.json().table.isActive).toBe(false);

      // Create unused table (0 sessions) -> hard delete succeeds
      const unusedTableRes = await app.inject({
        method: "POST",
        url: "/api/admin/tables",
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { areaId: AREA_A1_ID, code: "TMP01", name: "Bàn Nháp", capacity: 2 },
      });
      expect(unusedTableRes.statusCode).toBe(201);
      const unusedTableId = unusedTableRes.json().table.id as string;
      const unusedQrToken = unusedTableRes.json().table.qrToken as string;

      const deleted = await app.inject({
        method: "DELETE",
        url: `/api/admin/tables/${unusedTableId}`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(deleted.statusCode).toBe(200);
      expect(deleted.json()).toEqual({ deleted: true, id: unusedTableId });

      // Old QR token immediately returns 404 TABLE_NOT_FOUND on both menu & session endpoints
      const qrMenu = await app.inject({
        method: "GET",
        url: `/api/public/tables/${unusedQrToken}/menu`,
      });
      expect(qrMenu.statusCode).toBe(404);
      expect(qrMenu.json().error.code).toBe("TABLE_NOT_FOUND");

      const qrSession = await app.inject({
        method: "POST",
        url: `/api/public/tables/${unusedQrToken}/session`,
        payload: {},
      });
      expect(qrSession.statusCode).toBe(404);
      expect(qrSession.json().error.code).toBe("TABLE_NOT_FOUND");

      // Table code can be reused after hard delete
      const recreated = await app.inject({
        method: "POST",
        url: "/api/admin/tables",
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { areaId: AREA_A1_ID, code: "TMP01", name: "Bàn Mới", capacity: 4 },
      });
      expect(recreated.statusCode).toBe(201);
    } finally {
      await app.close();
    }
  });

  it("AC-2 fallback: omits misleading '(0 đang hiện, 0 đang ẩn)' breakdown when deleteCategory hits PG 23503 fallback counts", async () => {
    const { createAdminService } = await import("./admin.service.js");
    const service = createAdminService({
      async deleteCategoryInTransaction() {
        return {
          ok: false,
          reason: "CATEGORY_HAS_ITEMS",
          totalItemsCount: 1,
          activeItemsCount: 0,
          inactiveItemsCount: 0,
        };
      },
    } as unknown as AdminRepository);

    await expect(service.deleteCategory(STORE_A_ID, CAT_A1_ID)).rejects.toMatchObject({
      statusCode: 409,
      code: "CATEGORY_HAS_ITEMS",
      message:
        "Không thể xóa danh mục vì vẫn còn món ăn thuộc danh mục này. Hãy chuyển hoặc xóa hết món trước.",
    });
  });
});
