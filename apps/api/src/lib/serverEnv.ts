import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

export const TEST_JWT_SECRET_FALLBACK = "test-only-jwt-secret-at-least-32-chars";

/**
 * Loads the nearest monorepo `.env` file once (if present) without overwriting
 * variables already exported in `process.env`. Skipped during `NODE_ENV=test`.
 */
export function loadLocalEnvFile(candidatePaths?: readonly string[]): string | null {
  if (!candidatePaths && process.env.NODE_ENV === "test") {
    return null;
  }

  const candidates = candidatePaths ?? [
    resolve(process.cwd(), ".env"),
    resolve(process.cwd(), "../../.env"),
    fileURLToPath(new URL("../../../.env", import.meta.url)),
    fileURLToPath(new URL("../../../../.env", import.meta.url)),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      return candidate;
    }
  }

  return null;
}

const baseEnvSchema = z.object({
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  API_HOST: z.string().min(1).default("0.0.0.0"),
  NODE_ENV: z.string().default("development"),
  JWT_SECRET: z.string().optional(),
});

export interface ParsedServerEnv {
  API_PORT: number;
  API_HOST: string;
  NODE_ENV: string;
  JWT_SECRET: string;
}

/**
 * Validates runtime environment variables and fails fast when JWT_SECRET is missing
 * or shorter than 32 characters outside NODE_ENV=test.
 */
export function parseServerEnv(rawEnv: NodeJS.ProcessEnv = process.env): ParsedServerEnv {
  const base = baseEnvSchema.parse(rawEnv);
  if (base.NODE_ENV === "test") {
    const secret =
      base.JWT_SECRET && base.JWT_SECRET.length >= 32 ? base.JWT_SECRET : TEST_JWT_SECRET_FALLBACK;
    return {
      ...base,
      JWT_SECRET: secret,
    };
  }

  const secretSchema = z
    .string({ required_error: "JWT_SECRET is required outside test environment." })
    .min(32, "JWT_SECRET must be at least 32 characters long.");

  const jwtSecret = secretSchema.parse(base.JWT_SECRET);
  return {
    ...base,
    JWT_SECRET: jwtSecret,
  };
}
