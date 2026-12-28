import type { Database } from "../../db/client.js";
import { createStaffAuthRepository } from "./staff.auth.repository.js";
import { createStaffBillingRepository } from "./staff.billing.repository.js";
import { createStaffBoardRepository } from "./staff.board.repository.js";
import { createStaffMenuRepository } from "./staff.menu.repository.js";
import { createStaffOrderRepository } from "./staff.order.repository.js";
import type { StaffRepository } from "./staff.repository.types.js";
import { createStaffSessionRepository } from "./staff.session.repository.js";

export type {
  CancelSessionTxResult,
  ChangeUserPasswordResult,
  CheckoutSessionTxResult,
  IncrementTokenVersionResult,
  OrderItemTransitionTxResult,
  OrderTransitionTxResult,
  ResolveServiceRequestResult,
  StaffAuthUserRecord,
  StaffBoardSnapshotData,
  StaffOrderMutationPayload,
  StaffRepository,
  StaffSessionBillRecord,
  StaffTableBoardRow,
  StaffUserRecord,
  TransferTableTxResult,
} from "./staff.repository.types.js";

export function createPgStaffRepository(db: Database): StaffRepository {
  return {
    ...createStaffAuthRepository(db),
    ...createStaffBoardRepository(db),
    ...createStaffOrderRepository(db),
    ...createStaffMenuRepository(db),
    ...createStaffBillingRepository(db),
    ...createStaffSessionRepository(db),
  };
}
