import {
  type GuestMenuCategory,
  type GuestMenuItem,
  calculateBillBreakdown,
} from "@ordering-at-table/shared";
import { useMemo, useState } from "react";
import { GuestBlockedView } from "../components/guest/GuestBlockedView.js";
import { GuestCallStaffModal } from "../components/guest/GuestCallStaffModal.js";
import { GuestCartModal } from "../components/guest/GuestCartModal.js";
import { GuestItemDetailModal } from "../components/guest/GuestItemDetailModal.js";
import { GuestMenuSection } from "../components/guest/GuestMenuSection.js";
import { GuestOrdersSection } from "../components/guest/GuestOrdersSection.js";
import { GuestRequestBillModal } from "../components/guest/GuestRequestBillModal.js";
import {
  GuestBottomBar,
  GuestFeedbackBannerBar,
  GuestTableHeader,
} from "../components/guest/GuestTableChrome.js";
import { useGuestTableSession } from "../hooks/useGuestTableSession.js";
import { calculateCartTotals, getOrCreateGuestDeviceId } from "../lib/cart.js";
import { findMenuItemById, getGeofenceStatusBadge } from "../lib/guestView.js";

interface GuestTablePageProps {
  qrToken: string;
}

export function GuestTablePage({ qrToken }: GuestTablePageProps) {
  const guestDeviceId = useMemo(() => getOrCreateGuestDeviceId(), []);
  const {
    loading,
    refreshing,
    blocked,
    pinInput,
    setPinInput,
    menuData,
    session,
    geofence,
    activeCallStaff,
    activeBillRequest,
    cart,
    updateCart,
    feedbackBanner,
    setFeedbackBanner,
    initializeTable,
    refreshMenuState,
    markSessionClosed,
    applySubmittedOrder,
    applyCallStaffResult,
    applyBillRequestResult,
  } = useGuestTableSession(qrToken);

  const [activeTab, setActiveTab] = useState<"MENU" | "ORDERS">("MENU");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("ALL");
  // Store only selectedItemId and derive latest item from menuData via useMemo (G2)
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [cartModalOpen, setCartModalOpen] = useState(false);
  const [callModalOpen, setCallModalOpen] = useState(false);
  const [billModalOpen, setBillModalOpen] = useState(false);

  const selectedItem = useMemo(
    () => findMenuItemById(menuData?.categories ?? [], selectedItemId),
    [menuData, selectedItemId],
  );

  const geofenceBadge = useMemo(() => getGeofenceStatusBadge(geofence), [geofence]);

  const visibleCategories: GuestMenuCategory[] = useMemo(() => {
    if (!menuData) {
      return [];
    }
    if (selectedCategoryId === "ALL") {
      return menuData.categories;
    }
    return menuData.categories.filter((category) => category.id === selectedCategoryId);
  }, [menuData, selectedCategoryId]);

  const cartTotals = useMemo(() => calculateCartTotals(cart), [cart]);

  const guestBillBreakdown = useMemo(
    () =>
      calculateBillBreakdown({
        subtotalAmount: menuData?.sessionSubtotalAmount ?? 0,
        discountAmount: 0,
        taxRateBps: menuData?.store.taxRateBps ?? 0,
      }),
    [menuData?.sessionSubtotalAmount, menuData?.store.taxRateBps],
  );

  if (loading) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center gap-3 px-6 text-center">
        <div className="h-9 w-9 animate-spin rounded-full border-4 border-stone-200 border-t-amber-600" />
        <p className="text-sm font-medium text-stone-700">Đang mở phiên bàn và tải thực đơn...</p>
        <p className="text-xs text-stone-500">
          Vui lòng chờ giây lát (đang kiểm tra vị trí tại quán)
        </p>
      </main>
    );
  }

  if (blocked) {
    return (
      <GuestBlockedView
        blocked={blocked}
        pinInput={pinInput}
        onPinInputChange={setPinInput}
        onSubmitPin={(pin) => void initializeTable(pin)}
        onRetry={() => void initializeTable()}
      />
    );
  }

  if (!menuData) {
    return null;
  }

  const hasBillRequest = Boolean(activeBillRequest || session?.status === "BILL_REQUESTED");

  const openBillModal = () => {
    setFeedbackBanner(null);
    setBillModalOpen(true);
  };

  return (
    <div className="min-h-screen bg-stone-50 pb-32">
      <GuestTableHeader
        menuData={menuData}
        session={session}
        geofenceBadge={geofenceBadge}
        hasBillRequest={hasBillRequest}
        refreshing={refreshing}
        activeTab={activeTab}
        onRefresh={() => void refreshMenuState(true)}
        onSelectTab={setActiveTab}
      />

      {!session && (
        <div className="mx-auto mt-4 max-w-2xl px-4">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            <span>Phiên bàn hiện tại đã kết thúc. Bạn có thể mở phiên mới để tiếp tục.</span>
            <button
              type="button"
              onClick={() => void initializeTable()}
              className="shrink-0 rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700"
            >
              Mở phiên mới
            </button>
          </div>
        </div>
      )}

      {feedbackBanner && (
        <GuestFeedbackBannerBar banner={feedbackBanner} onDismiss={() => setFeedbackBanner(null)} />
      )}

      {activeTab === "MENU" ? (
        <GuestMenuSection
          categories={menuData.categories}
          visibleCategories={visibleCategories}
          selectedCategoryId={selectedCategoryId}
          onSelectCategory={setSelectedCategoryId}
          onSelectItem={(item: GuestMenuItem) => setSelectedItemId(item.id)}
        />
      ) : (
        <GuestOrdersSection
          orders={menuData.orders}
          session={session}
          vietqr={menuData.store.vietqr}
          activeBillRequest={activeBillRequest}
          billBreakdown={guestBillBreakdown}
          onBackToMenu={() => setActiveTab("MENU")}
          onOpenBillModal={openBillModal}
        />
      )}

      <GuestBottomBar
        sessionActive={session !== null}
        activeCallStaff={activeCallStaff}
        hasBillRequest={hasBillRequest}
        totalQuantity={cartTotals.totalQuantity}
        subtotalAmount={cartTotals.subtotalAmount}
        onOpenCallStaff={() => {
          setFeedbackBanner(null);
          setCallModalOpen(true);
        }}
        onOpenBill={openBillModal}
        onOpenCart={() => setCartModalOpen(true)}
      />

      <GuestItemDetailModal
        item={selectedItem}
        sessionActive={session !== null}
        cart={cart}
        onClose={() => setSelectedItemId(null)}
        onAddedToCart={(nextCart, quantity, itemName) => {
          updateCart(() => nextCart);
          setSelectedItemId(null);
          setFeedbackBanner({
            tone: "success",
            text: `Đã thêm ${quantity} × ${itemName} vào giỏ hàng.`,
          });
        }}
      />

      <GuestCartModal
        open={cartModalOpen}
        tableName={menuData.table.name}
        session={session}
        cart={cart}
        subtotalAmount={cartTotals.subtotalAmount}
        guestDeviceId={guestDeviceId}
        pinInput={pinInput}
        onUpdateCart={updateCart}
        onClose={() => setCartModalOpen(false)}
        onClearFeedback={() => setFeedbackBanner(null)}
        onSessionClosed={markSessionClosed}
        onOrderSubmitted={(result) => {
          applySubmittedOrder(result);
          setActiveTab("ORDERS");
        }}
      />

      <GuestCallStaffModal
        open={callModalOpen}
        tableName={menuData.table.name}
        session={session}
        pinInput={pinInput}
        onClose={() => setCallModalOpen(false)}
        onClearFeedback={() => setFeedbackBanner(null)}
        onSessionClosed={markSessionClosed}
        onSubmitted={applyCallStaffResult}
      />

      <GuestRequestBillModal
        open={billModalOpen}
        tableName={menuData.table.name}
        session={session}
        vietqr={menuData.store.vietqr}
        totalAmount={guestBillBreakdown.totalAmount}
        pinInput={pinInput}
        onClose={() => setBillModalOpen(false)}
        onClearFeedback={() => setFeedbackBanner(null)}
        onSessionClosed={markSessionClosed}
        onSubmitted={(result) => {
          applyBillRequestResult(result);
          setActiveTab("ORDERS");
        }}
      />
    </div>
  );
}
