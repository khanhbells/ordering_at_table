import type {
  CallStaffBody,
  CallStaffResponse,
  CreateGuestOrderBody,
  CreateGuestOrderResponse,
  GuestApiErrorCode,
  GuestApiErrorResponse,
  GuestMenuResponse,
  OpenTableSessionBody,
  OpenTableSessionResponse,
  RequestBillBody,
  RequestBillResponse,
} from "@ordering-at-table/shared";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: GuestApiErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: GuestApiErrorCode,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });

  if (!response.ok) {
    let payload: GuestApiErrorResponse | null = null;
    try {
      payload = (await response.json()) as GuestApiErrorResponse;
    } catch {
      payload = null;
    }

    const code = payload?.error?.code ?? "INTERNAL_ERROR";
    const message = payload?.error?.message ?? `Yêu cầu thất bại (HTTP ${response.status})`;
    throw new ApiClientError(response.status, code, message, payload?.error?.details);
  }

  return (await response.json()) as T;
}

export function openTableSession(
  qrToken: string,
  body: OpenTableSessionBody,
): Promise<OpenTableSessionResponse> {
  return requestJson<OpenTableSessionResponse>(
    `/api/public/tables/${encodeURIComponent(qrToken)}/session`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export function fetchGuestMenu(qrToken: string): Promise<GuestMenuResponse> {
  return requestJson<GuestMenuResponse>(`/api/public/tables/${encodeURIComponent(qrToken)}/menu`, {
    method: "GET",
  });
}

export function requestCallStaff(
  sessionId: string,
  body: CallStaffBody,
): Promise<CallStaffResponse> {
  return requestJson<CallStaffResponse>(
    `/api/public/sessions/${encodeURIComponent(sessionId)}/call-staff`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export function submitGuestOrder(
  sessionId: string,
  body: CreateGuestOrderBody,
): Promise<CreateGuestOrderResponse> {
  return requestJson<CreateGuestOrderResponse>(
    `/api/public/sessions/${encodeURIComponent(sessionId)}/orders`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export function requestGuestBill(
  sessionId: string,
  body: RequestBillBody,
): Promise<RequestBillResponse> {
  return requestJson<RequestBillResponse>(
    `/api/public/sessions/${encodeURIComponent(sessionId)}/request-bill`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}
