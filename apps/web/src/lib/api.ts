import type {
  CallStaffBody,
  CallStaffResponse,
  CreateGuestOrderBody,
  CreateGuestOrderResponse,
  GuestApiErrorCode,
  GuestMenuResponse,
  OpenTableSessionBody,
  OpenTableSessionResponse,
  RequestBillBody,
  RequestBillResponse,
} from "@ordering-at-table/shared";
import { requestJsonCore } from "./httpClient.js";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: GuestApiErrorCode;
  readonly details?: Record<string, unknown>;
  readonly retryAfterSeconds?: number;

  constructor(
    status: number,
    code: GuestApiErrorCode,
    message: string,
    details?: Record<string, unknown>,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function requestJson<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  return requestJsonCore<T, GuestApiErrorCode>(path, {
    method: options.method,
    body: options.body,
    defaultErrorCode: "INTERNAL_ERROR",
    createError: ({ status, code, message, details, retryAfterSeconds }) =>
      new ApiClientError(status, code, message, details, retryAfterSeconds),
  });
}

export function openTableSession(
  qrToken: string,
  body: OpenTableSessionBody,
): Promise<OpenTableSessionResponse> {
  return requestJson<OpenTableSessionResponse>(
    `/api/public/tables/${encodeURIComponent(qrToken)}/session`,
    {
      method: "POST",
      body,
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
      body,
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
      body,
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
      body,
    },
  );
}
