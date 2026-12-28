import type { FastifyReply } from "fastify";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { HttpAppError, sendRouteError } from "./httpError.js";

class CustomDomainError extends HttpAppError<"RATE_LIMITED" | "NOT_FOUND"> {}

function createReplyStub() {
  const headers = new Map<string, string>();
  let statusCode: number | null = null;
  let sentPayload: unknown = null;

  const reply = {
    header(name: string, value: string) {
      headers.set(name, value);
      return this;
    },
    code(code: number) {
      statusCode = code;
      return this;
    },
    send(payload: unknown) {
      sentPayload = payload;
      return this;
    },
  };

  return {
    reply: reply as unknown as FastifyReply,
    getStatus: () => statusCode,
    getPayload: () => sentPayload,
    getHeader: (name: string) => headers.get(name),
  };
}

describe("httpError", () => {
  it("maps ZodError to 400 VALIDATION_ERROR with issues", () => {
    const stub = createReplyStub();
    const schema = z.object({ quantity: z.number().int().positive() });
    const parsed = schema.safeParse({ quantity: 0 });
    expect(parsed.success).toBe(false);
    if (parsed.success) {
      return;
    }

    sendRouteError(stub.reply, parsed.error);

    expect(stub.getStatus()).toBe(400);
    expect(stub.getPayload()).toEqual({
      error: {
        code: "VALIDATION_ERROR",
        message: "Dữ liệu đầu vào không hợp lệ.",
        details: { issues: parsed.error.issues },
      },
    });
  });

  it("maps HttpAppError subclasses with Retry-After header and optional details", () => {
    const stub = createReplyStub();
    const err = new CustomDomainError(429, "RATE_LIMITED", "Thử lại sau.", {
      details: { attempts: 5 },
      retryAfterSeconds: 45,
    });

    expect(err.name).toBe("CustomDomainError");
    sendRouteError(stub.reply, err);

    expect(stub.getStatus()).toBe(429);
    expect(stub.getHeader("Retry-After")).toBe("45");
    expect(stub.getPayload()).toEqual({
      error: {
        code: "RATE_LIMITED",
        message: "Thử lại sau.",
        details: { attempts: 5 },
      },
    });
  });

  it("omits details when undefined and supports mapErrorCode", () => {
    const stub = createReplyStub();
    const err = new HttpAppError(401, "ACCOUNT_DISABLED", "Tài khoản bị khóa.");

    sendRouteError(stub.reply, err, {
      mapErrorCode: (code) => (code === "AUTH_REQUIRED" ? "AUTH_REQUIRED" : "INTERNAL_ERROR"),
    });

    expect(stub.getStatus()).toBe(401);
    expect(stub.getHeader("Retry-After")).toBeUndefined();
    expect(stub.getPayload()).toEqual({
      error: {
        code: "INTERNAL_ERROR",
        message: "Tài khoản bị khóa.",
      },
    });
  });

  it("re-throws unexpected non-domain errors", () => {
    const stub = createReplyStub();
    const boom = new Error("DB connection lost");

    expect(() => sendRouteError(stub.reply, boom)).toThrow(boom);
  });
});
