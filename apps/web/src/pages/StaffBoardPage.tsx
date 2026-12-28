import type {
  OrderItemStatus,
  PaymentMethod,
  StaffOrderAction,
  StaffOrderInfo,
  StaffOrderItemInfo,
  StaffUserInfo,
} from "@ordering-at-table/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StaffChangePasswordModal } from "../components/StaffChangePasswordModal.js";
import { StaffAvailabilityTab } from "../components/staff/StaffAvailabilityTab.js";
import { StaffBoardHeader, type StaffTabKey } from "../components/staff/StaffBoardHeader.js";
import { StaffCancelOrderModal } from "../components/staff/StaffCancelOrderModal.js";
import { StaffCancelSessionModal } from "../components/staff/StaffCancelSessionModal.js";
import {
  type CheckoutModalRequest,
  StaffCheckoutBillModal,
} from "../components/staff/StaffCheckoutBillModal.js";
import { StaffOrdersTab } from "../components/staff/StaffOrdersTab.js";
import { StaffRequestsTab } from "../components/staff/StaffRequestsTab.js";
import { StaffTablesTab } from "../components/staff/StaffTablesTab.js";
import { StaffTransferTableModal } from "../components/staff/StaffTransferTableModal.js";
import { useStaffBoard } from "../hooks/useStaffBoard.js";
import { staffLogout } from "../lib/staffApi.js";
import { type StaffCancelModalTarget, groupTablesByArea } from "../lib/staffView.js";

interface StaffBoardPageProps {
  initialUser?: StaffUserInfo | null;
  initialNotice?: string | null;
  onConsumeInitialNotice?: () => void;
  onRequireLogin: () => void;
  onNavigateAdmin?: () => void;
  onNavigateHome: () => void;
}

export function StaffBoardPage({
  initialUser = null,
  initialNotice = null,
  onConsumeInitialNotice,
  onRequireLogin,
  onNavigateAdmin,
  onNavigateHome,
}: StaffBoardPageProps) {
  const [activeTab, setActiveTab] = useState<StaffTabKey>("orders");
  const {
    currentUser,
    includeHistory,
    boardData,
    menuAvailability,
    loading,
    refreshing,
    soundEnabled,
    boardError,
    setBoardError,
    boardNotice,
    setBoardNotice,
    busyKey,
    handleUnauthorized,
    loadBoard,
    loadMenuAvailability,
    updateOrderStatusAction,
    updateOrderItemStatusAction,
    resolveRequestAction,
    toggleMenuItemAction,
    toggleModifierOptionAction,
    toggleHistory,
    toggleSound,
  } = useStaffBoard({
    initialUser,
    initialNotice,
    onConsumeInitialNotice,
    onRequireLogin,
  });

  // Modal triggers store IDs only (G2); form state & inline error (G1) live in each modal component
  const [cancelModalTarget, setCancelModalTarget] = useState<StaffCancelModalTarget | null>(null);
  const [checkoutModalRequest, setCheckoutModalRequest] = useState<CheckoutModalRequest | null>(
    null,
  );
  const [transferSessionId, setTransferSessionId] = useState<string | null>(null);
  const [cancelSessionId, setCancelSessionId] = useState<string | null>(null);
  const [accountModalOpen, setAccountModalOpen] = useState(false);

  useEffect(() => {
    if (activeTab === "availability" && menuAvailability === null) {
      void loadMenuAvailability();
    }
  }, [activeTab, loadMenuAvailability, menuAvailability]);

  const closeCancelModal = useCallback(() => setCancelModalTarget(null), []);
  const closeCheckoutModal = useCallback(() => setCheckoutModalRequest(null), []);
  const closeTransferModal = useCallback(() => setTransferSessionId(null), []);
  const closeCancelSessionModal = useCallback(() => setCancelSessionId(null), []);
  const closeAccountModal = useCallback(() => setAccountModalOpen(false), []);
  const triggerBoardRefresh = useCallback(() => {
    void loadBoard();
  }, [loadBoard]);

  const handleLogoutCurrentDevice = useCallback(async () => {
    try {
      await staffLogout({ allDevices: false });
    } catch {
      // Navigate back to login even if the logout request fails due to transient network error (AC-10).
    } finally {
      handleUnauthorized();
    }
  }, [handleUnauthorized]);

  const handleSessionModalSuccess = useCallback(
    async (notice: string) => {
      setBoardNotice(notice);
      await loadBoard();
    },
    [loadBoard, setBoardNotice],
  );

  const openCheckoutModal = (sessionId: string, preferredMethod: PaymentMethod = "CASH") => {
    if (!sessionId) {
      return;
    }
    setBoardNotice(null);
    setCheckoutModalRequest({ sessionId, preferredMethod });
  };

  const openTransferModal = (sessionId: string) => {
    if (!sessionId) {
      return;
    }
    setBoardNotice(null);
    setTransferSessionId(sessionId);
  };

  const openCancelSessionModal = (sessionId: string) => {
    if (!sessionId) {
      return;
    }
    setBoardNotice(null);
    setCancelSessionId(sessionId);
  };

  const handleOrderAction = (order: StaffOrderInfo, action: StaffOrderAction) => {
    if (action === "REJECT" || action === "CANCEL") {
      setCancelModalTarget({ kind: "order", orderId: order.id, mode: action });
      return;
    }
    void updateOrderStatusAction(order, action);
  };

  const handleItemTransition = (
    order: StaffOrderInfo,
    item: StaffOrderItemInfo,
    targetStatus: OrderItemStatus,
  ) => {
    if (targetStatus === "CANCELLED") {
      setCancelModalTarget({ kind: "item", orderId: order.id, itemId: item.id });
      return;
    }
    void updateOrderItemStatusAction(item, targetStatus);
  };

  const groupedTables = useMemo(
    () => groupTablesByArea(boardData?.tables ?? []),
    [boardData?.tables],
  );

  if (loading) {
    return (
      <main className="mx-auto flex min-h-screen max-w-6xl items-center justify-center px-4 py-12">
        <p className="text-sm font-medium text-stone-600">Đang tải bảng điều phối Bếp/Quầy...</p>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-stone-50 pb-12">
      <StaffBoardHeader
        currentUser={currentUser}
        boardData={boardData}
        activeTab={activeTab}
        soundEnabled={soundEnabled}
        refreshing={refreshing}
        onToggleSound={toggleSound}
        onRefresh={() => {
          void loadBoard({ showSpinner: true });
          if (activeTab === "availability") {
            void loadMenuAvailability();
          }
        }}
        onNavigateAdmin={onNavigateAdmin}
        onNavigateHome={onNavigateHome}
        onOpenAccountModal={() => setAccountModalOpen(true)}
        onLogout={() => {
          void handleLogoutCurrentDevice();
        }}
        onSelectTab={setActiveTab}
      />

      <main className="mx-auto flex max-w-6xl flex-col gap-5 px-4 pt-5">
        {boardError ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          >
            <span>{boardError}</span>
            <button
              type="button"
              onClick={() => setBoardError(null)}
              className="shrink-0 text-xs font-semibold underline"
            >
              Đóng
            </button>
          </div>
        ) : null}

        {boardNotice ? (
          <output className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
            <span>{boardNotice}</span>
            <button
              type="button"
              onClick={() => setBoardNotice(null)}
              className="shrink-0 text-xs font-semibold underline"
            >
              Đóng
            </button>
          </output>
        ) : null}

        {activeTab === "orders" ? (
          <StaffOrdersTab
            orders={boardData?.orders ?? []}
            historyOrders={boardData?.historyOrders ?? []}
            includeHistory={includeHistory}
            busyKey={busyKey}
            onToggleHistory={toggleHistory}
            onOrderAction={handleOrderAction}
            onItemTransition={handleItemTransition}
          />
        ) : null}

        {activeTab === "requests" ? (
          <StaffRequestsTab
            requests={boardData?.serviceRequests ?? []}
            busyKey={busyKey}
            onOpenCheckout={openCheckoutModal}
            onResolveRequest={(requestId) => void resolveRequestAction(requestId)}
          />
        ) : null}

        {activeTab === "tables" ? (
          <StaffTablesTab
            groupedTables={groupedTables}
            onOpenCheckout={(sessionId) => openCheckoutModal(sessionId)}
            onOpenTransfer={openTransferModal}
            onOpenCancelSession={openCancelSessionModal}
          />
        ) : null}

        {activeTab === "availability" ? (
          <StaffAvailabilityTab
            menuAvailability={menuAvailability}
            busyKey={busyKey}
            onToggleMenuItem={(id, next) => void toggleMenuItemAction(id, next)}
            onToggleModifierOption={(id, next) => void toggleModifierOptionAction(id, next)}
          />
        ) : null}
      </main>

      <StaffCancelOrderModal
        target={cancelModalTarget}
        orders={boardData?.orders ?? []}
        onClose={closeCancelModal}
        onUnauthorized={handleUnauthorized}
        onSuccess={loadBoard}
        onRefreshBoard={triggerBoardRefresh}
      />

      <StaffCheckoutBillModal
        request={checkoutModalRequest}
        onClose={closeCheckoutModal}
        onUnauthorized={handleUnauthorized}
        onSuccess={handleSessionModalSuccess}
        onRefreshBoard={triggerBoardRefresh}
      />

      <StaffTransferTableModal
        sessionId={transferSessionId}
        tables={boardData?.tables ?? []}
        onClose={closeTransferModal}
        onUnauthorized={handleUnauthorized}
        onSuccess={handleSessionModalSuccess}
        onRefreshBoard={triggerBoardRefresh}
      />

      <StaffCancelSessionModal
        sessionId={cancelSessionId}
        tables={boardData?.tables ?? []}
        onClose={closeCancelSessionModal}
        onUnauthorized={handleUnauthorized}
        onSuccess={handleSessionModalSuccess}
        onRefreshBoard={triggerBoardRefresh}
      />

      <StaffChangePasswordModal
        open={accountModalOpen}
        onClose={closeAccountModal}
        onPasswordChanged={setBoardNotice}
        onAuthExpired={handleUnauthorized}
      />
    </div>
  );
}
