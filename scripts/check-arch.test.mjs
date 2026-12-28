import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LEGACY_FILE_LINE_RATCHET,
  MAX_PRODUCTION_FILE_LINES,
  checkFileContent,
  detectCircularDependencies,
} from "./check-arch.mjs";

describe("check-arch.mjs maintainability rules (ARCH-06..08)", () => {
  it("ARCH-06 blocks new production files > 500 lines and blocks legacy ratchet growth", () => {
    const tooLongNewFile = Array.from({ length: MAX_PRODUCTION_FILE_LINES + 1 }, () => "// x").join(
      "\n",
    );
    const newViolations = checkFileContent(
      "apps/web/src/components/NewGodForm.tsx",
      tooLongNewFile,
    );
    assert.ok(newViolations.some((v) => v.rule === "ARCH-06"));

    const legacyFile = "apps/web/src/pages/GuestTablePage.tsx";
    const ceiling = LEGACY_FILE_LINE_RATCHET[legacyFile];
    const atCeiling = Array.from({ length: ceiling }, () => "// ok").join("\n");
    const overCeiling = Array.from({ length: ceiling + 1 }, () => "// +1").join("\n");
    assert.equal(
      checkFileContent(legacyFile, atCeiling).some((v) => v.rule === "ARCH-06"),
      false,
    );
    assert.equal(
      checkFileContent(legacyFile, overCeiling).some((v) => v.rule === "ARCH-06"),
      true,
    );
  });

  it("ARCH-07 blocks unauthorized cross-module imports inside apps/api/src/modules/", () => {
    const violations = checkFileContent(
      "apps/api/src/modules/guest/guest.service.ts",
      'import { createAdminService } from "../admin/admin.service.js";\n',
    );
    assert.ok(violations.some((v) => v.rule === "ARCH-07"));

    const allowedLegacy = checkFileContent(
      "apps/api/src/modules/admin/admin.routes.ts",
      'import { requireRoles } from "../staff/staff.auth.js";\n',
    );
    assert.equal(
      allowedLegacy.some((v) => v.rule === "ARCH-07"),
      false,
    );
  });

  it("ARCH-08 detects circular relative dependencies across production modules", () => {
    const cycles = detectCircularDependencies([
      { rel: "apps/api/src/lib/a.ts", content: 'import { b } from "./b.js";\n' },
      { rel: "apps/api/src/lib/b.ts", content: 'import { a } from "./a.js";\n' },
    ]);
    assert.equal(cycles.length, 1);
    assert.equal(cycles[0].rule, "ARCH-08");
  });
});
