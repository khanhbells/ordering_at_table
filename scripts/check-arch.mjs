#!/usr/bin/env node
/**
 * Architecture Boundary & Maintainability Checker for ordering_at_table.
 * Enforces layering, anti-God-file ratchet, domain isolation, and zero-cycle rules
 * deterministically without external dependencies.
 *
 * Rules:
 *   ARCH-01: packages/shared stays bottom-layer (no app/framework/DB imports)
 *   ARCH-02: apps/web never imports apps/api or DB drivers
 *   ARCH-03: API routes never import DB schema/client/ORM or repository directly
 *   ARCH-04: API services stay decoupled from HTTP framework and DB driver/schema
 *   ARCH-05: No personal absolute paths or unexplained lint/type suppressions
 *   ARCH-06: Production file size budget <= 500 lines (with Ratchet ceiling for legacy files)
 *   ARCH-07: Cross-module isolation inside apps/api/src/modules/<domain>/
 *   ARCH-08: Zero circular relative dependencies across production modules
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mts", ".mjs"]);
const SCAN_ROOTS = ["packages/shared/src", "apps/api/src", "apps/web/src"];

export const MAX_PRODUCTION_FILE_LINES = 500;

/**
 * Ratchet ceiling for existing oversized files (as of SPEC-005).
 * Rule: NONE of these files may grow by even +1 line; split into sub-modules/components
 * before adding new behavior, then lower or remove the entry once <= 500 lines.
 */
export const LEGACY_FILE_LINE_RATCHET = {
  "apps/web/src/pages/GuestTablePage.tsx": 1983,
  "apps/api/src/modules/staff/staff.repository.ts": 1773,
  "apps/api/src/modules/admin/admin.repository.ts": 1281,
  "apps/web/src/pages/StaffBoardPage.tsx": 1270,
  "apps/web/src/components/admin/AdminMenuTab.tsx": 936,
  "apps/api/src/modules/guest/guest.repository.ts": 817,
  "apps/web/src/components/admin/AdminModifiersTab.tsx": 803,
  "apps/web/src/components/admin/AdminTablesTab.tsx": 772,
  "apps/api/src/modules/staff/staff.service.ts": 620,
  "packages/shared/src/staff.ts": 550,
  "packages/shared/src/admin.ts": 536,
  "apps/api/src/modules/guest/guest.service.ts": 509,
};

/**
 * Temporary ratchet allowlist for existing cross-module auth reuse.
 * TODO: Extract shared auth guard & StaffAppError to apps/api/src/lib/auth.ts and clear this map.
 */
const LEGACY_CROSS_MODULE_ALLOWLIST = new Set([
  "apps/api/src/modules/admin/admin.routes.ts -> apps/api/src/modules/staff/staff.auth.js",
  "apps/api/src/modules/admin/admin.routes.ts -> apps/api/src/modules/staff/staff.service.js",
]);

const IMPORT_REGEX =
  /(?:^|\n)\s*(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']|(?:^|\W)import\(\s*["']([^"']+)["']\s*\)/g;

function walkSourceFiles(dir) {
  if (!fs.existsSync(dir)) {
    return [];
  }
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "dist") {
        continue;
      }
      files.push(...walkSourceFiles(full));
    } else if (SOURCE_EXTENSIONS.has(path.extname(entry.name))) {
      files.push(full);
    }
  }
  return files;
}

function extractImports(content) {
  const results = [];
  for (const match of content.matchAll(IMPORT_REGEX)) {
    const spec = match[1] ?? match[2];
    if (spec) {
      results.push(spec);
    }
  }
  return results;
}

function resolveImportTarget(relFilePath, spec) {
  if (spec.startsWith(".")) {
    return path.posix.normalize(path.posix.join(path.posix.dirname(relFilePath), spec));
  }
  return spec;
}

function checkSharedLayer(normalized, imports) {
  if (!normalized.startsWith("packages/shared/src/")) {
    return [];
  }
  const violations = [];
  for (const { raw, resolved } of imports) {
    const isForbidden =
      /^(apps\/api|apps\/web)(\/|$)/.test(resolved) ||
      /(^|\/)(apps\/api|apps\/web)\b/.test(raw) ||
      /^(fastify|drizzle-orm|pg|react|react-dom)(\/|$)/.test(raw);
    if (isForbidden) {
      violations.push({
        file: normalized,
        rule: "ARCH-01",
        message: `packages/shared không được import "${raw}" (tầng đáy phải độc lập với app/framework/DB).`,
      });
    }
  }
  return violations;
}

function checkWebLayer(normalized, imports) {
  if (!normalized.startsWith("apps/web/src/")) {
    return [];
  }
  const violations = [];
  for (const { raw, resolved } of imports) {
    const isForbidden =
      /^apps\/api(\/|$)/.test(resolved) ||
      /(^|\/)apps\/api\b/.test(raw) ||
      /^(fastify|drizzle-orm|pg)(\/|$)/.test(raw) ||
      raw === "@ordering-at-table/api";
    if (isForbidden) {
      violations.push({
        file: normalized,
        rule: "ARCH-02",
        message: `apps/web không được import backend/DB "${raw}" (chỉ giao tiếp qua HTTP và @ordering-at-table/shared).`,
      });
    }
  }
  return violations;
}

function checkApiRouteLayer(normalized, imports) {
  if (!/^apps\/api\/src\/modules\/[^/]+\/[^/]+\.routes\.ts$/.test(normalized)) {
    return [];
  }
  const violations = [];
  for (const { raw, resolved } of imports) {
    const isForbidden =
      /^(drizzle-orm|pg)(\/|$)/.test(raw) ||
      /(^|\/)db\/(schema|client)(\.js)?$/.test(resolved) ||
      /\.repository(\.js)?$/.test(resolved);
    if (isForbidden) {
      violations.push({
        file: normalized,
        rule: "ARCH-03",
        message: `Route handler không được import trực tiếp "${raw}" — phải đi qua *.service.ts.`,
      });
    }
  }
  return violations;
}

function checkApiServiceLayer(normalized, imports) {
  if (!/^apps\/api\/src\/modules\/[^/]+\/[^/]+\.service\.ts$/.test(normalized)) {
    return [];
  }
  const violations = [];
  for (const { raw, resolved } of imports) {
    const isForbidden =
      /^(fastify|drizzle-orm|pg)(\/|$)/.test(raw) ||
      /(^|\/)db\/(schema|client)(\.js)?$/.test(resolved);
    if (isForbidden) {
      violations.push({
        file: normalized,
        rule: "ARCH-04",
        message: `Service nghiệp vụ không được import trực tiếp "${raw}" — chỉ gọi qua interface Repository.`,
      });
    }
  }
  return violations;
}

function checkLayerImports(normalized, imports) {
  return [
    ...checkSharedLayer(normalized, imports),
    ...checkWebLayer(normalized, imports),
    ...checkApiRouteLayer(normalized, imports),
    ...checkApiServiceLayer(normalized, imports),
  ];
}

function checkHygieneAndMaintainability(normalized, content, imports) {
  const violations = [];

  // ARCH-05: No personal absolute paths or lint/type suppressions
  if (/(\/home\/[a-zA-Z0-9._-]+\/|\/Users\/[a-zA-Z0-9._-]+\/|C:\\Users\\)/.test(content)) {
    violations.push({
      file: normalized,
      rule: "ARCH-05",
      message: "Phát hiện đường dẫn tuyệt đối của máy cá nhân trong source code.",
    });
  }
  if (/(?:@ts-ignore|@ts-expect-error|@ts-nocheck|biome-ignore)/.test(content)) {
    violations.push({
      file: normalized,
      rule: "ARCH-05",
      message: "Cấm tắt kiểm tra TypeScript/Biome (@ts-ignore, @ts-expect-error, biome-ignore).",
    });
  }

  // ARCH-06: Production file line budget (<= 500 lines, or frozen legacy ratchet ceiling)
  const lineCount = content.split("\n").length;
  const ratchetLimit = LEGACY_FILE_LINE_RATCHET[normalized];
  const allowedLines = ratchetLimit ?? MAX_PRODUCTION_FILE_LINES;
  if (lineCount > allowedLines) {
    violations.push({
      file: normalized,
      rule: "ARCH-06",
      message: ratchetLimit
        ? `File legacy đã vượt trần Ratchet (${lineCount} > ${ratchetLimit} dòng). Bắt buộc tách sub-module/sub-component trước khi thêm code!`
        : `File production vượt ngân sách ${MAX_PRODUCTION_FILE_LINES} dòng (${lineCount} dòng). Hãy tách nhỏ theo docs/patterns.md.`,
    });
  }

  // ARCH-07: Cross-module domain isolation inside apps/api/src/modules/<domain>/
  const domainMatch = normalized.match(/^apps\/api\/src\/modules\/([^/]+)\//);
  if (domainMatch) {
    const ownDomain = domainMatch[1];
    for (const { raw, resolved } of imports) {
      const targetMatch = resolved.match(/^apps\/api\/src\/modules\/([^/]+)\//);
      if (targetMatch && targetMatch[1] !== ownDomain) {
        const edgeKey = `${normalized} -> ${resolved}`;
        if (!LEGACY_CROSS_MODULE_ALLOWLIST.has(edgeKey)) {
          violations.push({
            file: normalized,
            rule: "ARCH-07",
            message: `Domain "${ownDomain}" không được import chéo vào "${targetMatch[1]}" ("${raw}"). Hãy trích logic dùng chung ra apps/api/src/lib/ hoặc packages/shared/.`,
          });
        }
      }
    }
  }

  return violations;
}

export function checkFileContent(relPath, content) {
  const normalized = relPath.replaceAll("\\", "/");
  const isTestFile = /\.test\.[jt]sx?$/.test(normalized);
  const imports = extractImports(content).map((spec) => ({
    raw: spec,
    resolved: resolveImportTarget(normalized, spec),
  }));

  const violations = [...checkLayerImports(normalized, imports)];
  if (!isTestFile) {
    violations.push(...checkHygieneAndMaintainability(normalized, content, imports));
  }
  return violations;
}

function resolveGraphNode(resolvedSpec, fileSet) {
  if (fileSet.has(resolvedSpec)) {
    return resolvedSpec;
  }
  const stem = resolvedSpec.replace(/\.(js|jsx|mjs)$/, "");
  for (const ext of [".ts", ".tsx", ".mts", ".js", ".jsx", ".mjs"]) {
    if (fileSet.has(`${stem}${ext}`)) {
      return `${stem}${ext}`;
    }
  }
  for (const idx of ["/index.ts", "/index.tsx", "/index.js"]) {
    if (fileSet.has(`${stem}${idx}`)) {
      return `${stem}${idx}`;
    }
  }
  return null;
}

/**
 * ARCH-08: Detects circular relative imports across production source files.
 */
export function detectCircularDependencies(fileEntries) {
  const prodEntries = fileEntries.filter((e) => !/\.test\.[jt]sx?$/.test(e.rel));
  const fileSet = new Set(prodEntries.map((e) => e.rel));
  const adj = new Map();

  for (const entry of prodEntries) {
    const neighbors = [];
    for (const spec of extractImports(entry.content)) {
      if (!spec.startsWith(".")) {
        continue;
      }
      const target = resolveGraphNode(resolveImportTarget(entry.rel, spec), fileSet);
      if (target && target !== entry.rel) {
        neighbors.push(target);
      }
    }
    adj.set(entry.rel, neighbors);
  }

  const state = new Map(); // 0/undefined = unvisited, 1 = visiting, 2 = done
  const stack = [];
  const violations = [];
  const reportedKeys = new Set();

  function dfs(node) {
    state.set(node, 1);
    stack.push(node);

    for (const next of adj.get(node) ?? []) {
      const nextState = state.get(next) ?? 0;
      if (nextState === 1) {
        const cycleStart = stack.indexOf(next);
        const cycle = [...stack.slice(cycleStart), next];
        const key = [...cycle].sort().join("|");
        if (!reportedKeys.has(key)) {
          reportedKeys.add(key);
          violations.push({
            file: next,
            rule: "ARCH-08",
            message: `Phát hiện circular dependency: ${cycle.join(" -> ")}`,
          });
        }
      } else if (nextState === 0) {
        dfs(next);
      }
    }

    stack.pop();
    state.set(node, 2);
  }

  for (const node of fileSet) {
    if ((state.get(node) ?? 0) === 0) {
      dfs(node);
    }
  }

  return violations;
}

function main() {
  const allViolations = [];
  const scannedEntries = [];

  for (const root of SCAN_ROOTS) {
    const files = walkSourceFiles(path.join(repoRoot, root));
    for (const file of files) {
      const rel = path.relative(repoRoot, file).replaceAll("\\", "/");
      const content = fs.readFileSync(file, "utf8");
      scannedEntries.push({ rel, content });
      allViolations.push(...checkFileContent(rel, content));
    }
  }

  allViolations.push(...detectCircularDependencies(scannedEntries));

  if (allViolations.length > 0) {
    console.error(
      `❌ Architecture check FAILED (${allViolations.length} vi phạm trên ${scannedEntries.length} files):`,
    );
    for (const v of allViolations) {
      console.error(`  - [${v.rule}] ${v.file}: ${v.message}`);
    }
    process.exit(1);
  }

  console.log(`✅ Architecture check passed (${scannedEntries.length} files, 8 rules).`);
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main();
}
