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
  type ModifierSnapshotItem,
  type OpenTableSessionBody,
  type OpenTableSessionResponse,
  type OrderStatus,
  type PaymentMethod,
  type RequestBillBody,
  type RequestBillResponse,
  type UnavailableOrderItemDetail,
  calculateSessionSubtotalAmount,
  evaluateGeofence,
  validateModifierGroupSelections,
} from "@ordering-at-table/shared";
import type {
  CreateOrderItemRecordInput,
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

function normalizeOptionalText(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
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

function appendUniqueUnavailableItem(
  list: UnavailableOrderItemDetail[],
  seenKeys: Set<string>,
  detail: UnavailableOrderItemDetail,
): void {
  const key = `${detail.type}:${detail.menuItemId}:${detail.modifierOptionId ?? ""}`;
  if (seenKeys.has(key)) {
    return;
  }
  seenKeys.add(key);
  list.push(detail);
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

      const txResult = await repository.requestBillInTransaction({
        storeId: context.store.id,
        tableSessionId: context.session.id,
        note: buildRequestBillNote(input.preferredMethod, input.note),
      });

      if (!txResult.ok) {
        if (txResult.reason === "SESSION_NOT_FOUND") {
          throw new GuestAppError(404, "SESSION_NOT_FOUND", "Không tìm thấy phiên bàn.");
        }
        throw new GuestAppError(
          409,
          "SESSION_CLOSED",
          "Phiên bàn đã kết thúc. Vui lòng quét lại mã QR tại bàn.",
        );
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

      const uniqueMenuItemIds = Array.from(new Set(input.items.map((item) => item.menuItemId)));
      const dbItems = await repository.findOrderableMenuItemsByIds(
        context.store.id,
        uniqueMenuItemIds,
      );
      const dbItemMap = new Map(dbItems.map((item) => [item.id, item]));

      const unavailableItems: UnavailableOrderItemDetail[] = [];
      const seenUnavailableKeys = new Set<string>();
      const preparedItems: CreateOrderItemRecordInput[] = [];

      for (const itemInput of input.items) {
        const dbItem = dbItemMap.get(itemInput.menuItemId);
        if (!dbItem) {
          appendUniqueUnavailableItem(unavailableItems, seenUnavailableKeys, {
            type: "MENU_ITEM",
            menuItemId: itemInput.menuItemId,
            itemName: null,
            reason: "NOT_FOUND",
          });
          continue;
        }

        if (!dbItem.isActive || !dbItem.categoryIsActive) {
          appendUniqueUnavailableItem(unavailableItems, seenUnavailableKeys, {
            type: "MENU_ITEM",
            menuItemId: dbItem.id,
            itemName: dbItem.name,
            reason: "INACTIVE",
          });
          continue;
        }

        if (!dbItem.isAvailable) {
          appendUniqueUnavailableItem(unavailableItems, seenUnavailableKeys, {
            type: "MENU_ITEM",
            menuItemId: dbItem.id,
            itemName: dbItem.name,
            reason: "OUT_OF_STOCK",
          });
          continue;
        }

        const selectionResult = validateModifierGroupSelections(
          dbItem.modifierGroups,
          itemInput.modifierOptionIds,
        );
        if (!selectionResult.valid) {
          throw new GuestAppError(400, "INVALID_MODIFIER_SELECTION", selectionResult.message, {
            menuItemId: dbItem.id,
            itemName: dbItem.name,
            ...(selectionResult.groupId ? { groupId: selectionResult.groupId } : {}),
            ...(selectionResult.groupName ? { groupName: selectionResult.groupName } : {}),
            ...(selectionResult.optionId ? { optionId: selectionResult.optionId } : {}),
          });
        }

        let hasUnavailableOption = false;
        for (const { option } of selectionResult.selectedOptions) {
          if (!option.isAvailable) {
            hasUnavailableOption = true;
            appendUniqueUnavailableItem(unavailableItems, seenUnavailableKeys, {
              type: "MODIFIER_OPTION",
              menuItemId: dbItem.id,
              itemName: dbItem.name,
              modifierOptionId: option.id,
              optionName: option.name,
              reason: "OUT_OF_STOCK",
            });
          }
        }

        if (hasUnavailableOption) {
          continue;
        }

        const modifiersSnapshot: ModifierSnapshotItem[] = selectionResult.selectedOptions.map(
          ({ group, option }) => ({
            group: group.name,
            option: option.name,
            price_delta: option.priceDelta,
          }),
        );
        const modifiersPriceTotal = selectionResult.selectedOptions.reduce(
          (sum, { option }) => sum + option.priceDelta,
          0,
        );
        const unitPriceSnapshot = dbItem.basePrice;
        const lineTotal = (unitPriceSnapshot + modifiersPriceTotal) * itemInput.quantity;

        preparedItems.push({
          menuItemId: dbItem.id,
          itemNameSnapshot: dbItem.name,
          unitPriceSnapshot,
          modifiersPriceTotal,
          modifiersSnapshot,
          quantity: itemInput.quantity,
          lineTotal,
          note: normalizeOptionalText(itemInput.note),
        });
      }

      if (unavailableItems.length > 0) {
        throw new GuestAppError(
          409,
          "ITEM_UNAVAILABLE",
          "Một số món hoặc tùy chọn trong giỏ hiện đã hết hoặc ngừng phục vụ.",
          { unavailableItems },
        );
      }

      const autoConfirm = context.store.autoConfirmOrder && !geofence.requiresStaffConfirm;
      const orderStatus: OrderStatus = autoConfirm ? "CONFIRMED" : "PENDING";
      const confirmedAt = autoConfirm ? new Date() : null;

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
        items: preparedItems,
      });

      if (!txResult.ok) {
        if (txResult.reason === "SESSION_NOT_FOUND") {
          throw new GuestAppError(404, "SESSION_NOT_FOUND", "Không tìm thấy phiên bàn.");
        }
        throw new GuestAppError(
          409,
          "SESSION_CLOSED",
          "Phiên bàn đã kết thúc. Vui lòng quét lại mã QR tại bàn.",
        );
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
