import {
  callStaffBodySchema,
  createGuestOrderBodySchema,
  openTableSessionBodySchema,
  qrTokenParamsSchema,
  requestBillBodySchema,
  sessionIdParamsSchema,
} from "@ordering-at-table/shared";
import type { FastifyInstance } from "fastify";
import { sendRouteError } from "../../lib/httpError.js";
import type { GuestService } from "./guest.service.js";

export function registerGuestRoutes(app: FastifyInstance, guestService: GuestService): void {
  app.post("/api/public/tables/:qrToken/session", async (request, reply) => {
    try {
      const params = qrTokenParamsSchema.parse(request.params);
      const body = openTableSessionBodySchema.parse(request.body ?? {});
      const result = await guestService.openTableSession(params.qrToken, body);
      return reply.code(result.created ? 201 : 200).send(result);
    } catch (error) {
      return sendRouteError(reply, error);
    }
  });

  app.get("/api/public/tables/:qrToken/menu", async (request, reply) => {
    try {
      const params = qrTokenParamsSchema.parse(request.params);
      const result = await guestService.getGuestMenu(params.qrToken);
      return reply.code(200).send(result);
    } catch (error) {
      return sendRouteError(reply, error);
    }
  });

  app.post("/api/public/sessions/:sessionId/call-staff", async (request, reply) => {
    try {
      const params = sessionIdParamsSchema.parse(request.params);
      const body = callStaffBodySchema.parse(request.body ?? {});
      const result = await guestService.callStaff(params.sessionId, body);
      return reply.code(result.created ? 201 : 200).send(result);
    } catch (error) {
      return sendRouteError(reply, error);
    }
  });

  app.post("/api/public/sessions/:sessionId/request-bill", async (request, reply) => {
    try {
      const params = sessionIdParamsSchema.parse(request.params);
      const body = requestBillBodySchema.parse(request.body ?? {});
      const result = await guestService.requestBill(params.sessionId, body);
      return reply.code(result.created ? 201 : 200).send(result);
    } catch (error) {
      return sendRouteError(reply, error);
    }
  });

  app.post("/api/public/sessions/:sessionId/orders", async (request, reply) => {
    try {
      const params = sessionIdParamsSchema.parse(request.params);
      const body = createGuestOrderBodySchema.parse(request.body ?? {});
      const result = await guestService.submitOrder(params.sessionId, body);
      return reply.code(201).send(result);
    } catch (error) {
      return sendRouteError(reply, error);
    }
  });
}
