import { DEFAULT_GEOFENCE_RADIUS_M } from "@ordering-at-table/shared";
import Fastify, { type FastifyInstance } from "fastify";
import type { GuestRepository } from "./modules/guest/guest.repository.js";
import { registerGuestRoutes } from "./modules/guest/guest.routes.js";
import { createGuestService } from "./modules/guest/guest.service.js";

export interface BuildAppOptions {
  guestRepository?: GuestRepository;
  corsOrigin?: string;
}

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const app = Fastify({
    logger: process.env.NODE_ENV !== "test",
  });

  const rawAllowedOrigins =
    options.corsOrigin ?? process.env.CORS_ORIGIN ?? "http://localhost:5173,http://10.10.10.18";
  const allowedOrigins = rawAllowedOrigins
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  app.addHook("onRequest", async (request, reply) => {
    const requestOrigin = request.headers.origin;
    if (requestOrigin && (allowedOrigins.includes("*") || allowedOrigins.includes(requestOrigin))) {
      reply.header("Access-Control-Allow-Origin", requestOrigin);
      reply.header("Vary", "Origin");
      reply.header("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
      reply.header("Access-Control-Allow-Headers", "Content-Type,Authorization");
    }

    if (request.method === "OPTIONS") {
      await reply.code(204).send();
    }
  });

  app.get("/health", async () => {
    return {
      status: "ok",
      service: "ordering-at-table-api",
      defaultGeofenceRadiusM: DEFAULT_GEOFENCE_RADIUS_M,
      timestamp: new Date().toISOString(),
    };
  });

  if (options.guestRepository) {
    const guestService = createGuestService(options.guestRepository);
    registerGuestRoutes(app, guestService);
  }

  return app;
}
