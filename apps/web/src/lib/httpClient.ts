/**
 * Shared Browser HTTP JSON Client Core.
 *
 * Responsibility:
 * - Provides a single `fetch` wrapper (`requestJsonCore`) used by Guest, Staff, and Admin API
 *   clients with automatic JSON serialization, optional `credentials` (`"include"` for HttpOnly
 *   cookie auth), `Retry-After` parsing, and structured error mapping.
 *
 * Flow:
 * - Domain API client (`staffApi.ts` / `adminApi.ts` / `api.ts`) -> `requestJsonCore(path, options)`
 *   -> `fetch(baseUrl + path, init)` -> parse JSON or throw domain-specific error.
 *
 * Key Invariants / Edge Cases:
 * - Never attaches `Authorization: Bearer` tokens from browser storage (`SPEC-009` eliminates
 *   `localStorage` JWTs; authenticated browser requests rely on `credentials: "include"` + HttpOnly cookie).
 * - Guest endpoints omit `credentials` so public QR flows stay stateless and cache-friendly.
 * - Non-JSON gateway errors (`502`/`504`) fall back safely to `fallbackMessage` or HTTP status text.
 */

const DEFAULT_API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

interface HttpErrorPayload<TCode extends string = string> {
  error?: {
    code?: TCode;
    message?: string;
    details?: Record<string, unknown>;
  };
}

export interface HttpClientErrorContext<TCode extends string = string> {
  status: number;
  code: TCode;
  message: string;
  details?: Record<string, unknown>;
  retryAfterSeconds?: number;
}

export interface RequestJsonCoreOptions<TCode extends string = string> {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  credentials?: RequestCredentials;
  baseUrl?: string;
  defaultErrorCode: TCode;
  fallbackMessage?: (status: number) => string;
  createError: (context: HttpClientErrorContext<TCode>) => Error;
  fetchImpl?: typeof fetch;
}

function parseRetryAfterHeader(headers: Headers): number | undefined {
  const retryAfterHeader = headers.get("retry-after")?.trim();
  if (!retryAfterHeader) {
    return undefined;
  }
  const parsed = Number(retryAfterHeader);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Executes a JSON HTTP request, forwarding optional `credentials` (such as `"include"` for
 * HttpOnly session cookies) and normalizing error payloads + `Retry-After` headers.
 */
export async function requestJsonCore<T, TCode extends string = string>(
  path: string,
  options: RequestJsonCoreOptions<TCode>,
): Promise<T> {
  // Step 1: Assemble request headers and only attach Content-Type when sending a JSON body.
  const headers: Record<string, string> = {
    ...options.headers,
  };
  if (options.body !== undefined && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  const baseUrl = (options.baseUrl ?? DEFAULT_API_BASE_URL).replace(/\/$/, "");
  const fetchFn = options.fetchImpl ?? fetch;

  // Step 2: Execute fetch with optional credentials mode and serialized JSON body.
  const response = await fetchFn(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.credentials ? { credentials: options.credentials } : {}),
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  // Step 3: Parse structured API error JSON (or fall back safely on non-JSON gateway responses).
  if (!response.ok) {
    let payload: HttpErrorPayload<TCode> | null = null;
    try {
      payload = (await response.json()) as HttpErrorPayload<TCode>;
    } catch {
      payload = null;
    }

    const code = payload?.error?.code ?? options.defaultErrorCode;
    const defaultMessage = options.fallbackMessage
      ? options.fallbackMessage(response.status)
      : `Yêu cầu thất bại (HTTP ${response.status})`;
    const message = payload?.error?.message ?? defaultMessage;
    const retryAfterSeconds = parseRetryAfterHeader(response.headers);

    throw options.createError({
      status: response.status,
      code,
      message,
      details: payload?.error?.details,
      retryAfterSeconds,
    });
  }

  return (await response.json()) as T;
}
