import type {
  AdminMenuResponse,
  AdminStoreSettingsInfo,
  AdminTablesResponse,
  StaffUserInfo,
} from "@ordering-at-table/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { StaffChangePasswordModal } from "../components/StaffChangePasswordModal.js";
import { AdminMenuTab } from "../components/admin/AdminMenuTab.js";
import { AdminModifiersTab } from "../components/admin/AdminModifiersTab.js";
import { AdminQrPrintTab } from "../components/admin/AdminQrPrintTab.js";
import { AdminStoreSettingsTab } from "../components/admin/AdminStoreSettingsTab.js";
import { AdminTablesTab } from "../components/admin/AdminTablesTab.js";
import {
  AdminApiClientError,
  fetchAdminMenu,
  fetchAdminStoreSettings,
  fetchAdminTables,
} from "../lib/adminApi.js";
import {
  StaffApiClientError,
  clearLegacyStoredStaffToken,
  fetchStaffMe,
  staffLogout,
} from "../lib/staffApi.js";

type AdminTabKey = "menu" | "modifiers" | "tables" | "qr" | "settings";

interface AdminPageProps {
  initialUser?: StaffUserInfo | null;
  onRequireLogin: () => void;
  onNavigateStaff: (notice?: string) => void;
}

const ADMIN_TABS: Array<{ key: AdminTabKey; label: string }> = [
  { key: "menu", label: "Danh mục & Món" },
  { key: "modifiers", label: "Modifier" },
  { key: "tables", label: "Khu vực & Bàn" },
  { key: "qr", label: "In QR" },
  { key: "settings", label: "Cấu hình quán" },
];

export function AdminPage({ initialUser, onRequireLogin, onNavigateStaff }: AdminPageProps) {
  const [currentUser, setCurrentUser] = useState<StaffUserInfo | null>(initialUser ?? null);
  const [authChecked, setAuthChecked] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTabKey>("menu");
  const [focusedQrTableId, setFocusedQrTableId] = useState<string | null>(null);
  const [accountModalOpen, setAccountModalOpen] = useState(false);

  const [menuData, setMenuData] = useState<AdminMenuResponse | null>(null);
  const [tablesData, setTablesData] = useState<AdminTablesResponse | null>(null);
  const [storeSettings, setStoreSettings] = useState<AdminStoreSettingsInfo | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [pageNotice, setPageNotice] = useState<string | null>(null);
  const redirectedRef = useRef(false);

  const handleAuthExpired = useCallback(() => {
    if (redirectedRef.current) {
      return;
    }
    redirectedRef.current = true;
    clearLegacyStoredStaffToken();
    onRequireLogin();
  }, [onRequireLogin]);

  const handleLogoutCurrentDevice = useCallback(async () => {
    try {
      await staffLogout({ allDevices: false });
    } catch {
      // Navigate back to login even if the logout request fails due to transient network error (AC-10).
    } finally {
      handleAuthExpired();
    }
  }, [handleAuthExpired]);

  const handleForbidden = useCallback(() => {
    onNavigateStaff("Chỉ tài khoản Chủ quán (ADMIN) mới có quyền truy cập trang Quản trị.");
  }, [onNavigateStaff]);

  const loadAllAdminData = useCallback(
    async (showRefreshState = false) => {
      if (showRefreshState) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setPageError(null);
      try {
        const [menuRes, tablesRes, storeRes] = await Promise.all([
          fetchAdminMenu(),
          fetchAdminTables(),
          fetchAdminStoreSettings(),
        ]);
        setMenuData(menuRes);
        setTablesData(tablesRes);
        setStoreSettings(storeRes.store);
      } catch (error) {
        if (error instanceof AdminApiClientError) {
          if (error.status === 401) {
            handleAuthExpired();
            return;
          }
          if (error.status === 403) {
            handleForbidden();
            return;
          }
          setPageError(error.message);
        } else {
          setPageError("Không thể tải dữ liệu quản trị. Vui lòng thử lại.");
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [handleAuthExpired, handleForbidden],
  );

  const handleClearFocusedQrTable = useCallback(() => {
    setFocusedQrTableId(null);
  }, []);

  const closeAccountModal = useCallback(() => {
    setAccountModalOpen(false);
  }, []);

  const refreshMenu = useCallback(async () => {
    const res = await fetchAdminMenu();
    setMenuData(res);
  }, []);

  const refreshTables = useCallback(async () => {
    const res = await fetchAdminTables();
    setTablesData(res);
  }, []);

  useEffect(() => {
    let cancelled = false;
    clearLegacyStoredStaffToken();

    void fetchStaffMe()
      .then((res) => {
        if (cancelled) return;
        setCurrentUser(res.user);
        if (res.user.role !== "ADMIN") {
          handleForbidden();
          return;
        }
        setAuthChecked(true);
        void loadAllAdminData();
      })
      .catch((error) => {
        if (cancelled) return;
        if (error instanceof StaffApiClientError && error.status === 401) {
          handleAuthExpired();
          return;
        }
        setAuthChecked(true);
        setLoading(false);
        setPageError("Không thể xác thực phiên đăng nhập. Vui lòng thử lại.");
      });

    return () => {
      cancelled = true;
    };
  }, [handleAuthExpired, handleForbidden, loadAllAdminData]);

  if (!authChecked) {
    return (
      <main className="mx-auto flex min-h-screen max-w-2xl items-center justify-center px-6">
        <p className="text-sm text-stone-500">Đang kiểm tra quyền quản trị...</p>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-stone-50 pb-12">
      <header className="no-print sticky top-0 z-20 border-b border-stone-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold text-stone-900">Quản trị quán</h1>
              {currentUser ? (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                  {currentUser.fullName} ({currentUser.role})
                </span>
              ) : null}
            </div>
            <p className="text-xs text-stone-500">
              {storeSettings?.name ?? tablesData?.storeName ?? "Ordering at Table · Admin"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigateStaff()}
              className="rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
            >
              ← Bảng điều phối (/staff)
            </button>
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void loadAllAdminData(true)}
              className="rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-60"
            >
              {refreshing ? "Đang làm mới..." : "Làm mới"}
            </button>
            <button
              type="button"
              onClick={() => setAccountModalOpen(true)}
              className="rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
            >
              Đổi mật khẩu
            </button>
            <button
              type="button"
              onClick={() => void handleLogoutCurrentDevice()}
              className="rounded-xl bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800"
            >
              Đăng xuất
            </button>
          </div>
        </div>

        <nav
          aria-label="Phân mục quản trị"
          className="mx-auto flex max-w-6xl gap-1.5 overflow-x-auto px-4 pb-2.5"
        >
          {ADMIN_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                activeTab === tab.key
                  ? "bg-amber-600 text-white"
                  : "bg-stone-100 text-stone-700 hover:bg-stone-200"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-5 px-4 pt-5">
        {pageError ? (
          <div
            role="alert"
            className="no-print flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          >
            <span>{pageError}</span>
            <button
              type="button"
              onClick={() => void loadAllAdminData(true)}
              className="shrink-0 rounded-lg border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
            >
              Thử lại
            </button>
          </div>
        ) : null}

        {pageNotice ? (
          <output className="no-print flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
            <span>{pageNotice}</span>
            <button
              type="button"
              onClick={() => setPageNotice(null)}
              className="shrink-0 text-xs font-semibold underline"
            >
              Đóng
            </button>
          </output>
        ) : null}

        {loading ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center text-sm text-stone-500">
            Đang tải dữ liệu quản trị...
          </div>
        ) : null}

        {!loading && activeTab === "menu" && menuData ? (
          <AdminMenuTab
            menuData={menuData}
            onRefresh={refreshMenu}
            onSuccess={setPageNotice}
            onAuthError={handleAuthExpired}
            onForbiddenError={handleForbidden}
          />
        ) : null}

        {!loading && activeTab === "modifiers" && menuData ? (
          <AdminModifiersTab
            menuData={menuData}
            onRefresh={refreshMenu}
            onSuccess={setPageNotice}
            onAuthError={handleAuthExpired}
            onForbiddenError={handleForbidden}
          />
        ) : null}

        {!loading && activeTab === "tables" && tablesData ? (
          <AdminTablesTab
            tablesData={tablesData}
            onRefresh={refreshTables}
            onSuccess={setPageNotice}
            onAuthError={handleAuthExpired}
            onForbiddenError={handleForbidden}
            onOpenQrPrintForTable={(tableId) => {
              setFocusedQrTableId(tableId);
              setActiveTab("qr");
            }}
          />
        ) : null}

        {!loading && activeTab === "qr" && tablesData ? (
          <AdminQrPrintTab
            tablesData={tablesData}
            storeName={storeSettings?.name ?? tablesData.storeName}
            focusedTableId={focusedQrTableId}
            onClearFocusedTable={handleClearFocusedQrTable}
          />
        ) : null}

        {!loading && activeTab === "settings" && storeSettings ? (
          <AdminStoreSettingsTab
            store={storeSettings}
            onUpdated={(updated) => {
              setStoreSettings(updated);
              setTablesData((prev) => (prev ? { ...prev, storeName: updated.name } : prev));
            }}
            onSuccess={setPageNotice}
            onAuthError={handleAuthExpired}
            onForbiddenError={handleForbidden}
          />
        ) : null}
      </main>

      <StaffChangePasswordModal
        open={accountModalOpen}
        onClose={closeAccountModal}
        onPasswordChanged={setPageNotice}
        onAuthExpired={handleAuthExpired}
      />
    </div>
  );
}
