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
  token?: string;
  body?: unknown;
  headers?: Record<string, string>;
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

export async function requestJsonCore<T, TCode extends string = string>(
  path: string,
  options: RequestJsonCoreOptions<TCode>,
): Promise<T> {
  const headers: Record<string, string> = {
    ...options.headers,
  };
  if (options.body !== undefined && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const baseUrl = (options.baseUrl ?? DEFAULT_API_BASE_URL).replace(/\/$/, "");
  const fetchFn = options.fetchImpl ?? fetch;

  const response = await fetchFn(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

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
