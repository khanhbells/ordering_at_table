import { calculateSessionSubtotalAmount } from "@ordering-at-table/shared";
import { describe, expect, it } from "vitest";
import { buildBoardTableRows } from "./staff.board.repository.js";

describe("staff.board.repository buildBoardTableRows", () => {
  it("merges active and extra served session orders without duplicates and preserves flags", () => {
    const openedAt = new Date("2026-12-28T05:00:00.000Z");

    const rows = buildBoardTableRows(
      [
        {
          id: "tbl-1",
          code: "B01",
          name: "Bàn 01",
          capacity: 4,
          areaId: "area-1",
          areaName: "Tầng 1",
          sessionId: "sess-1",
          sessionCode: "20261228-B01-ABCD",
          sessionStatus: "BILL_REQUESTED",
          sessionOpenedAt: openedAt,
        },
        {
          id: "tbl-2",
          code: "B02",
          name: "Bàn 02",
          capacity: 2,
          areaId: "area-1",
          areaName: "Tầng 1",
          sessionId: null,
          sessionCode: null,
          sessionStatus: null,
          sessionOpenedAt: null,
        },
      ],
      [
        { id: "ord-active", tableSessionId: "sess-1", status: "PREPARING" },
        { id: "ord-other-sess", tableSessionId: "sess-closed", status: "PENDING" },
      ],
      [
        // Duplicate of active order (e.g. concurrent transition) must be deduplicated
        { id: "ord-active", tableSessionId: "sess-1", status: "SERVED" },
        { id: "ord-served", tableSessionId: "sess-1", status: "SERVED" },
      ],
      [
        { orderId: "ord-active", status: "PREPARING", lineTotal: 55_000 },
        { orderId: "ord-served", status: "SERVED", lineTotal: 70_000 },
        { orderId: "ord-served", status: "CANCELLED", lineTotal: 15_000 },
      ],
      [
        {
          id: "req-1",
          storeId: "store-1",
          tableSessionId: "sess-1",
          tableId: "tbl-1",
          tableCode: "B01",
          tableName: "Bàn 01",
          areaName: "Tầng 1",
          sessionCode: "20261228-B01-ABCD",
          type: "REQUEST_BILL",
          note: null,
          status: "OPEN",
          resolvedBy: null,
          createdAt: openedAt.toISOString(),
          resolvedAt: null,
        },
      ],
    );

    expect(rows).toHaveLength(2);
    expect(rows[1]?.activeSession).toBeNull();

    const activeSession = rows[0]?.activeSession;
    expect(activeSession).not.toBeNull();
    expect(activeSession?.orders.map((o) => o.id)).toEqual(["ord-active", "ord-served"]);
    expect(activeSession?.hasOpenBillRequest).toBe(true);
    expect(activeSession?.hasOpenCallStaff).toBe(false);
    expect(calculateSessionSubtotalAmount(activeSession?.orders ?? [])).toBe(125_000);
  });
});
