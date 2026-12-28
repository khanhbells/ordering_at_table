import { z } from "zod";
import { PAYMENT_REFERENCE_MAX_LENGTH } from "../billing.js";
import {
  MAX_DISCOUNT_AMOUNT_VND,
  orderItemStatusSchema,
  orderStatusSchema,
  paymentMethodSchema,
} from "../constants.js";

export const STAFF_POLL_INTERVAL_MS = 5_000;
export const CANCEL_REASON_MAX_LENGTH = 200;
export const STAFF_HISTORY_LIMIT = 50;
export const STAFF_JWT_TTL_SECONDS = 43_200;
export const STAFF_PASSWORD_MIN_LENGTH = 8;
export const STAFF_PASSWORD_MAX_LENGTH = 200;
export const STAFF_LOGIN_RATE_LIMIT_MAX_FAILURES = 5;
export const STAFF_LOGIN_IP_RATE_LIMIT_MAX_FAILURES = 20;
export const STAFF_LOGIN_RATE_LIMIT_WINDOW_MS = 60_000;

export const STAFF_ORDER_ACTIONS = [
  "CONFIRM",
  "REJECT",
  "START_PREPARING",
  "MARK_READY",
  "MARK_SERVED",
  "CANCEL",
] as const;
export type StaffOrderAction = (typeof STAFF_ORDER_ACTIONS)[number];
export const staffOrderActionSchema = z.enum(STAFF_ORDER_ACTIONS);

export const STAFF_API_ERROR_CODES = [
  "VALIDATION_ERROR",
  "AUTH_REQUIRED",
  "INVALID_CREDENTIALS",
  "ACCOUNT_DISABLED",
  "FORBIDDEN",
  "NOT_FOUND",
  "SESSION_CLOSED",
  "PENDING_ORDERS_EXIST",
  "TARGET_TABLE_OCCUPIED",
  "SESSION_ALREADY_PAID",
  "SESSION_HAS_SERVED_ITEMS",
  "ORDER_NOT_CONFIRMED",
  "INVALID_STATUS_TRANSITION",
  "STATUS_CONFLICT",
  "REQUEST_ALREADY_RESOLVED",
  "TOO_MANY_REQUESTS",
  "PAYLOAD_TOO_LARGE",
  "INTERNAL_ERROR",
] as const;
export type StaffApiErrorCode = (typeof STAFF_API_ERROR_CODES)[number];

export const staffLoginBodySchema = z.object({
  email: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .email()
    .transform((value) => value.toLowerCase()),
  password: z.string().min(1).max(STAFF_PASSWORD_MAX_LENGTH),
});
export type StaffLoginBody = z.infer<typeof staffLoginBodySchema>;

export const staffLogoutBodySchema = z.object({
  allDevices: z.boolean().default(false),
});
export type StaffLogoutBody = z.infer<typeof staffLogoutBodySchema>;

export const staffChangePasswordBodySchema = z
  .object({
    currentPassword: z.string().min(1).max(STAFF_PASSWORD_MAX_LENGTH),
    newPassword: z.string().min(STAFF_PASSWORD_MIN_LENGTH).max(STAFF_PASSWORD_MAX_LENGTH),
  })
  .superRefine((value, ctx) => {
    if (value.newPassword === value.currentPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Mật khẩu mới phải khác mật khẩu hiện tại.",
        path: ["newPassword"],
      });
    }
  });
export type StaffChangePasswordBody = z.infer<typeof staffChangePasswordBodySchema>;

export const staffBoardQuerySchema = z.object({
  includeHistory: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === "true"),
});
export type StaffBoardQuery = z.infer<typeof staffBoardQuerySchema>;

export const orderIdParamsSchema = z.object({
  orderId: z.string().uuid(),
});

export const orderItemIdParamsSchema = z.object({
  itemId: z.string().uuid(),
});

export const serviceRequestIdParamsSchema = z.object({
  requestId: z.string().uuid(),
});

export const menuItemIdParamsSchema = z.object({
  itemId: z.string().uuid(),
});

export const modifierOptionIdParamsSchema = z.object({
  optionId: z.string().uuid(),
});

export const staffSessionIdParamsSchema = z.object({
  sessionId: z.string().uuid(),
});

export const checkoutSessionBodySchema = z.object({
  method: paymentMethodSchema,
  discountAmount: z.number().int().nonnegative().max(MAX_DISCOUNT_AMOUNT_VND).default(0),
  referenceCode: z
    .string()
    .trim()
    .max(PAYMENT_REFERENCE_MAX_LENGTH)
    .nullish()
    .transform((value) => (value && value.length > 0 ? value : null)),
});
export type CheckoutSessionBody = z.infer<typeof checkoutSessionBodySchema>;

export const transferSessionTableBodySchema = z.object({
  targetTableId: z.string().uuid(),
});
export type TransferSessionTableBody = z.infer<typeof transferSessionTableBodySchema>;

export const cancelSessionBodySchema = z.object({
  cancelReason: z.string().trim().min(1).max(CANCEL_REASON_MAX_LENGTH),
});
export type CancelSessionBody = z.infer<typeof cancelSessionBodySchema>;

export const updateOrderStatusBodySchema = z
  .object({
    action: staffOrderActionSchema,
    cancelReason: z.string().trim().max(CANCEL_REASON_MAX_LENGTH).optional(),
    expectedStatus: orderStatusSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.action === "REJECT" || value.action === "CANCEL") {
      if (!value.cancelReason || value.cancelReason.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Bắt buộc nhập lý do khi từ chối hoặc hủy đơn.",
          path: ["cancelReason"],
        });
      }
    }
  });
export type UpdateOrderStatusBody = z.infer<typeof updateOrderStatusBodySchema>;

export const updateOrderItemStatusBodySchema = z
  .object({
    status: orderItemStatusSchema,
    cancelReason: z.string().trim().max(CANCEL_REASON_MAX_LENGTH).optional(),
    expectedStatus: orderItemStatusSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.status === "CANCELLED") {
      if (!value.cancelReason || value.cancelReason.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Bắt buộc nhập lý do khi hủy món.",
          path: ["cancelReason"],
        });
      }
    }
  });
export type UpdateOrderItemStatusBody = z.infer<typeof updateOrderItemStatusBodySchema>;

export const updateAvailabilityBodySchema = z.object({
  isAvailable: z.boolean(),
});
export type UpdateAvailabilityBody = z.infer<typeof updateAvailabilityBodySchema>;
