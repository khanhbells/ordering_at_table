/**
 * Fastify Application Composition Root.
 *
 * Responsibility:
 * - Assembles Fastify with hardened runtime defaults (`trustProxy`, `bodyLimit`, Pino `redact`),
 *   CORS allowlist, security headers, global error masking, and dependency-injected domain modules.
 *
 * Flow:
 * - `buildApp(options)` -> Fastify instance + security plugins -> `/health` -> Guest/Staff/Admin routes.
 *
 * Key Invariants / Edge Cases:
 * - Repositories and rate limiters are injected via `BuildAppOptions` so tests run fully in-memory
 *   without opening a `pg.Pool` (`G6`).
 * - Passing `publicRateLimiter: null` disables public route rate limiting for specialized tests;
 *   omitting it installs a fresh default `PublicGuestRateLimiter` per app instance.
 */

import { DEFAULT_GEOFENCE_RADIUS_M } from "@ordering-at-table/shared";
import Fastify, { type FastifyInstance } from "fastify";
import { resolveAllowedCorsOrigins } from "./lib/corsPolicy.js";
import { type LoginRateLimiter, PublicGuestRateLimiter } from "./lib/rateLimiter.js";
import {
  LOGGER_REDACT_PATHS,
  registerCorsHook,
  registerGlobalErrorHandler,
  registerSecurityHeadersHook,
} from "./lib/securityPlugins.js";
import {
  DEFAULT_BODY_LIMIT_BYTES,
  TEST_JWT_SECRET_FALLBACK,
  type TrustProxyConfig,
  parseCookieSecure,
} from "./lib/serverEnv.js";
import type { AdminRepository } from "./modules/admin/admin.repository.js";
import { registerAdminRoutes } from "./modules/admin/admin.routes.js";
import { createAdminService } from "./modules/admin/admin.service.js";
import type { GuestRepository } from "./modules/guest/guest.repository.js";
import { registerGuestRoutes } from "./modules/guest/guest.routes.js";
import { createGuestService } from "./modules/guest/guest.service.js";
import type { StaffRepository } from "./modules/staff/staff.repository.js";
import { registerStaffRoutes } from "./modules/staff/staff.routes.js";
import { createStaffService } from "./modules/staff/staff.service.js";

export interface BuildAppOptions {
  guestRepository?: GuestRepository;
  staffRepository?: StaffRepository;
  adminRepository?: AdminRepository;
  adminQrTokenGenerator?: () => string;
  jwtSecret?: string;
  corsOrigin?: string;
  cookieSecure?: boolean;
  trustProxy?: TrustProxyConfig;
  bodyLimit?: number;
  publicRateLimiter?: PublicGuestRateLimiter | null;
  loginRateLimiter?: LoginRateLimiter;
}

/**
 * Builds and configures the Fastify HTTP server instance with all security hooks and
 * requested domain route modules.
 */
export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const nodeEnv = process.env.NODE_ENV ?? "development";

  // Step 1: Resolve shared CORS allowlist and `COOKIE_SECURE` policy once (fail-fast in prod).
  const corsPolicy = resolveAllowedCorsOrigins(
    options.corsOrigin ?? process.env.CORS_ORIGIN,
    nodeEnv,
  );
  const cookieSecure =
    options.cookieSecure ?? parseCookieSecure(process.env.COOKIE_SECURE, nodeEnv);

  // Step 2: Initialize Fastify with redacted logger, peer-validated trustProxy, and bounded bodyLimit.
  const app = Fastify({
    logger:
      nodeEnv === "test"
        ? false
        : {
            redact: {
              paths: [...LOGGER_REDACT_PATHS],
              censor: "[REDACTED]",
            },
          },
    trustProxy: options.trustProxy ?? false,
    bodyLimit: options.bodyLimit ?? DEFAULT_BODY_LIMIT_BYTES,
  });

  // Step 3: Install CORS allowlist, HTTP security headers (+ no-store), and safe error masking.
  registerCorsHook(app, corsPolicy);
  registerSecurityHeadersHook(app);
  registerGlobalErrorHandler(app);

  // Step 4: Register health probe and injected domain modules.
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
    const publicRateLimiter =
      options.publicRateLimiter === undefined
        ? new PublicGuestRateLimiter()
        : options.publicRateLimiter;
    registerGuestRoutes(app, guestService, publicRateLimiter ?? undefined);
  }

  let staffService: ReturnType<typeof createStaffService> | null = null;
  if (options.staffRepository) {
    const resolvedSecret =
      options.jwtSecret ??
      process.env.JWT_SECRET ??
      (nodeEnv === "test" ? TEST_JWT_SECRET_FALLBACK : undefined);

    if (!resolvedSecret || resolvedSecret.length < 32) {
      throw new Error("JWT_SECRET must be provided and at least 32 characters long.");
    }

    staffService = createStaffService(options.staffRepository, {
      jwtSecret: resolvedSecret,
      rateLimiter: options.loginRateLimiter,
    });
    registerStaffRoutes(app, staffService, {
      cookieSecure,
      allowedOrigins: corsPolicy.allowedOrigins,
    });
  }

  if (options.adminRepository) {
    if (!staffService) {
      throw new Error("staffRepository must be provided when adminRepository is enabled.");
    }
    const adminService = createAdminService(options.adminRepository, {
      generateQrToken: options.adminQrTokenGenerator,
    });
    registerAdminRoutes(app, adminService, staffService, {
      allowedOrigins: corsPolicy.allowedOrigins,
    });
  }

  return app;
}
