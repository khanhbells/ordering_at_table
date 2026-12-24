import { DEFAULT_GEOFENCE_RADIUS_M } from "@ordering-at-table/shared";
import Fastify, { type FastifyInstance } from "fastify";

export function buildApp(): FastifyInstance {
  const app = Fastify({
    logger: process.env.NODE_ENV !== "test",
  });

  app.get("/health", async () => {
    return {
      status: "ok",
      service: "ordering-at-table-api",
      defaultGeofenceRadiusM: DEFAULT_GEOFENCE_RADIUS_M,
      timestamp: new Date().toISOString(),
    };
  });

  return app;
}
