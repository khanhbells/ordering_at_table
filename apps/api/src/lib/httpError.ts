import type { FastifyReply } from "fastify";
import { ZodError } from "zod";

export interface HttpAppErrorOptions {
  details?: Record<string, unknown>;
  retryAfterSeconds?: number;
}

export class HttpAppError<Code extends string = string> extends Error {
  readonly statusCode: number;
  readonly code: Code;
  readonly details?: Record<string, unknown>;
  readonly retryAfterSeconds?: number;

  constructor(statusCode: number, code: Code, message: string, options?: HttpAppErrorOptions) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = options?.details;
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }
}

export interface ApiErrorPayload<Code extends string = string> {
  error: {
    code: Code;
    message: string;
    details?: Record<string, unknown>;
  };
}

export interface SendRouteErrorOptions<Code extends string = string> {
  mapErrorCode?: (code: string, error: HttpAppError) => Code;
  validationMessage?: string;
}

const DEFAULT_VALIDATION_MESSAGE = "Dữ liệu đầu vào không hợp lệ.";

/**
 * Maps `ZodError` (400 VALIDATION_ERROR) and `HttpAppError` subclasses (preserving
 * optional `Retry-After` header and `details`) into the standard API JSON error shape.
 * Re-throws unexpected errors to Fastify's default error handler.
 */
export function sendRouteError<Code extends string = string>(
  reply: FastifyReply,
  error: unknown,
  options?: SendRouteErrorOptions<Code>,
): FastifyReply {
  if (error instanceof ZodError) {
    const payload: ApiErrorPayload<"VALIDATION_ERROR"> = {
      error: {
        code: "VALIDATION_ERROR",
        message: options?.validationMessage ?? DEFAULT_VALIDATION_MESSAGE,
        details: { issues: error.issues },
      },
    };
    return reply.code(400).send(payload);
  }

  if (error instanceof HttpAppError) {
    if (error.retryAfterSeconds !== undefined) {
      reply.header("Retry-After", String(error.retryAfterSeconds));
    }
    const resolvedCode = options?.mapErrorCode
      ? options.mapErrorCode(error.code, error)
      : error.code;
    const payload: ApiErrorPayload = {
      error: {
        code: resolvedCode,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    };
    return reply.code(error.statusCode).send(payload);
  }

  throw error;
}
