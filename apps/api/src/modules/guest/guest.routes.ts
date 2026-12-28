/**
 * Public Guest HTTP Route Adapter (`/api/public/*`).
 *
 * Responsibility:
 * - Binds all 5 public guest endpoints to Fastify, attaching bounded anti-abuse rate limit
 *   `preHandler` hooks before Zod payload validation and database access.
 *
 * Flow:
 * - HTTP Request -> `preHandler` (`PublicGuestRateLimiter`) -> Zod param/body parse
 *   -> `GuestService` -> JSON response or `sendRouteError`.
 *
 * Key Invariants / Edge Cases:
 * - Rate limiting executes before Zod parsing and DB queries so invalid/flooded requests
 *   cannot exhaust database connections or CPU.
 * - Each write endpoint (`orders`, `call-staff`, `request-bill`) uses an independent bucket.
 */

import {
  callStaffBodySchema,
  createGuestOrderBodySchema,
  openTableSessionBodySchema,
  qrTokenParamsSchema,
  requestBillBodySchema,
  sessionIdParamsSchema,
} from "@ordering-at-table/shared";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { sendRouteError } from "../../lib/httpError.js";
import type { PublicGuestRateLimiter } from "../../lib/rateLimiter.js";
import { createPublicRateLimitPreHandler } from "../../lib/securityPlugins.js";
import type { GuestService } from "./guest.service.js";

function extractRouteParam(params: unknown, key: string): string {
  if (typeof params !== "object" || params === null) {
    return "";
  }
  const value = (params as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

function buildRouteOptions(
  preHandler: preHandlerHookHandler | undefined,
): { preHandler: preHandlerHookHandler } | Record<string, never> {
  return preHandler ? { preHandler } : {};
}

/**
 * Registers all `/api/public/*` routes with optional `PublicGuestRateLimiter` protection.
 */
export function registerGuestRoutes(
  app: FastifyInstance,
  guestService: GuestService,
  rateLimiter?: PublicGuestRateLimiter,
): void {
  const openSessionLimit = rateLimiter
    ? createPublicRateLimitPreHandler((request) => rateLimiter.checkOpenSession(request.ip))
    : undefined;
  const menuLimit = rateLimiter
    ? createPublicRateLimitPreHandler((request) =>
        rateLimiter.checkGetMenu(request.ip, extractRouteParam(request.params, "qrToken")),
      )
    : undefined;
  const callStaffLimit = rateLimiter
    ? createPublicRateLimitPreHandler((request) =>
        rateLimiter.checkCallStaff(request.ip, extractRouteParam(request.params, "sessionId")),
      )
    : undefined;
  const requestBillLimit = rateLimiter
    ? createPublicRateLimitPreHandler((request) =>
        rateLimiter.checkRequestBill(request.ip, extractRouteParam(request.params, "sessionId")),
      )
    : undefined;
  const submitOrderLimit = rateLimiter
    ? createPublicRateLimitPreHandler((request) =>
        rateLimiter.checkSubmitOrder(request.ip, extractRouteParam(request.params, "sessionId")),
      )
    : undefined;

  app.post(
    "/api/public/tables/:qrToken/session",
    buildRouteOptions(openSessionLimit),
    async (request, reply) => {
      try {
        const params = qrTokenParamsSchema.parse(request.params);
        const body = openTableSessionBodySchema.parse(request.body ?? {});
        const result = await guestService.openTableSession(params.qrToken, body);
        return reply.code(result.created ? 201 : 200).send(result);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    },
  );

  app.get(
    "/api/public/tables/:qrToken/menu",
    buildRouteOptions(menuLimit),
    async (request, reply) => {
      try {
        const params = qrTokenParamsSchema.parse(request.params);
        const result = await guestService.getGuestMenu(params.qrToken);
        return reply.code(200).send(result);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    },
  );

  app.post(
    "/api/public/sessions/:sessionId/call-staff",
    buildRouteOptions(callStaffLimit),
    async (request, reply) => {
      try {
        const params = sessionIdParamsSchema.parse(request.params);
        const body = callStaffBodySchema.parse(request.body ?? {});
        const result = await guestService.callStaff(params.sessionId, body);
        return reply.code(result.created ? 201 : 200).send(result);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    },
  );

  app.post(
    "/api/public/sessions/:sessionId/request-bill",
    buildRouteOptions(requestBillLimit),
    async (request, reply) => {
      try {
        const params = sessionIdParamsSchema.parse(request.params);
        const body = requestBillBodySchema.parse(request.body ?? {});
        const result = await guestService.requestBill(params.sessionId, body);
        return reply.code(result.created ? 201 : 200).send(result);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    },
  );

  app.post(
    "/api/public/sessions/:sessionId/orders",
    buildRouteOptions(submitOrderLimit),
    async (request, reply) => {
      try {
        const params = sessionIdParamsSchema.parse(request.params);
        const body = createGuestOrderBodySchema.parse(request.body ?? {});
        const result = await guestService.submitOrder(params.sessionId, body);
        return reply.code(201).send(result);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    },
  );
}
