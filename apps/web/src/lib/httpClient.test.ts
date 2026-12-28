import { describe, expect, it, vi } from "vitest";
import { type HttpClientErrorContext, requestJsonCore } from "./httpClient.js";

class TestApiError extends Error {
  readonly context: HttpClientErrorContext<"NOT_FOUND" | "TOO_MANY_REQUESTS" | "INTERNAL_ERROR">;

  constructor(
    context: HttpClientErrorContext<"NOT_FOUND" | "TOO_MANY_REQUESTS" | "INTERNAL_ERROR">,
  ) {
    super(context.message);
    this.name = "TestApiError";
    this.context = context;
  }
}

describe("httpClient.requestJsonCore (AC-9)", () => {
  it("sends GET without Content-Type and forwards credentials: 'include' for cookie auth", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const data = await requestJsonCore<{ ok: boolean }, "INTERNAL_ERROR">("/api/staff/board", {
      baseUrl: "https://api.example.com/",
      credentials: "include",
      defaultErrorCode: "INTERNAL_ERROR",
      createError: (ctx) => new TestApiError(ctx),
      fetchImpl: fetchMock,
    });

    expect(data).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith("https://api.example.com/api/staff/board", {
      method: "GET",
      headers: {},
      credentials: "include",
    });
  });

  it("serializes JSON body and sets Content-Type automatically without credentials when omitted", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ created: true }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const data = await requestJsonCore<{ created: boolean }, "INTERNAL_ERROR">("/api/public/test", {
      method: "POST",
      body: { quantity: 2 },
      defaultErrorCode: "INTERNAL_ERROR",
      createError: (ctx) => new TestApiError(ctx),
      fetchImpl: fetchMock,
    });

    expect(data).toEqual({ created: true });
    expect(fetchMock).toHaveBeenCalledWith("/api/public/test", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ quantity: 2 }),
    });
  });

  it("parses JSON error payload and Retry-After header", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "TOO_MANY_REQUESTS",
            message: "Quá nhiều lần thử.",
            details: { limit: 5 },
          },
        }),
        {
          status: 429,
          headers: {
            "Content-Type": "application/json",
            "Retry-After": "60",
          },
        },
      ),
    );

    await expect(
      requestJsonCore("/api/staff/auth/login", {
        method: "POST",
        credentials: "include",
        body: { email: "a@b.c", password: "x" },
        defaultErrorCode: "INTERNAL_ERROR",
        createError: (ctx) => new TestApiError(ctx),
        fetchImpl: fetchMock,
      }),
    ).rejects.toMatchObject({
      name: "TestApiError",
      context: {
        status: 429,
        code: "TOO_MANY_REQUESTS",
        message: "Quá nhiều lần thử.",
        details: { limit: 5 },
        retryAfterSeconds: 60,
      },
    });
  });

  it("falls back safely when error body is non-JSON and ignores invalid Retry-After", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("Bad Gateway", {
        status: 502,
        headers: {
          "Retry-After": "not-a-number",
        },
      }),
    );

    await expect(
      requestJsonCore("/api/admin/menu", {
        credentials: "include",
        defaultErrorCode: "INTERNAL_ERROR",
        fallbackMessage: (status) => `Yêu cầu quản trị thất bại (HTTP ${status})`,
        createError: (ctx) => new TestApiError(ctx),
        fetchImpl: fetchMock,
      }),
    ).rejects.toMatchObject({
      name: "TestApiError",
      context: {
        status: 502,
        code: "INTERNAL_ERROR",
        message: "Yêu cầu quản trị thất bại (HTTP 502)",
        details: undefined,
        retryAfterSeconds: undefined,
      },
    });
  });
});
