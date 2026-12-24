import crypto from "node:crypto";
import type {
  GeofenceFallbackMode,
  GuestAreaInfo,
  GuestMenuCategory,
  GuestMenuItem,
  GuestModifierGroup,
  GuestModifierOption,
  GuestServiceRequestInfo,
  GuestStoreInfo,
  GuestTableInfo,
  GuestTableSessionInfo,
  ModifierSelectionType,
  ServiceRequestStatus,
  ServiceRequestType,
  TableSessionStatus,
} from "@ordering-at-table/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import {
  areas,
  categories,
  menuItemModifierGroups,
  menuItems,
  modifierGroups,
  modifierOptions,
  serviceRequests,
  stores,
  tableSessions,
  tables,
} from "../../db/schema.js";

export interface StoreGeofenceConfig extends GuestStoreInfo {
  latitude: number | null;
  longitude: number | null;
  geofenceFallbackMode: GeofenceFallbackMode;
}

export interface GuestTableContext {
  store: StoreGeofenceConfig;
  area: GuestAreaInfo | null;
  table: GuestTableInfo & { isActive: boolean };
}

export interface GuestSessionRecord extends GuestTableSessionInfo {
  storeId: string;
  tableId: string;
  sessionPin: string | null;
}

export interface GuestSessionContext {
  store: StoreGeofenceConfig;
  table: GuestTableInfo & { isActive: boolean };
  session: GuestSessionRecord;
}

export interface GuestRepository {
  findTableContextByQrToken(qrToken: string): Promise<GuestTableContext | null>;
  findActiveSessionByTableId(tableId: string): Promise<GuestSessionRecord | null>;
  openOrReuseActiveSession(input: {
    storeId: string;
    tableId: string;
    tableCode: string;
  }): Promise<{ created: boolean; session: GuestSessionRecord }>;
  findActiveCallStaffRequest(tableSessionId: string): Promise<GuestServiceRequestInfo | null>;
  getMenuByStoreId(storeId: string): Promise<GuestMenuCategory[]>;
  findSessionContextById(sessionId: string): Promise<GuestSessionContext | null>;
  createOrGetOpenCallStaffRequest(input: {
    storeId: string;
    tableSessionId: string;
    note: string | null;
  }): Promise<{ created: boolean; request: GuestServiceRequestInfo }>;
}

interface PgErrorLike {
  code?: string;
  constraint?: string;
}

function getPgError(error: unknown): PgErrorLike | null {
  if (typeof error === "object" && error !== null) {
    const err = error as PgErrorLike & { cause?: unknown };
    if (err.code) {
      return err;
    }
    if (typeof err.cause === "object" && err.cause !== null) {
      const cause = err.cause as PgErrorLike;
      if (cause.code) {
        return cause;
      }
    }
  }
  return null;
}

function toStoreGeofenceConfig(row: typeof stores.$inferSelect): StoreGeofenceConfig {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    address: row.address,
    geofenceEnabled: row.geofenceEnabled,
    geofenceRadiusM: row.geofenceRadiusM,
    latitude: row.latitude !== null ? Number(row.latitude) : null,
    longitude: row.longitude !== null ? Number(row.longitude) : null,
    geofenceFallbackMode: row.geofenceFallbackMode as GeofenceFallbackMode,
  };
}

function toSessionRecord(row: typeof tableSessions.$inferSelect): GuestSessionRecord {
  return {
    id: row.id,
    storeId: row.storeId,
    tableId: row.tableId,
    sessionCode: row.sessionCode,
    sessionPin: row.sessionPin,
    status: row.status as TableSessionStatus,
    openedAt: row.openedAt.toISOString(),
  };
}

function toServiceRequestInfo(row: typeof serviceRequests.$inferSelect): GuestServiceRequestInfo {
  return {
    id: row.id,
    tableSessionId: row.tableSessionId,
    type: row.type as ServiceRequestType,
    note: row.note,
    status: row.status as ServiceRequestStatus,
    createdAt: row.createdAt.toISOString(),
  };
}

function generateSessionCode(tableCode: string): string {
  const datePart = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  const cleanCode = tableCode.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 10) || "TBL";
  const randomSuffix = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `${datePart}-${cleanCode}-${randomSuffix}`;
}

export function createPgGuestRepository(db: Database): GuestRepository {
  const findActiveSessionByTableId = async (
    tableId: string,
  ): Promise<GuestSessionRecord | null> => {
    const [row] = await db
      .select()
      .from(tableSessions)
      .where(
        and(
          eq(tableSessions.tableId, tableId),
          inArray(tableSessions.status, ["OPEN", "BILL_REQUESTED"]),
        ),
      )
      .limit(1);

    return row ? toSessionRecord(row) : null;
  };

  const findActiveCallStaffRequest = async (
    tableSessionId: string,
  ): Promise<GuestServiceRequestInfo | null> => {
    const [row] = await db
      .select()
      .from(serviceRequests)
      .where(
        and(
          eq(serviceRequests.tableSessionId, tableSessionId),
          eq(serviceRequests.type, "CALL_STAFF"),
          eq(serviceRequests.status, "OPEN"),
        ),
      )
      .limit(1);

    return row ? toServiceRequestInfo(row) : null;
  };

  return {
    async findTableContextByQrToken(qrToken) {
      const [row] = await db
        .select({
          table: tables,
          store: stores,
          area: areas,
        })
        .from(tables)
        .innerJoin(stores, eq(tables.storeId, stores.id))
        .leftJoin(areas, eq(tables.areaId, areas.id))
        .where(eq(tables.qrToken, qrToken))
        .limit(1);

      if (!row) {
        return null;
      }

      return {
        store: toStoreGeofenceConfig(row.store),
        area: row.area ? { id: row.area.id, name: row.area.name } : null,
        table: {
          id: row.table.id,
          code: row.table.code,
          name: row.table.name,
          capacity: row.table.capacity,
          qrToken: row.table.qrToken,
          isActive: row.table.isActive,
        },
      };
    },

    findActiveSessionByTableId,

    async openOrReuseActiveSession(input) {
      const existing = await findActiveSessionByTableId(input.tableId);
      if (existing) {
        return { created: false, session: existing };
      }

      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const [inserted] = await db
            .insert(tableSessions)
            .values({
              storeId: input.storeId,
              tableId: input.tableId,
              sessionCode: generateSessionCode(input.tableCode),
              status: "OPEN",
            })
            .returning();

          if (inserted) {
            return { created: true, session: toSessionRecord(inserted) };
          }
        } catch (error) {
          const pgError = getPgError(error);
          if (pgError?.code === "23505") {
            const racedSession = await findActiveSessionByTableId(input.tableId);
            if (racedSession) {
              return { created: false, session: racedSession };
            }
            if (pgError.constraint === "ux_table_sessions_store_code") {
              continue;
            }
          }
          throw error;
        }
      }

      const fallback = await findActiveSessionByTableId(input.tableId);
      if (fallback) {
        return { created: false, session: fallback };
      }
      throw new Error("Failed to open or reuse active table session");
    },

    findActiveCallStaffRequest,

    async getMenuByStoreId(storeId) {
      const categoryRows = await db
        .select()
        .from(categories)
        .where(and(eq(categories.storeId, storeId), eq(categories.isActive, true)))
        .orderBy(asc(categories.sortOrder), asc(categories.name));

      if (categoryRows.length === 0) {
        return [];
      }

      const itemRows = await db
        .select()
        .from(menuItems)
        .where(and(eq(menuItems.storeId, storeId), eq(menuItems.isActive, true)))
        .orderBy(asc(menuItems.sortOrder), asc(menuItems.name));

      const itemIds = itemRows.map((item) => item.id);
      const groupMapByItemId = new Map<string, GuestModifierGroup[]>();

      if (itemIds.length > 0) {
        const attachmentRows = await db
          .select({
            menuItemId: menuItemModifierGroups.menuItemId,
            attachSortOrder: menuItemModifierGroups.sortOrder,
            group: modifierGroups,
          })
          .from(menuItemModifierGroups)
          .innerJoin(modifierGroups, eq(menuItemModifierGroups.modifierGroupId, modifierGroups.id))
          .where(inArray(menuItemModifierGroups.menuItemId, itemIds))
          .orderBy(asc(menuItemModifierGroups.sortOrder), asc(modifierGroups.sortOrder));

        const groupIds = Array.from(new Set(attachmentRows.map((row) => row.group.id)));
        const optionsByGroupId = new Map<string, GuestModifierOption[]>();

        if (groupIds.length > 0) {
          const optionRows = await db
            .select()
            .from(modifierOptions)
            .where(inArray(modifierOptions.groupId, groupIds))
            .orderBy(asc(modifierOptions.sortOrder), asc(modifierOptions.name));

          for (const option of optionRows) {
            const list = optionsByGroupId.get(option.groupId) ?? [];
            list.push({
              id: option.id,
              name: option.name,
              priceDelta: option.priceDelta,
              isAvailable: option.isAvailable,
              sortOrder: option.sortOrder,
            });
            optionsByGroupId.set(option.groupId, list);
          }
        }

        for (const attachment of attachmentRows) {
          const groups = groupMapByItemId.get(attachment.menuItemId) ?? [];
          groups.push({
            id: attachment.group.id,
            name: attachment.group.name,
            selectionType: attachment.group.selectionType as ModifierSelectionType,
            isRequired: attachment.group.isRequired,
            minSelect: attachment.group.minSelect,
            maxSelect: attachment.group.maxSelect,
            sortOrder: attachment.attachSortOrder,
            options: optionsByGroupId.get(attachment.group.id) ?? [],
          });
          groupMapByItemId.set(attachment.menuItemId, groups);
        }
      }

      const itemsByCategoryId = new Map<string, GuestMenuItem[]>();
      for (const item of itemRows) {
        const list = itemsByCategoryId.get(item.categoryId) ?? [];
        list.push({
          id: item.id,
          categoryId: item.categoryId,
          name: item.name,
          description: item.description,
          basePrice: item.basePrice,
          imageUrl: item.imageUrl,
          isAvailable: item.isAvailable,
          sortOrder: item.sortOrder,
          modifierGroups: groupMapByItemId.get(item.id) ?? [],
        });
        itemsByCategoryId.set(item.categoryId, list);
      }

      return categoryRows.map((category) => ({
        id: category.id,
        name: category.name,
        sortOrder: category.sortOrder,
        items: itemsByCategoryId.get(category.id) ?? [],
      }));
    },

    async findSessionContextById(sessionId) {
      const [row] = await db
        .select({
          session: tableSessions,
          table: tables,
          store: stores,
        })
        .from(tableSessions)
        .innerJoin(tables, eq(tableSessions.tableId, tables.id))
        .innerJoin(stores, eq(tableSessions.storeId, stores.id))
        .where(eq(tableSessions.id, sessionId))
        .limit(1);

      if (!row) {
        return null;
      }

      return {
        store: toStoreGeofenceConfig(row.store),
        table: {
          id: row.table.id,
          code: row.table.code,
          name: row.table.name,
          capacity: row.table.capacity,
          qrToken: row.table.qrToken,
          isActive: row.table.isActive,
        },
        session: toSessionRecord(row.session),
      };
    },

    async createOrGetOpenCallStaffRequest(input) {
      const existing = await findActiveCallStaffRequest(input.tableSessionId);
      if (existing) {
        return { created: false, request: existing };
      }

      try {
        const [inserted] = await db
          .insert(serviceRequests)
          .values({
            storeId: input.storeId,
            tableSessionId: input.tableSessionId,
            type: "CALL_STAFF",
            note: input.note,
            status: "OPEN",
          })
          .returning();

        if (!inserted) {
          throw new Error("Failed to insert CALL_STAFF service request");
        }
        return { created: true, request: toServiceRequestInfo(inserted) };
      } catch (error) {
        const pgError = getPgError(error);
        if (pgError?.code === "23505") {
          const racedRequest = await findActiveCallStaffRequest(input.tableSessionId);
          if (racedRequest) {
            return { created: false, request: racedRequest };
          }
        }
        throw error;
      }
    },
  };
}
