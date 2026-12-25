import type {
  CancelSessionBody,
  CheckoutSessionBody,
  StaffApiErrorCode,
  StaffApiErrorResponse,
  StaffBoardResponse,
  StaffCancelSessionResponse,
  StaffCheckoutSessionResponse,
  StaffLoginBody,
  StaffLoginResponse,
  StaffMeResponse,
  StaffMenuAvailabilityResponse,
  StaffOrderItemMutationResponse,
  StaffOrderMutationResponse,
  StaffServiceRequestResolveResponse,
  StaffSessionBillResponse,
  StaffToggleMenuItemAvailabilityResponse,
  StaffToggleModifierOptionAvailabilityResponse,
  StaffTransferTableResponse,
  TransferSessionTableBody,
  UpdateOrderItemStatusBody,
  UpdateOrderStatusBody,
} from "@ordering-at-table/shared";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

export const STAFF_TOKEN_STORAGE_KEY = "oat_staff_token";

export class StaffApiClientError extends Error {
  readonly status: number;
  readonly code: StaffApiErrorCode;
  readonly details?: Record<string, unknown>;
  readonly retryAfterSeconds?: number;

  constructor(
    status: number,
    code: StaffApiErrorCode,
    message: string,
    details?: Record<string, unknown>,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "StaffApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function getStoredStaffToken(): string | null {
  try {
    const raw = window.localStorage.getItem(STAFF_TOKEN_STORAGE_KEY);
    return raw && raw.trim().length > 0 ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function setStoredStaffToken(token: string): void {
  try {
    window.localStorage.setItem(STAFF_TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage failures in restricted browser modes
  }
}

export function clearStoredStaffToken(): void {
  try {
    window.localStorage.removeItem(STAFF_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage failures
  }
}

async function requestStaffJson<T>(
  path: string,
  options: {
    token?: string;
    method?: string;
    body?: unknown;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  if (!response.ok) {
    let payload: StaffApiErrorResponse | null = null;
    try {
      payload = (await response.json()) as StaffApiErrorResponse;
    } catch {
      payload = null;
    }
    const retryAfterHeader = response.headers.get("retry-after");
    const parsedRetryAfter = retryAfterHeader ? Number(retryAfterHeader) : Number.NaN;
    const retryAfterSeconds = Number.isFinite(parsedRetryAfter) ? parsedRetryAfter : undefined;

    throw new StaffApiClientError(
      response.status,
      payload?.error?.code ?? "INTERNAL_ERROR",
      payload?.error?.message ?? `Yêu cầu thất bại (HTTP ${response.status})`,
      payload?.error?.details,
      retryAfterSeconds,
    );
  }

  return (await response.json()) as T;
}

export function staffLogin(body: StaffLoginBody): Promise<StaffLoginResponse> {
  return requestStaffJson<StaffLoginResponse>("/api/staff/auth/login", {
    method: "POST",
    body,
  });
}

export function fetchStaffMe(token: string): Promise<StaffMeResponse> {
  return requestStaffJson<StaffMeResponse>("/api/staff/auth/me", { token });
}

export function fetchStaffBoard(
  token: string,
  includeHistory: boolean,
): Promise<StaffBoardResponse> {
  const query = includeHistory ? "?includeHistory=true" : "?includeHistory=false";
  return requestStaffJson<StaffBoardResponse>(`/api/staff/board${query}`, { token });
}

export function updateStaffOrderStatus(
  token: string,
  orderId: string,
  body: UpdateOrderStatusBody,
): Promise<StaffOrderMutationResponse> {
  return requestStaffJson<StaffOrderMutationResponse>(
    `/api/staff/orders/${encodeURIComponent(orderId)}/status`,
    {
      token,
      method: "PATCH",
      body,
    },
  );
}

export function updateStaffOrderItemStatus(
  token: string,
  itemId: string,
  body: UpdateOrderItemStatusBody,
): Promise<StaffOrderItemMutationResponse> {
  return requestStaffJson<StaffOrderItemMutationResponse>(
    `/api/staff/order-items/${encodeURIComponent(itemId)}/status`,
    {
      token,
      method: "PATCH",
      body,
    },
  );
}

export function resolveStaffServiceRequest(
  token: string,
  requestId: string,
): Promise<StaffServiceRequestResolveResponse> {
  return requestStaffJson<StaffServiceRequestResolveResponse>(
    `/api/staff/service-requests/${encodeURIComponent(requestId)}/resolve`,
    {
      token,
      method: "PATCH",
    },
  );
}

export function fetchStaffMenuAvailability(token: string): Promise<StaffMenuAvailabilityResponse> {
  return requestStaffJson<StaffMenuAvailabilityResponse>("/api/staff/menu-availability", {
    token,
  });
}

export function toggleStaffMenuItemAvailability(
  token: string,
  itemId: string,
  isAvailable: boolean,
): Promise<StaffToggleMenuItemAvailabilityResponse> {
  return requestStaffJson<StaffToggleMenuItemAvailabilityResponse>(
    `/api/staff/menu-items/${encodeURIComponent(itemId)}/availability`,
    {
      token,
      method: "PATCH",
      body: { isAvailable },
    },
  );
}

export function toggleStaffModifierOptionAvailability(
  token: string,
  optionId: string,
  isAvailable: boolean,
): Promise<StaffToggleModifierOptionAvailabilityResponse> {
  return requestStaffJson<StaffToggleModifierOptionAvailabilityResponse>(
    `/api/staff/modifier-options/${encodeURIComponent(optionId)}/availability`,
    {
      token,
      method: "PATCH",
      body: { isAvailable },
    },
  );
}

export function fetchStaffSessionBill(
  token: string,
  sessionId: string,
): Promise<StaffSessionBillResponse> {
  return requestStaffJson<StaffSessionBillResponse>(
    `/api/staff/sessions/${encodeURIComponent(sessionId)}/bill`,
    { token },
  );
}

export function checkoutStaffSession(
  token: string,
  sessionId: string,
  body: CheckoutSessionBody,
): Promise<StaffCheckoutSessionResponse> {
  return requestStaffJson<StaffCheckoutSessionResponse>(
    `/api/staff/sessions/${encodeURIComponent(sessionId)}/checkout`,
    {
      token,
      method: "POST",
      body,
    },
  );
}

export function transferStaffSessionTable(
  token: string,
  sessionId: string,
  body: TransferSessionTableBody,
): Promise<StaffTransferTableResponse> {
  return requestStaffJson<StaffTransferTableResponse>(
    `/api/staff/sessions/${encodeURIComponent(sessionId)}/transfer-table`,
    {
      token,
      method: "POST",
      body,
    },
  );
}

export function cancelStaffSession(
  token: string,
  sessionId: string,
  body: CancelSessionBody,
): Promise<StaffCancelSessionResponse> {
  return requestStaffJson<StaffCancelSessionResponse>(
    `/api/staff/sessions/${encodeURIComponent(sessionId)}/cancel`,
    {
      token,
      method: "POST",
      body,
    },
  );
}
