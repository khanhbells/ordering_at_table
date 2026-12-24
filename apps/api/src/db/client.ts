import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.js";

const DEFAULT_DATABASE_URL =
  "postgresql://oat_user:oat_dev_password@localhost:5432/ordering_at_table";

export function createDatabaseClient(connectionString?: string) {
  const pool = new pg.Pool({
    connectionString: connectionString ?? process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL,
  });

  const db = drizzle(pool, { schema });
  return { db, pool };
}

export type Database = ReturnType<typeof createDatabaseClient>["db"];
