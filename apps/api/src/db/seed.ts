import { sql } from "drizzle-orm";
import { hashPassword } from "../lib/cryptoAuth.js";
import { loadLocalEnvFile } from "../lib/serverEnv.js";
import { createDatabaseClient } from "./client.js";
import {
  areas,
  categories,
  menuItemModifierGroups,
  menuItems,
  modifierGroups,
  modifierOptions,
  stores,
  tables,
  users,
} from "./schema.js";

const SEED_IDS = {
  store: "10000000-0000-4000-8000-000000000001",
  areaFloor1: "20000000-0000-4000-8000-000000000001",
  areaGarden: "20000000-0000-4000-8000-000000000002",
  tableB01: "30000000-0000-4000-8000-000000000001",
  tableB02: "30000000-0000-4000-8000-000000000002",
  tableB03: "30000000-0000-4000-8000-000000000003",
  tableSv01: "30000000-0000-4000-8000-000000000004",
  catMain: "40000000-0000-4000-8000-000000000001",
  catDrink: "40000000-0000-4000-8000-000000000002",
  catSide: "40000000-0000-4000-8000-000000000003",
  itemPho: "50000000-0000-4000-8000-000000000001",
  itemBunCha: "50000000-0000-4000-8000-000000000002",
  itemComTam: "50000000-0000-4000-8000-000000000003",
  itemTraSua: "50000000-0000-4000-8000-000000000004",
  itemCaPhe: "50000000-0000-4000-8000-000000000005",
  itemQuay: "50000000-0000-4000-8000-000000000006",
  itemHidden: "50000000-0000-4000-8000-000000000007",
  modDrinkSize: "60000000-0000-4000-8000-000000000001",
  modSugar: "60000000-0000-4000-8000-000000000002",
  modTopping: "60000000-0000-4000-8000-000000000003",
  modBowlSize: "60000000-0000-4000-8000-000000000004",
  optDrinkM: "70000000-0000-4000-8000-000000000001",
  optDrinkL: "70000000-0000-4000-8000-000000000002",
  optSugar100: "70000000-0000-4000-8000-000000000003",
  optSugar50: "70000000-0000-4000-8000-000000000004",
  optSugarLess: "70000000-0000-4000-8000-000000000005",
  optPearl: "70000000-0000-4000-8000-000000000006",
  optJelly: "70000000-0000-4000-8000-000000000007",
  optCheese: "70000000-0000-4000-8000-000000000008",
  optBowlRegular: "70000000-0000-4000-8000-000000000009",
  optBowlSpecial: "70000000-0000-4000-8000-000000000010",
  userAdmin: "80000000-0000-4000-8000-000000000001",
  userStaff: "80000000-0000-4000-8000-000000000002",
} as const;

export async function runSeed(): Promise<void> {
  loadLocalEnvFile();
  const { db, pool } = createDatabaseClient();

  try {
    await db
      .insert(stores)
      .values({
        id: SEED_IDS.store,
        name: "Bếp Nhà Phở & Trà",
        slug: "bep-nha-pho-tra",
        address: "123 Lê Lợi, Quận 1, TP.HCM",
        phone: "0901234567",
        autoConfirmOrder: true,
        latitude: "10.776889",
        longitude: "106.700806",
        geofenceEnabled: true,
        geofenceRadiusM: 100,
        geofenceFallbackMode: "REQUIRE_STAFF_CONFIRM",
        taxRateBps: 800,
        vietqrBankCode: "MB",
        vietqrAccountNo: "0901234567",
        vietqrAccountName: "BEP NHA PHO TRA",
      })
      .onConflictDoUpdate({
        target: stores.id,
        set: {
          vietqrBankCode: sql`COALESCE(${stores.vietqrBankCode}, 'MB')`,
          vietqrAccountNo: sql`COALESCE(${stores.vietqrAccountNo}, '0901234567')`,
          vietqrAccountName: sql`COALESCE(${stores.vietqrAccountName}, 'BEP NHA PHO TRA')`,
        },
      });

    await db
      .insert(areas)
      .values([
        { id: SEED_IDS.areaFloor1, storeId: SEED_IDS.store, name: "Tầng 1", sortOrder: 1 },
        { id: SEED_IDS.areaGarden, storeId: SEED_IDS.store, name: "Sân vườn", sortOrder: 2 },
      ])
      .onConflictDoNothing({ target: areas.id });

    await db
      .insert(tables)
      .values([
        {
          id: SEED_IDS.tableB01,
          storeId: SEED_IDS.store,
          areaId: SEED_IDS.areaFloor1,
          code: "T01",
          name: "Bàn 01",
          capacity: 4,
          qrToken: "qr-b01-demo",
          isActive: true,
        },
        {
          id: SEED_IDS.tableB02,
          storeId: SEED_IDS.store,
          areaId: SEED_IDS.areaFloor1,
          code: "T02",
          name: "Bàn 02",
          capacity: 4,
          qrToken: "qr-b02-demo",
          isActive: true,
        },
        {
          id: SEED_IDS.tableB03,
          storeId: SEED_IDS.store,
          areaId: SEED_IDS.areaFloor1,
          code: "T03",
          name: "Bàn 03",
          capacity: 6,
          qrToken: "qr-b03-demo",
          isActive: true,
        },
        {
          id: SEED_IDS.tableSv01,
          storeId: SEED_IDS.store,
          areaId: SEED_IDS.areaGarden,
          code: "SV01",
          name: "Sân vườn 01",
          capacity: 4,
          qrToken: "qr-sv01-demo",
          isActive: true,
        },
      ])
      .onConflictDoNothing({ target: tables.id });

    await db
      .insert(categories)
      .values([
        {
          id: SEED_IDS.catMain,
          storeId: SEED_IDS.store,
          name: "Món chính",
          sortOrder: 1,
          isActive: true,
        },
        {
          id: SEED_IDS.catDrink,
          storeId: SEED_IDS.store,
          name: "Đồ uống",
          sortOrder: 2,
          isActive: true,
        },
        {
          id: SEED_IDS.catSide,
          storeId: SEED_IDS.store,
          name: "Món ăn kèm",
          sortOrder: 3,
          isActive: true,
        },
      ])
      .onConflictDoNothing({ target: categories.id });

    await db
      .insert(menuItems)
      .values([
        {
          id: SEED_IDS.itemPho,
          storeId: SEED_IDS.store,
          categoryId: SEED_IDS.catMain,
          name: "Phở Bò Đặc Biệt",
          description: "Nước dùng ninh xương bò 12 giờ, tái nạm gầu gân bò viên.",
          basePrice: 65000,
          isAvailable: true,
          isActive: true,
          sortOrder: 1,
        },
        {
          id: SEED_IDS.itemBunCha,
          storeId: SEED_IDS.store,
          categoryId: SEED_IDS.catMain,
          name: "Bún Chả Hà Nội",
          description: "Thịt nướng than hoa, chả viên, nước mắm chua ngọt ăn kèm rau sống.",
          basePrice: 55000,
          isAvailable: true,
          isActive: true,
          sortOrder: 2,
        },
        {
          id: SEED_IDS.itemComTam,
          storeId: SEED_IDS.store,
          categoryId: SEED_IDS.catMain,
          name: "Cơm Tấm Sườn Bì Chả",
          description: "Sườn cốt lết nướng mật ong, bì thính, chả trứng hấp.",
          basePrice: 60000,
          isAvailable: false,
          isActive: true,
          sortOrder: 3,
        },
        {
          id: SEED_IDS.itemTraSua,
          storeId: SEED_IDS.store,
          categoryId: SEED_IDS.catDrink,
          name: "Trà Sữa Ô Long",
          description: "Trà ô long rang đậm vị hòa quyện sữa tươi thơm béo.",
          basePrice: 38000,
          isAvailable: true,
          isActive: true,
          sortOrder: 1,
        },
        {
          id: SEED_IDS.itemCaPhe,
          storeId: SEED_IDS.store,
          categoryId: SEED_IDS.catDrink,
          name: "Cà Phê Sữa Đá",
          description: "Cà phê phin rang mộc kết hợp sữa đặc truyền thống.",
          basePrice: 32000,
          isAvailable: true,
          isActive: true,
          sortOrder: 2,
        },
        {
          id: SEED_IDS.itemQuay,
          storeId: SEED_IDS.store,
          categoryId: SEED_IDS.catSide,
          name: "Quẩy Giòn",
          description: "Phần 2 cái quẩy nóng giòn ăn kèm phở.",
          basePrice: 12000,
          isAvailable: true,
          isActive: true,
          sortOrder: 1,
        },
        {
          id: SEED_IDS.itemHidden,
          storeId: SEED_IDS.store,
          categoryId: SEED_IDS.catSide,
          name: "Món Thử Nghiệm Ẩn",
          description: "Không hiển thị trên thực đơn khách.",
          basePrice: 10000,
          isAvailable: true,
          isActive: false,
          sortOrder: 99,
        },
      ])
      .onConflictDoNothing({ target: menuItems.id });

    await db
      .insert(modifierGroups)
      .values([
        {
          id: SEED_IDS.modDrinkSize,
          storeId: SEED_IDS.store,
          name: "Size",
          selectionType: "SINGLE",
          isRequired: true,
          minSelect: 1,
          maxSelect: 1,
          sortOrder: 1,
        },
        {
          id: SEED_IDS.modSugar,
          storeId: SEED_IDS.store,
          name: "Mức đường",
          selectionType: "SINGLE",
          isRequired: false,
          minSelect: 0,
          maxSelect: 1,
          sortOrder: 2,
        },
        {
          id: SEED_IDS.modTopping,
          storeId: SEED_IDS.store,
          name: "Topping",
          selectionType: "MULTIPLE",
          isRequired: false,
          minSelect: 0,
          maxSelect: 3,
          sortOrder: 3,
        },
        {
          id: SEED_IDS.modBowlSize,
          storeId: SEED_IDS.store,
          name: "Kích cỡ tô",
          selectionType: "SINGLE",
          isRequired: true,
          minSelect: 1,
          maxSelect: 1,
          sortOrder: 1,
        },
      ])
      .onConflictDoNothing({ target: modifierGroups.id });

    await db
      .insert(modifierOptions)
      .values([
        {
          id: SEED_IDS.optDrinkM,
          groupId: SEED_IDS.modDrinkSize,
          name: "Size M",
          priceDelta: 0,
          isAvailable: true,
          sortOrder: 1,
        },
        {
          id: SEED_IDS.optDrinkL,
          groupId: SEED_IDS.modDrinkSize,
          name: "Size L",
          priceDelta: 8000,
          isAvailable: true,
          sortOrder: 2,
        },
        {
          id: SEED_IDS.optSugar100,
          groupId: SEED_IDS.modSugar,
          name: "100% đường",
          priceDelta: 0,
          isAvailable: true,
          sortOrder: 1,
        },
        {
          id: SEED_IDS.optSugar50,
          groupId: SEED_IDS.modSugar,
          name: "50% đường",
          priceDelta: 0,
          isAvailable: true,
          sortOrder: 2,
        },
        {
          id: SEED_IDS.optSugarLess,
          groupId: SEED_IDS.modSugar,
          name: "Ít ngọt",
          priceDelta: 0,
          isAvailable: true,
          sortOrder: 3,
        },
        {
          id: SEED_IDS.optPearl,
          groupId: SEED_IDS.modTopping,
          name: "Trân châu trắng",
          priceDelta: 8000,
          isAvailable: true,
          sortOrder: 1,
        },
        {
          id: SEED_IDS.optJelly,
          groupId: SEED_IDS.modTopping,
          name: "Thạch dừa",
          priceDelta: 6000,
          isAvailable: true,
          sortOrder: 2,
        },
        {
          id: SEED_IDS.optCheese,
          groupId: SEED_IDS.modTopping,
          name: "Kem cheese",
          priceDelta: 10000,
          isAvailable: false,
          sortOrder: 3,
        },
        {
          id: SEED_IDS.optBowlRegular,
          groupId: SEED_IDS.modBowlSize,
          name: "Tô thường",
          priceDelta: 0,
          isAvailable: true,
          sortOrder: 1,
        },
        {
          id: SEED_IDS.optBowlSpecial,
          groupId: SEED_IDS.modBowlSize,
          name: "Tô đặc biệt (+thêm thịt)",
          priceDelta: 15000,
          isAvailable: true,
          sortOrder: 2,
        },
      ])
      .onConflictDoNothing({ target: modifierOptions.id });

    await db
      .insert(menuItemModifierGroups)
      .values([
        { menuItemId: SEED_IDS.itemPho, modifierGroupId: SEED_IDS.modBowlSize, sortOrder: 1 },
        { menuItemId: SEED_IDS.itemTraSua, modifierGroupId: SEED_IDS.modDrinkSize, sortOrder: 1 },
        { menuItemId: SEED_IDS.itemTraSua, modifierGroupId: SEED_IDS.modSugar, sortOrder: 2 },
        { menuItemId: SEED_IDS.itemTraSua, modifierGroupId: SEED_IDS.modTopping, sortOrder: 3 },
        { menuItemId: SEED_IDS.itemCaPhe, modifierGroupId: SEED_IDS.modDrinkSize, sortOrder: 1 },
        { menuItemId: SEED_IDS.itemCaPhe, modifierGroupId: SEED_IDS.modSugar, sortOrder: 2 },
      ])
      .onConflictDoNothing();

    const isProduction = process.env.NODE_ENV === "production";
    const adminPassword = process.env.SEED_ADMIN_PASSWORD || (isProduction ? "" : "AdminDev123!");
    const staffPassword = process.env.SEED_STAFF_PASSWORD || (isProduction ? "" : "StaffDev123!");

    if (!adminPassword || !staffPassword) {
      throw new Error(
        "SEED_ADMIN_PASSWORD and SEED_STAFF_PASSWORD are required when NODE_ENV=production.",
      );
    }

    const [adminPasswordHash, staffPasswordHash] = await Promise.all([
      hashPassword(adminPassword),
      hashPassword(staffPassword),
    ]);

    await db
      .insert(users)
      .values([
        {
          id: SEED_IDS.userAdmin,
          storeId: SEED_IDS.store,
          email: "admin@bepnha.local",
          passwordHash: adminPasswordHash,
          fullName: "Chủ quán Bếp Nhà",
          role: "ADMIN",
          isActive: true,
        },
        {
          id: SEED_IDS.userStaff,
          storeId: SEED_IDS.store,
          email: "staff@bepnha.local",
          passwordHash: staffPasswordHash,
          fullName: "Nhân viên Bếp/Quầy",
          role: "STAFF",
          isActive: true,
        },
      ])
      .onConflictDoNothing();

    console.info(
      "Seed completed. Demo QR URLs: /t/qr-b01-demo, /t/qr-b02-demo, /t/qr-b03-demo, /t/qr-sv01-demo. Staff accounts: admin@bepnha.local, staff@bepnha.local",
    );
  } finally {
    await pool.end();
  }
}

void runSeed().catch((error) => {
  console.error("Failed to seed database:", error);
  process.exit(1);
});
