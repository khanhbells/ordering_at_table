import { describe, expect, it } from "vitest";
import {
  ADMIN_IMAGE_URL_MAX_LENGTH,
  ADMIN_MODIFIER_MAX_SELECT,
  createAreaBodySchema,
  createCategoryBodySchema,
  createMenuItemBodySchema,
  createModifierGroupBodySchema,
  createModifierOptionBodySchema,
  createTableBodySchema,
  isValidModifierGroupRules,
  updateCategoryBodySchema,
  updateMenuItemBodySchema,
  updateModifierGroupBodySchema,
  updateModifierOptionBodySchema,
  updateStoreSettingsBodySchema,
  validateSafeHttpUrl,
} from "./admin.js";
import {
  MAX_BASE_PRICE_VND,
  MAX_PRICE_DELTA_VND,
  MAX_SORT_ORDER,
  PG_INT4_MAX,
} from "./constants.js";

describe("validateSafeHttpUrl", () => {
  it("accepts valid http and https URLs", () => {
    expect(validateSafeHttpUrl("https://cdn.example.com/pho.jpg")).toBe(true);
    expect(validateSafeHttpUrl("http://localhost:5173/images/item.png")).toBe(true);
  });

  it("rejects unsafe schemes, blank strings, and overlong URLs", () => {
    expect(validateSafeHttpUrl("")).toBe(false);
    expect(validateSafeHttpUrl("javascript:alert(1)")).toBe(false);
    expect(validateSafeHttpUrl("data:image/png;base64,abc")).toBe(false);
    expect(validateSafeHttpUrl("vbscript:msgbox(1)")).toBe(false);
    expect(validateSafeHttpUrl("ftp://example.com/a.jpg")).toBe(false);
    expect(
      validateSafeHttpUrl(`https://example.com/${"a".repeat(ADMIN_IMAGE_URL_MAX_LENGTH)}`),
    ).toBe(false);
  });
});

describe("isValidModifierGroupRules", () => {
  it("accepts valid SINGLE and MULTIPLE rules", () => {
    expect(
      isValidModifierGroupRules({
        selectionType: "SINGLE",
        isRequired: true,
        minSelect: 1,
        maxSelect: 1,
      }),
    ).toBe(true);
    expect(
      isValidModifierGroupRules({
        selectionType: "SINGLE",
        isRequired: false,
        minSelect: 0,
        maxSelect: 1,
      }),
    ).toBe(true);
    expect(
      isValidModifierGroupRules({
        selectionType: "MULTIPLE",
        isRequired: true,
        minSelect: 2,
        maxSelect: 5,
      }),
    ).toBe(true);
  });

  it("rejects inconsistent modifier rules", () => {
    expect(
      isValidModifierGroupRules({
        selectionType: "SINGLE",
        isRequired: false,
        minSelect: 0,
        maxSelect: 2,
      }),
    ).toBe(false);
    expect(
      isValidModifierGroupRules({
        selectionType: "MULTIPLE",
        isRequired: true,
        minSelect: 0,
        maxSelect: 3,
      }),
    ).toBe(false);
    expect(
      isValidModifierGroupRules({
        selectionType: "MULTIPLE",
        isRequired: false,
        minSelect: 3,
        maxSelect: 2,
      }),
    ).toBe(false);
    expect(
      isValidModifierGroupRules({
        selectionType: "MULTIPLE",
        isRequired: false,
        minSelect: -1,
        maxSelect: 2,
      }),
    ).toBe(false);
    expect(
      isValidModifierGroupRules({
        selectionType: "MULTIPLE",
        isRequired: false,
        minSelect: 0,
        maxSelect: 51,
      }),
    ).toBe(false);
  });
});

describe("createMenuItemBodySchema", () => {
  const validCategoryId = "11111111-1111-4111-8111-111111111111";

  it("normalizes empty imageUrl/description to null and validates integer basePrice", () => {
    const parsed = createMenuItemBodySchema.parse({
      categoryId: validCategoryId,
      name: "Phở bò tái",
      description: "   ",
      basePrice: 55000,
      imageUrl: "   ",
    });
    expect(parsed.description).toBeNull();
    expect(parsed.imageUrl).toBeNull();
    expect(parsed.basePrice).toBe(55000);
  });

  it("rejects XSS imageUrl and decimal/negative prices", () => {
    expect(
      createMenuItemBodySchema.safeParse({
        categoryId: validCategoryId,
        name: "Phở",
        basePrice: 50000,
        imageUrl: "javascript:alert(1)",
      }).success,
    ).toBe(false);

    expect(
      createMenuItemBodySchema.safeParse({
        categoryId: validCategoryId,
        name: "Phở",
        basePrice: 50000.5,
      }).success,
    ).toBe(false);

    expect(
      createMenuItemBodySchema.safeParse({
        categoryId: validCategoryId,
        name: "Phở",
        basePrice: -1000,
      }).success,
    ).toBe(false);
  });

  it("rejects integer inputs exceeding PostgreSQL INT4 safety ceilings (AC-10)", () => {
    const validGroupId = "22222222-2222-4222-8222-222222222222";
    expect(
      createMenuItemBodySchema.safeParse({
        categoryId: validCategoryId,
        name: "Phở",
        basePrice: MAX_BASE_PRICE_VND + 1,
      }).success,
    ).toBe(false);
    expect(
      createMenuItemBodySchema.safeParse({
        categoryId: validCategoryId,
        name: "Phở",
        basePrice: PG_INT4_MAX + 1,
      }).success,
    ).toBe(false);
    expect(
      createModifierOptionBodySchema.safeParse({
        groupId: validGroupId,
        name: "Topping",
        priceDelta: MAX_PRICE_DELTA_VND + 1,
      }).success,
    ).toBe(false);
    expect(
      createCategoryBodySchema.safeParse({ name: "Món chính", sortOrder: MAX_SORT_ORDER + 1 })
        .success,
    ).toBe(false);
    expect(
      createAreaBodySchema.safeParse({ name: "Tầng 1", sortOrder: MAX_SORT_ORDER + 1 }).success,
    ).toBe(false);
    expect(
      createModifierGroupBodySchema.safeParse({
        name: "Topping",
        selectionType: "MULTIPLE",
        minSelect: 0,
        maxSelect: ADMIN_MODIFIER_MAX_SELECT + 1,
      }).success,
    ).toBe(false);
    expect(
      updateModifierGroupBodySchema.safeParse({
        minSelect: -1,
      }).success,
    ).toBe(false);
    expect(
      updateMenuItemBodySchema.safeParse({
        basePrice: MAX_BASE_PRICE_VND + 1,
      }).success,
    ).toBe(false);
    expect(
      updateModifierOptionBodySchema.safeParse({
        priceDelta: MAX_PRICE_DELTA_VND + 1,
      }).success,
    ).toBe(false);
    expect(
      updateCategoryBodySchema.safeParse({
        sortOrder: MAX_SORT_ORDER + 1,
      }).success,
    ).toBe(false);
  });
});

describe("createTableBodySchema", () => {
  it("normalizes code to uppercase and rejects invalid characters", () => {
    const parsed = createTableBodySchema.parse({
      code: "  b-01_a ",
      name: "Bàn 01A",
      capacity: 6,
    });
    expect(parsed.code).toBe("B-01_A");
    expect(parsed.areaId).toBeNull();

    expect(
      createTableBodySchema.safeParse({
        code: "B 01",
        name: "Bàn 01",
      }).success,
    ).toBe(false);
  });
});

describe("updateStoreSettingsBodySchema", () => {
  it("validates coordinates pair, geofence, tax bps, VietQR pair, and strips slug", () => {
    const parsed = updateStoreSettingsBodySchema.parse({
      name: "Quán Bếp Nhà",
      slug: "hacked-slug",
      latitude: 10.7769,
      longitude: 106.7009,
      geofenceEnabled: true,
      geofenceRadiusM: 120,
      geofenceFallbackMode: "REQUIRE_STAFF_CONFIRM",
      taxRateBps: 800,
      vietqrBankCode: "mb",
      vietqrAccountNo: "0123456789",
      vietqrAccountName: "NGUYEN VAN A",
    });

    expect(parsed.vietqrBankCode).toBe("MB");
    expect("slug" in parsed).toBe(false);
  });

  it("rejects mismatched lat/lng, geofenceEnabled with null coords, and half VietQR", () => {
    expect(
      updateStoreSettingsBodySchema.safeParse({
        latitude: 10.77,
      }).success,
    ).toBe(false);

    expect(
      updateStoreSettingsBodySchema.safeParse({
        latitude: null,
        longitude: 106.7,
      }).success,
    ).toBe(false);

    expect(
      updateStoreSettingsBodySchema.safeParse({
        latitude: null,
        longitude: null,
        geofenceEnabled: true,
      }).success,
    ).toBe(false);

    expect(
      updateStoreSettingsBodySchema.safeParse({
        vietqrBankCode: "VCB",
        vietqrAccountNo: null,
      }).success,
    ).toBe(false);

    expect(
      updateStoreSettingsBodySchema.safeParse({
        geofenceRadiusM: 10,
      }).success,
    ).toBe(false);

    expect(
      updateStoreSettingsBodySchema.safeParse({
        taxRateBps: 10001,
      }).success,
    ).toBe(false);
  });
});
