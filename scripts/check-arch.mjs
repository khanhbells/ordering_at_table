#!/usr/bin/env node
/**
 * Architecture Boundary & Hygiene Checker for ordering_at_table.
 * Enforces layering rules deterministically without extra dependencies.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mts", ".mjs"]);
const SCAN_ROOTS = ["packages/shared/src", "apps/api/src", "apps/web/src"];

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

export function checkFileContent(relPath, content) {
  const violations = [];
  const normalized = relPath.replaceAll("\\", "/");
  const isTestFile = /\.test\.[jt]sx?$/.test(normalized);
  const imports = extractImports(content).map((spec) => ({
    raw: spec,
    resolved: resolveImportTarget(normalized, spec),
  }));

  // Rule 1: packages/shared must stay bottom-layer (no app/framework/DB imports)
  if (normalized.startsWith("packages/shared/src/")) {
    for (const { raw, resolved } of imports) {
      if (
        /^(apps\/api|apps\/web)(\/|$)/.test(resolved) ||
        /(^|\/)(apps\/api|apps\/web)\b/.test(raw) ||
        /^(fastify|drizzle-orm|pg|react|react-dom)(\/|$)/.test(raw)
      ) {
        violations.push({
          file: normalized,
          rule: "ARCH-01",
          message: `packages/shared không được import "${raw}" (tầng đáy phải độc lập với app/framework/DB).`,
        });
      }
    }
  }

  // Rule 2: apps/web must never import backend modules or DB drivers
  if (normalized.startsWith("apps/web/src/")) {
    for (const { raw, resolved } of imports) {
      if (
        /^apps\/api(\/|$)/.test(resolved) ||
        /(^|\/)apps\/api\b/.test(raw) ||
        /^(fastify|drizzle-orm|pg)(\/|$)/.test(raw) ||
        raw === "@ordering-at-table/api"
      ) {
        violations.push({
          file: normalized,
          rule: "ARCH-02",
          message: `apps/web không được import backend/DB "${raw}" (chỉ giao tiếp qua HTTP và @ordering-at-table/shared).`,
        });
      }
    }
  }

  // Rule 3: API routes must not import DB schema/client/ORM or repository directly
  if (/^apps\/api\/src\/modules\/[^/]+\/[^/]+\.routes\.ts$/.test(normalized)) {
    for (const { raw, resolved } of imports) {
      if (
        /^(drizzle-orm|pg)(\/|$)/.test(raw) ||
        /(^|\/)db\/(schema|client)(\.js)?$/.test(resolved) ||
        /\.repository(\.js)?$/.test(resolved)
      ) {
        violations.push({
          file: normalized,
          rule: "ARCH-03",
          message: `Route handler không được import trực tiếp "${raw}" — phải đi qua *.service.ts.`,
        });
      }
    }
  }

  // Rule 4: API services must stay decoupled from HTTP framework and DB driver/schema
  if (/^apps\/api\/src\/modules\/[^/]+\/[^/]+\.service\.ts$/.test(normalized)) {
    for (const { raw, resolved } of imports) {
      if (
        /^(fastify|drizzle-orm|pg)(\/|$)/.test(raw) ||
        /(^|\/)db\/(schema|client)(\.js)?$/.test(resolved)
      ) {
        violations.push({
          file: normalized,
          rule: "ARCH-04",
          message: `Service nghiệp vụ không được import trực tiếp "${raw}" — chỉ gọi qua interface Repository.`,
        });
      }
    }
  }

  // Rule 5: No personal machine absolute paths or unexplained lint/type suppressions
  if (!isTestFile) {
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
  }

  return violations;
}

function main() {
  const allViolations = [];
  let checkedCount = 0;

  for (const root of SCAN_ROOTS) {
    const files = walkSourceFiles(path.join(repoRoot, root));
    for (const file of files) {
      checkedCount += 1;
      const rel = path.relative(repoRoot, file);
      const content = fs.readFileSync(file, "utf8");
      allViolations.push(...checkFileContent(rel, content));
    }
  }

  if (allViolations.length > 0) {
    console.error(
      `❌ Architecture check FAILED (${allViolations.length} vi phạm trên ${checkedCount} files):`,
    );
    for (const v of allViolations) {
      console.error(`  - [${v.rule}] ${v.file}: ${v.message}`);
    }
    process.exit(1);
  }

  console.log(`✅ Architecture check passed (${checkedCount} files, 5 rules).`);
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isDirectExecution) {
  main();
}
