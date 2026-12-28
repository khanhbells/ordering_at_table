import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LEGACY_CROSS_MODULE_ALLOWLIST,
  LEGACY_FILE_LINE_RATCHET,
  MAX_PRODUCTION_FILE_LINES,
  checkFileContent,
  detectCircularDependencies,
} from "./check-arch.mjs";

describe("check-arch.mjs maintainability rules (ARCH-06..08)", () => {
  it("ARCH-06 enforces <= 500 lines for all production files with zero legacy ratchets", () => {
    assert.deepEqual(LEGACY_FILE_LINE_RATCHET, {});

    const atLimit = Array.from({ length: MAX_PRODUCTION_FILE_LINES }, () => "// ok").join("\n");
    const overLimit = Array.from({ length: MAX_PRODUCTION_FILE_LINES + 1 }, () => "// x").join(
      "\n",
    );

    assert.equal(
      checkFileContent("apps/web/src/pages/GuestTablePage.tsx", atLimit).some(
        (v) => v.rule === "ARCH-06",
      ),
      false,
    );
    assert.equal(
      checkFileContent("apps/web/src/pages/GuestTablePage.tsx", overLimit).some(
        (v) => v.rule === "ARCH-06",
      ),
      true,
    );
    assert.equal(
      checkFileContent("apps/web/src/components/NewGodForm.tsx", overLimit).some(
        (v) => v.rule === "ARCH-06",
      ),
      true,
    );
  });

  it("ARCH-07 blocks all cross-module imports inside apps/api/src/modules/ with zero allowlist", () => {
    assert.equal(LEGACY_CROSS_MODULE_ALLOWLIST.size, 0);

    const guestToAdmin = checkFileContent(
      "apps/api/src/modules/guest/guest.service.ts",
      'import { createAdminService } from "../admin/admin.service.js";\n',
    );
    assert.ok(guestToAdmin.some((v) => v.rule === "ARCH-07"));

    const adminToStaff = checkFileContent(
      "apps/api/src/modules/admin/admin.routes.ts",
      'import { requireRoles } from "../staff/staff.auth.js";\n',
    );
    assert.ok(adminToStaff.some((v) => v.rule === "ARCH-07"));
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
