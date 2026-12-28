/**
 * Fastify Security Plugins, Hooks, Logger Redaction, and Global Error Masking.
 *
 * Responsibility:
 * - Defines Pino log redaction paths (`LOGGER_REDACT_PATHS`) so secrets, tokens, passwords,
 *   and session PINs are never printed to logs.
 * - Enforces strict CORS allowlist handling (never reflecting arbitrary origins), always emits
 *   `Vary: Origin`, and exposes `Retry-After` to cross-origin browsers.
 * - Attaches baseline HTTP security headers on every response and `Cache-Control: no-store`
 *   on `/api/staff/*` and `/api/admin/*`.
 * - Registers a global Fastify `setErrorHandler` that standardizes `413 PAYLOAD_TOO_LARGE`,
 *   unsupported media type `415`, malformed JSON `400 VALIDATION_ERROR`, `HttpAppError`,
 *   and masked `500 INTERNAL_ERROR`.
 * - Provides a reusable `preHandler` adapter for `/api/public/*` rate limiting.
 *
 * Flow:
 * - `buildApp()` -> `registerCorsHook` (`onRequest`) -> route `preHandler` rate limit -> handler
 *   -> `registerGlobalErrorHandler` (on error) -> `registerSecurityHeadersHook` (`onSend`).
 *
 * Key Invariants / Edge Cases:
 * - Delegates `CORS_ORIGIN` parsing to `parseCorsOrigins` in `serverEnv.ts` (single source of truth).
 * - Query strings are stripped from `request.url` before matching `/api/staff` & `/api/admin`
 *   for `Cache-Control: no-store`.
 * - Unexpected `5xx` errors are logged with full diagnostics on the server while returning only
 *   a generic Vietnamese message to clients (zero SQL/stack trace leakage).
 */

import type { FastifyError, FastifyInstance, FastifyRequest, preHandlerHookHandler } from "fastify";
import { ZodError } from "zod";
import { type ApiErrorPayload, HttpAppError } from "./httpError.js";
import type { RateLimitCheckResult } from "./rateLimiter.js";
import { parseCorsOrigins } from "./serverEnv.js";

export const DEFAULT_DEV_CORS_ORIGIN = "http://localhost:5173,http://10.10.10.18";

export const LOGGER_REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "password",
  "*.password",
  "accessToken",
  "*.accessToken",
  "sessionPin",
  "*.sessionPin",
] as const;

export const API_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(self)",
};

export interface ResolvedCorsPolicy {
  allowWildcard: boolean;
  allowedOrigins: ReadonlySet<string>;
}

/**
 * Resolves the runtime CORS allowlist policy using the shared `parseCorsOrigins` validator.
 * Fails fast in production when `CORS_ORIGIN` is missing, wildcarded (`*`), or malformed.
 */
export function resolveAllowedCorsOrigins(
  rawCorsOrigin: string | undefined,
  nodeEnv: string,
): ResolvedCorsPolicy {
  const parsed = parseCorsOrigins(rawCorsOrigin, nodeEnv, {
    defaultDevValue: DEFAULT_DEV_CORS_ORIGIN,
  });
  if (!parsed) {
    throw new Error("CORS_ORIGIN cannot be empty.");
  }
  return {
    allowWildcard: parsed.allowWildcard,
    allowedOrigins: parsed.allowedOrigins,
  };
}

/**
 * Registers the `onRequest` CORS hook. Never reflects untrusted origins, always sets
 * `Vary: Origin`, exposes `Retry-After`, and short-circuits `OPTIONS` preflight with `204`.
 */
export function registerCorsHook(
  app: FastifyInstance,
  rawCorsOrigin: string | undefined,
  nodeEnv: string,
): void {
  const policy = resolveAllowedCorsOrigins(rawCorsOrigin, nodeEnv);

  app.addHook("onRequest", async (request, reply) => {
    // Always advertise Vary: Origin so shared caches never cross-serve CORS headers.
    reply.header("Vary", "Origin");

    const requestOrigin = request.headers.origin;
    if (typeof requestOrigin === "string" && requestOrigin.length > 0) {
      if (policy.allowedOrigins.has(requestOrigin)) {
        reply.header("Access-Control-Allow-Origin", requestOrigin);
        reply.header("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
        reply.header("Access-Control-Allow-Headers", "Content-Type,Authorization");
        reply.header("Access-Control-Expose-Headers", "Retry-After");
      } else if (policy.allowWildcard) {
        // Non-production wildcard mode returns literal "*" instead of reflecting arbitrary origins.
        reply.header("Access-Control-Allow-Origin", "*");
        reply.header("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
        reply.header("Access-Control-Allow-Headers", "Content-Type,Authorization");
        reply.header("Access-Control-Expose-Headers", "Retry-After");
      }
    }

    if (request.method === "OPTIONS") {
      await reply.code(204).send();
    }
  });
}

/**
 * Returns true for authenticated staff/admin API paths whose responses must never be cached.
 */
export function isSensitivePrivateApiPath(rawUrl: string): boolean {
  const pathname = rawUrl.split("?")[0] ?? "";
  return (
    pathname === "/api/staff" ||
    pathname.startsWith("/api/staff/") ||
    pathname === "/api/admin" ||
    pathname.startsWith("/api/admin/")
  );
}

/**
 * Registers the `onSend` hook applying HTTP security headers on every response and
 * `Cache-Control: no-store` on `/api/staff/*` and `/api/admin/*`.
 */
export function registerSecurityHeadersHook(app: FastifyInstance): void {
  app.addHook("onSend", async (request, reply, payload) => {
    for (const [headerName, headerValue] of Object.entries(API_SECURITY_HEADERS)) {
      reply.header(headerName, headerValue);
    }

    if (isSensitivePrivateApiPath(request.url)) {
      reply.header("Cache-Control", "no-store");
    }

    return payload;
  });
}

function isPayloadTooLargeError(error: FastifyError): boolean {
  return error.code === "FST_ERR_CTP_BODY_TOO_LARGE" || error.statusCode === 413;
}

function isUnsupportedMediaTypeError(error: FastifyError): boolean {
  return error.code === "FST_ERR_CTP_INVALID_MEDIA_TYPE" || error.statusCode === 415;
}

function isMalformedRequestBodyError(error: FastifyError): boolean {
  return (
    error.code === "FST_ERR_CTP_INVALID_JSON_BODY" ||
    error.code === "FST_ERR_CTP_EMPTY_JSON_BODY" ||
    error.statusCode === 400
  );
}

/**
 * Registers the global Fastify error handler so every error—including framework-level
 * body-limit (`413`), unsupported media type (`415`), malformed JSON (`400`), domain
 * `HttpAppError`, and unexpected `500` faults—returns the standard `ApiErrorPayload`
 * without leaking internal details.
 */
export function registerGlobalErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError | Error, request, reply) => {
    // Step 1: Preserve explicit domain errors (`HttpAppError`) and optional `Retry-After`.
    if (error instanceof HttpAppError) {
      if (error.retryAfterSeconds !== undefined) {
        reply.header("Retry-After", String(error.retryAfterSeconds));
      }
      const payload: ApiErrorPayload = {
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
        },
      };
      return reply.code(error.statusCode).send(payload);
    }

    // Step 2: Normalize uncaught Zod validation errors.
    if (error instanceof ZodError) {
      const payload: ApiErrorPayload<"VALIDATION_ERROR"> = {
        error: {
          code: "VALIDATION_ERROR",
          message: "Dữ liệu đầu vào không hợp lệ.",
          details: { issues: error.issues },
        },
      };
      return reply.code(400).send(payload);
    }

    const fastifyError = error as FastifyError;

    // Step 3: Normalize Fastify `bodyLimit` rejections to `413 PAYLOAD_TOO_LARGE`.
    if (isPayloadTooLargeError(fastifyError)) {
      const payload: ApiErrorPayload<"PAYLOAD_TOO_LARGE"> = {
        error: {
          code: "PAYLOAD_TOO_LARGE",
          message: "Dữ liệu gửi lên vượt quá kích thước cho phép.",
        },
      };
      return reply.code(413).send(payload);
    }

    // Step 4: Normalize unsupported Content-Type rejections to `415 VALIDATION_ERROR`.
    if (isUnsupportedMediaTypeError(fastifyError)) {
      const payload: ApiErrorPayload<"VALIDATION_ERROR"> = {
        error: {
          code: "VALIDATION_ERROR",
          message: "Content-Type không được hỗ trợ. Vui lòng gửi dữ liệu dạng application/json.",
        },
      };
      return reply.code(415).send(payload);
    }

    // Step 5: Normalize malformed JSON / bad request syntax errors to `400 VALIDATION_ERROR`.
    if (isMalformedRequestBodyError(fastifyError)) {
      const payload: ApiErrorPayload<"VALIDATION_ERROR"> = {
        error: {
          code: "VALIDATION_ERROR",
          message: "Dữ liệu JSON gửi lên không hợp lệ.",
        },
      };
      return reply.code(400).send(payload);
    }

    // Step 6: Log unexpected errors server-side and return a sanitized 500 response.
    request.log.error(
      { err: error, method: request.method, url: request.url },
      "Unhandled API error",
    );
    const payload: ApiErrorPayload<"INTERNAL_ERROR"> = {
      error: {
        code: "INTERNAL_ERROR",
        message: "Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.",
      },
    };
    return reply.code(500).send(payload);
  });
}

/**
 * Builds a Fastify `preHandler` hook that evaluates a public rate-limit check before
 * Zod parsing or database queries execute, returning `429 TOO_MANY_REQUESTS` + `Retry-After`.
 */
export function createPublicRateLimitPreHandler(
  checkRequest: (request: FastifyRequest) => RateLimitCheckResult,
): preHandlerHookHandler {
  return async (request, reply) => {
    const result = checkRequest(request);
    if (result.allowed) {
      return;
    }

    reply.header("Retry-After", String(result.retryAfterSeconds));
    const payload: ApiErrorPayload<"TOO_MANY_REQUESTS"> = {
      error: {
        code: "TOO_MANY_REQUESTS",
        message: "Bạn đang gửi yêu cầu quá nhanh. Vui lòng chờ một chút rồi thử lại.",
        details: { retryAfterSeconds: result.retryAfterSeconds },
      },
    };
    return reply.code(429).send(payload);
  };
}
