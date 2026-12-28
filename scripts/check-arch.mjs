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
 *   ARCH-09: Static AppSec hygiene (no XSS/code-exec/raw-SQL sinks or hardcoded secrets)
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
 * Counts effective source lines of code (SLOC) by excluding blank lines and
 * comment-only lines (`//`, `/* ... *\/`, `*`, `{/* ... *\/}`).
 * This ensures writing thorough English flow/intent comments is never penalized
 * by the ARCH-06 anti-God-file budget.
 */
export function countEffectiveCodeLines(content) {
  const lines = content.split("\n");
  let codeLines = 0;
  let inBlockComment = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      continue;
    }

    if (inBlockComment) {
      if (trimmed.includes("*/")) {
        inBlockComment = false;
      }
      continue;
    }

    // Single-line JS/TS or JSX comment
    if (trimmed.startsWith("//") || /^\{\/\*.*\*\/\}$/.test(trimmed)) {
      continue;
    }

    // Multi-line block or JSDoc comment start
    if (trimmed.startsWith("/*") || trimmed.startsWith("{/*")) {
      if (!trimmed.includes("*/")) {
        inBlockComment = true;
      }
      continue;
    }

    codeLines += 1;
  }

  return codeLines;
}

/**
 * Ratchet ceiling for legacy oversized files (cleared in SPEC-006; zero exceptions allowed).
 * Every production file must stay <= MAX_PRODUCTION_FILE_LINES (500).
 */
export const LEGACY_FILE_LINE_RATCHET = {};

/**
 * Legacy cross-module allowlist (cleared in SPEC-006; zero exceptions allowed).
 * Shared auth/error helpers live in apps/api/src/lib/ or packages/shared/.
 */
export const LEGACY_CROSS_MODULE_ALLOWLIST = new Set();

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

  // ARCH-06: Production file effective code budget (<= 500 SLOC, excluding blank/comment lines)
  const codeLineCount = countEffectiveCodeLines(content);
  const ratchetLimit = LEGACY_FILE_LINE_RATCHET[normalized];
  const allowedLines = ratchetLimit ?? MAX_PRODUCTION_FILE_LINES;
  if (codeLineCount > allowedLines) {
    violations.push({
      file: normalized,
      rule: "ARCH-06",
      message: ratchetLimit
        ? `File legacy đã vượt trần Ratchet (${codeLineCount} > ${ratchetLimit} SLOC). Bắt buộc tách sub-module/sub-component trước khi thêm code!`
        : `File production vượt ngân sách ${MAX_PRODUCTION_FILE_LINES} dòng code thực (${codeLineCount} SLOC, không tính comment). Hãy tách nhỏ theo docs/patterns.md.`,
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

const SECURITY_SINK_PATTERNS = [
  {
    pattern: /\bdangerouslySetInnerHTML\b/,
    message:
      "Cấm dùng dangerouslySetInnerHTML (rủi ro XSS). Dùng React JSX/SVG hoặc toDataURL an toàn.",
  },
  {
    pattern: /\.(?:innerHTML|outerHTML)\s*=/,
    message: "Cấm gán trực tiếp .innerHTML/.outerHTML (rủi ro XSS).",
  },
  {
    pattern: /\bdocument\.write\s*\(/,
    message: "Cấm dùng document.write() (rủi ro XSS).",
  },
  {
    pattern: /(?:^|[^.\w$])eval\s*\(/,
    message: "Cấm dùng eval() trong production code (rủi ro code injection).",
  },
  {
    pattern: /\bnew\s+Function\s*\(/,
    message: "Cấm dùng new Function() trong production code (rủi ro code injection).",
  },
  {
    pattern: /\bsql\.raw\s*\(/,
    message:
      "Cấm dùng sql.raw() (rủi ro SQL injection). Luôn dùng parameterized query của Drizzle.",
  },
];

const HARDCODED_SECRET_PATTERNS = [
  {
    pattern: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/,
    message: "Phát hiện Private Key hardcode trong source code!",
  },
  {
    pattern: /\bAKIA[0-9A-Z]{16}\b/,
    message: "Phát hiện AWS Access Key ID hardcode trong source code!",
  },
  {
    pattern: /\bghp_[A-Za-z0-9]{36}\b/,
    message: "Phát hiện GitHub Personal Access Token hardcode trong source code!",
  },
];

/**
 * Removes JS/TS comment lines before matching code sinks so explanatory comments
 * mentioning forbidden APIs never cause false positives.
 */
function stripCommentOnlyLines(content) {
  return content
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      return (
        !trimmed.startsWith("//") &&
        !trimmed.startsWith("*") &&
        !trimmed.startsWith("/*") &&
        !trimmed.startsWith("{/*")
      );
    })
    .join("\n");
}

/**
 * ARCH-09: Static AppSec hygiene guard blocking dangerous XSS/exec/SQL sinks and hardcoded secrets.
 */
function checkStaticSecurityHygiene(normalized, content) {
  const violations = [];
  const codeWithoutComments = stripCommentOnlyLines(content);

  for (const rule of SECURITY_SINK_PATTERNS) {
    if (rule.pattern.test(codeWithoutComments)) {
      violations.push({ file: normalized, rule: "ARCH-09", message: rule.message });
    }
  }

  for (const rule of HARDCODED_SECRET_PATTERNS) {
    if (rule.pattern.test(content)) {
      violations.push({ file: normalized, rule: "ARCH-09", message: rule.message });
    }
  }

  const hasWildcardCors = /Access-Control-Allow-Origin["']\s*,\s*["']\*["']/.test(
    codeWithoutComments,
  );
  const hasCorsCredentials = /Access-Control-Allow-Credentials["']\s*,\s*["']true["']/.test(
    codeWithoutComments,
  );
  if (hasWildcardCors && hasCorsCredentials) {
    violations.push({
      file: normalized,
      rule: "ARCH-09",
      message:
        "Cấm kết hợp Access-Control-Allow-Origin: * với Access-Control-Allow-Credentials: true.",
    });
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
    violations.push(...checkStaticSecurityHygiene(normalized, content));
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

  console.log(`✅ Architecture check passed (${scannedEntries.length} files, 9 rules).`);
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main();
}
