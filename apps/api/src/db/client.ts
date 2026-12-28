/**
 * PostgreSQL / Drizzle Database Client Factory.
 *
 * Responsibility:
 * - Instantiates a `pg.Pool` and Drizzle ORM client bound to the project schema.
 *
 * Flow:
 * - Explicit `connectionString` or `process.env.DATABASE_URL` -> fail fast in `production` if missing
 *   -> fallback to local dev credentials only outside `production`.
 *
 * Key Invariants / Edge Cases:
 * - Never falls back to hardcoded dev credentials when `NODE_ENV === "production"`.
 * - Callers (`server.ts`, `seed.ts`) are responsible for closing `pool.end()` on shutdown (`G6`).
 */

import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.js";

const DEFAULT_DATABASE_URL =
  "postgresql://oat_user:oat_dev_password@localhost:5432/ordering_at_table";

/**
 * Creates a PostgreSQL connection pool and Drizzle ORM client.
 * Throws immediately in production if no valid `postgres://` / `postgresql://` URL is supplied.
 */
export function createDatabaseClient(connectionString?: string) {
  const providedUrl = connectionString?.trim() || process.env.DATABASE_URL?.trim() || "";
  const isProduction = process.env.NODE_ENV === "production";

  if (isProduction && providedUrl.length === 0) {
    throw new Error("DATABASE_URL is required in production environment.");
  }

  const resolvedUrl = providedUrl.length > 0 ? providedUrl : DEFAULT_DATABASE_URL;
  if (
    isProduction &&
    !resolvedUrl.startsWith("postgres://") &&
    !resolvedUrl.startsWith("postgresql://")
  ) {
    throw new Error("DATABASE_URL must start with postgres:// or postgresql:// in production.");
  }

  const pool = new pg.Pool({
    connectionString: resolvedUrl,
  });

  const db = drizzle(pool, { schema });
  return { db, pool };
}

export type Database = ReturnType<typeof createDatabaseClient>["db"];
