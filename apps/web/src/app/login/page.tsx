"use client";

import { SubmitEvent, Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Mic } from "lucide-react";
import { Spinner } from "@/components/ui/ui";
import { ApiError, saveAuthTokens } from "@/lib/api/client";
import { authApi } from "@/features/auth/api";

function safeRedirectTarget(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) {
    return "/dashboard";
  }
  return raw;
}

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTo = safeRedirectTarget(searchParams.get("redirect"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<"login" | "forgot" | "reset">("login");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");

  async function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const data = await authApi.login({ email, password });
      saveAuthTokens(data.token, data.refreshToken);
      router.push(redirectTo);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not reach API server");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900 flex flex-col items-center justify-center p-6 relative">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,rgba(234,88,12,0.08),transparent)]"
      />
      <div className="w-full max-w-sm relative">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-500 hover:text-stone-900 mb-4 transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to home
        </Link>
        <div className="border border-stone-200 bg-white rounded-2xl p-8 shadow-sm">
          <div className="flex items-center justify-center gap-2.5 font-semibold text-xl mb-2">
            <span className="h-8 w-8 rounded-lg bg-orange-600 text-white flex items-center justify-center shadow-xs">
              <Mic className="h-4 w-4" />
            </span>
            <span>Motivecho</span>
          </div>
          <p className="text-sm text-stone-500 text-center mb-6">
            {mode === "login"
              ? "Sign in to your account"
              : mode === "forgot"
                ? "Request a password reset"
                : "Set a new password"}
          </p>

          {mode === "login" && (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="login-email" className="block text-xs font-medium text-stone-700 mb-1.5">Email</label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="w-full px-3 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15"
                />
              </div>
              <div>
                <label htmlFor="login-password" className="block text-xs font-medium text-stone-700 mb-1.5">Password</label>
                <input
                  id="login-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15"
                />
              </div>

              {error && (
                <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 animate-in fade-in duration-150">
                  {error}
                </p>
              )}
              {notice && (
                <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                  {notice}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-medium py-2.5 px-4 rounded-lg text-sm shadow-xs transition-colors cursor-pointer"
              >
                {loading && <Spinner />}
                {loading ? "Signing in..." : "Sign in"}
              </button>

              <div className="text-right">
                <button
                  type="button"
                  onClick={() => {
                    setError("");
                    setNotice("");
                    setMode("forgot");
                  }}
                  className="text-xs text-stone-500 hover:text-orange-600 font-medium cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>
            </form>
          )}

          {mode === "forgot" && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setError("");
                setNotice("");
                setLoading(true);
                try {
                  const data = await authApi.forgotPassword(email);
                  if (data.resetToken) {
                    setResetToken(data.resetToken);
                    setNotice("Reset token generated. Enter your new password below.");
                  } else {
                    setNotice("If that email exists, a reset link has been sent.");
                  }
                  setMode("reset");
                } catch (err) {
                  setError(err instanceof ApiError ? err.message : "Failed to request reset");
                } finally {
                  setLoading(false);
                }
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1.5">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15"
                />
              </div>
              {error && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-medium py-2.5 px-4 rounded-lg text-sm shadow-xs transition-colors cursor-pointer"
              >
                {loading && <Spinner />}
                {loading ? "Sending..." : "Send reset token"}
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => setMode("login")}
                className="w-full text-xs text-stone-500 hover:text-stone-900 disabled:opacity-50 font-medium cursor-pointer"
              >
                Back to sign in
              </button>
            </form>
          )}

          {mode === "reset" && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setError("");
                setLoading(true);
                try {
                  await authApi.resetPassword({ token: resetToken, newPassword });
                  setNotice("Password updated. You can now sign in.");
                  setMode("login");
                } catch (err) {
                  setError(err instanceof ApiError ? err.message : "Reset failed");
                } finally {
                  setLoading(false);
                }
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1.5">Reset Token</label>
                <input
                  type="text"
                  required
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1.5">New Password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15"
                />
              </div>
              {error && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {error}
                </p>
              )}
              {notice && (
                <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                  {notice}
                </p>
              )}
              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-medium py-2.5 px-4 rounded-lg text-sm shadow-xs transition-colors cursor-pointer"
              >
                {loading && <Spinner />}
                {loading ? "Resetting..." : "Reset password"}
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => setMode("login")}
                className="w-full text-xs text-stone-500 hover:text-stone-900 disabled:opacity-50 font-medium cursor-pointer"
              >
                Back to sign in
              </button>
            </form>
          )}

          <p className="text-xs text-stone-500 text-center mt-6">
            Don&apos;t have an account?{" "}
            <Link href="/signup" className="text-orange-600 hover:text-orange-700 font-medium hover:underline">
              Sign up
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-stone-50 flex items-center justify-center">
          <Spinner className="h-6 w-6 text-orange-600" />
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
