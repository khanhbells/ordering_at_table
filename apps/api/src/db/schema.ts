import type { ModifierSnapshotItem } from "@ordering-at-table/shared";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  decimal,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

// 1. Cửa hàng & cấu hình vận hành
export const stores = pgTable(
  "stores",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: varchar("name", { length: 150 }).notNull(),
    slug: varchar("slug", { length: 100 }).notNull().unique(),
    address: text("address"),
    phone: varchar("phone", { length: 30 }),
    autoConfirmOrder: boolean("auto_confirm_order").notNull().default(true),
    latitude: decimal("latitude", { precision: 9, scale: 6 }),
    longitude: decimal("longitude", { precision: 9, scale: 6 }),
    geofenceEnabled: boolean("geofence_enabled").notNull().default(true),
    geofenceRadiusM: integer("geofence_radius_m").notNull().default(100),
    geofenceFallbackMode: varchar("geofence_fallback_mode", { length: 30 })
      .notNull()
      .default("REQUIRE_STAFF_CONFIRM"),
    taxRateBps: integer("tax_rate_bps").notNull().default(0),
    vietqrBankCode: varchar("vietqr_bank_code", { length: 20 }),
    vietqrAccountNo: varchar("vietqr_account_no", { length: 50 }),
    vietqrAccountName: varchar("vietqr_account_name", { length: 150 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("ck_stores_geofence_radius_m", sql`${table.geofenceRadiusM} BETWEEN 20 AND 5000`),
    check(
      "ck_stores_geofence_fallback_mode",
      sql`${table.geofenceFallbackMode} IN ('BLOCK', 'REQUIRE_STAFF_CONFIRM', 'PIN_BYPASS')`,
    ),
    check("ck_stores_tax_rate_bps", sql`${table.taxRateBps} >= 0 AND ${table.taxRateBps} <= 10000`),
  ],
);

// 2. Tài khoản Admin / Nhân viên / Bếp
export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    email: varchar("email", { length: 255 }).notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    fullName: varchar("full_name", { length: 150 }).notNull(),
    role: varchar("role", { length: 20 }).notNull(),
    tokenVersion: integer("token_version").notNull().default(1),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("ck_users_role", sql`${table.role} IN ('ADMIN', 'STAFF')`),
    check("ck_users_token_version", sql`${table.tokenVersion} >= 1`),
  ],
);

// 3. Khu vực bàn
export const areas = pgTable(
  "areas",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique("ux_areas_store_name").on(table.storeId, table.name)],
);

// 4. Bàn ăn & QR token
export const tables = pgTable(
  "tables",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    areaId: uuid("area_id").references(() => areas.id, { onDelete: "set null" }),
    code: varchar("code", { length: 30 }).notNull(),
    name: varchar("name", { length: 100 }).notNull(),
    capacity: integer("capacity").notNull().default(4),
    qrToken: varchar("qr_token", { length: 64 }).notNull().unique(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("ux_tables_store_code").on(table.storeId, table.code),
    check("ck_tables_capacity", sql`${table.capacity} > 0`),
  ],
);

// 5. Danh mục món
export const categories = pgTable(
  "categories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique("ux_categories_store_name").on(table.storeId, table.name)],
);

// 6. Món ăn / Đồ uống
export const menuItems = pgTable(
  "menu_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    name: varchar("name", { length: 200 }).notNull(),
    description: text("description"),
    basePrice: integer("base_price").notNull(),
    imageUrl: text("image_url"),
    isAvailable: boolean("is_available").notNull().default(true),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("ck_menu_items_base_price", sql`${table.basePrice} >= 0`),
    index("ix_menu_items_store_cat_active").on(
      table.storeId,
      table.categoryId,
      table.isActive,
      table.sortOrder,
    ),
  ],
);

// 7. Nhóm tùy chọn (Size, Mức đường, Topping...)
export const modifierGroups = pgTable(
  "modifier_groups",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(),
    selectionType: varchar("selection_type", { length: 20 }).notNull(),
    isRequired: boolean("is_required").notNull().default(false),
    minSelect: integer("min_select").notNull().default(0),
    maxSelect: integer("max_select").notNull().default(1),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "ck_modifier_groups_selection_type",
      sql`${table.selectionType} IN ('SINGLE', 'MULTIPLE')`,
    ),
    check("ck_modifier_groups_min_select", sql`${table.minSelect} >= 0`),
    check("ck_modifier_groups_max_select", sql`${table.maxSelect} >= ${table.minSelect}`),
  ],
);

// 8. Tùy chọn chi tiết trong nhóm
export const modifierOptions = pgTable(
  "modifier_options",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => modifierGroups.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(),
    priceDelta: integer("price_delta").notNull().default(0),
    isAvailable: boolean("is_available").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => [check("ck_modifier_options_price_delta", sql`${table.priceDelta} >= 0`)],
);

// 9. Bảng nối N-N: Món ăn <-> Nhóm tùy chọn
export const menuItemModifierGroups = pgTable(
  "menu_item_modifier_groups",
  {
    menuItemId: uuid("menu_item_id")
      .notNull()
      .references(() => menuItems.id, { onDelete: "cascade" }),
    modifierGroupId: uuid("modifier_group_id")
      .notNull()
      .references(() => modifierGroups.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.menuItemId, table.modifierGroupId] })],
);

// 10. Phiên ngồi bàn (1 lượt khách tại 1 bàn)
export const tableSessions = pgTable(
  "table_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    tableId: uuid("table_id")
      .notNull()
      .references(() => tables.id, { onDelete: "restrict" }),
    sessionCode: varchar("session_code", { length: 30 }).notNull(),
    sessionPin: varchar("session_pin", { length: 10 }),
    status: varchar("status", { length: 20 }).notNull().default("OPEN"),
    guestCount: integer("guest_count"),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
  },
  (table) => [
    unique("ux_table_sessions_store_code").on(table.storeId, table.sessionCode),
    check(
      "ck_table_sessions_status",
      sql`${table.status} IN ('OPEN', 'BILL_REQUESTED', 'CLOSED', 'CANCELLED')`,
    ),
    check(
      "ck_table_sessions_guest_count",
      sql`${table.guestCount} IS NULL OR ${table.guestCount} > 0`,
    ),
    // Chống race condition: mỗi bàn chỉ có tối đa 1 phiên đang hoạt động
    uniqueIndex("ux_table_sessions_one_active_per_table")
      .on(table.tableId)
      .where(sql`${table.status} IN ('OPEN', 'BILL_REQUESTED')`),
    index("ix_table_sessions_store_status").on(table.storeId, table.status),
  ],
);

// 11. Lượt gọi món (1 phiên bàn có nhiều lượt gọi: Đợt 1, Đợt 2...)
export const orders = pgTable(
  "orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    tableSessionId: uuid("table_session_id")
      .notNull()
      .references(() => tableSessions.id, { onDelete: "restrict" }),
    orderNumber: integer("order_number").notNull(),
    guestDeviceId: varchar("guest_device_id", { length: 64 }),
    guestName: varchar("guest_name", { length: 80 }),
    status: varchar("status", { length: 20 }).notNull().default("PENDING"),
    locationStatus: varchar("location_status", { length: 20 }).notNull().default("BYPASSED"),
    distanceMeters: integer("distance_meters"),
    gpsAccuracyM: integer("gps_accuracy_m"),
    note: text("note"),
    confirmedBy: uuid("confirmed_by").references(() => users.id, { onDelete: "set null" }),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("ux_orders_session_order_number").on(table.tableSessionId, table.orderNumber),
    check("ck_orders_order_number", sql`${table.orderNumber} > 0`),
    check(
      "ck_orders_status",
      sql`${table.status} IN ('PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'SERVED', 'REJECTED', 'CANCELLED')`,
    ),
    check(
      "ck_orders_location_status",
      sql`${table.locationStatus} IN ('VERIFIED', 'OUT_OF_RANGE', 'GPS_UNAVAILABLE', 'BYPASSED')`,
    ),
    check(
      "ck_orders_distance_meters",
      sql`${table.distanceMeters} IS NULL OR ${table.distanceMeters} >= 0`,
    ),
    check(
      "ck_orders_gps_accuracy_m",
      sql`${table.gpsAccuracyM} IS NULL OR ${table.gpsAccuracyM} >= 0`,
    ),
    index("ix_orders_store_status_created").on(table.storeId, table.status, table.createdAt),
    index("ix_orders_session").on(table.tableSessionId, table.orderNumber),
  ],
);

// 12. Chi tiết từng món trong lượt gọi (có SNAPSHOT bất biến)
export const orderItems = pgTable(
  "order_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    menuItemId: uuid("menu_item_id").references(() => menuItems.id, { onDelete: "set null" }),
    itemNameSnapshot: varchar("item_name_snapshot", { length: 200 }).notNull(),
    unitPriceSnapshot: integer("unit_price_snapshot").notNull(),
    modifiersPriceTotal: integer("modifiers_price_total").notNull().default(0),
    modifiersSnapshot: jsonb("modifiers_snapshot")
      .$type<ModifierSnapshotItem[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    quantity: integer("quantity").notNull(),
    lineTotal: integer("line_total").notNull(),
    status: varchar("status", { length: 20 }).notNull().default("PENDING"),
    note: text("note"),
    cancelReason: text("cancel_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("ck_order_items_unit_price_snapshot", sql`${table.unitPriceSnapshot} >= 0`),
    check("ck_order_items_modifiers_price_total", sql`${table.modifiersPriceTotal} >= 0`),
    check("ck_order_items_quantity", sql`${table.quantity} > 0`),
    check(
      "ck_order_items_line_total",
      sql`${table.lineTotal} = (${table.unitPriceSnapshot} + ${table.modifiersPriceTotal}) * ${table.quantity}`,
    ),
    check(
      "ck_order_items_status",
      sql`${table.status} IN ('PENDING', 'PREPARING', 'READY', 'SERVED', 'CANCELLED')`,
    ),
    index("ix_order_items_order").on(table.orderId),
  ],
);

// 13. Yêu cầu phục vụ tại bàn (Gọi nhân viên / Gọi thanh toán)
export const serviceRequests = pgTable(
  "service_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    tableSessionId: uuid("table_session_id")
      .notNull()
      .references(() => tableSessions.id, { onDelete: "cascade" }),
    type: varchar("type", { length: 20 }).notNull(),
    note: text("note"),
    status: varchar("status", { length: 20 }).notNull().default("OPEN"),
    resolvedBy: uuid("resolved_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (table) => [
    check(
      "ck_service_requests_type",
      sql`${table.type} IN ('CALL_STAFF', 'REQUEST_BILL', 'OTHER')`,
    ),
    check("ck_service_requests_status", sql`${table.status} IN ('OPEN', 'RESOLVED')`),
    // Chống race condition: mỗi phiên bàn chỉ có tối đa 1 yêu cầu CALL_STAFF đang OPEN
    uniqueIndex("ux_service_requests_one_open_call_staff")
      .on(table.tableSessionId)
      .where(sql`${table.type} = 'CALL_STAFF' AND ${table.status} = 'OPEN'`),
    // Chống race condition: mỗi phiên bàn chỉ có tối đa 1 yêu cầu REQUEST_BILL đang OPEN
    uniqueIndex("ux_service_requests_one_open_request_bill")
      .on(table.tableSessionId)
      .where(sql`${table.type} = 'REQUEST_BILL' AND ${table.status} = 'OPEN'`),
    index("ix_service_requests_store_open").on(table.storeId, table.status, table.createdAt),
  ],
);

// 14. Thanh toán cho phiên bàn
export const payments = pgTable(
  "payments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    tableSessionId: uuid("table_session_id")
      .notNull()
      .references(() => tableSessions.id, { onDelete: "restrict" }),
    subtotalAmount: integer("subtotal_amount").notNull(),
    discountAmount: integer("discount_amount").notNull().default(0),
    taxAmount: integer("tax_amount").notNull().default(0),
    totalAmount: integer("total_amount").notNull(),
    method: varchar("method", { length: 20 }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("PAID"),
    referenceCode: varchar("reference_code", { length: 100 }),
    processedBy: uuid("processed_by").references(() => users.id, { onDelete: "set null" }),
    paidAt: timestamp("paid_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("ck_payments_subtotal_amount", sql`${table.subtotalAmount} >= 0`),
    check("ck_payments_discount_amount", sql`${table.discountAmount} >= 0`),
    check("ck_payments_tax_amount", sql`${table.taxAmount} >= 0`),
    check("ck_payments_total_amount", sql`${table.totalAmount} >= 0`),
    check("ck_payments_method", sql`${table.method} IN ('CASH', 'BANK_TRANSFER')`),
    check("ck_payments_status", sql`${table.status} IN ('PENDING', 'PAID', 'REFUNDED')`),
    // Chống thanh toán trùng: mỗi phiên bàn chỉ có tối đa 1 bản ghi PAID
    uniqueIndex("ux_payments_one_paid_per_session")
      .on(table.tableSessionId)
      .where(sql`${table.status} = 'PAID'`),
    index("ix_payments_session").on(table.tableSessionId),
  ],
);
