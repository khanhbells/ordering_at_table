import {
  type StaffApiErrorResponse,
  cancelSessionBodySchema,
  checkoutSessionBodySchema,
  menuItemIdParamsSchema,
  modifierOptionIdParamsSchema,
  orderIdParamsSchema,
  orderItemIdParamsSchema,
  serviceRequestIdParamsSchema,
  staffBoardQuerySchema,
  staffLoginBodySchema,
  staffSessionIdParamsSchema,
  transferSessionTableBodySchema,
  updateAvailabilityBodySchema,
  updateOrderItemStatusBodySchema,
  updateOrderStatusBodySchema,
} from "@ordering-at-table/shared";
import type { FastifyInstance, FastifyReply } from "fastify";
import { ZodError } from "zod";
import { createStaffAuthGuard, getAuthenticatedStaffUser } from "./staff.auth.js";
import { StaffAppError, type StaffService } from "./staff.service.js";

function handleStaffRouteError(reply: FastifyReply, error: unknown): FastifyReply {
  if (error instanceof ZodError) {
    const payload: StaffApiErrorResponse = {
      error: {
        code: "VALIDATION_ERROR",
        message: "Dữ liệu đầu vào không hợp lệ.",
        details: { issues: error.issues },
      },
    };
    return reply.code(400).send(payload);
  }

  if (error instanceof StaffAppError) {
    if (error.retryAfterSeconds !== undefined) {
      reply.header("Retry-After", String(error.retryAfterSeconds));
    }
    const payload: StaffApiErrorResponse = {
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    };
    return reply.code(error.statusCode).send(payload);
  }

  throw error;
}

export function registerStaffRoutes(app: FastifyInstance, staffService: StaffService): void {
  const requireStaffAuth = createStaffAuthGuard(staffService);

  app.post("/api/staff/auth/login", async (request, reply) => {
    try {
      const body = staffLoginBodySchema.parse(request.body ?? {});
      const result = await staffService.login(body, request.ip);
      return reply.code(200).send(result);
    } catch (error) {
      return handleStaffRouteError(reply, error);
    }
  });

  app.register(async (protectedApp) => {
    protectedApp.addHook("preHandler", async (request, reply) => {
      try {
        await requireStaffAuth(request, reply);
      } catch (error) {
        return handleStaffRouteError(reply, error);
      }
    });

    protectedApp.get("/api/staff/auth/me", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        return reply.code(200).send({ user });
      } catch (error) {
        return handleStaffRouteError(reply, error);
      }
    });

    protectedApp.get("/api/staff/board", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const query = staffBoardQuerySchema.parse(request.query ?? {});
        const result = await staffService.getBoard(user.storeId, query.includeHistory);
        return reply.code(200).send(result);
      } catch (error) {
        return handleStaffRouteError(reply, error);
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
        return handleStaffRouteError(reply, error);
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
        return handleStaffRouteError(reply, error);
      }
    });

    protectedApp.patch("/api/staff/service-requests/:requestId/resolve", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const params = serviceRequestIdParamsSchema.parse(request.params);
        const result = await staffService.resolveServiceRequest(user, params.requestId);
        return reply.code(200).send(result);
      } catch (error) {
        return handleStaffRouteError(reply, error);
      }
    });

    protectedApp.get("/api/staff/menu-availability", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const result = await staffService.getMenuAvailability(user.storeId);
        return reply.code(200).send(result);
      } catch (error) {
        return handleStaffRouteError(reply, error);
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
        return handleStaffRouteError(reply, error);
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
          return handleStaffRouteError(reply, error);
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
        return handleStaffRouteError(reply, error);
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
        return handleStaffRouteError(reply, error);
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
        return handleStaffRouteError(reply, error);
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
        return handleStaffRouteError(reply, error);
      }
    });
  });
}
