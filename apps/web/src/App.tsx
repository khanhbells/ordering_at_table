import { DEFAULT_GEOFENCE_RADIUS_M } from "@ordering-at-table/shared";
import { formatVnd } from "./lib/currency.js";

export function App() {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-4 px-6 py-12">
      <span className="w-fit rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
        Phase 0 · Bootstrap Ready
      </span>
      <h1 className="text-3xl font-bold tracking-tight text-stone-900">Ordering at Table</h1>
      <p className="text-sm leading-relaxed text-stone-600">
        Hệ thống quét QR gọi món tại bàn (Fastify + Drizzle ORM + PostgreSQL 16 + React + Vite).
      </p>
      <div className="rounded-xl border border-stone-200 bg-white p-4 text-sm text-stone-700 shadow-xs">
        <p>Bán kính Geofencing mặc định: {DEFAULT_GEOFENCE_RADIUS_M}m</p>
        <p>Ví dụ định dạng tiền tệ VND nguyên: {formatVnd(45000)}</p>
      </div>
    </main>
  );
}
