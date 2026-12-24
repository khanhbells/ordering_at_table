import { useEffect, useState } from "react";
import { extractQrTokenFromPath } from "./lib/guestView.js";
import { GuestTablePage } from "./pages/GuestTablePage.js";

const DEMO_TABLES = [
  { token: "qr-b01-demo", label: "Bàn 01 (Tầng 1)" },
  { token: "qr-b02-demo", label: "Bàn 02 (Tầng 1)" },
  { token: "qr-b03-demo", label: "Bàn 03 (Tầng 1 · 6 chỗ)" },
  { token: "qr-sv01-demo", label: "Sân vườn 01" },
] as const;

export function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [tokenInput, setTokenInput] = useState("");

  useEffect(() => {
    const handlePopState = () => setPathname(window.location.pathname);
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const navigateToTable = (qrToken: string) => {
    const trimmed = qrToken.trim();
    if (!trimmed) {
      return;
    }
    const targetPath = `/t/${encodeURIComponent(trimmed)}`;
    window.history.pushState(null, "", targetPath);
    setPathname(targetPath);
  };

  const qrToken = extractQrTokenFromPath(pathname);
  if (qrToken) {
    return <GuestTablePage qrToken={qrToken} />;
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-5 px-6 py-12">
      <span className="w-fit rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
        Ordering at Table · Guest QR
      </span>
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
