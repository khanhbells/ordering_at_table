import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LEGACY_CROSS_MODULE_ALLOWLIST,
  LEGACY_FILE_LINE_RATCHET,
  MAX_PRODUCTION_FILE_LINES,
  checkFileContent,
  countEffectiveCodeLines,
  detectCircularDependencies,
} from "./check-arch.mjs";

describe("check-arch.mjs maintainability rules (ARCH-06..08)", () => {
  it("ARCH-06 enforces <= 500 effective code lines (SLOC) while allowing rich English comments", () => {
    assert.deepEqual(LEGACY_FILE_LINE_RATCHET, {});

    const atLimitCode = Array.from(
      { length: MAX_PRODUCTION_FILE_LINES },
      (_, idx) => `const line${idx} = ${idx};`,
    ).join("\n");
    const richComments = Array.from(
      { length: 200 },
      (_, idx) => `// Detailed English flow explanation line ${idx}`,
    ).join("\n");
    const overLimitCode = Array.from(
      { length: MAX_PRODUCTION_FILE_LINES + 1 },
      (_, idx) => `const line${idx} = ${idx};`,
    ).join("\n");

    assert.equal(countEffectiveCodeLines(`${richComments}\n${atLimitCode}`), 500);
    assert.equal(
      checkFileContent(
        "apps/web/src/pages/GuestTablePage.tsx",
        `${richComments}\n${atLimitCode}`,
      ).some((v) => v.rule === "ARCH-06"),
      false,
    );
    assert.equal(
      checkFileContent("apps/web/src/pages/GuestTablePage.tsx", overLimitCode).some(
        (v) => v.rule === "ARCH-06",
      ),
      true,
    );
    assert.equal(
      checkFileContent("apps/web/src/components/NewGodForm.tsx", overLimitCode).some(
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

  it("ARCH-09 blocks dangerous XSS/exec/raw-SQL sinks and hardcoded secrets while ignoring explanatory comments", () => {
    const xss = checkFileContent(
      "apps/web/src/components/Bad.tsx",
      "export const Bad = () => <div dangerouslySetInnerHTML={{ __html: x }} />;\n",
    );
    assert.ok(xss.some((v) => v.rule === "ARCH-09"));

    const rawSql = checkFileContent(
      "apps/api/src/modules/guest/guest.menu.repository.ts",
      "const q = sql.raw(`SELECT * FROM ${tbl}`);\n",
    );
    assert.ok(rawSql.some((v) => v.rule === "ARCH-09"));

    const evalSink = checkFileContent("apps/api/src/lib/bad.ts", "export const x = eval('1+1');\n");
    assert.ok(evalSink.some((v) => v.rule === "ARCH-09"));

    const safeComment = checkFileContent(
      "apps/web/src/components/Good.tsx",
      "// Never use dangerouslySetInnerHTML or eval() here.\nexport const Good = () => <div />;\n",
    );
    assert.equal(
      safeComment.some((v) => v.rule === "ARCH-09"),
      false,
    );
  });
});
