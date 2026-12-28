/**
 * Staff Authentication & Operations Fastify Route Adapter.
 *
 * Responsibility:
 * - Registers public/semi-public auth endpoints (`POST /api/staff/auth/login`, `POST /api/staff/auth/logout`)
 *   and cookie/Bearer-protected staff endpoints (`/api/staff/auth/me`, `/api/staff/auth/change-password`,
 *   kitchen board, orders, items, service requests, availability, and billing).
 * - Sets and clears the `HttpOnly` `oat_staff_session` cookie on login, logout, and password change.
 * - Enforces Login CSRF and Logout CSRF checks via `assertCsrfOriginAllowed`.
 *
 * Flow:
 * - `/login` -> optional Origin/Referer CSRF check -> Zod -> `staffService.login` -> `Set-Cookie` + 200 JSON.
 * - `/logout` -> CSRF check if `oat_staff_session` cookie present -> Zod -> optional `allDevices` revocation
 *   -> clear `Set-Cookie` (`Max-Age=0`) + 200 `{ ok: true, allDevices }`.
 * - Protected routes -> `createStaffAuthGuard` (cookie-first + CSRF + `token_version`) -> Zod -> `staffService`.
 *
 * Key Invariants / Edge Cases:
 * - `POST /api/staff/auth/logout` lives OUTSIDE `protectedApp` so `allDevices: false` idempotently
 *   clears expired/revoked cookies without failing with `401`.
 * - `allDevices: true` explicitly invokes `requireStaffAuth` so unauthenticated callers receive `401`
 *   and can never increment `users.token_version`.
 * - `POST /api/staff/auth/change-password` runs inside `protectedApp`, uses `getAuthenticatedStaffTokenVersion`
 *   for atomic compare-and-swap, and issues a fresh `Set-Cookie` on success.
 */

import {
  type StaffLogoutResponse,
  cancelSessionBodySchema,
  checkoutSessionBodySchema,
  menuItemIdParamsSchema,
  modifierOptionIdParamsSchema,
  orderIdParamsSchema,
  orderItemIdParamsSchema,
  serviceRequestIdParamsSchema,
  staffBoardQuerySchema,
  staffChangePasswordBodySchema,
  staffLoginBodySchema,
  staffLogoutBodySchema,
  staffSessionIdParamsSchema,
  transferSessionTableBodySchema,
  updateAvailabilityBodySchema,
  updateOrderItemStatusBodySchema,
  updateOrderStatusBodySchema,
} from "@ordering-at-table/shared";
import type { FastifyInstance } from "fastify";
import {
  getStaffSessionCookie,
  serializeClearStaffSessionCookie,
  serializeStaffSessionCookie,
} from "../../lib/authCookie.js";
import {
  assertCsrfOriginAllowed,
  createStaffAuthGuard,
  getAuthenticatedStaffTokenVersion,
  getAuthenticatedStaffUser,
} from "../../lib/authGuard.js";
import { hasRequestOriginOrReferer } from "../../lib/corsPolicy.js";
import { sendRouteError } from "../../lib/httpError.js";
import type { StaffService } from "./staff.service.js";

export interface StaffRoutesOptions {
  cookieSecure: boolean;
  allowedOrigins: ReadonlySet<string>;
}

/**
 * Registers all `/api/staff/*` routes onto the Fastify instance with cookie session handling
 * and CSRF origin protection.
 */
export function registerStaffRoutes(
  app: FastifyInstance,
  staffService: StaffService,
  options: StaffRoutesOptions,
): void {
  const requireStaffAuth = createStaffAuthGuard(staffService, {
    allowedOrigins: options.allowedOrigins,
  });

  app.post("/api/staff/auth/login", async (request, reply) => {
    try {
      // Step 1: Block Login CSRF whenever a browser sends an untrusted Origin or Referer header.
      if (hasRequestOriginOrReferer(request.headers)) {
        assertCsrfOriginAllowed(request, options.allowedOrigins);
      }

      // Step 2: Validate credentials and sign a fresh HS256 JWT carrying `ver`.
      const body = staffLoginBodySchema.parse(request.body ?? {});
      const result = await staffService.login(body, request.ip);

      // Step 3: Set HttpOnly session cookie alongside JSON response (for Bearer CLI/test compatibility).
      reply.header(
        "Set-Cookie",
        serializeStaffSessionCookie(result.accessToken, { secure: options.cookieSecure }),
      );
      return reply.code(200).send(result);
    } catch (error) {
      return sendRouteError(reply, error);
    }
  });

  app.post("/api/staff/auth/logout", async (request, reply) => {
    try {
      // Step 1: Guard against Logout CSRF whenever a session cookie OR a browser Origin/Referer
      // header is present (blocks even cross-site `no-cors` / `sendBeacon` logout attempts).
      const cookieState = getStaffSessionCookie(request.headers.cookie);
      if (cookieState.kind !== "missing" || hasRequestOriginOrReferer(request.headers)) {
        assertCsrfOriginAllowed(request, options.allowedOrigins);
      }

      // Step 2: Parse optional `{ allDevices }` flag (defaults to `false`).
      const body = staffLogoutBodySchema.parse(request.body ?? {});

      // Step 3: Require valid live authentication before revoking all devices (`token_version + 1`).
      if (body.allDevices) {
        await requireStaffAuth(request, reply);
        const user = getAuthenticatedStaffUser(request);
        await staffService.logoutAllDevices(user.id);
      }

      // Step 4: Always clear the browser cookie with matching Path/HttpOnly/SameSite/Secure attributes.
      reply.header(
        "Set-Cookie",
        serializeClearStaffSessionCookie({ secure: options.cookieSecure }),
      );
      const response: StaffLogoutResponse = { ok: true, allDevices: body.allDevices };
      return reply.code(200).send(response);
    } catch (error) {
      return sendRouteError(reply, error);
    }
  });

  app.register(async (protectedApp) => {
    protectedApp.addHook("preHandler", async (request, reply) => {
      try {
        await requireStaffAuth(request, reply);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    protectedApp.get("/api/staff/auth/me", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        return reply.code(200).send({ user });
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    protectedApp.post("/api/staff/auth/change-password", async (request, reply) => {
      try {
        // Step 1: Read authenticated user and verified tokenVersion from the auth guard.
        const user = getAuthenticatedStaffUser(request);
        const expectedTokenVersion = getAuthenticatedStaffTokenVersion(request);
        const body = staffChangePasswordBodySchema.parse(request.body ?? {});

        // Step 2: Rotate password & token_version atomically and issue a new JWT.
        const result = await staffService.changePassword(
          user,
          expectedTokenVersion,
          body,
          request.ip,
        );

        // Step 3: Replace the current browser's HttpOnly session cookie with the newly minted JWT.
        reply.header(
          "Set-Cookie",
          serializeStaffSessionCookie(result.accessToken, { secure: options.cookieSecure }),
        );
        return reply.code(200).send(result);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    protectedApp.get("/api/staff/board", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const query = staffBoardQuerySchema.parse(request.query ?? {});
        const result = await staffService.getBoard(user.storeId, query.includeHistory);
        return reply.code(200).send(result);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    protectedApp.patch("/api/staff/orders/:orderId/status", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const params = orderIdParamsSchema.parse(request.params);
        const body = updateOrderStatusBodySchema.parse(request.body ?? {});
        const result = await staffService.updateOrderStatus(user, params.orderId, body);
        return reply.code(200).send(result);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    protectedApp.patch("/api/staff/order-items/:itemId/status", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const params = orderItemIdParamsSchema.parse(request.params);
        const body = updateOrderItemStatusBodySchema.parse(request.body ?? {});
        const result = await staffService.updateOrderItemStatus(user, params.itemId, body);
        return reply.code(200).send(result);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    protectedApp.patch("/api/staff/service-requests/:requestId/resolve", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const params = serviceRequestIdParamsSchema.parse(request.params);
        const result = await staffService.resolveServiceRequest(user, params.requestId);
        return reply.code(200).send(result);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    protectedApp.get("/api/staff/menu-availability", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const result = await staffService.getMenuAvailability(user.storeId);
        return reply.code(200).send(result);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    protectedApp.patch("/api/staff/menu-items/:itemId/availability", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const params = menuItemIdParamsSchema.parse(request.params);
        const body = updateAvailabilityBodySchema.parse(request.body ?? {});
        const result = await staffService.toggleMenuItemAvailability(
          user.storeId,
          params.itemId,
          body.isAvailable,
        );
        return reply.code(200).send(result);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    protectedApp.patch(
      "/api/staff/modifier-options/:optionId/availability",
      async (request, reply) => {
        try {
          const user = getAuthenticatedStaffUser(request);
          const params = modifierOptionIdParamsSchema.parse(request.params);
          const body = updateAvailabilityBodySchema.parse(request.body ?? {});
          const result = await staffService.toggleModifierOptionAvailability(
            user.storeId,
            params.optionId,
            body.isAvailable,
          );
          return reply.code(200).send(result);
        } catch (error) {
          return sendRouteError(reply, error);
        }
      },
    );

    protectedApp.get("/api/staff/sessions/:sessionId/bill", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const params = staffSessionIdParamsSchema.parse(request.params);
        const result = await staffService.getSessionBill(user.storeId, params.sessionId);
        return reply.code(200).send(result);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    protectedApp.post("/api/staff/sessions/:sessionId/checkout", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const params = staffSessionIdParamsSchema.parse(request.params);
        const body = checkoutSessionBodySchema.parse(request.body ?? {});
        const result = await staffService.checkoutSession(user, params.sessionId, body);
        return reply.code(200).send(result);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    protectedApp.post("/api/staff/sessions/:sessionId/transfer-table", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const params = staffSessionIdParamsSchema.parse(request.params);
        const body = transferSessionTableBodySchema.parse(request.body ?? {});
        const result = await staffService.transferSessionTable(user, params.sessionId, body);
        return reply.code(200).send(result);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });

    protectedApp.post("/api/staff/sessions/:sessionId/cancel", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const params = staffSessionIdParamsSchema.parse(request.params);
        const body = cancelSessionBodySchema.parse(request.body ?? {});
        const result = await staffService.cancelSession(user, params.sessionId, body);
        return reply.code(200).send(result);
      } catch (error) {
        return sendRouteError(reply, error);
      }
    });
  });
}
