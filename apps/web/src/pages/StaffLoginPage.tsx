import type { StaffUserInfo } from "@ordering-at-table/shared";
import { useState } from "react";
import { StaffApiClientError, clearLegacyStoredStaffToken, staffLogin } from "../lib/staffApi.js";

interface StaffLoginPageProps {
  onLoginSuccess: (user: StaffUserInfo) => void;
  onNavigateHome: () => void;
}

export function StaffLoginPage({ onLoginSuccess, onNavigateHome }: StaffLoginPageProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !password) {
      setErrorMessage("Vui lòng nhập đầy đủ email và mật khẩu.");
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    try {
      const response = await staffLogin({
        email: normalizedEmail,
        password,
      });
      // Backend sets the HttpOnly session cookie; clear any legacy localStorage token and keep only user info in memory.
      clearLegacyStoredStaffToken();
      onLoginSuccess(response.user);
    } catch (error) {
      if (error instanceof StaffApiClientError) {
        if (error.status === 429 && error.retryAfterSeconds) {
          setErrorMessage(`${error.message} Vui lòng thử lại sau ${error.retryAfterSeconds} giây.`);
        } else {
          setErrorMessage(error.message);
        }
      } else {
        setErrorMessage("Không thể kết nối máy chủ. Vui lòng thử lại.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-5 px-5 py-10">
      <div className="flex items-center justify-between">
        <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
          Khu vực Nhân viên / Bếp
        </span>
        <a
          href="/"
          onClick={(event) => {
            event.preventDefault();
            onNavigateHome();
          }}
          className="text-xs font-medium text-stone-500 underline-offset-2 hover:text-stone-800 hover:underline"
        >
          Về trang chủ
        </a>
      </div>

      <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs">
        <h1 className="text-2xl font-bold tracking-tight text-stone-900">Đăng nhập Bếp / Quầy</h1>
        <p className="mt-1 text-sm text-stone-600">
          Đăng nhập bằng tài khoản nhân viên hoặc chủ quán để điều phối đơn hàng.
        </p>

        {errorMessage ? (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
          >
            {errorMessage}
          </div>
        ) : null}

        <form className="mt-5 flex flex-col gap-4" onSubmit={(event) => void handleSubmit(event)}>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-stone-700">
            Email
            <input
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="staff@bepnha.local"
              className="rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm text-stone-900 outline-none focus:border-amber-600"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-sm font-medium text-stone-700">
            Mật khẩu
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Nhập mật khẩu"
              className="rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm text-stone-900 outline-none focus:border-amber-600"
            />
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="mt-1 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? "Đang đăng nhập..." : "Đăng nhập"}
          </button>
        </form>
      </section>
    </main>
  );
}
