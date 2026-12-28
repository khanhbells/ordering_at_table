/**
 * Staff API Browser Client (`HttpOnly` Cookie Session).
 *
 * Responsibility:
 * - Exposes typed wrappers for all `/api/staff/*` endpoints using `credentials: "include"` so the
 *   browser sends and receives the `HttpOnly` `oat_staff_session` cookie automatically.
 * - Provides `clearLegacyStoredStaffToken()` to one-way clean up any stale pre-SPEC-009 JWT key
 *   from `localStorage` without ever reading or writing tokens in JS-accessible storage.
 *
 * Flow:
 * - `StaffLoginPage` / `useStaffBoard` / `StaffBoardPage` / `StaffChangePasswordModal`
 *   -> `staffApi.ts` -> `requestJsonCore(..., { credentials: "include" })` -> `/api/staff/*`.
 *
 * Key Invariants / Edge Cases:
 * - Zero `localStorage` token reads or writes: `clearLegacyStoredStaffToken` ONLY invokes
 *   `window.localStorage.removeItem("oat_staff_token")` inside a try/catch for restricted modes.
 * - `staffLogout` always sends a JSON body `{ allDevices }` to avoid empty JSON body errors.
 */

import type {
  CancelSessionBody,
  CheckoutSessionBody,
  StaffApiErrorCode,
  StaffBoardResponse,
  StaffCancelSessionResponse,
  StaffChangePasswordBody,
  StaffCheckoutSessionResponse,
  StaffLoginBody,
  StaffLoginResponse,
  StaffLogoutResponse,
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
import { requestJsonCore } from "./httpClient.js";

const LEGACY_STAFF_TOKEN_KEY = "oat_staff_token";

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

/**
 * Removes the legacy pre-SPEC-009 JWT entry from `localStorage` if still present on upgraded
 * browsers. Never reads or writes tokens in JS-accessible storage.
 */
export function clearLegacyStoredStaffToken(): void {
  try {
    window.localStorage.removeItem(LEGACY_STAFF_TOKEN_KEY);
  } catch {
    // Ignore storage failures in restricted browser modes
  }
}

function requestStaffJson<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
  } = {},
): Promise<T> {
  return requestJsonCore<T, StaffApiErrorCode>(path, {
    ...options,
    credentials: "include",
    defaultErrorCode: "INTERNAL_ERROR",
    createError: ({ status, code, message, details, retryAfterSeconds }) =>
      new StaffApiClientError(status, code, message, details, retryAfterSeconds),
  });
}

/**
 * Authenticates staff/admin credentials; the backend sets the `HttpOnly` session cookie.
 */
export function staffLogin(body: StaffLoginBody): Promise<StaffLoginResponse> {
  return requestStaffJson<StaffLoginResponse>("/api/staff/auth/login", {
    method: "POST",
    body,
  });
}

/**
 * Logs out the current browser (`allDevices: false`) or revokes every active session across
 * all devices by incrementing `users.token_version` (`allDevices: true`).
 */
export function staffLogout(options: { allDevices?: boolean } = {}): Promise<StaffLogoutResponse> {
  return requestStaffJson<StaffLogoutResponse>("/api/staff/auth/logout", {
    method: "POST",
    body: { allDevices: options.allDevices ?? false },
  });
}

/**
 * Changes the authenticated staff user's password, revokes all other devices atomically,
 * and replaces the current browser's `HttpOnly` session cookie.
 */
export function changeStaffPassword(body: StaffChangePasswordBody): Promise<StaffLoginResponse> {
  return requestStaffJson<StaffLoginResponse>("/api/staff/auth/change-password", {
    method: "POST",
    body,
  });
}

/**
 * Fetches the authenticated staff profile using the current `HttpOnly` session cookie.
 */
export function fetchStaffMe(): Promise<StaffMeResponse> {
  return requestStaffJson<StaffMeResponse>("/api/staff/auth/me");
}

/**
 * Loads the live kitchen & table dispatch board snapshot for the authenticated user's store.
 */
export function fetchStaffBoard(includeHistory: boolean): Promise<StaffBoardResponse> {
  const query = includeHistory ? "?includeHistory=true" : "?includeHistory=false";
  return requestStaffJson<StaffBoardResponse>(`/api/staff/board${query}`);
}

/**
 * Transitions an order round status (`CONFIRM`, `REJECT`, `START_PREPARING`, `MARK_READY`, `MARK_SERVED`, `CANCEL`).
 */
export function updateStaffOrderStatus(
  orderId: string,
  body: UpdateOrderStatusBody,
): Promise<StaffOrderMutationResponse> {
  return requestStaffJson<StaffOrderMutationResponse>(
    `/api/staff/orders/${encodeURIComponent(orderId)}/status`,
    {
      method: "PATCH",
      body,
    },
  );
}

/**
 * Transitions an individual order item status.
 */
export function updateStaffOrderItemStatus(
  itemId: string,
  body: UpdateOrderItemStatusBody,
): Promise<StaffOrderItemMutationResponse> {
  return requestStaffJson<StaffOrderItemMutationResponse>(
    `/api/staff/order-items/${encodeURIComponent(itemId)}/status`,
    {
      method: "PATCH",
      body,
    },
  );
}

/**
 * Marks a table service request (`CALL_STAFF` / `REQUEST_BILL`) as resolved.
 */
export function resolveStaffServiceRequest(
  requestId: string,
): Promise<StaffServiceRequestResolveResponse> {
  return requestStaffJson<StaffServiceRequestResolveResponse>(
    `/api/staff/service-requests/${encodeURIComponent(requestId)}/resolve`,
    {
      method: "PATCH",
    },
  );
}

/**
 * Loads menu items and modifier options availability toggles for the staff board.
 */
export function fetchStaffMenuAvailability(): Promise<StaffMenuAvailabilityResponse> {
  return requestStaffJson<StaffMenuAvailabilityResponse>("/api/staff/menu-availability");
}

/**
 * Toggles availability (in-stock / sold-out) of a menu item.
 */
export function toggleStaffMenuItemAvailability(
  itemId: string,
  isAvailable: boolean,
): Promise<StaffToggleMenuItemAvailabilityResponse> {
  return requestStaffJson<StaffToggleMenuItemAvailabilityResponse>(
    `/api/staff/menu-items/${encodeURIComponent(itemId)}/availability`,
    {
      method: "PATCH",
      body: { isAvailable },
    },
  );
}

/**
 * Toggles availability (in-stock / sold-out) of a modifier option.
 */
export function toggleStaffModifierOptionAvailability(
  optionId: string,
  isAvailable: boolean,
): Promise<StaffToggleModifierOptionAvailabilityResponse> {
  return requestStaffJson<StaffToggleModifierOptionAvailabilityResponse>(
    `/api/staff/modifier-options/${encodeURIComponent(optionId)}/availability`,
    {
      method: "PATCH",
      body: { isAvailable },
    },
  );
}

/**
 * Loads bill summary, tax breakdown, and VietQR details for an active table session.
 */
export function fetchStaffSessionBill(sessionId: string): Promise<StaffSessionBillResponse> {
  return requestStaffJson<StaffSessionBillResponse>(
    `/api/staff/sessions/${encodeURIComponent(sessionId)}/bill`,
  );
}

/**
 * Completes checkout payment and closes the table session.
 */
export function checkoutStaffSession(
  sessionId: string,
  body: CheckoutSessionBody,
): Promise<StaffCheckoutSessionResponse> {
  return requestStaffJson<StaffCheckoutSessionResponse>(
    `/api/staff/sessions/${encodeURIComponent(sessionId)}/checkout`,
    {
      method: "POST",
      body,
    },
  );
}

/**
 * Transfers an active table session to another unoccupied active table.
 */
export function transferStaffSessionTable(
  sessionId: string,
  body: TransferSessionTableBody,
): Promise<StaffTransferTableResponse> {
  return requestStaffJson<StaffTransferTableResponse>(
    `/api/staff/sessions/${encodeURIComponent(sessionId)}/transfer-table`,
    {
      method: "POST",
      body,
    },
  );
}

/**
 * Cancels an unserved active table session with a mandatory reason.
 */
export function cancelStaffSession(
  sessionId: string,
  body: CancelSessionBody,
): Promise<StaffCancelSessionResponse> {
  return requestStaffJson<StaffCancelSessionResponse>(
    `/api/staff/sessions/${encodeURIComponent(sessionId)}/cancel`,
    {
      method: "POST",
      body,
    },
  );
}
