# Ordering at Table

Hệ thống quét QR gọi món tại bàn (Production-ready) cho quán ăn và đồ uống.

## Kiến trúc Monorepo (`pnpm`)

- `packages/shared`: Zod schemas, domain constants/enums, hàm tiện ích dùng chung (`haversineDistanceMeters`, `evaluateGeofence`).
- `apps/api`: Backend Node.js + Fastify + TypeScript + Drizzle ORM + PostgreSQL 16.
- `apps/web`: Frontend React + Vite + TypeScript + Tailwind CSS.

## Cài đặt & Chạy nhanh

1. Tạo file biến môi trường từ mẫu:
   ```bash
   cp .env.example .env
   ```
2. Cài dependencies:
   ```bash
   pnpm install
   ```
3. Khởi động PostgreSQL 16 local (Docker):
   ```bash
   pnpm db:up
   ```
4. Chạy dev server (API + Web):
   ```bash
   pnpm dev
   ```
5. Kiểm tra chất lượng toàn repo (`lint + typecheck + test + build`):
   ```bash
   pnpm check:all
   ```
