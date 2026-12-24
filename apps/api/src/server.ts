import { z } from "zod";
import { buildApp } from "./app.js";
import { createDatabaseClient } from "./db/client.js";
import { createPgGuestRepository } from "./modules/guest/guest.repository.js";

const envSchema = z.object({
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  API_HOST: z.string().min(1).default("0.0.0.0"),
});

async function start(): Promise<void> {
  const env = envSchema.parse(process.env);
  const { db, pool } = createDatabaseClient();
  const app = buildApp({
    guestRepository: createPgGuestRepository(db),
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
