import type { Database } from "../../db/client.js";
import { createGuestMenuRepository } from "./guest.menu.repository.js";
import { createGuestOrderRepository } from "./guest.order.repository.js";
import type { GuestRepository } from "./guest.repository.types.js";
import { createGuestSessionRepository } from "./guest.session.repository.js";

export type {
  CreateOrderItemRecordInput,
  CreateOrderTransactionInput,
  CreateOrderTransactionResult,
  GuestRepository,
  GuestSessionContext,
  GuestSessionRecord,
  GuestTableContext,
  OpenOrReuseSessionResult,
  OrderableMenuItemRecord,
  RequestBillTransactionResult,
  StoreGeofenceConfig,
} from "./guest.repository.types.js";

export function createPgGuestRepository(db: Database): GuestRepository {
  return {
    ...createGuestSessionRepository(db),
    ...createGuestMenuRepository(db),
    ...createGuestOrderRepository(db),
  };
}
