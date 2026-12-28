import {
  type AdminApiErrorCode,
  type AdminApiErrorResponse,
  adminAreaIdParamsSchema,
  adminCategoryIdParamsSchema,
  adminMenuItemIdParamsSchema,
  adminModifierGroupIdParamsSchema,
  adminModifierOptionIdParamsSchema,
  adminTableIdParamsSchema,
  createAreaBodySchema,
  createCategoryBodySchema,
  createMenuItemBodySchema,
  createModifierGroupBodySchema,
  createModifierOptionBodySchema,
  createTableBodySchema,
  replaceMenuItemModifierGroupsBodySchema,
  updateAreaBodySchema,
  updateCategoryBodySchema,
  updateMenuItemBodySchema,
  updateModifierGroupBodySchema,
  updateModifierOptionBodySchema,
  updateStoreSettingsBodySchema,
  updateTableBodySchema,
} from "@ordering-at-table/shared";
import type { FastifyInstance, FastifyReply } from "fastify";
import { ZodError } from "zod";
import {
  createStaffAuthGuard,
  getAuthenticatedStaffUser,
  requireRoles,
} from "../staff/staff.auth.js";
import { StaffAppError, type StaffService } from "../staff/staff.service.js";
import { AdminAppError, type AdminService } from "./admin.service.js";

function mapStaffAuthErrorCode(code: StaffAppError["code"]): AdminApiErrorCode {
  if (code === "AUTH_REQUIRED" || code === "FORBIDDEN" || code === "VALIDATION_ERROR") {
    return code;
  }
  return "INTERNAL_ERROR";
}

function handleAdminRouteError(reply: FastifyReply, error: unknown): FastifyReply {
  if (error instanceof ZodError) {
    const payload: AdminApiErrorResponse = {
      error: {
        code: "VALIDATION_ERROR",
        message: "Dữ liệu đầu vào không hợp lệ.",
        details: { issues: error.issues },
      },
    };
    return reply.code(400).send(payload);
  }

  if (error instanceof AdminAppError) {
    const payload: AdminApiErrorResponse = {
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    };
    return reply.code(error.statusCode).send(payload);
  }

  if (error instanceof StaffAppError) {
    const payload: AdminApiErrorResponse = {
      error: {
        code: mapStaffAuthErrorCode(error.code),
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    };
    return reply.code(error.statusCode).send(payload);
  }

  throw error;
}

export function registerAdminRoutes(
  app: FastifyInstance,
  adminService: AdminService,
  staffService: StaffService,
): void {
  const requireStaffAuth = createStaffAuthGuard(staffService);
  const requireAdminRole = requireRoles("ADMIN");

  app.register(async (adminApp) => {
    adminApp.addHook("preHandler", async (request, reply) => {
      try {
        await requireStaffAuth(request, reply);
        await requireAdminRole(request, reply);
      } catch (error) {
        return handleAdminRouteError(reply, error);
      }
    });

    adminApp.get("/api/admin/menu", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const result = await adminService.getMenu(user.storeId);
        return reply.code(200).send(result);
      } catch (error) {
        return handleAdminRouteError(reply, error);
      }
    });

    adminApp.post("/api/admin/categories", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const body = createCategoryBodySchema.parse(request.body ?? {});
        const result = await adminService.createCategory(user.storeId, body);
        return reply.code(201).send(result);
      } catch (error) {
        return handleAdminRouteError(reply, error);
      }
    });

    adminApp.patch("/api/admin/categories/:categoryId", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const params = adminCategoryIdParamsSchema.parse(request.params);
        const body = updateCategoryBodySchema.parse(request.body ?? {});
        const result = await adminService.updateCategory(user.storeId, params.categoryId, body);
        return reply.code(200).send(result);
      } catch (error) {
        return handleAdminRouteError(reply, error);
      }
    });

    adminApp.post("/api/admin/menu-items", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const body = createMenuItemBodySchema.parse(request.body ?? {});
        const result = await adminService.createMenuItem(user.storeId, body);
        return reply.code(201).send(result);
      } catch (error) {
        return handleAdminRouteError(reply, error);
      }
    });

    adminApp.patch("/api/admin/menu-items/:itemId", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const params = adminMenuItemIdParamsSchema.parse(request.params);
        const body = updateMenuItemBodySchema.parse(request.body ?? {});
        const result = await adminService.updateMenuItem(user.storeId, params.itemId, body);
        return reply.code(200).send(result);
      } catch (error) {
        return handleAdminRouteError(reply, error);
      }
    });

    adminApp.put("/api/admin/menu-items/:itemId/modifier-groups", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const params = adminMenuItemIdParamsSchema.parse(request.params);
        const body = replaceMenuItemModifierGroupsBodySchema.parse(request.body ?? {});
        const result = await adminService.replaceMenuItemModifierGroups(
          user.storeId,
          params.itemId,
          body,
        );
        return reply.code(200).send(result);
      } catch (error) {
        return handleAdminRouteError(reply, error);
      }
    });

    adminApp.post("/api/admin/modifier-groups", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const body = createModifierGroupBodySchema.parse(request.body ?? {});
        const result = await adminService.createModifierGroup(user.storeId, body);
        return reply.code(201).send(result);
      } catch (error) {
        return handleAdminRouteError(reply, error);
      }
    });

    adminApp.patch("/api/admin/modifier-groups/:groupId", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const params = adminModifierGroupIdParamsSchema.parse(request.params);
        const body = updateModifierGroupBodySchema.parse(request.body ?? {});
        const result = await adminService.updateModifierGroup(user.storeId, params.groupId, body);
        return reply.code(200).send(result);
      } catch (error) {
        return handleAdminRouteError(reply, error);
      }
    });

    adminApp.delete("/api/admin/modifier-groups/:groupId", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const params = adminModifierGroupIdParamsSchema.parse(request.params);
        const result = await adminService.deleteModifierGroup(user.storeId, params.groupId);
        return reply.code(200).send(result);
      } catch (error) {
        return handleAdminRouteError(reply, error);
      }
    });

    adminApp.post("/api/admin/modifier-options", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const body = createModifierOptionBodySchema.parse(request.body ?? {});
        const result = await adminService.createModifierOption(user.storeId, body);
        return reply.code(201).send(result);
      } catch (error) {
        return handleAdminRouteError(reply, error);
      }
    });

    adminApp.patch("/api/admin/modifier-options/:optionId", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const params = adminModifierOptionIdParamsSchema.parse(request.params);
        const body = updateModifierOptionBodySchema.parse(request.body ?? {});
        const result = await adminService.updateModifierOption(user.storeId, params.optionId, body);
        return reply.code(200).send(result);
      } catch (error) {
        return handleAdminRouteError(reply, error);
      }
    });

    adminApp.delete("/api/admin/modifier-options/:optionId", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const params = adminModifierOptionIdParamsSchema.parse(request.params);
        const result = await adminService.deleteModifierOption(user.storeId, params.optionId);
        return reply.code(200).send(result);
      } catch (error) {
        return handleAdminRouteError(reply, error);
      }
    });

    adminApp.get("/api/admin/tables", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const result = await adminService.getTables(user.storeId);
        return reply.code(200).send(result);
      } catch (error) {
        return handleAdminRouteError(reply, error);
      }
    });

    adminApp.post("/api/admin/areas", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const body = createAreaBodySchema.parse(request.body ?? {});
        const result = await adminService.createArea(user.storeId, body);
        return reply.code(201).send(result);
      } catch (error) {
        return handleAdminRouteError(reply, error);
      }
    });

    adminApp.patch("/api/admin/areas/:areaId", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const params = adminAreaIdParamsSchema.parse(request.params);
        const body = updateAreaBodySchema.parse(request.body ?? {});
        const result = await adminService.updateArea(user.storeId, params.areaId, body);
        return reply.code(200).send(result);
      } catch (error) {
        return handleAdminRouteError(reply, error);
      }
    });

    adminApp.post("/api/admin/tables", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const body = createTableBodySchema.parse(request.body ?? {});
        const result = await adminService.createTable(user.storeId, body);
        return reply.code(201).send(result);
      } catch (error) {
        return handleAdminRouteError(reply, error);
      }
    });

    adminApp.patch("/api/admin/tables/:tableId", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const params = adminTableIdParamsSchema.parse(request.params);
        const body = updateTableBodySchema.parse(request.body ?? {});
        const result = await adminService.updateTable(user.storeId, params.tableId, body);
        return reply.code(200).send(result);
      } catch (error) {
        return handleAdminRouteError(reply, error);
      }
    });

    adminApp.post("/api/admin/tables/:tableId/rotate-qr", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const params = adminTableIdParamsSchema.parse(request.params);
        const result = await adminService.rotateTableQr(user.storeId, params.tableId);
        return reply.code(200).send(result);
      } catch (error) {
        return handleAdminRouteError(reply, error);
      }
    });

    adminApp.get("/api/admin/store-settings", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const result = await adminService.getStoreSettings(user.storeId);
        return reply.code(200).send(result);
      } catch (error) {
        return handleAdminRouteError(reply, error);
      }
    });

    adminApp.patch("/api/admin/store-settings", async (request, reply) => {
      try {
        const user = getAuthenticatedStaffUser(request);
        const body = updateStoreSettingsBodySchema.parse(request.body ?? {});
        const result = await adminService.updateStoreSettings(user.storeId, body);
        return reply.code(200).send(result);
      } catch (error) {
        return handleAdminRouteError(reply, error);
      }
    });
  });
}
