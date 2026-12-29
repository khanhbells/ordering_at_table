/**
 * Guest Domain Business Service (QR Session, Geofencing, Service Requests & Orders).
 *
 * Responsibility:
 * - Enforces backend Haversine geofencing and constant-time `session_pin` verification.
 * - Orchestrates table session opening/reuse, menu reads, call-staff/bill requests, and
 *   snapshot-backed order submission with per-session `PENDING` cap handling.
 *
 * Flow:
 * - `guest.routes.ts` -> `GuestService` (geofence + catalog validation) -> `GuestRepository` -> DTO.
 *
 * Key Invariants / Edge Cases:
 * - `sessionPin` comparison uses SHA-256 + `crypto.timingSafeEqual` (`safeEqualStrings`) so
 *   timing side channels cannot leak PIN length or contents.
 * - `TOO_MANY_PENDING_ORDERS` from the repository maps to HTTP `429` with `maxPendingOrders`.
 * - `INVALID_PRICE_OVERFLOW` from the order builder maps to HTTP `400 VALIDATION_ERROR`.
 */

import {
  type CallStaffBody,
  type CallStaffResponse,
  type CreateGuestOrderBody,
  type CreateGuestOrderResponse,
  type GuestApiErrorCode,
  type GuestGeofenceResult,
  type GuestMenuResponse,
  type GuestStoreInfo,
  type GuestTableInfo,
  type GuestTableSessionInfo,
  type OpenTableSessionBody,
  type OpenTableSessionResponse,
  type OrderStatus,
  type PaymentMethod,
  type RequestBillBody,
  type RequestBillResponse,
  calculateSessionSubtotalAmount,
  evaluateGeofence,
} from "@ordering-at-table/shared";
import { safeEqualStrings } from "../../lib/cryptoAuth.js";
import { HttpAppError } from "../../lib/httpError.js";
import { buildPreparedOrderItems, normalizeOptionalText } from "./guest.orderBuilder.js";
import type {
  GuestRepository,
  GuestSessionContext,
  GuestSessionRecord,
  StoreGeofenceConfig,
} from "./guest.repository.js";

export class GuestAppError extends HttpAppError<GuestApiErrorCode> {
  constructor(
    statusCode: number,
    code: GuestApiErrorCode,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(statusCode, code, message, details ? { details } : undefined);
  }
}

function toPublicStore(store: StoreGeofenceConfig): GuestStoreInfo {
  return {
    id: store.id,
    name: store.name,
    slug: store.slug,
    address: store.address,
    geofenceEnabled: store.geofenceEnabled,
    geofenceRadiusM: store.geofenceRadiusM,
    taxRateBps: store.taxRateBps,
    vietqr: store.vietqr,
  };
}

function toPublicTable(table: GuestTableInfo & { isActive: boolean }): GuestTableInfo {
  return {
    id: table.id,
    code: table.code,
    name: table.name,
    capacity: table.capacity,
    qrToken: table.qrToken,
  };
}

function toPublicSession(session: GuestSessionRecord): GuestTableSessionInfo {
  return {
    id: session.id,
    sessionCode: session.sessionCode,
    status: session.status,
    openedAt: session.openedAt,
  };
}

function buildRequestBillNote(
  preferredMethod: PaymentMethod | undefined,
  note: string | undefined,
): string | null {
  const methodLabel =
    preferredMethod === "BANK_TRANSFER"
      ? "Chuyển khoản VietQR"
      : preferredMethod === "CASH"
        ? "Tiền mặt"
        : null;
  const cleanNote = normalizeOptionalText(note);
  if (methodLabel && cleanNote) {
    return `${methodLabel} · ${cleanNote}`;
  }
  return methodLabel ?? cleanNote;
}

function checkGeofenceOrThrow(
  store: StoreGeofenceConfig,
  input: OpenTableSessionBody,
  existingSessionPin: string | null,
): GuestGeofenceResult {
  const storePoint =
    store.latitude !== null && store.longitude !== null
      ? { latitude: store.latitude, longitude: store.longitude }
      : null;

  const guestPoint =
    input.latitude !== undefined && input.longitude !== undefined
      ? {
          latitude: input.latitude,
          longitude: input.longitude,
          accuracyMeters: input.accuracyMeters ?? null,
        }
      : null;

  const geofence = evaluateGeofence({
    enabled: store.geofenceEnabled,
    store: storePoint,
    guest: guestPoint,
    radiusMeters: store.geofenceRadiusM,
    fallbackMode: store.geofenceFallbackMode,
  });

  if (!geofence.allowed) {
    if (geofence.locationStatus === "OUT_OF_RANGE") {
      throw new GuestAppError(
        403,
        "GEOFENCE_OUT_OF_RANGE",
        "Bạn đang ở ngoài phạm vi cho phép của quán để thao tác tại bàn.",
        {
          distanceMeters: geofence.distanceMeters,
          allowedRadiusM: store.geofenceRadiusM,
        },
      );
    }

    throw new GuestAppError(
      403,
      "GEOFENCE_GPS_REQUIRED",
      "Quán yêu cầu bật chia sẻ vị trí (GPS) để xác nhận bạn đang có mặt tại bàn.",
    );
  }

  // Compare table session PIN using constant-time SHA-256 digest equality to prevent timing leaks.
  if (
    geofence.requiresPin &&
    (!existingSessionPin || !safeEqualStrings(input.sessionPin, existingSessionPin))
  ) {
    throw new GuestAppError(
      403,
      "GEOFENCE_PIN_REQUIRED",
      "Không lấy được GPS. Vui lòng nhập mã PIN bàn do nhân viên cung cấp.",
    );
  }

  return geofence;
}

async function requireActiveSessionContext(
  repository: GuestRepository,
  sessionId: string,
): Promise<GuestSessionContext> {
  const context = await repository.findSessionContextById(sessionId);
  if (!context) {
    throw new GuestAppError(404, "SESSION_NOT_FOUND", "Không tìm thấy phiên bàn.");
  }

  if (!context.table.isActive) {
    throw new GuestAppError(404, "TABLE_NOT_FOUND", "Bàn hiện đang tạm ngưng phục vụ.");
  }

  if (context.session.status !== "OPEN" && context.session.status !== "BILL_REQUESTED") {
    throw new GuestAppError(
      409,
      "SESSION_CLOSED",
      "Phiên bàn đã kết thúc. Vui lòng quét lại mã QR tại bàn.",
    );
  }

  return context;
}

function throwSessionTransactionFailure(reason: "SESSION_NOT_FOUND" | "SESSION_CLOSED"): never {
  if (reason === "SESSION_NOT_FOUND") {
    throw new GuestAppError(404, "SESSION_NOT_FOUND", "Không tìm thấy phiên bàn.");
  }
  throw new GuestAppError(
    409,
    "SESSION_CLOSED",
    "Phiên bàn đã kết thúc. Vui lòng quét lại mã QR tại bàn.",
  );
}

function throwCreateOrderTransactionFailure(
  result: Exclude<Awaited<ReturnType<GuestRepository["createOrderInTransaction"]>>, { ok: true }>,
): never {
  if (result.reason === "ITEM_UNAVAILABLE") {
    throw new GuestAppError(
      409,
      "ITEM_UNAVAILABLE",
      "Một số món hoặc tùy chọn trong giỏ hiện đã hết hoặc ngừng phục vụ.",
    );
  }
  if (result.reason === "TOO_MANY_PENDING_ORDERS") {
    throw new GuestAppError(
      429,
      "TOO_MANY_PENDING_ORDERS",
      "Bàn hiện có quá nhiều đơn đang chờ nhân viên xác nhận. Vui lòng chờ nhân viên duyệt đơn trước khi đặt thêm.",
      { maxPendingOrders: result.maxPendingOrders },
    );
  }
  throwSessionTransactionFailure(result.reason);
}

export function createGuestService(repository: GuestRepository) {
  return {
    async openTableSession(
      qrToken: string,
      input: OpenTableSessionBody,
    ): Promise<OpenTableSessionResponse> {
      const context = await repository.findTableContextByQrToken(qrToken);
      if (!context || !context.table.isActive) {
        throw new GuestAppError(
          404,
          "TABLE_NOT_FOUND",
          "Mã QR bàn không tồn tại hoặc bàn hiện đang tạm ngưng phục vụ.",
        );
      }

      const existingSession = await repository.findActiveSessionByTableId(context.table.id);
      const geofence = checkGeofenceOrThrow(
        context.store,
        input,
        existingSession?.sessionPin ?? null,
      );

      const openResult = await repository.openOrReuseActiveSession({
        storeId: context.store.id,
        tableId: context.table.id,
        tableCode: context.table.code,
      });
      if (!openResult.ok) {
        throw new GuestAppError(
          404,
          "TABLE_NOT_FOUND",
          "Mã QR bàn không tồn tại hoặc bàn hiện đang tạm ngưng phục vụ.",
        );
      }
      const { created, session } = openResult;

      const activeCallStaffRequest = await repository.findActiveCallStaffRequest(session.id);

      return {
        created,
        store: toPublicStore(context.store),
        area: context.area,
        table: toPublicTable(context.table),
        session: toPublicSession(session),
        geofence,
        activeCallStaffRequest,
      };
    },

    async getGuestMenu(qrToken: string): Promise<GuestMenuResponse> {
      const context = await repository.findTableContextByQrToken(qrToken);
      if (!context || !context.table.isActive) {
        throw new GuestAppError(
          404,
          "TABLE_NOT_FOUND",
          "Mã QR bàn không tồn tại hoặc bàn hiện đang tạm ngưng phục vụ.",
        );
      }

      const [session, categories] = await Promise.all([
        repository.findActiveSessionByTableId(context.table.id),
        repository.getMenuByStoreId(context.store.id),
      ]);

      const [activeCallStaffRequest, activeBillRequest, orders] = session
        ? await Promise.all([
            repository.findActiveCallStaffRequest(session.id),
            repository.findActiveBillRequest(session.id),
            repository.listOrdersBySessionId(session.id),
          ])
        : [null, null, []];

      const sessionSubtotalAmount = calculateSessionSubtotalAmount(orders);

      return {
        store: toPublicStore(context.store),
        area: context.area,
        table: toPublicTable(context.table),
        session: session ? toPublicSession(session) : null,
        activeCallStaffRequest,
        activeBillRequest,
        categories,
        orders,
        sessionSubtotalAmount,
      };
    },

    async callStaff(sessionId: string, input: CallStaffBody): Promise<CallStaffResponse> {
      const context = await requireActiveSessionContext(repository, sessionId);
      const geofence = checkGeofenceOrThrow(context.store, input, context.session.sessionPin);

      const { created, request } = await repository.createOrGetOpenCallStaffRequest({
        storeId: context.store.id,
        tableSessionId: context.session.id,
        note: normalizeOptionalText(input.note),
      });

      return {
        created,
        alreadyOpen: !created,
        request,
        geofence,
      };
    },

    async requestBill(sessionId: string, input: RequestBillBody): Promise<RequestBillResponse> {
      const context = await requireActiveSessionContext(repository, sessionId);
      const geofence = checkGeofenceOrThrow(context.store, input, context.session.sessionPin);

      const txResult = await repository.requestBillInTransaction({
        storeId: context.store.id,
        tableSessionId: context.session.id,
        note: buildRequestBillNote(input.preferredMethod, input.note),
      });

      if (!txResult.ok) {
        throwSessionTransactionFailure(txResult.reason);
      }

      return {
        created: txResult.created,
        alreadyOpen: !txResult.created,
        session: toPublicSession(txResult.session),
        request: txResult.request,
        geofence,
      };
    },

    async submitOrder(
      sessionId: string,
      input: CreateGuestOrderBody,
    ): Promise<CreateGuestOrderResponse> {
      // Step 1: Validate active session context, backend geofence/PIN, and menu catalog snapshots.
      const context = await requireActiveSessionContext(repository, sessionId);
      const geofence = checkGeofenceOrThrow(context.store, input, context.session.sessionPin);

      const uniqueMenuItemIds = Array.from(new Set(input.items.map((item) => item.menuItemId)));
      const dbItems = await repository.findOrderableMenuItemsByIds(
        context.store.id,
        uniqueMenuItemIds,
      );

      const preparedResult = buildPreparedOrderItems(input.items, dbItems);
      if (!preparedResult.ok) {
        if (preparedResult.code === "INVALID_MODIFIER_SELECTION") {
          throw new GuestAppError(
            400,
            "INVALID_MODIFIER_SELECTION",
            preparedResult.message,
            preparedResult.details,
          );
        }
        if (preparedResult.code === "INVALID_PRICE_OVERFLOW") {
          throw new GuestAppError(
            400,
            "VALIDATION_ERROR",
            preparedResult.message,
            preparedResult.details,
          );
        }
        throw new GuestAppError(
          409,
          "ITEM_UNAVAILABLE",
          "Một số món hoặc tùy chọn trong giỏ hiện đã hết hoặc ngừng phục vụ.",
          { unavailableItems: preparedResult.unavailableItems },
        );
      }

      // Step 2: Derive initial order status (`CONFIRMED` only if store auto-confirms AND GPS verified).
      const autoConfirm = context.store.autoConfirmOrder && !geofence.requiresStaffConfirm;
      const orderStatus: OrderStatus = autoConfirm ? "CONFIRMED" : "PENDING";
      const confirmedAt = autoConfirm ? new Date() : null;

      // Step 3: Commit atomically under `table_sessions FOR UPDATE` lock (enforces PENDING cap).
      const txResult = await repository.createOrderInTransaction({
        storeId: context.store.id,
        tableSessionId: context.session.id,
        guestDeviceId: normalizeOptionalText(input.guestDeviceId),
        guestName: normalizeOptionalText(input.guestName),
        status: orderStatus,
        locationStatus: geofence.locationStatus,
        distanceMeters: geofence.distanceMeters,
        gpsAccuracyM: input.accuracyMeters ?? null,
        note: normalizeOptionalText(input.note),
        confirmedAt,
        items: preparedResult.items,
      });

      if (!txResult.ok) {
        throwCreateOrderTransactionFailure(txResult);
      }

      return {
        order: txResult.order,
        session: toPublicSession(txResult.session),
        geofence,
      };
    },
  };
}

export type GuestService = ReturnType<typeof createGuestService>;
