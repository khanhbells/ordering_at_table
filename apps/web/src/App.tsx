import type { StaffUserInfo } from "@ordering-at-table/shared";
import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { parseAppRoute } from "./lib/routing.js";

const GuestTablePage = lazy(() =>
  import("./pages/GuestTablePage.js").then((module) => ({ default: module.GuestTablePage })),
);
const AdminPage = lazy(() =>
  import("./pages/AdminPage.js").then((module) => ({ default: module.AdminPage })),
);
const StaffBoardPage = lazy(() =>
  import("./pages/StaffBoardPage.js").then((module) => ({ default: module.StaffBoardPage })),
);
const StaffLoginPage = lazy(() =>
  import("./pages/StaffLoginPage.js").then((module) => ({ default: module.StaffLoginPage })),
);

function RouteLoadingFallback() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-3 px-6 text-center">
      <div className="h-9 w-9 animate-spin rounded-full border-4 border-amber-200 border-t-amber-600" />
      <p className="text-sm font-medium text-stone-600">Đang tải màn hình...</p>
    </main>
  );
}

const DEMO_TABLES = [
  { token: "qr-b01-demo", label: "Bàn 01 (Tầng 1)" },
  { token: "qr-b02-demo", label: "Bàn 02 (Tầng 1)" },
  { token: "qr-b03-demo", label: "Bàn 03 (Tầng 1 · 6 chỗ)" },
  { token: "qr-sv01-demo", label: "Sân vườn 01" },
] as const;

export function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [tokenInput, setTokenInput] = useState("");
  const [staffUser, setStaffUser] = useState<StaffUserInfo | null>(null);
  const [staffNotice, setStaffNotice] = useState<string | null>(null);

  useEffect(() => {
    const handlePopState = () => setPathname(window.location.pathname);
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const navigateToPath = useCallback((targetPath: string) => {
    window.history.pushState(null, "", targetPath);
    setPathname(targetPath);
  }, []);

  const handleLoginSuccess = useCallback(
    (user: StaffUserInfo) => {
      setStaffUser(user);
      navigateToPath("/staff");
    },
    [navigateToPath],
  );

  const handleRequireLogin = useCallback(() => {
    setStaffUser(null);
    navigateToPath("/staff/login");
  }, [navigateToPath]);

  const handleNavigateHome = useCallback(() => {
    navigateToPath("/");
  }, [navigateToPath]);

  const handleNavigateAdmin = useCallback(() => {
    navigateToPath("/admin");
  }, [navigateToPath]);

  const handleNavigateStaff = useCallback(
    (notice?: string) => {
      if (notice) {
        setStaffNotice(notice);
      }
      navigateToPath("/staff");
    },
    [navigateToPath],
  );

  const handleConsumeInitialNotice = useCallback(() => {
    setStaffNotice(null);
  }, []);

  const navigateToTable = (qrToken: string) => {
    const trimmed = qrToken.trim();
    if (!trimmed) {
      return;
    }
    navigateToPath(`/t/${encodeURIComponent(trimmed)}`);
  };

  const route = parseAppRoute(pathname);

  if (route.kind === "guest") {
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <GuestTablePage key={route.qrToken} qrToken={route.qrToken} />
      </Suspense>
    );
  }

  if (route.kind === "staff_login") {
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <StaffLoginPage onLoginSuccess={handleLoginSuccess} onNavigateHome={handleNavigateHome} />
      </Suspense>
    );
  }

  if (route.kind === "admin") {
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <AdminPage
          initialUser={staffUser}
          onRequireLogin={handleRequireLogin}
          onNavigateStaff={handleNavigateStaff}
        />
      </Suspense>
    );
  }

  if (route.kind === "staff_board") {
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <StaffBoardPage
          initialUser={staffUser}
          initialNotice={staffNotice}
          onConsumeInitialNotice={handleConsumeInitialNotice}
          onRequireLogin={handleRequireLogin}
          onNavigateAdmin={handleNavigateAdmin}
          onNavigateHome={handleNavigateHome}
        />
      </Suspense>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-5 px-6 py-12">
      <div className="flex items-center justify-between gap-3">
        <span className="w-fit rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
          Ordering at Table · Guest QR
        </span>
        <a
          href="/staff"
          onClick={(event) => {
            event.preventDefault();
            navigateToPath("/staff");
          }}
          className="rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 transition hover:border-amber-300 hover:bg-amber-50"
        >
          Khu vực Bếp / Nhân viên →
        </a>
      </div>
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-stone-900">Ordering at Table</h1>
        <p className="mt-2 text-sm leading-relaxed text-stone-600">
          Quét mã QR tại bàn để mở phiên bàn, xem thực đơn kèm tùy chọn món và gọi nhân viên phục
          vụ.
        </p>
      </div>

      <form
        className="flex flex-col gap-2.5 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          navigateToTable(tokenInput);
        }}
      >
        <input
          type="text"
          value={tokenInput}
          onChange={(event) => setTokenInput(event.target.value)}
          placeholder="Nhập QR token bàn (ví dụ: qr-b01-demo)"
          className="min-w-0 flex-1 rounded-xl border border-stone-300 px-3.5 py-2 text-sm outline-none focus:border-amber-600"
        />
        <button
          type="submit"
          className="shrink-0 rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700"
        >
          Mở bàn
        </button>
      </form>

      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-stone-500">
          Bàn mẫu thử nghiệm (sau khi chạy db:seed)
        </h2>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {DEMO_TABLES.map((table) => (
            <a
              key={table.token}
              href={`/t/${table.token}`}
              onClick={(event) => {
                event.preventDefault();
                navigateToTable(table.token);
              }}
              className="flex items-center justify-between rounded-xl border border-stone-200 px-3.5 py-2.5 text-sm font-medium text-stone-800 transition hover:border-amber-300 hover:bg-amber-50"
            >
              <span>{table.label}</span>
              <span className="text-xs text-stone-400">{table.token}</span>
            </a>
          ))}
        </div>
      </section>
    </main>
  );
}
