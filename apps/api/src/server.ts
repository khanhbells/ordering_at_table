import { buildApp } from "./app.js";
import { createDatabaseClient } from "./db/client.js";
import { loadLocalEnvFile, parseServerEnv } from "./lib/serverEnv.js";
import { createPgAdminRepository } from "./modules/admin/admin.repository.js";
import { createPgGuestRepository } from "./modules/guest/guest.repository.js";
import { createPgStaffRepository } from "./modules/staff/staff.repository.js";

async function start(): Promise<void> {
  loadLocalEnvFile();
  const env = parseServerEnv(process.env);
  const { db, pool } = createDatabaseClient(env.DATABASE_URL);
  const app = buildApp({
    guestRepository: createPgGuestRepository(db),
    staffRepository: createPgStaffRepository(db),
    adminRepository: createPgAdminRepository(db),
    jwtSecret: env.JWT_SECRET,
    corsOrigin: env.CORS_ORIGIN,
    cookieSecure: env.COOKIE_SECURE,
    trustProxy: env.TRUST_PROXY,
    bodyLimit: env.BODY_LIMIT_BYTES,
  });

  app.addHook("onClose", async () => {
    await pool.end();
  });

  try {
    await app.listen({ port: env.API_PORT, host: env.API_HOST });
  } catch (error) {
    app.log.error(error);
    await pool.end();
    process.exit(1);
  }
}

void start();
