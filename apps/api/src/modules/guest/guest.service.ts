import {
  type CallStaffBody,
  type CallStaffResponse,
  type GuestApiErrorCode,
  type GuestGeofenceResult,
  type GuestMenuResponse,
  type GuestStoreInfo,
  type GuestTableInfo,
  type GuestTableSessionInfo,
  type OpenTableSessionBody,
  type OpenTableSessionResponse,
  evaluateGeofence,
} from "@ordering-at-table/shared";
import type {
  GuestRepository,
  GuestSessionRecord,
  StoreGeofenceConfig,
} from "./guest.repository.js";

export class GuestAppError extends Error {
  readonly statusCode: number;
  readonly code: GuestApiErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: GuestApiErrorCode,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "GuestAppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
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

  if (geofence.requiresPin) {
    if (!existingSessionPin || input.sessionPin !== existingSessionPin) {
      throw new GuestAppError(
        403,
        "GEOFENCE_PIN_REQUIRED",
        "Không lấy được GPS. Vui lòng nhập mã PIN bàn do nhân viên cung cấp.",
      );
    }
  }

  return geofence;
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

      const { created, session } = await repository.openOrReuseActiveSession({
        storeId: context.store.id,
        tableId: context.table.id,
        tableCode: context.table.code,
      });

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

      const activeCallStaffRequest = session
        ? await repository.findActiveCallStaffRequest(session.id)
        : null;

      return {
        store: toPublicStore(context.store),
        area: context.area,
        table: toPublicTable(context.table),
        session: session ? toPublicSession(session) : null,
        activeCallStaffRequest,
        categories,
      };
    },

    async callStaff(sessionId: string, input: CallStaffBody): Promise<CallStaffResponse> {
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

      const geofence = checkGeofenceOrThrow(context.store, input, context.session.sessionPin);

      const trimmedNote = input.note?.trim();
      const normalizedNote = trimmedNote && trimmedNote.length > 0 ? trimmedNote : null;

      const { created, request } = await repository.createOrGetOpenCallStaffRequest({
        storeId: context.store.id,
        tableSessionId: context.session.id,
        note: normalizedNote,
      });

      return {
        created,
        alreadyOpen: !created,
        request,
        geofence,
      };
    },
  };
}

export type GuestService = ReturnType<typeof createGuestService>;
